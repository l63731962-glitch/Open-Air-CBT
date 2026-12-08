"""
TOKLAK Pro: ₦2,000 for 30 days, on top of the ₦5,000 lifetime activation.

  * Paying:   Paystack (paystack.py, product "toklak-pro") or a Pro key (keys.py, PRO-XXXX-XXXX-XXXX).
              Both call a database function that adds 30 days to profiles.pro_until and records a row in pro_periods.
  * Promise:  "Improve or next month is free". When a paid Pro month ends, evaluate_due() (run by the daily job) checks:
              did the student do at least 3 full JAMB mocks in EACH of the 4 weeks, and did their predicted score
              NOT go up? Then a free month is added (once per paid month) and the student is emailed.
  * Emails:   a reminder 3 days before Pro ends, and the weekly parent report on Sundays.
Settings (price, days, the 3-mocks rule) are in services/config.py.
"""
import hashlib
import hmac
from datetime import timedelta

from . import supa, target as targets, topics
from .config import (GUARANTEE_MOCKS_PER_WEEK, GUARANTEE_WEEKS, PRO_DAYS, WAT, app_url, demo_mode, format_date, iso, parse_iso,
                     utcnow)
from .license import secret_key
from .mailer import guarantee_email, parent_report_email, pro_reminder_email, send_email

_demo_pro = {}                  # local preview only: user_id -> pro_until (datetime)


def active(pro_until):
    """True while pro_until is in the future."""
    if not pro_until:
        return False
    try:
        when = pro_until if hasattr(pro_until, "tzinfo") else parse_iso(pro_until)
    except (TypeError, ValueError):
        return False
    return when > utcnow()


def demo_until(user_id):
    return _demo_pro.get(user_id)


def demo_give(user_id, days=PRO_DAYS):
    """Local preview only: switch Pro on for a demo student."""
    start = max(utcnow(), _demo_pro.get(user_id) or utcnow())
    _demo_pro[user_id] = start + timedelta(days=days)


def until_text(pro_until):
    return format_date(pro_until, long_month=True) if pro_until else ""


# ---------------------------------------------------------------------------
# The guarantee
# ---------------------------------------------------------------------------
def _weeks(start):
    return [(start + timedelta(days=7 * i), start + timedelta(days=7 * (i + 1))) for i in range(GUARANTEE_WEEKS)]


def guarantee_progress(user_id, results):
    """For the Pro page: the current paid month and the mocks done in each of its weeks."""
    if demo_mode():
        return None
    rows = supa.select("pro_periods", "id,starts_at,ends_at,source,granted",
                       [("user_id", "eq." + user_id), ("source", "neq.guarantee"), ("starts_at", "lte." + iso(utcnow()))],
                       order="starts_at.desc", limit=1)
    if not rows:
        return None
    period = rows[0]
    start, end = parse_iso(period["starts_at"]), parse_iso(period["ends_at"])
    now = utcnow()
    weeks = []
    for i, (a, b) in enumerate(_weeks(start)):
        weeks.append({"week": i + 1, "mocks": targets.mocks_between(results, a, b), "needed": GUARANTEE_MOCKS_PER_WEEK,
                      "current": a <= now < b, "past": b <= now})
    return {"startsAt": period["starts_at"], "endsAt": period["ends_at"], "weeks": weeks, "granted": bool(period.get("granted")),
            "onTrack": all(w["mocks"] >= w["needed"] for w in weeks if w["past"])}


def evaluate_due(limit=200):
    """Daily job: check every paid Pro month that has ended and has not been checked yet. Returns how many free months were given."""
    if demo_mode():
        return 0
    now = utcnow()
    due = supa.select("pro_periods", "id,user_id,starts_at,ends_at,source",
                      [("evaluated_at", "is.null"), ("ends_at", "lt." + iso(now)), ("source", "neq.guarantee")], order="ends_at.asc", limit=limit)
    granted = 0
    for period in due:
        user_id = period["user_id"]
        start, end = parse_iso(period["starts_at"]), parse_iso(period["ends_at"])
        results = targets.results_for(user_id, days=max(120, (now - start).days + 90))
        extras = targets.profile_extras(user_id)
        four = targets.four_subjects(extras.get("target") if isinstance(extras.get("target"), dict) else None, results)
        mocks_ok = all(targets.mocks_between(results, a, b) >= GUARANTEE_MOCKS_PER_WEEK for a, b in _weeks(start))
        start_score = end_score = None
        if four:
            start_score, _, _ = targets.predict(results, four, as_of=start)
            if start_score is None:                              # no full picture before the month: use the end of its first week
                start_score, _, _ = targets.predict(results, four, as_of=start + timedelta(days=7))
            end_score, _, _ = targets.predict(results, four, as_of=end)
        supa.update("pro_periods", [("id", f"eq.{period['id']}")],
                    {"evaluated_at": iso(now), "start_score": start_score, "end_score": end_score, "mocks_ok": mocks_ok})
        if mocks_ok and start_score is not None and end_score is not None and end_score <= start_score:
            if supa.rpc("grant_guarantee", {"p_period": period["id"], "p_days": PRO_DAYS}):
                granted += 1
                row = supa.select_one("profiles", "email,pro_until", [("id", "eq." + user_id)]) or {}
                if row.get("email"):
                    mail = guarantee_email(start_score, end_score, until_text(row.get("pro_until")))
                    send_email(row["email"], mail["subject"], mail["html"])
    return granted


# ---------------------------------------------------------------------------
# Reminders and the parent report (both run from the daily job)
# ---------------------------------------------------------------------------
def send_reminders(limit=300):
    """Email students whose Pro ends within 3 days (once per Pro month)."""
    if demo_mode():
        return 0
    now = utcnow()
    rows = supa.select("profiles", "id,email,pro_until",
                       [("pro_until", "gt." + iso(now)), ("pro_until", "lt." + iso(now + timedelta(days=3))), ("pro_reminded_at", "is.null")],
                       limit=limit)
    sent = 0
    for row in rows:
        mail = pro_reminder_email(until_text(row["pro_until"]))
        if send_email(row["email"], mail["subject"], mail["html"]):
            sent += 1
        supa.update("profiles", [("id", "eq." + row["id"])], {"pro_reminded_at": iso(now)})
    return sent


def stop_token(user_id):
    return hmac.new(secret_key().encode(), f"parent-stop:{user_id}".encode(), hashlib.sha256).hexdigest()[:32]


def stop_parent_reports(user_id, token):
    """The "Stop these emails" link in a parent report. Returns True when the address was removed."""
    if not hmac.compare_digest(stop_token(user_id), str(token or "")):
        return False
    if not demo_mode():
        supa.update("profiles", [("id", "eq." + user_id)], {"parent_email": None})
    return True


def _student_name(email):
    local = str(email or "Your child").split("@")[0]
    letters = "".join(ch if ch.isalpha() else " " for ch in local).split()
    return letters[0].capitalize() if letters else "Your child"


def send_parent_reports(force=False, limit=300):
    """Sundays (Nigerian time): one email per Pro student who added a parent's address. Returns how many were sent."""
    if demo_mode():
        return 0
    now = utcnow()
    if not force and now.astimezone(WAT).weekday() != 6:
        return 0
    rows = supa.select("profiles", "id,email,parent_email,parent_report_at,target",
                       [("pro_until", "gt." + iso(now)), ("parent_email", "not.is.null")], limit=limit)
    sent = 0
    week_ago = now - timedelta(days=7)
    for row in rows:
        last = row.get("parent_report_at")
        if last and parse_iso(last) > now - timedelta(days=6):
            continue
        results = targets.results_for(row["id"])
        week = [r for r in results if r["finishedAt"] >= week_ago]
        minutes = round(sum(r["durationUsed"] for r in week) / 60)
        mocks = [r for r in week if r["mode"] in ("jamb", "national") and r["max"] == 400]
        avg = round(sum((r["total"] / r["max"] * 100) for r in week if r["max"]) / len(week)) if week else None
        target = row.get("target") if isinstance(row.get("target"), dict) else None
        four = targets.four_subjects(target, results)
        predicted = targets.predict(results, four)[0] if four else None
        try:
            weak = [f"{w['topic']} ({w['label']})" for w in topics.weakest(row["id"], 3)]
        except Exception:
            weak = []
        lines = [("Tests finished", str(len(week))), ("Time practised", f"{minutes // 60} h {minutes % 60} min"),
                 ("Average score", f"{avg}%" if avg is not None else "No tests this week"),
                 ("Best JAMB mock", f"{max(r['total'] for r in mocks)}/400" if mocks else "None this week")]
        week_text = f"{format_date(week_ago, with_year=False)} to {format_date(now)}"
        stop_url = f"{app_url()}/parent/stop?u={row['id']}&t={stop_token(row['id'])}"
        mail = parent_report_email(_student_name(row["email"]), week_text, lines, predicted, target.get("score") if target else None, weak, stop_url)
        if send_email(row["parent_email"], mail["subject"], mail["html"]):
            sent += 1
            supa.update("profiles", [("id", "eq." + row["id"])], {"parent_report_at": iso(now)})
    return sent


# ---------------------------------------------------------------------------
# Owner dashboard numbers
# ---------------------------------------------------------------------------
def owner_numbers():
    if demo_mode():
        return {"activePro": sum(1 for v in _demo_pro.values() if v > utcnow()), "proPaymentsMonth": 0, "proRevenueKobo": 0, "freeMonthsGiven": 0}
    now = utcnow()
    month_start = now.astimezone(WAT).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    active_count = supa.count("profiles", [("pro_until", "gt." + iso(now))])
    payments = supa.select("payments", "amount_kobo", [("purpose", "eq.pro"), ("paid_at", "gte." + iso(month_start))], limit=10000)
    free = supa.count("pro_periods", [("source", "eq.guarantee"), ("created_at", "gte." + iso(month_start))])
    return {"activePro": active_count, "proPaymentsMonth": len(payments), "proRevenueKobo": sum(p["amount_kobo"] for p in payments),
            "freeMonthsGiven": free}
