"""
OPEN AIR CBT: the web server (Flask).

Run on your own computer:   DEMO_MODE=true python app.py          (then open http://localhost:5000)
Run on Render:              gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 60

How this file is organised:
  1. Setup
  2. Page rules (who may open which page)
  3. Pages (HTML)
  4. API: sign-in, student info, questions, results, presence
  5. API: payment and activation (Paystack + activation keys)
  6. API: owner dashboard and the daily job
All the real work (database, Paystack, emails ...) lives in the services/ folder.
"""
import hashlib
import hmac
import os
import re
from datetime import timedelta
from urllib.parse import quote

from flask import Flask, jsonify, redirect, render_template, request, send_from_directory
from werkzeug.exceptions import HTTPException

from services import aloc, auth, keys, license, mock_data, paystack, quota, supa
from services import config as cfg
from services.config import (FREE_QUESTIONS_PER_SUBJECT, PRICE_KOBO, PRICE_LINE, PRICE_NGN, admin_email, app_url, demo_mode,
                             env, format_date, iso, js_round, naira_text, parse_iso, server_config, supabase_configured, to_ms, utcnow)
from services.mailer import activated_email, admin_alert_email, login_code_email, send_email, welcome_email
from services.pricing import PRICING_AS_OF, RENDER_PLANS, RESEND_PLANS, SIM_DEFAULTS, SUPABASE_PLANS, WORKSPACES, evaluate, paystack_fee_kobo, simulate
from services.ratelimit import allow
from services.usage import live_stats, maybe_peak, record_max, flush, touch, track

# ---------------------------------------------------------------------------
# 1. Setup
# ---------------------------------------------------------------------------
app = Flask(__name__)
app.secret_key = license.secret_key()
app.json.ensure_ascii = False
app.config.update(
    MAX_CONTENT_LENGTH=1024 * 1024,                         # no request bigger than 1 MB
    PERMANENT_SESSION_LIFETIME=timedelta(days=30),          # students stay signed in for 30 days
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=app_url().startswith("https://"),
)


def _asset_version():
    """Added to /static/... links so phones fetch new files after you deploy a change."""
    commit = env("RENDER_GIT_COMMIT")
    if commit:
        return commit[:8]
    newest = 0.0
    for folder, _, files in os.walk(os.path.join(os.path.dirname(__file__), "static")):
        for name in files:
            newest = max(newest, os.path.getmtime(os.path.join(folder, name)))
    return hashlib.sha1(str(newest).encode()).hexdigest()[:8]


ASSET_V = _asset_version()


@app.context_processor
def template_helpers():
    """Things every template can use."""
    return {
        "asset": lambda path: f"/static/{path}?v={ASSET_V}",
        "client_config": {                                   # becomes window.OA_CONFIG in the browser
            "price": PRICE_NGN, "priceKobo": PRICE_KOBO, "priceLine": PRICE_LINE,
            "freePerSubject": FREE_QUESTIONS_PER_SUBJECT, "sw": not app.debug, "demo": demo_mode(),
            "licenseKey": license.public_jwk(),
        },
        "price_line": PRICE_LINE, "price": PRICE_NGN, "free_per_subject": FREE_QUESTIONS_PER_SUBJECT,
    }


app.jinja_env.filters["naira"] = naira_text
app.jinja_env.filters["fdate"] = format_date


def body():
    """The JSON the browser sent (always a dict)."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def api_error(status, message, code=None):
    payload = {"error": message}
    if code:
        payload["code"] = code
    return jsonify(payload), status


def safe_next(value):
    """Only allow going back to a page on this site."""
    return value if value and value.startswith("/") and not value.startswith("//") and "\\" not in value else "/"


# ---------------------------------------------------------------------------
# 2. Page rules
# ---------------------------------------------------------------------------
OPEN_PATHS = {"/login", "/sw.js", "/manifest.webmanifest", "/healthz"}


@app.before_request
def page_rules():
    path = request.path
    if path.startswith("/static/") or path.startswith("/api/") or path in ("/sw.js", "/manifest.webmanifest", "/healthz"):
        return None
    if demo_mode():
        return None                                           # preview on your computer: no sign-in needed
    if not supabase_configured():
        return "Server setup incomplete: Supabase keys are missing.", 503
    signed_in = auth.session_user() is not None
    if not signed_in and path != "/login":
        target = path + ("?" + request.query_string.decode() if path == "/billing/callback" and request.query_string else "")
        return redirect("/login?next=" + quote(target, safe="/"))
    if signed_in and path == "/login":
        return redirect("/")
    return None


@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"):
        return api_error(404, "Not found")
    return render_template("404.html"), 404


@app.errorhandler(Exception)
def crashed(error):
    if isinstance(error, HTTPException):
        return error
    app.logger.exception("Unexpected error")
    if request.path.startswith("/api/"):
        return api_error(500, "Something went wrong. Please try again.")
    return "Something went wrong. Please try again in a moment.", 500


# ---------------------------------------------------------------------------
# 3. Pages
# ---------------------------------------------------------------------------
@app.get("/healthz")
def healthz():
    return "ok"


@app.get("/sw.js")
def service_worker():
    response = send_from_directory(app.static_folder, "sw.js", mimetype="application/javascript")
    response.headers["Cache-Control"] = "no-cache"
    response.headers["Service-Worker-Allowed"] = "/"
    return response


@app.get("/manifest.webmanifest")
def manifest():
    return send_from_directory(app.static_folder, "manifest.webmanifest", mimetype="application/manifest+json")


@app.get("/login")
def login_page():
    return render_template("login.html", next_url=safe_next(request.args.get("next")))


@app.get("/")
def home_page():
    return render_template("index.html")


@app.get("/exam")
def exam_page():
    return render_template("exam.html")


@app.get("/results")
def results_page():
    return render_template("results.html")


@app.get("/billing")
def billing_page():
    a = auth.get_auth()
    if not a:
        return redirect("/login?next=/billing")
    payments = []
    if not demo_mode():
        payments = supa.select("payments", "reference,amount_kobo,paid_at", [("user_id", "eq." + a["id"])], order="paid_at.desc", limit=12)
    return render_template("billing.html", a=a, payments=payments)


@app.get("/billing/callback")
def billing_callback():
    """Paystack sends the student back here after checkout. We ask Paystack to confirm (never trust the address bar)."""
    reference = request.args.get("reference") or request.args.get("trxref")
    a = auth.get_auth()
    if not a:
        return redirect("/login")
    if not reference or not paystack.configured():
        result = {"ok": False, "message": "No payment reference found."}
    else:
        try:
            result = paystack.activate(reference)
        except Exception as error:
            app.logger.error("[billing] verify failed: %s", error)
            result = {"ok": False, "pending": True, "message": "We couldn't confirm the payment just yet."}
    tone = "ok" if result.get("ok") else "wait" if result.get("pending") else "fail"
    return render_template("billing_callback.html", tone=tone, message=result.get("message", ""), ref=reference)


@app.get("/admin")
def admin_page():
    a = auth.get_auth()
    if not a or not a["isAdmin"]:
        return render_template("404.html"), 404                # everyone else just sees a normal "not found"
    return render_template("admin.html")


# ---------------------------------------------------------------------------
# 4. API: sign-in, student info, questions, results, presence
# ---------------------------------------------------------------------------
@app.post("/api/auth/send-code")
def send_code():
    email = str(body().get("email") or "").strip().lower()
    if len(email) > 254 or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", email):
        return api_error(400, "Enter a valid email address.")
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "unknown").split(",")[0].strip()
    if not allow("code:" + email, 3, 600) or not allow("codeip:" + ip, 20, 600):
        return api_error(429, "Too many attempts. Please wait a few minutes and try again.")
    if not supabase_configured():
        return api_error(503, "Sign-in is not configured yet.")
    try:
        code = supa.create_login_code(email)
    except supa.SupabaseError as error:
        app.logger.error("[auth] generate_link failed: %s", error)
        code = None
    if not code:
        return api_error(500, "Could not create a sign-in code. Try again.")
    mail = login_code_email(code)
    if not send_email(email, mail["subject"], mail["html"]):
        return api_error(502, "We couldn't send the email. Check the address and try again.")
    track("api_requests")
    track("sign_in_codes")
    return jsonify(ok=True)


@app.post("/api/auth/verify")
def verify_code():
    data = body()
    email = str(data.get("email") or "").strip().lower()
    code = re.sub(r"\D", "", str(data.get("code") or ""))
    if not email or len(code) != 6:
        return api_error(400, "Enter the 6-digit code from your email.")
    if not allow("verify:" + email, 8, 600):
        return api_error(429, "Too many wrong codes. Request a new one in a few minutes.")
    user = supa.check_login_code(email, code)
    if not user:
        return api_error(400, "That code is incorrect or has expired.")
    profile = supa.select_one("profiles", "welcomed", [("id", "eq." + user["id"])])
    if profile and not profile.get("welcomed"):
        supa.update("profiles", [("id", "eq." + user["id"])], {"welcomed": True})
        mail = welcome_email()
        send_email(email, mail["subject"], mail["html"])
    auth.sign_in(user["id"], (user.get("email") or email).lower())
    track("api_requests")
    track("sign_ins")
    return jsonify(ok=True)


@app.post("/api/auth/logout")
def logout():
    auth.sign_out()
    return jsonify(ok=True)


@app.get("/api/me")
def me():
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    track("api_requests")
    device_id = request.headers.get("X-Device-Id", "")
    return jsonify({
        "id": a["id"], "email": a["email"], "isActivated": a["isActivated"], "activatedAt": a["activatedAt"], "isAdmin": a["isAdmin"],
        "price": PRICE_NGN, "freePerSubject": FREE_QUESTIONS_PER_SUBJECT,
        "freeLeft": None if a["isActivated"] else quota.left_by_subject(a["id"]),
        # The signed licence: lets this device know it is activated even with no internet (see services/license.py).
        "license": license.issue(a["id"], device_id) if a["isActivated"] else None,
    })


@app.get("/api/questions")
def questions():
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    args = request.args
    exam_type = "waec" if args.get("examType") == "waec" else "utme"
    subject = (args.get("subject") or "english").lower()
    year, topic = args.get("year") or None, args.get("topic") or None
    try:
        limit = min(max(int(args.get("limit", 40)), 1), 100)
    except ValueError:
        limit = 40

    if not a["isActivated"]:
        if args.get("mode") == "jamb":
            return api_error(402, "The 4-subject JAMB mock needs activation (" + PRICE_LINE + ").", "activation_required")
        subject = quota.clean_subject(subject)
        remaining = quota.left(a["id"], subject)
        if remaining <= 0:
            return api_error(402, f"You've used your {FREE_QUESTIONS_PER_SUBJECT} free questions in this subject. "
                                  f"Activate once and use forever.", "free_limit")
        limit = min(limit, remaining)

    source, found = "mock", None
    if aloc.has_key():
        try:
            track("aloc_question_calls")
            found = aloc.fetch_questions(exam_type, subject, year, topic, limit)
            source = "aloc" if found else "mock"
        except Exception as error:
            app.logger.error("[aloc] questions failed, using sample questions: %s", error)
            found = None
    if not found:
        found = mock_data.mock_questions(subject, topic, year, limit)
        source = "mock"

    if not a["isActivated"]:                                  # use up the free questions that were really served
        granted = quota.take(a["id"], subject, len(found))
        if granted <= 0:
            return api_error(402, f"You've used your {FREE_QUESTIONS_PER_SUBJECT} free questions in this subject. "
                                  f"Activate once and use forever.", "free_limit")
        found = found[:granted]

    response = jsonify({"source": source, "questions": found})
    track("api_requests")
    track("questions_served", len(found))
    track("bytes_out", len(response.get_data()))
    return response


@app.get("/api/questions/<question_id>/explain")
def explain(question_id):
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    if not a["isActivated"]:                                  # explanations cost ALOC credits, so they are for activated students
        return api_error(402, "Answer explanations need activation.", "activation_required")
    track("api_requests")
    if question_id.startswith("mock-") or not aloc.has_key():
        sample = mock_data.mock_explain(question_id)
        return jsonify(sample) if sample else api_error(404, "No explanation available in demo mode")
    try:
        track("aloc_explain_calls")
        return jsonify(aloc.fetch_explanation(question_id))
    except Exception as error:
        app.logger.error("[aloc] explain failed: %s", error)
        return api_error(502, "Could not load explanation")


UUID_PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)


def clamp(value, maximum=1e9):
    """Turn anything into a number between 0 and maximum."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0
    if number != number:                                      # NaN
        return 0
    return min(max(number, 0), maximum)


@app.post("/api/results")
def save_results():
    """Results finished on a device (possibly offline) are pushed here once the network is back."""
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    items = request.get_json(silent=True)
    if not isinstance(items, list):
        return api_error(400, "Expected an array of results")
    track("api_requests")
    rows = []
    for r in items[:50]:
        if not isinstance(r, dict) or not UUID_PATTERN.match(str(r.get("id", ""))):
            continue
        finished_ms = clamp(r.get("finishedAt"), 4e12) or to_ms(utcnow())
        rows.append({
            "id": str(r["id"]), "user_id": a["id"], "mode": str(r.get("mode"))[:12], "exam_type": str(r.get("examType"))[:8],
            "finished_at": iso(parse_iso("1970-01-01T00:00:00Z") + timedelta(milliseconds=finished_ms)),
            "duration_used": js_round(clamp(r.get("durationUsed"), 86400)), "total": js_round(clamp(r.get("total"), 1000)),
            "max": js_round(clamp(r.get("max"), 1000)), "percent": js_round(clamp(r.get("percent"), 100) * 10) / 10,
            "subjects": r["subjects"][:8] if isinstance(r.get("subjects"), list) else [],
            "topics": r["topics"] if isinstance(r.get("topics"), dict) else {},
        })
    if not demo_mode() and rows:
        try:                                                  # ignore duplicates: nobody can overwrite another student's row
            supa.upsert("exam_results", rows, "id", ignore_duplicates=True)
        except supa.SupabaseError as error:
            app.logger.error("[results] save failed: %s", error)
            return api_error(500, "Could not save")
    return jsonify(ok=True, received=len(rows))


@app.get("/api/results")
def list_results():
    """Recent history for the dashboard on a new device (summaries only)."""
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    if demo_mode():
        return jsonify(results=[])
    rows = supa.select("exam_results", "id,mode,exam_type,finished_at,percent,total,max", [("user_id", "eq." + a["id"])], order="finished_at.desc", limit=30)
    return jsonify(results=[{"id": r["id"], "mode": r["mode"], "examType": r["exam_type"], "finishedAt": to_ms(parse_iso(r["finished_at"])),
                             "percent": float(r["percent"]), "total": r["total"], "max": r["max"]} for r in rows])


_last_profile_touch = {}


@app.post("/api/presence")
def presence():
    """The heartbeat the app sends every ~45 seconds while a tab is open."""
    user = auth.session_user()
    if not user:
        return api_error(401, "Sign in", "auth")
    data = body()
    state = data.get("state") if data.get("state") in ("exam", "admin") else "browsing"
    if state == "admin" and not cfg.is_admin_email(user["email"]):
        state = "browsing"
    touch(user["id"], state)
    track("api_requests")
    track("heartbeats")
    if data.get("start"):
        track("page_opens")
    now = utcnow().timestamp()
    if not demo_mode() and now - _last_profile_touch.get(user["id"], 0) > 3600:   # monthly-active tracking, at most hourly
        _last_profile_touch[user["id"]] = now
        supa.update("profiles", [("id", "eq." + user["id"])], {"last_seen_at": iso(utcnow())})
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# 5. API: payment and activation
# ---------------------------------------------------------------------------
@app.post("/api/paystack/initialize")
def paystack_initialize():
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    if not paystack.configured():
        return api_error(503, "Payments are not switched on yet.")
    if a["isActivated"]:
        return api_error(409, "Your account is already activated. No payment needed.", "already_activated")
    if not allow("pay:" + a["id"], 10, 600):
        return api_error(429, "Too many attempts. Please wait a few minutes.")
    try:
        result = paystack.initialize(a["email"], a["id"], str(body().get("deviceId") or ""))
    except Exception as error:
        app.logger.error("[paystack] initialize failed: %s", error)
        return api_error(502, "Could not start the payment. Please try again.")
    return jsonify(url=result["url"], reference=result["reference"])


@app.post("/api/paystack/webhook")
def paystack_webhook():
    """Paystack calls this after every successful charge, even if the student closed the tab."""
    if not paystack.configured():
        return api_error(503, "not configured")
    raw = request.get_data()
    if not paystack.valid_signature(raw, request.headers.get("X-Paystack-Signature")):
        return api_error(401, "bad signature")
    try:
        event = request.get_json(force=True)
    except Exception:
        return api_error(400, "bad json")
    reference = ((event or {}).get("data") or {}).get("reference")
    if (event or {}).get("event") == "charge.success" and reference:
        try:
            paystack.activate(str(reference))
        except Exception as error:
            app.logger.error("[paystack] webhook activate failed: %s", error)
            return jsonify(ok=False), 500                    # Paystack will try again
    return jsonify(ok=True)


@app.post("/api/activate-key")
def activate_key():
    """A student types an activation key (bought by bank transfer or from an agent)."""
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    data = body()
    device_id = str(data.get("deviceId") or "")
    if a["isActivated"]:
        return jsonify(ok=True, already=True, license=license.issue(a["id"], device_id))
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "unknown").split(",")[0].strip()
    if not allow("key:" + a["id"], 6, 600) or not allow("keyip:" + ip, 30, 600):
        return api_error(429, "Too many tries. Please wait a few minutes and try again.")
    code = keys.clean_code(data.get("code"))
    if not code:
        return api_error(400, "That does not look like an activation key. It looks like OAC-XXXX-XXXX-XXXX.")
    result = keys.redeem(code, a["id"], device_id if license.valid_device_id(device_id) else None)
    if result == "invalid":
        return api_error(400, "That activation key is not valid. Check it and try again.")
    if result == "used":
        return api_error(400, "That activation key has already been used.")
    track("key_activations")
    mail = activated_email(method="key")
    send_email(a["email"], mail["subject"], mail["html"])
    return jsonify(ok=True, license=license.issue(a["id"], device_id))


# ---------------------------------------------------------------------------
# 6. API: owner dashboard and the daily job
# ---------------------------------------------------------------------------
def owner_only():
    """Returns None for the owner, or a plain 404 for everybody else (so the endpoint looks like it does not exist)."""
    a = auth.get_auth()
    return None if a and a["isAdmin"] else api_error(404, "Not found")


def config_with_rate():
    config = server_config()
    try:
        rate = float(request.args.get("rate", ""))
        if rate > 0:
            config["usdNgn"] = rate
    except ValueError:
        pass
    return config


@app.get("/api/admin/live")
def admin_live():
    denied = owner_only()
    if denied:
        return denied
    maybe_peak()
    return jsonify({**live_stats(), "t": to_ms(utcnow())})


@app.get("/api/admin/stats")
def admin_stats():
    from services import stats
    denied = owner_only()
    if denied:
        return denied
    usage, extra = stats.collect()
    config = config_with_rate()
    return jsonify({
        "usage": usage, "extra": extra, "config": config, "evaluation": evaluate(usage, config), "payments": stats.recent_payments(),
        "pricingAsOf": PRICING_AS_OF, "generatedAt": to_ms(utcnow()),
        "plans": {"render": RENDER_PLANS, "workspaces": WORKSPACES, "resend": RESEND_PLANS, "supabase": SUPABASE_PLANS},
        "simDefaults": SIM_DEFAULTS, "priceNgn": PRICE_NGN, "priceKobo": PRICE_KOBO, "feePerPaymentNgn": paystack_fee_kobo(PRICE_KOBO) / 100,
    })


@app.get("/api/admin/simulate")
def admin_simulate():
    denied = owner_only()
    if denied:
        return denied

    def number(name, low, high):
        try:
            value = float(request.args.get(name, SIM_DEFAULTS[name]))
        except ValueError:
            value = SIM_DEFAULTS[name]
        return min(max(value, low), high)

    sim = {"live": number("live", 1, 2000), "mauPerLive": number("mauPerLive", 3, 30), "payingPct": number("payingPct", 1, 50),
           "visitsPerMau": number("visitsPerMau", 2, 40), "minutesPerVisit": SIM_DEFAULTS["minutesPerVisit"]}
    usage = simulate(sim)
    config = config_with_rate()
    current = evaluate(usage, config)
    rec = current["recommended"]
    recommended = evaluate(usage, {**config, "renderPlan": rec["render"], "workspace": rec["workspace"],
                                   "resendPlan": rec["resend"], "supabasePlan": rec["supabase"]})
    return jsonify(usage=usage, current=current, recommended=recommended)


@app.get("/api/admin/keys")
def admin_keys_list():
    denied = owner_only()
    if denied:
        return denied
    return jsonify(keys=keys.recent())


@app.post("/api/admin/keys")
def admin_keys_create():
    denied = owner_only()
    if denied:
        return denied
    data = body()
    try:
        count = min(max(int(data.get("count", 1)), 1), 50)
    except (TypeError, ValueError):
        count = 1
    return jsonify(keys=keys.create(count, data.get("note")))


@app.route("/api/cron/daily", methods=["GET", "POST"])
def cron_daily():
    """Call once a day (cron-job.org) with the header  Authorization: Bearer <CRON_SECRET>"""
    from services import stats
    secret = env("CRON_SECRET")
    got = re.sub(r"^Bearer\s+", "", request.headers.get("Authorization", ""), flags=re.I)
    if not secret or not hmac.compare_digest(got.encode(), secret.encode()):
        return api_error(401, "unauthorized")
    if demo_mode():
        return jsonify(ok=True, demo=True)
    flush()
    # Housekeeping: forget old "online" rows. (This daily call also keeps a free Supabase project from pausing.)
    supa.delete("presence", [("last_seen", "lt." + iso(utcnow() - timedelta(days=1)))])
    # Cost warnings for the owner
    usage, _extra = stats.collect()
    evaluation = evaluate(usage, server_config())
    warnings = [x for x in evaluation["alerts"] if x["level"] != "info"]
    emailed = False
    if warnings:
        summary = (f"Today: {usage['liveNow']} live now, peak {usage['peakLive']} this month, {usage['activated']} activated students, "
                   f"received this month {naira_text(usage['revenueKobo'] / 100)}. Estimated running cost "
                   f"{naira_text(evaluation['costNgn']['current'])}/month on the current plans.")
        mail = admin_alert_email(warnings, summary)
        emailed = send_email(admin_email(), mail["subject"], mail["html"])
    track("cron_runs")
    return jsonify(ok=True, warnings=len(warnings), emailed=emailed)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=env("FLASK_DEBUG") == "1")
