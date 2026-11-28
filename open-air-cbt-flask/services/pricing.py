"""
The running-cost model behind the owner dashboard: how close each service (Render, Resend, Supabase)
is to its plan limit, which plan you should be on, what it costs, and the "what if I had more students" simulator.

Provider prices were checked in Nov 2026. If a provider changes its prices, edit the numbers in the tables below.
Money model: students pay ONCE (PRICE_NGN) to activate, so income = the activations you got this month.
"""
import math

from .config import PRICE_KOBO, PRICE_NGN, js_round

PRICING_AS_OF = "Nov 2026"

# "live" = rule-of-thumb number of students online at once that this server size handles comfortably (an estimate).
RENDER_PLANS = {
    "free": {"usd": 0, "label": "Free", "live": 20, "note": "0.1 CPU, 512 MB, sleeps after 15 min idle"},
    "starter": {"usd": 7, "label": "Starter", "live": 100, "note": "0.5 CPU, 512 MB, always on"},
    "standard": {"usd": 25, "label": "Standard", "live": 300, "note": "1 CPU, 2 GB"},
    "pro": {"usd": 85, "label": "Pro", "live": 700, "note": "2 CPU, 4 GB"},
}
WORKSPACES = {"hobby": {"usd": 0, "bandwidthGB": 5}, "pro": {"usd": 25, "bandwidthGB": 100}}
BANDWIDTH_USD_PER_GB = 0.15
RESEND_PLANS = {
    "free": {"usd": 0, "label": "Free", "month": 3000, "day": 100},
    "pro": {"usd": 20, "label": "Pro 50k", "month": 50000, "day": 0},
    "pro100": {"usd": 35, "label": "Pro 100k", "month": 100000, "day": 0},
}
SUPABASE_PLANS = {
    "free": {"usd": 0, "label": "Free", "dbMB": 500, "mau": 50000, "egressGB": 5},
    "pro": {"usd": 25, "label": "Pro", "dbMB": 8192, "mau": 100000, "egressGB": 250},
}

PAGE_WEIGHT_BYTES = 350000          # first load of the app (later loads come from the offline cache)
SB_BYTES_PER_API_REQUEST = 4000     # estimated Supabase data sent out per API request
SEVERITY = {"upgrade": 0, "watch": 1, "info": 2}


def paystack_fee_kobo(kobo):
    """Paystack local fee: 1.5% + N100 (the N100 is waived under N2,500), capped at N2,000."""
    return min(js_round(kobo * 0.015) + (10000 if kobo >= 250000 else 0), 200000)


def _num(x):
    """12.0 -> '12' and 12.5 -> '12.5' (how JavaScript prints numbers)."""
    return str(int(x)) if float(x).is_integer() else str(x)


def _worse(a, b):
    if a == "upgrade" or b == "upgrade":
        return "upgrade"
    if a == "watch" or b == "watch":
        return "watch"
    return "ok"


def evaluate(u, c):
    """u = usage numbers (see stats.collect), c = which plans you are on. Returns the full evaluation."""
    def scale(value):                # project "so far this month" to the end of the month
        return js_round(value / max(u["dayOfMonth"], 5) * u["daysInMonth"])

    rp, ws = RENDER_PLANS[c["renderPlan"]], WORKSPACES[c["workspace"]]
    rs, sp = RESEND_PLANS[c["resendPlan"]], SUPABASE_PLANS[c["supabasePlan"]]
    bw_gb = (u["apiBytes"] + u["pageOpens"] * PAGE_WEIGHT_BYTES) / 1e9
    bw_proj = scale(bw_gb * 1e9) / 1e9
    egr_gb = (u["apiRequests"] * SB_BYTES_PER_API_REQUEST) / 1e9
    egr_proj = scale(egr_gb * 1e9) / 1e9
    db_mb = u["dbBytes"] / 1e6

    def meter(id_, service, label, unit, used, projected, limit, detail):
        pct = used / limit * 100 if limit else 0
        proj_pct = projected / limit * 100 if limit else 0
        status = "upgrade" if proj_pct >= 100 else "watch" if proj_pct >= 70 else "ok"
        return {"id": id_, "service": service, "label": label, "unit": unit, "used": used, "projected": projected,
                "limit": limit, "pct": pct, "projPct": proj_pct, "status": status, "detail": detail}

    meters = [
        meter("render_live", "Render", "Server capacity", "live users", u["peakLive"], u["peakLive"], rp["live"],
              f"Peak live users this month vs what a {rp['label']} server handles comfortably (rule of thumb)."),
        meter("render_bw", "Render", "Bandwidth", "GB", bw_gb, bw_proj, ws["bandwidthGB"],
              "Data sent to students (pages, questions). Extra GB are billed per GB, not blocked."),
        meter("resend_month", "Resend", "Emails this month", "emails", u["emailsMonth"], scale(u["emailsMonth"]), rs["month"],
              "Sign-in codes, welcome and activation emails."),
    ]
    if rs["day"]:
        meters.append(meter("resend_day", "Resend", "Busiest email day", "emails/day", u["emailsPeakDay"], u["emailsPeakDay"], rs["day"],
                            "Free plan stops sending at 100 a day, so sign-in codes would fail."))
    meters += [
        meter("supa_db", "Supabase", "Database size", "MB", db_mb, db_mb, sp["dbMB"], "Grows with results history."),
        meter("supa_mau", "Supabase", "Monthly active students", "users", u["mau"], u["mau"], sp["mau"],
              "Students who used the app in the last 30 days."),
        meter("supa_egress", "Supabase", "Egress (estimate)", "GB", egr_gb, egr_proj, sp["egressGB"],
              "Estimated from API request volume."),
    ]

    # Cheapest plan that keeps use under 80% of the limits (plus: once students have paid, a server that never sleeps).
    order = ["free", "starter", "standard", "pro"]
    r_rec = next((p for p in order if u["peakLive"] <= 0.8 * RENDER_PLANS[p]["live"]), "pro")
    if u["activated"] > 0 and r_rec == "free":
        r_rec = "starter"
    hobby_cost = BANDWIDTH_USD_PER_GB * max(0, bw_proj - 5)
    pro_ws_cost = 25 + BANDWIDTH_USD_PER_GB * max(0, bw_proj - 100)
    ws_rec = "pro" if pro_ws_cost < hobby_cost else "hobby"
    # Bandwidth is billed per extra GB, never blocked: only call it an upgrade when a Pro workspace becomes cheaper.
    bw_meter = next(m for m in meters if m["id"] == "render_bw")
    if c["workspace"] == "hobby":
        bw_meter["status"] = "upgrade" if ws_rec == "pro" else "watch" if bw_meter["projPct"] >= 70 else "ok"
    emails_proj = scale(u["emailsMonth"])
    res_rec = "pro100" if emails_proj > 0.8 * 50000 else "pro" if (emails_proj > 0.8 * 3000 or u["emailsPeakDay"] > 0.8 * 100) else "free"
    sup_rec = "pro" if (db_mb > 0.8 * 500 or u["mau"] > 0.8 * 50000 or egr_proj > 0.8 * 5) else "free"

    def overage(workspace, gb):
        return BANDWIDTH_USD_PER_GB * max(0, gb - WORKSPACES[workspace]["bandwidthGB"])

    bw_over = overage(c["workspace"], bw_proj)
    usd_current = rp["usd"] + ws["usd"] + bw_over + rs["usd"] + sp["usd"]
    usd_rec = (RENDER_PLANS[r_rec]["usd"] + WORKSPACES[ws_rec]["usd"] + overage(ws_rec, bw_proj)
               + RESEND_PLANS[res_rec]["usd"] + SUPABASE_PLANS[sup_rec]["usd"])

    # ---- warnings ----
    alerts = []
    for m in meters:
        if m["status"] == "ok":
            continue
        if m["id"] == "render_bw":
            same = False
        elif m["service"] == "Render":
            same = r_rec == c["renderPlan"]
        elif m["service"] == "Resend":
            same = res_rec == c["resendPlan"]
        else:
            same = sup_rec == c["supabasePlan"]
        if same:
            fix = "Not urgent yet, but plan the upgrade before it reaches 100%."
        elif m["service"] == "Render":
            if m["id"] == "render_bw":
                fix = f"Extra bandwidth costs about ${bw_over:.2f} this month" + ("; a Pro workspace ($25) is now cheaper" if ws_rec == "pro" else "") + "."
            else:
                fix = f"Move to Render {RENDER_PLANS[r_rec]['label']} (${RENDER_PLANS[r_rec]['usd']}/mo)."
        elif m["service"] == "Resend":
            fix = f"Move to Resend {RESEND_PLANS[res_rec]['label']} (${RESEND_PLANS[res_rec]['usd']}/mo)."
        else:
            fix = f"Move to Supabase {SUPABASE_PLANS[sup_rec]['label']} (${SUPABASE_PLANS[sup_rec]['usd']}/mo)."
        what = "free allowance" if m["id"] == "render_bw" else "limit"
        alerts.append({
            "level": "upgrade" if m["status"] == "upgrade" else "watch", "service": m["service"],
            "title": f"{m['label']} at {js_round(m['projPct'])}% of the {m['service']} {what}",
            "text": f"On pace for {_num(js_round(m['projected'] * 10) / 10)} of {m['limit']} {m['unit']}. {fix}"})
    if c["renderPlan"] == "free" and (u["activated"] > 0 or u["peakLive"] >= 5):
        alerts.append({"level": "upgrade" if u["activated"] > 0 else "watch", "service": "Render",
                       "title": "Free Render server sleeps when idle",
                       "text": "After 15 minutes without visitors the first student waits about a minute for the app to wake up. "
                               "Students who paid expect it to be quick: Starter ($7/mo) stays on."})
    if c["supabasePlan"] == "free" and u["activated"] > 0:
        alerts.append({"level": "watch", "service": "Supabase", "title": "Free Supabase projects pause after 1 week of no activity",
                       "text": "Your daily check-up job (cron-job.org) counts as activity and keeps it awake. If it ever stops, "
                               "sign-in and payments stop too. Pro ($25/mo) never pauses."})
    if (c["resendPlan"] == "free" and u["emailsPeakDay"] >= 70
            and not any(a["service"] == "Resend" and a["title"].startswith("Busiest email day") for a in alerts)):
        alerts.append({"level": "upgrade" if u["emailsPeakDay"] >= 100 else "watch", "service": "Resend",
                       "title": "Close to Resend's 100-emails-a-day cap",
                       "text": "Every sign-in sends a code. Past 100 in a day, new logins fail until midnight. Pro ($20/mo) removes the daily cap."})

    # ---- money: one-time payments ----
    fee_each = paystack_fee_kobo(PRICE_KOBO)
    income = u["revenueKobo"] / 100
    fees = u["feesKobo"] / 100
    aloc = (u["alocQuestionCalls"] + u["alocExplainCalls"]) * c["alocNgnPerCall"]
    cost_cur, cost_rec = usd_current * c["usdNgn"], usd_rec * c["usdNgn"]
    net = income - fees - aloc - cost_cur
    per_activation = (PRICE_KOBO - fee_each) / 100
    break_even = math.ceil(cost_rec / per_activation)
    if net < 0:
        alerts.append({"level": "info", "service": "Business", "title": "This month's activations do not cover running costs yet",
                       "text": f"You need about {break_even} new activations a month (₦{PRICE_NGN:,} each, once) to cover the recommended "
                               f"setup (₦{js_round(cost_rec):,}/mo)."})

    alerts.sort(key=lambda a: SEVERITY[a["level"]])
    overall = "upgrade" if any(a["level"] == "upgrade" for a in alerts) else "watch" if any(a["level"] == "watch" for a in alerts) else "ok"
    for m in meters:
        overall = _worse(overall, m["status"])
    return {
        "meters": meters, "alerts": alerts, "overall": overall,
        "current": {"render": c["renderPlan"], "workspace": c["workspace"], "resend": c["resendPlan"], "supabase": c["supabasePlan"]},
        "recommended": {"render": r_rec, "workspace": ws_rec, "resend": res_rec, "supabase": sup_rec},
        "costUsd": {"current": usd_current, "recommended": usd_rec, "bandwidthOverage": bw_over},
        "costNgn": {"current": cost_cur, "recommended": cost_rec},
        "money": {"revenueNgn": income, "feesNgn": fees, "alocNgn": aloc, "netNgn": net, "breakEvenActivations": break_even,
                  "perActivationNgn": per_activation, "activationsMonth": u["activationsMonth"]},
    }


# ---------------------------------------------------------------------------
# What-if: "if I had N students online at peak, what would it cost?"
# ---------------------------------------------------------------------------
SIM_DEFAULTS = {"live": 100, "mauPerLive": 10, "payingPct": 10, "visitsPerMau": 12, "minutesPerVisit": 35}


def simulate(s):
    """s = {"live", "mauPerLive", "payingPct", "visitsPerMau", "minutesPerVisit"}. Returns a made-up month of usage."""
    mau = js_round(s["live"] * s["mauPerLive"])
    activations = js_round(mau * s["payingPct"] / 100)        # students who activate in this month
    visits = mau * s["visitsPerMau"]
    heartbeats = visits * s["minutesPerVisit"] / 0.75        # one every 45 seconds
    emails = mau * 1.4 + activations * 1.3 + mau * 0.1
    return {
        "totalUsers": js_round(mau * 1.6), "liveNow": s["live"], "peakLive": s["live"], "mau": mau,
        "activated": activations, "activationsMonth": activations,
        "revenueKobo": activations * PRICE_KOBO, "feesKobo": activations * paystack_fee_kobo(PRICE_KOBO),
        "emailsMonth": js_round(emails), "emailsPeakDay": js_round(emails / 30 * 3),
        "apiRequests": js_round(heartbeats + visits * 12), "apiBytes": js_round(visits * 70000), "pageOpens": visits,
        "dbBytes": js_round(mau * 6 * 1300 + mau * 600 + 12000000),
        "alocQuestionCalls": js_round(visits * 1.5), "alocExplainCalls": js_round(activations * 8),
        "dayOfMonth": 30, "daysInMonth": 30,
    }
