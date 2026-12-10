"""
TOKLAK CBT: the web server (Flask).

Run on your own computer:   DEMO_MODE=true python app.py          (then open http://localhost:5000)
Run on Render:              gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 60

How this file is organised:
  1. Setup
  2. Page rules (who may open which page)
  3. Pages (HTML)
  4. API: sign-in, student info, questions, results, presence
  5. API: payment and activation (Paystack + activation keys)
  6. API: owner dashboard and the daily job
  7. API: upgrade features (offline packs, AI tutor, weakness drills, theory grader, battles, leaderboard)
All the real work (database, Paystack, emails ...) lives in the services/ folder.
"""
import hashlib
import hmac
import json
import os
import re
from datetime import timedelta
from urllib.parse import quote

from flask import Flask, Response, jsonify, redirect, render_template, request, send_from_directory
from werkzeug.exceptions import HTTPException

from services import (ai, aibank, aloc, auth, battles, keys, leaderboard, license, mock_data, national, packs, paper, paystack, pro, quota, supa,
                      syllabus, target, theory, topics)
from services import config as cfg
from services.config import (BATTLE_QUESTIONS, FREE_QUESTIONS_PER_SUBJECT, PRICE_KOBO, PRICE_LINE, PRICE_NGN, PRO_DAYS, PRO_PRICE_NGN, admin_email,
                             app_url, demo_mode,
                             env, format_date, iso, js_round, naira_text, parse_iso, server_config, supabase_configured, to_ms, utcnow)
from services.mailer import activated_email, admin_alert_email, login_code_email, pro_started_email, send_email, welcome_email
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
    MAX_CONTENT_LENGTH=4 * 1024 * 1024,                     # hard stop at 4 MB (only the theory grader may send more than 1 MB, see below)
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
CATALOG = syllabus.client_catalog()          # subjects, topic names and topic word-patterns for the browser (built once from services/syllabus.py)


@app.context_processor
def template_helpers():
    """Things every template can use."""
    return {
        "asset": lambda path: f"/static/{path}?v={ASSET_V}",
        "client_config": {                                   # becomes window.OA_CONFIG in the browser
            "price": PRICE_NGN, "priceKobo": PRICE_KOBO, "priceLine": PRICE_LINE,
            "freePerSubject": FREE_QUESTIONS_PER_SUBJECT, "sw": not app.debug, "demo": demo_mode(),
            "licenseKey": license.public_jwk(), "proPrice": PRO_PRICE_NGN, "proDays": PRO_DAYS,
        },
        "price_line": PRICE_LINE, "price": PRICE_NGN, "free_per_subject": FREE_QUESTIONS_PER_SUBJECT,
        "pro_price": PRO_PRICE_NGN, "pro_days": PRO_DAYS,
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


@app.before_request
def limit_body_size():
    """Everything is limited to 1 MB, except the photo upload of the theory grader (the browser shrinks photos first)."""
    if request.content_length and request.content_length > 1024 * 1024 and request.path != "/api/grade-theory":
        if request.path.startswith("/api/"):
            return api_error(413, "That request is too large.")
        return "That request is too large.", 413
    return None


# ---------------------------------------------------------------------------
# 2. Page rules
# ---------------------------------------------------------------------------
OPEN_PATHS = {"/login", "/sw.js", "/manifest.webmanifest", "/healthz"}


@app.before_request
def page_rules():
    path = request.path
    if path.startswith("/static/") or path.startswith("/api/") or path in ("/sw.js", "/manifest.webmanifest", "/healthz", "/parent/stop"):
        return None                                           # (/parent/stop is the link in a parent's email: parents have no account)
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


@app.get("/static/js/syllabus.js")
def syllabus_js():
    """The subject list, topic names and topic word-patterns for the browser. Built from services/syllabus.py, so there is one list to edit.
    It lives under /static/ so the service worker saves it with the other scripts and the exam still works offline."""
    text = "window.OA_CATALOG=" + json.dumps(CATALOG, separators=(",", ":"), ensure_ascii=False) + ";"
    return Response(text, mimetype="application/javascript", headers={"Cache-Control": "public, max-age=86400"})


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


@app.get("/my-results")
def my_results_page():
    """Every past test (this phone + other devices), with filters. Tap one to reopen it."""
    return render_template("history.html")


@app.get("/battle")
def battle_page():
    return render_template("battle.html")


@app.get("/theory-grader")
def theory_grader_page():
    return render_template("theory_grader.html")


@app.get("/pro")
def pro_page():
    """TOKLAK Pro: score target, predicted score, daily plan, guarantee, parent report and the Saturday National Mock."""
    a = auth.get_auth()
    if not a:
        return redirect("/login?next=/pro")
    return render_template("pro.html")


@app.get("/parent/stop")
def parent_stop():
    """The "Stop these emails" link at the bottom of a parent report."""
    user_id = str(request.args.get("u") or "")
    ok = bool(UUID_PATTERN.match(user_id)) and pro.stop_parent_reports(user_id, request.args.get("t"))
    text = "You will not receive these reports any more." if ok else "This link is not valid."
    return f"<!doctype html><meta name=viewport content='width=device-width'><title>TOKLAK CBT</title><p style='font-family:Arial;padding:2rem'>{text}</p>"


@app.get("/billing")
def billing_page():
    a = auth.get_auth()
    if not a:
        return redirect("/login?next=/billing")
    payments = []
    if not demo_mode():
        payments = supa.select("payments", "reference,amount_kobo,paid_at,purpose", [("user_id", "eq." + a["id"])], order="paid_at.desc", limit=12)
    return render_template("billing.html", a=a, payments=payments, pro_until_text=format_date(a["proUntil"], long_month=True) if a.get("proUntil") else "")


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
    return render_template("billing_callback.html", tone=tone, message=result.get("message", ""), ref=reference,
                           is_pro=bool(result.get("pro")) or str(reference or "").startswith("oap_"))


@app.get("/admin")
def admin_page():
    a = auth.get_auth()
    if not a or not a["isAdmin"]:
        return render_template("404.html"), 404                # everyone else just sees a normal "not found"
    return render_template("admin.html")


@app.get("/admin/pro")
def admin_pro_page():
    """Owner-only page: Pro numbers, course cut-off marks, and the National Mock prize winners."""
    a = auth.get_auth()
    if not a or not a["isAdmin"]:
        return render_template("404.html"), 404
    return render_template("admin_pro.html")


@app.get("/admin/question-bank")
def question_bank_page():
    """Owner-only page: how many AI practice questions are saved, and a button to write more ahead of time."""
    a = auth.get_auth()
    if not a or not a["isAdmin"]:
        return render_template("404.html"), 404
    return render_template("question_bank.html")


@app.get("/admin/vouchers")
def vouchers_page():
    """A printable sheet of scratch-card style vouchers for keys that have not been used yet (owner only)."""
    a = auth.get_auth()
    if not a or not a["isAdmin"]:
        return render_template("404.html"), 404
    wanted = [c for c in re.split(r"[,\s]+", request.args.get("codes", "")) if c]
    vouchers = keys.lookup(wanted)
    return render_template("vouchers.html", vouchers=vouchers, redeem_url=app_url() + "/billing", app_domain=app_url().split("://", 1)[-1])   # (Pro keys print as Pro vouchers)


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
        "isPro": a["isPro"], "proUntil": a["proUntil"], "proPrice": PRO_PRICE_NGN,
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
    exam_type = args.get("examType") if args.get("examType") in ("waec", "neco") else "utme"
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

    # services/paper.py follows the exam blueprint: real ALOC questions first, AI practice questions only to fill gaps.
    # Real students never get the built-in sample questions: if ALOC fails and the AI cannot cover the paper, we say so (and log why).
    try:
        found, source = paper.build(exam_type, subject, year, topic, limit)
    except Exception as error:
        app.logger.error("[paper] questions failed (%s, %s, year %s, topic %s, limit %s): %s", exam_type, subject, year or "-", topic or "-", limit, error)
        return api_error(503, "Questions are temporarily unavailable. Please try again in a minute.", "questions_unavailable")
    if not found:
        spec = syllabus.get(subject)
        if exam_type == "neco":
            label = spec["label"] if spec else subject
            return api_error(404, f"No NECO past questions were found for {label}{' ' + year if year else ''}. "
                                  "Try another year, or \"Any year\". (NECO is real past questions only.)", "no_questions")
        if spec and not spec["aloc"] and year:
            return api_error(404, f"There are no past papers by year for {spec['label']} yet. Choose \"Any year\".", "no_questions")
        if spec and not spec["aloc"]:
            return api_error(503, f"{spec['label']} questions are still being prepared. Please try again in a few minutes.", "no_questions")
        return api_error(404, "No questions were found for that choice. Try another year or topic.", "no_questions")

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
    if question_id.startswith("ai-"):                         # an AI practice question: the explanation written with it
        saved = aibank.explanation(question_id)
        return jsonify(saved) if saved else api_error(404, "No saved explanation for this practice question")
    if question_id.startswith("mock-") or not aloc.has_key():
        sample = mock_data.mock_explain(question_id)
        return jsonify(sample) if sample else api_error(404, "No explanation available in demo mode")
    try:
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
    rows, names = [], {}
    for r in items[:50]:
        if not isinstance(r, dict) or not UUID_PATTERN.match(str(r.get("id", ""))):
            continue
        names[str(r["id"])] = r.get("displayName")
        finished_ms = clamp(r.get("finishedAt"), 4e12) or to_ms(utcnow())
        rows.append({
            "id": str(r["id"]), "user_id": a["id"], "mode": str(r.get("mode"))[:12], "exam_type": str(r.get("examType"))[:8],
            "finished_at": iso(parse_iso("1970-01-01T00:00:00Z") + timedelta(milliseconds=finished_ms)),
            "duration_used": js_round(clamp(r.get("durationUsed"), 86400)), "total": js_round(clamp(r.get("total"), 1000)),
            "max": js_round(clamp(r.get("max"), 1000)), "percent": js_round(clamp(r.get("percent"), 100) * 10) / 10,
            "subjects": r["subjects"][:8] if isinstance(r.get("subjects"), list) else [],
            "topics": r["topics"] if isinstance(r.get("topics"), dict) else {},
        })
    new_rows = rows
    if not demo_mode() and rows:
        try:
            known = {x["id"] for x in supa.select("exam_results", "id", [("id", "in.(" + ",".join(r["id"] for r in rows) + ")")], limit=len(rows))}
            new_rows = [r for r in rows if r["id"] not in known]       # only results we have not seen before add to the totals
            supa.upsert("exam_results", rows, "id", ignore_duplicates=True)   # ignore duplicates: nobody can overwrite another student's row
        except supa.SupabaseError as error:
            app.logger.error("[results] save failed: %s", error)
            return api_error(500, "Could not save")
    elif demo_mode():
        new_rows = [r for r in rows if r["id"] not in _demo_results_seen]
        _demo_results_seen.update(r["id"] for r in new_rows)
    after_results(a, new_rows, names)
    return jsonify(ok=True, received=len(rows))


_demo_results_seen = set()


def after_results(a, new_rows, names):
    """Extras for results we have not seen before: weakness stats and the weekly JAMB leaderboard. Never blocks saving."""
    now_ms = to_ms(utcnow())
    for r in new_rows:
        try:
            topics.record(a["id"], r["topics"])
        except Exception as error:
            app.logger.error("[topics] could not save topic stats: %s", error)
        try:
            finished_ms = to_ms(parse_iso(r["finished_at"]))
            believable = (r["mode"] == "jamb" and r["exam_type"] == "utme" and a["isActivated"] and r["max"] == 400 and r["total"] <= 400
                          and 600 <= r["duration_used"] <= 7500 and now_ms - 9 * 86400000 < finished_ms < now_ms + 86400000)
            if believable:
                leaderboard.record(a["id"], leaderboard.display_name(names.get(r["id"]), a["email"]), r["total"], r["duration_used"],
                                   parse_iso(r["finished_at"]))
        except Exception as error:
            app.logger.error("[leaderboard] could not save score: %s", error)


RESULT_FIELDS = "id,mode,exam_type,finished_at,duration_used,percent,total,max,subjects,topics"


def result_summary(r, with_topics=False):
    """One saved result as the browser sees it. The server keeps scores per subject and per topic, not the questions themselves."""
    out = {"id": r["id"], "mode": r["mode"], "examType": r["exam_type"], "finishedAt": to_ms(parse_iso(r["finished_at"])),
           "percent": float(r["percent"] or 0), "total": r["total"], "max": r["max"], "durationUsed": r.get("duration_used") or 0,
           "subjects": r.get("subjects") or []}
    if with_topics:
        out["topics"] = r.get("topics") or {}
    return out


@app.get("/api/results")
def list_results():
    """The student's past tests from every device (summaries: score, subjects, date). ?limit= up to 200, newest first."""
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    if demo_mode():
        return jsonify(results=[])
    try:
        limit = min(max(int(request.args.get("limit", 30)), 1), 200)
    except ValueError:
        limit = 30
    rows = supa.select("exam_results", RESULT_FIELDS, [("user_id", "eq." + a["id"])], order="finished_at.desc", limit=limit)
    return jsonify(results=[result_summary(r) for r in rows])


@app.get("/api/results/<result_id>")
def one_result(result_id):
    """One past test (for a test taken on another phone: score, subjects and topics; the full question review stays on that phone)."""
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    if not UUID_PATTERN.match(result_id) or demo_mode():
        return api_error(404, "Result not found.")
    row = supa.select_one("exam_results", RESULT_FIELDS, [("id", "eq." + result_id), ("user_id", "eq." + a["id"])])
    if not row:
        return api_error(404, "Result not found.")
    return jsonify(result_summary(row, with_topics=True))


@app.get("/api/admin/student-results")
def admin_student_results():
    """Owner support tool: a student's saved results by email (for "I took a test and never saw my score")."""
    denied = owner_only()
    if denied:
        return denied
    email = str(request.args.get("email") or "").strip().lower()
    if "@" not in email:
        return api_error(400, "Type the student's email address.")
    if demo_mode():
        return jsonify(found=False, results=[])
    student = supa.select_one("profiles", "id,email,is_activated,pro_until,created_at,last_seen_at", [("email", "eq." + email)])
    if not student:
        return jsonify(found=False, results=[])
    rows = supa.select("exam_results", RESULT_FIELDS, [("user_id", "eq." + student["id"])], order="finished_at.desc", limit=100)
    return jsonify(found=True, email=student["email"], isActivated=bool(student.get("is_activated")), isPro=pro.active(student.get("pro_until")),
                   joined=student.get("created_at"), lastSeen=student.get("last_seen_at"), results=[result_summary(r, with_topics=True) for r in rows])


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
    data = body()
    purpose = "pro" if data.get("purpose") == "pro" else "lifetime"
    if purpose == "pro" and not a["isActivated"]:
        return api_error(402, "Activate your account first (" + PRICE_LINE + "). TOKLAK Pro is an extra on top of it.", "activation_required")
    if purpose == "lifetime" and a["isActivated"]:
        return api_error(409, "Your account is already activated. No payment needed.", "already_activated")
    if not allow("pay:" + a["id"], 10, 600):
        return api_error(429, "Too many attempts. Please wait a few minutes.")
    try:
        result = paystack.initialize(a["email"], a["id"], str(data.get("deviceId") or ""), purpose)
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
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "unknown").split(",")[0].strip()
    if not allow("key:" + a["id"], 6, 600) or not allow("keyip:" + ip, 30, 600):
        return api_error(429, "Too many tries. Please wait a few minutes and try again.")
    code = keys.clean_code(data.get("code"))
    if not code:
        return api_error(400, "That does not look like a key. Keys look like OAC-XXXX-XXXX-XXXX or PRO-XXXX-XXXX-XXXX.")
    result = keys.redeem(code, a["id"], device_id if license.valid_device_id(device_id) else None, a["isActivated"])
    if result == "invalid":
        return api_error(400, "That key is not valid. Check it and try again.")
    if result == "used":
        return api_error(400, "That key has already been used.")
    if result == "already":
        return jsonify(ok=True, already=True, license=license.issue(a["id"], device_id))     # the key was NOT used up
    if result == "needs_activation":
        return api_error(402, "That is a TOKLAK Pro key. Activate your account first (" + PRICE_LINE + "), then use it. The key was not used.",
                         "activation_required")
    if result == "pro":
        track("pro_key_activations")
        fresh = auth._load_auth()
        mail = pro_started_email(format_date(fresh["proUntil"], long_month=True) if fresh and fresh.get("proUntil") else "")
        send_email(a["email"], mail["subject"], mail["html"])
        return jsonify(ok=True, pro=True, proUntil=fresh.get("proUntil") if fresh else None, license=license.issue(a["id"], device_id))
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


@app.get("/api/admin/bank")
def admin_bank():
    denied = owner_only()
    if denied:
        return denied
    return jsonify(counts=aibank.counts(), job=aibank.job(), callsLeft=aibank.calls_left(), aiOn=ai.configured(),
                   subjects=[{"slug": s["slug"], "label": s["label"], "topics": [t["label"] for t in s["topics"] if t["ai"]]} for s in syllabus.SUBJECTS])


@app.post("/api/admin/fill-bank")
def admin_fill_bank():
    denied = owner_only()
    if denied:
        return denied
    data = body()
    try:
        rounds = int(data.get("rounds", 2))
    except (TypeError, ValueError):
        rounds = 2
    started, message = aibank.fill(str(data.get("subject") or "").lower(), rounds)
    return jsonify(ok=started, message=message, job=aibank.job()), (200 if started else 409)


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
    return jsonify(keys=keys.create(count, data.get("note"), "pro" if data.get("kind") == "pro" else "lifetime"))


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
    for table, column, days in (("battles", "created_at", 2), ("weekly_leaderboard", "week_start", 60)):
        try:
            cutoff = utcnow() - timedelta(days=days)
            supa.delete(table, [(column, "lt." + (cutoff.date().isoformat() if column == "week_start" else iso(cutoff)))])
        except supa.SupabaseError as error:
            app.logger.error("[cron] clean-up of %s failed: %s", table, error)
    # TOKLAK Pro: the guarantee check, "Pro ends soon" reminders and (on Sundays) the parent reports. Each step is independent.
    pro_done = {}
    for name, step in (("guarantees", pro.evaluate_due), ("reminders", pro.send_reminders), ("parentReports", pro.send_parent_reports)):
        try:
            pro_done[name] = step()
        except Exception as error:
            app.logger.error("[cron] pro step %s failed: %s", name, error)
    try:
        supa.delete("national_papers", [("week", "lt." + (utcnow() - timedelta(days=70)).date().isoformat())])
    except supa.SupabaseError as error:
        app.logger.error("[cron] clean-up of national_papers failed: %s", error)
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
    return jsonify(ok=True, warnings=len(warnings), emailed=emailed, pro=pro_done)


# ---------------------------------------------------------------------------
# 7. API: upgrade features
#    offline packs, AI tutor, weakness drills, theory grader, 1v1 battles, weekly leaderboard
# ---------------------------------------------------------------------------
LETTERS = ("A", "B", "C", "D")


def need_student(activated=False):
    """Returns (account, None) or (None, error response). activated=True also demands a paid/activated account."""
    a = auth.get_auth()
    if not a:
        return None, api_error(401, "Please sign in.", "auth")
    if activated and not a["isActivated"]:
        return None, api_error(402, "This feature comes with activation (" + PRICE_LINE + ").", "activation_required")
    return a, None


def clean_options(raw):
    """Options as {"A": "...", ...} whether the browser sent an object or a list."""
    out = {}
    if isinstance(raw, dict):
        for letter in LETTERS:
            out[letter] = str(raw.get(letter) or raw.get(letter.lower()) or "")[:600]
    elif isinstance(raw, list):
        for i, item in enumerate(raw[:4]):
            out[LETTERS[i]] = str(item)[:600]
    return out


# ---- Module B: offline subject packs ----
@app.get("/api/offline-pack/<subject>")
def offline_pack(subject):
    a, denied = need_student(activated=True)
    if denied:
        return denied
    subject = subject.lower()
    if subject not in quota.SUBJECT_SLUGS:
        return api_error(404, "Unknown subject")
    if not allow("pack:" + a["id"], 12, 600):
        return api_error(429, "Too many downloads. Please wait a few minutes.")
    try:
        data = packs.get_bundle(subject)
    except Exception as error:
        app.logger.error("[pack] could not build the %s pack: %s", subject, error)
        return api_error(502, "Could not prepare the pack. Please try again.")
    track("api_requests")
    track("offline_pack_downloads")
    track("bytes_out", len(data))
    return Response(data, mimetype="application/json", headers={
        "Content-Encoding": "gzip", "Content-Length": str(len(data)), "Cache-Control": "private, no-store", "Vary": "Accept-Encoding"})


# ---- Module C: AI step-by-step tutor ----
@app.post("/api/ai-explain")
def ai_explain():
    a, denied = need_student(activated=True)
    if denied:
        return denied
    data = body()
    question = str(data.get("question") or "").strip()[:2500]
    options = clean_options(data.get("options"))
    correct = str(data.get("correct_option") or "").strip().upper()[:1]
    student = str(data.get("student_option") or "").strip().upper()[:1]
    mode = data.get("mode") if data.get("mode") in ai.MODES else "standard"
    if len(question) < 3 or correct not in LETTERS:
        return api_error(400, "Send the question and its correct option.")
    track("api_requests")
    key = ai.cache_hash(question, mode)
    cached = ai.cache_get(key)
    if cached:
        return jsonify(explanation=cached, mode=mode, cached=True)
    if not ai.configured():
        return api_error(503, "The AI tutor is not switched on yet.", "ai_unavailable")
    if not allow("ai:" + a["id"], 120 if a["isPro"] else 40, 600):
        return api_error(429, "You are asking very fast. Wait a few minutes and try again.")
    try:
        track("ai_calls")
        text = ai.explain(question, options, correct, student, mode)
    except ai.AIError as error:
        app.logger.error("[ai] explain failed: %s", error)
        return api_error(502, "The AI tutor could not answer right now. Please try again.", "ai_failed")
    ai.cache_put(key, mode, text)
    return jsonify(explanation=text, mode=mode, cached=False)


# ---- Module D: weakness-targeted smart drills ----
@app.get("/api/weak-topics")
def weak_topics():
    a, denied = need_student()
    if denied:
        return denied
    try:
        items = topics.weakest(a["id"], 3)
    except supa.SupabaseError as error:
        app.logger.error("[topics] could not read topic stats: %s", error)
        items = []
    track("api_requests")
    return jsonify(topics=items)


# ---- Module E: WAEC theory and essay grader ----
@app.get("/api/theory-quota")
def theory_quota():
    a, denied = need_student()
    if denied:
        return denied
    return jsonify(theory.quota(a["id"], a["isActivated"], a["isPro"]))


@app.post("/api/grade-theory")
def grade_theory():
    a, denied = need_student()
    if denied:
        return denied
    data = body()
    subject = str(data.get("subject") or "").lower()
    question = str(data.get("question") or "").strip()
    text = str(data.get("answer_text") or "").strip()[:6000]
    try:
        marks = min(max(int(data.get("marks", 10)), 1), 100)
    except (TypeError, ValueError):
        marks = 10
    if subject not in quota.SUBJECT_SLUGS:
        return api_error(400, "Pick a subject.")
    if len(question) < 8 or len(question) > 3000:
        return api_error(400, "Write or generate the theory question first (at least 8 characters).")

    image = None
    raw_image = data.get("image")
    if raw_image:
        match = re.match(r"^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$", str(raw_image))
        if not match:
            return api_error(400, "That photo could not be read. Use a JPG, PNG or WEBP picture.")
        b64 = re.sub(r"\s+", "", match.group(2))
        if len(b64) > 3_200_000:
            return api_error(413, "That photo is too large. Move closer to the page and try again.")
        image = {"mime": match.group(1), "b64": b64}
    elif len(text) < 20:
        return api_error(400, "Write your answer (at least a few sentences) or take a photo of your notebook.")

    used = theory.quota(a["id"], a["isActivated"], a["isPro"])
    if used["left"] <= 0:
        if not a["isActivated"]:
            return api_error(402, "You have used your free theory marking. Activate once to mark 15 answers a day (" + PRICE_LINE + ").", "free_limit")
        if a["isPro"]:
            return api_error(429, "You have marked a lot of answers today. Please continue tomorrow.", "daily_limit")
        return api_error(429, f"You have reached today's limit of 15 marked answers. TOKLAK Pro has no daily limit (₦{PRO_PRICE_NGN:,} a month).", "daily_limit")
    if not allow("theory:" + a["id"], 4, 120):
        return api_error(429, "Please wait a moment before marking another answer.")
    if not ai.configured():
        return api_error(503, "The theory grader is not switched on yet.", "ai_unavailable")
    track("api_requests")
    try:
        track("ai_calls")
        result = ai.grade_theory(topics.SUBJECT_LABELS.get(subject, subject), question, text, image, marks)
    except ai.AIError as error:
        app.logger.error("[ai] theory grading failed: %s", error)
        return api_error(502, "The grader could not mark this right now. Your free trial was not used. Please try again.", "ai_failed")
    try:
        theory.record(a["id"], subject, result["score"], result["max"])
    except supa.SupabaseError as error:
        app.logger.error("[theory] could not record the marking: %s", error)
    result["quota"] = theory.quota(a["id"], a["isActivated"], a["isPro"])
    return jsonify(result)


# ---- Module F: 1v1 speed battles + weekly leaderboard ----
def battle_questions(subject):
    """BATTLE_QUESTIONS different questions for a battle (real ones when ALOC is on, sample ones otherwise)."""
    try:
        spec = syllabus.get(subject)
        if aloc.has_key() and spec and spec["aloc"] and aloc.has_subject(subject):
            found = aloc.fetch_questions("utme", subject, None, None, BATTLE_QUESTIONS)      # 1 ALOC credit
        else:                                                                                  # AI-practice-only subject, or local preview
            found, _source = paper.build("utme", subject, None, None, BATTLE_QUESTIONS + 6)   # a few spare: passage questions are skipped
    except Exception as error:
        app.logger.error("[paper] battle questions failed: %s", error)
        found = []
    unique, seen = [], set()
    for q in found:
        if q.get("passage") or q["question"] in seen or not all(q["options"].get(letter) for letter in LETTERS):
            continue                                          # (a question about a reading passage cannot be answered without the passage)
        seen.add(q["question"])
        unique.append({k: q[k] for k in ("id", "question", "options", "answer", "topic") if k in q})
    return unique[:BATTLE_QUESTIONS]


def battle_name(a, data):
    return leaderboard.display_name(data.get("name"), a["email"])


@app.post("/api/battle/create")
def battle_create():
    a, denied = need_student(activated=True)
    if denied:
        return denied
    data = body()
    subject = quota.clean_subject(data.get("subject"))
    if not allow("battle:" + a["id"], 10, 600):
        return api_error(429, "You are making battles very fast. Wait a few minutes.")
    questions = battle_questions(subject)
    if len(questions) < 3:
        return api_error(502, "Could not load questions for this subject. Try another subject.")
    try:
        code = battles.create(a["id"], battle_name(a, data), subject, questions)
    except battles.BattleError as error:
        return api_error(error.status, error.message, error.code)
    track("api_requests")
    track("battles_created")
    return jsonify(roomCode=code, subject=subject, joinUrl=f"{app_url()}/battle?room={code}")


@app.post("/api/battle/join")
def battle_join():
    a, denied = need_student()
    if denied:
        return denied
    data = body()
    code = battles.clean_code(data.get("room_code"))
    if not code:
        return api_error(400, "Enter the 6-character room code.")
    if not allow("battlejoin:" + a["id"], 20, 600):
        return api_error(429, "Too many tries. Please wait a few minutes.")
    try:
        row = battles.join(a["id"], battle_name(a, data), code)
        state = battles.view(row, a["id"], include_questions=True)
    except battles.BattleError as error:
        return api_error(error.status, error.message, error.code)
    track("api_requests")
    return jsonify(state)


@app.get("/api/battle/status/<room_code>")
def battle_status(room_code):
    a, denied = need_student()
    if denied:
        return denied
    try:
        state = battles.status(a["id"], room_code, include_questions=request.args.get("q") == "1")
    except battles.BattleError as error:
        return api_error(error.status, error.message, error.code)
    track("api_requests")
    return jsonify(state)


@app.post("/api/battle/submit")
def battle_submit():
    a, denied = need_student()
    if denied:
        return denied
    data = body()
    raw = data.get("answers") if isinstance(data.get("answers"), dict) else {}
    answers = {str(k)[:60]: str(v).upper()[:1] for k, v in list(raw.items())[:30]}
    try:
        result = battles.submit(a["id"], data.get("room_code"), answers)
    except battles.BattleError as error:
        return api_error(error.status, error.message, error.code)
    track("api_requests")
    return jsonify(result)


@app.get("/api/leaderboard")
def weekly_leaderboard():
    a, denied = need_student()
    if denied:
        return denied
    try:
        board = leaderboard.top(a["id"], 10)
    except supa.SupabaseError as error:
        app.logger.error("[leaderboard] could not read the board: %s", error)
        board = {"weekStart": None, "weekEnd": None, "top": []}
    track("api_requests")
    return jsonify(board)



# ---------------------------------------------------------------------------
# 8. API: TOKLAK Pro (score target, predictor, plan, guarantee, parent report, Saturday National Mock)
# ---------------------------------------------------------------------------
def need_pro():
    """Returns (account, None) or (None, error). Pro is an extra on top of the lifetime activation."""
    a = auth.get_auth()
    if not a:
        return None, api_error(401, "Please sign in.", "auth")
    if not a["isPro"]:
        return None, api_error(402, f"This is a TOKLAK Pro feature (₦{PRO_PRICE_NGN:,} for {PRO_DAYS} days).", "pro_required")
    return a, None


@app.get("/api/pro/overview")
def pro_overview():
    a = auth.get_auth()
    if not a:
        return api_error(401, "Please sign in.", "auth")
    track("api_requests")
    info = {"isPro": a["isPro"], "isActivated": a["isActivated"], "proUntil": a["proUntil"], "proPrice": PRO_PRICE_NGN, "proDays": PRO_DAYS,
            "national": {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in national.window().items()}}
    if not a["isPro"]:
        return jsonify(info)
    try:
        info.update(target.overview(a["id"], a["proUntil"]))
    except supa.SupabaseError as error:
        app.logger.error("[pro] overview failed: %s", error)
        return api_error(500, "Could not load your Pro page. Try again.")
    return jsonify(info)


@app.get("/api/pro/courses")
def pro_courses():
    a, denied = need_pro()
    if denied:
        return denied
    return jsonify(courses=[{k: r.get(k) for k in ("id", "university", "course", "cutoff", "note")} for r in target.course_list()])


@app.post("/api/pro/target")
def pro_save_target():
    a, denied = need_pro()
    if denied:
        return denied
    clean, problem = target.clean_target(body())
    if problem:
        return api_error(400, problem)
    target.save_target(a["id"], clean)
    track("api_requests")
    return jsonify(ok=True, target=clean)


@app.post("/api/pro/parent")
def pro_save_parent():
    a, denied = need_pro()
    if denied:
        return denied
    email = str(body().get("email") or "").strip().lower()
    if email and (len(email) > 254 or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", email)):
        return api_error(400, "Enter a valid email address for your parent or guardian.")
    if email and email == a["email"]:
        return api_error(400, "Enter your parent's or guardian's email, not your own.")
    if not allow("parent:" + a["id"], 6, 3600):
        return api_error(429, "Please wait a while before changing this again.")
    target.save_parent_email(a["id"], email or None)
    return jsonify(ok=True, parentEmail=email or None)


@app.get("/api/national")
def national_status():
    a, denied = need_student()
    if denied:
        return denied
    try:
        data = national.board(a["id"])
    except supa.SupabaseError as error:
        app.logger.error("[national] board failed: %s", error)
        return api_error(500, "Could not load the National Mock ranking.")
    data["isPro"] = a["isPro"]
    track("api_requests")
    return jsonify(data)


@app.post("/api/national/start")
def national_start():
    a, denied = need_pro()
    if denied:
        return denied
    if not allow("national:" + a["id"], 20, 600):
        return api_error(429, "Too many tries. Please wait a few minutes.")
    data = body()
    try:
        started = national.start(a, data.get("subjects"), data.get("name"))
    except national.NationalError as error:
        return api_error(error.status, error.message, error.code)
    except Exception as error:
        app.logger.error("[national] start failed: %s", error)
        return api_error(503, "Could not start the National Mock right now. Please try again in a minute.")
    track("api_requests")
    track("national_starts")
    return jsonify(started)


@app.post("/api/national/submit")
def national_submit():
    a, denied = need_student()                               # Pro may have ended during the exam: still accept the paper
    if denied:
        return denied
    raw = body().get("answers")
    answers = {str(k)[:80]: str(v).upper()[:1] for k, v in list((raw if isinstance(raw, dict) else {}).items())[:400]}
    try:
        result = national.submit(a, answers)
    except national.NationalError as error:
        return api_error(error.status, error.message, error.code)
    track("api_requests")
    return jsonify(result)


@app.get("/api/admin/pro")
def admin_pro():
    denied = owner_only()
    if denied:
        return denied
    try:
        return jsonify(numbers=pro.owner_numbers(), courses=target.course_list(),
                       winners=[national.winners_for_owner(0), national.winners_for_owner(1)])
    except supa.SupabaseError as error:
        app.logger.error("[admin] pro page failed: %s", error)
        return api_error(500, "Could not load. Did you run the new part of supabase/schema.sql?")


@app.post("/api/admin/courses")
def admin_add_course():
    denied = owner_only()
    if denied:
        return denied
    data = body()
    clip = lambda v, n: " ".join(str(v or "").split())[:n]
    university, course = clip(data.get("university"), 80), clip(data.get("course"), 80)
    try:
        cutoff = int(data.get("cutoff"))
    except (TypeError, ValueError):
        cutoff = 0
    if len(university) < 2 or len(course) < 2 or not 100 <= cutoff <= 400:
        return api_error(400, "Enter the university, the course and a cut-off mark between 100 and 400.")
    target.add_course(university, course, cutoff, clip(data.get("note"), 120))
    return jsonify(ok=True, courses=target.course_list())


@app.delete("/api/admin/courses/<int:course_id>")
def admin_delete_course(course_id):
    denied = owner_only()
    if denied:
        return denied
    target.delete_course(course_id)
    return jsonify(ok=True, courses=target.course_list())

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=env("FLASK_DEBUG") == "1")
