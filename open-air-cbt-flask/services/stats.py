"""
Collects the numbers shown on the owner dashboard (/admin) from Supabase.
"""
import calendar
from datetime import timedelta

from . import supa
from .config import PRICE_KOBO, demo_mode, iso, utcnow
from .keys import mask_email
from .pricing import paystack_fee_kobo
from .usage import demo_counters, live_stats


def collect():
    """Returns (usage, extra): usage feeds the cost model, extra is for the dashboard tiles."""
    now = utcnow()
    day_of_month = now.day
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    live = live_stats()

    if demo_mode():
        # Sample month so the meters can be previewed on your computer, plus whatever this server counted itself.
        sums, maxes = demo_counters()

        def add(key, base):
            return base + sums.get(key, 0)
        usage = {
            "totalUsers": 340, "liveNow": live["live"], "peakLive": max(maxes.get("peak_live", 0), 38), "mau": 212,
            "activated": 61, "activationsMonth": 22, "revenueKobo": 22 * PRICE_KOBO, "feesKobo": 22 * paystack_fee_kobo(PRICE_KOBO),
            "emailsMonth": add("emails_sent", 640), "emailsPeakDay": 74, "apiRequests": add("api_requests", 61000),
            "apiBytes": add("bytes_out", 2100000000), "pageOpens": add("page_opens", 6800), "dbBytes": 46000000,
            "alocQuestionCalls": add("aloc_question_calls", 900), "alocExplainCalls": add("aloc_explain_calls", 410),
            "dayOfMonth": max(day_of_month, 12), "daysInMonth": days_in_month,
        }
        extra = {"liveNow": live["live"], "inExam": live["inExam"], "peakToday": max(maxes.get("peak_live", 0), live["live"]),
                 "newSignupsMonth": 61, "activationsMonth": 22, "paymentsMonth": 22}
        return usage, extra

    start_iso = iso(month_start)
    rows = supa.select("usage_daily", "day,key,value", [("day", "gte." + start_iso[:10])])
    db_size = supa.rpc("db_size_bytes")
    total_users = supa.count("profiles")
    mau = supa.count("profiles", [("last_seen_at", "gt." + iso(now - timedelta(days=30)))])
    activated = supa.count("profiles", [("is_activated", "eq.true")])
    activations_month = supa.count("activations", [("activated_at", "gte." + start_iso)])
    signups = supa.count("profiles", [("created_at", "gte." + start_iso)])
    payments = supa.select("payments", "amount_kobo,fees_kobo", [("paid_at", "gte." + start_iso)])

    sums, peak_by_day = {}, {}
    today = iso(now)[:10]
    peak_month = peak_today = email_peak_day = 0
    for row in rows:
        value = int(row["value"])
        sums[row["key"]] = sums.get(row["key"], 0) + value
        if row["key"] == "emails_sent":
            email_peak_day = max(email_peak_day, value)
        if row["key"] == "peak_live":
            peak_month = max(peak_month, value)
            if row["day"] == today:
                peak_today = value
    usage = {
        "totalUsers": total_users, "liveNow": live["live"], "peakLive": max(peak_month, live["live"]), "mau": mau,
        "activated": activated, "activationsMonth": activations_month,
        "revenueKobo": sum(p["amount_kobo"] for p in payments),
        "feesKobo": sum(p["fees_kobo"] if p.get("fees_kobo") is not None else paystack_fee_kobo(p["amount_kobo"]) for p in payments),
        "emailsMonth": sums.get("emails_sent", 0), "emailsPeakDay": email_peak_day, "apiRequests": sums.get("api_requests", 0),
        "apiBytes": sums.get("bytes_out", 0), "pageOpens": sums.get("page_opens", 0), "dbBytes": int(db_size or 0),
        "alocQuestionCalls": sums.get("aloc_question_calls", 0), "alocExplainCalls": sums.get("aloc_explain_calls", 0),
        "dayOfMonth": day_of_month, "daysInMonth": days_in_month,
    }
    extra = {"liveNow": live["live"], "inExam": live["inExam"], "peakToday": max(peak_today, live["live"]),
             "newSignupsMonth": signups, "activationsMonth": activations_month, "paymentsMonth": len(payments)}
    return usage, extra


def recent_payments(limit=8):
    """Latest Paystack payments, with the student's email partly hidden."""
    if demo_mode():
        now = utcnow()
        return [
            {"reference": "oac_demo_3f2a", "email": "ada.o***@gmail.com", "amountNgn": 5000, "feeNgn": 175, "paidAt": iso(now - timedelta(hours=1))},
            {"reference": "oac_demo_91bc", "email": "tunde.a***@yahoo.com", "amountNgn": 5000, "feeNgn": 175, "paidAt": iso(now - timedelta(hours=5))},
        ]
    rows = supa.select("payments", "reference,amount_kobo,fees_kobo,paid_at,profiles(email)", order="paid_at.desc", limit=limit)
    out = []
    for r in rows:
        fee = r["fees_kobo"] if r.get("fees_kobo") is not None else paystack_fee_kobo(r["amount_kobo"])
        out.append({"reference": r["reference"], "email": mask_email((r.get("profiles") or {}).get("email")),
                    "amountNgn": r["amount_kobo"] / 100, "feeNgn": fee / 100, "paidAt": r["paid_at"]})
    return out
