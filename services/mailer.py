"""
Sending emails through Resend (https://resend.com) and the text of every email the app sends.
"""
import html
import requests

from .config import PRICE_LINE, PRICE_NGN, PRO_DAYS, PRO_PRICE_NGN, FREE_QUESTIONS_PER_SUBJECT, app_url, env, is_dev
from .usage import track


def _api_base():
    return env("RESEND_API_BASE", "https://api.resend.com").rstrip("/")


def send_email(to, subject, body_html):
    """Send one email. Returns True if it was sent. (On your own computer it is printed instead.)"""
    key = env("RESEND_API_KEY")
    if not key:
        if not is_dev():
            print("[email] RESEND_API_KEY is not set")
            return False
        print(f"[email:dev] to={to} | {subject}")
        return True
    sender = env("RESEND_FROM", "TOKLAK CBT <onboarding@resend.dev>")
    try:
        response = requests.post(_api_base() + "/emails", timeout=15,
                                 headers={"Authorization": "Bearer " + key},
                                 json={"from": sender, "to": [to], "subject": subject, "html": body_html})
    except requests.RequestException as error:
        print("[email] failed:", error)
        return False
    if response.status_code >= 400:
        print("[email] Resend error:", response.status_code, response.text[:200])
        return False
    track("emails_sent")
    return True


# ----------------------------- email layout -----------------------------
esc = html.escape


def _shell(title, body):
    return f"""<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:480px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<div style="background:#0b1026;background:linear-gradient(135deg,#0b1026,#1e1b4b 55%,#4c1d95);padding:18px 24px;color:#fff;font-weight:800;font-size:18px;letter-spacing:1px">TOKLAK <span style="color:#22d3ee">CBT</span></div>
<div style="padding:24px"><h1 style="font-size:20px;margin:0 0 12px">{esc(title)}</h1>{body}</div></div>
<p style="font-size:12px;color:#64748b;text-align:center;margin-top:16px">JAMB and WAEC practice that keeps working when the network drops.</p></div></body></html>"""


def _p(text):
    return f'<p style="font-size:15px;line-height:1.6;margin:0 0 12px">{text}</p>'


def _button(href, label):
    return (f'<p style="margin:20px 0"><a href="{esc(href)}" style="background:#059669;color:#fff;text-decoration:none;'
            f'padding:12px 22px;border-radius:12px;font-weight:700;display:inline-block">{esc(label)}</a></p>')


# ----------------------------- the emails -----------------------------
def login_code_email(code):
    body = (_p("Enter this code in the app to sign in:")
            + f'<p style="font-size:34px;letter-spacing:8px;font-weight:800;margin:8px 0 16px;color:#059669">{esc(code)}</p>'
            + _p("It expires in 1 hour. If you didn't ask for it, you can ignore this email."))
    return {"subject": f"{code} is your TOKLAK CBT sign-in code", "html": _shell("Your sign-in code", body)}


def welcome_email():
    body = (_p("You can start practising right away: timed JAMB UTME and WAEC questions, with an on-device calculator and keyboard shortcuts.")
            + _p(f"Your free demo includes <b>{FREE_QUESTIONS_PER_SUBJECT} questions in every subject</b>. "
                 f"When you are ready for everything, activate once: <b>{esc(PRICE_LINE)}</b>.")
            + _button(app_url(), "Open the app"))
    return {"subject": "Welcome to TOKLAK CBT", "html": _shell("Welcome aboard", body)}


def activated_email(amount_ngn=None, reference=None, method="paystack"):
    if method == "paystack" and amount_ngn:
        first = _p(f"We received your payment of <b>₦{int(amount_ngn):,}</b>.")
    else:
        first = _p("Your activation key was accepted.")
    body = (first + _p("Your account is now <b>activated for life</b>: full JAMB mock, unlimited practice, answer explanations. "
                       "No monthly fees, ever.")
            + (_p(f"Reference: <code>{esc(reference)}</code>") if reference else "")
            + _button(app_url(), "Start practising"))
    return {"subject": "You're activated: TOKLAK CBT for life", "html": _shell("Thank you, you're activated", body)}


def admin_alert_email(lines, summary):
    colours = {"upgrade": "#DC2626", "watch": "#F59E0B"}
    boxes = "".join(
        f'<div style="border-left:4px solid {colours.get(l["level"], "#64748b")};padding:8px 12px;margin:10px 0;background:#f8fafc">'
        f'<b>{esc(l["title"])}</b><br><span style="font-size:14px">{esc(l["text"])}</span></div>' for l in lines)
    plural = "s" if len(lines) > 1 else ""
    return {"subject": f"TOKLAK CBT: {len(lines)} usage warning{plural}",
            "html": _shell("Usage warnings", _p(esc(summary)) + boxes + _button(app_url() + "/admin", "Open the cost meter"))}


# ----------------------------- TOKLAK Pro -----------------------------
def pro_started_email(until_text, amount_ngn=None, reference=None):
    first = _p(f"We received your payment of <b>₦{int(amount_ngn):,}</b>.") if amount_ngn else _p("Your Pro key was accepted.")
    body = (first + _p(f"<b>TOKLAK Pro is on until {esc(until_text)}.</b> Set your score target, follow your daily plan, "
                       "and take the Saturday National Mock.")
            + _p("Our promise: do at least 3 full JAMB mocks every week for 4 weeks. If your predicted score does not go up, "
                 "your next month of Pro is free.")
            + (_p(f"Reference: <code>{esc(reference)}</code>") if reference else "")
            + _button(app_url() + "/pro", "Open TOKLAK Pro"))
    return {"subject": "TOKLAK Pro is on", "html": _shell("Welcome to TOKLAK Pro", body)}


def pro_reminder_email(until_text):
    body = (_p(f"Your TOKLAK Pro ends on <b>{esc(until_text)}</b>. Renew to keep your score target, daily plan, "
               "parent report and the Saturday National Mock.")
            + _p(f"₦{PRO_PRICE_NGN:,} for {PRO_DAYS} days. Your lifetime activation is not affected.")
            + _button(app_url() + "/billing#pro", "Renew Pro"))
    return {"subject": "Your TOKLAK Pro ends soon", "html": _shell("Pro ends soon", body)}


def guarantee_email(start_score, end_score, until_text):
    body = (_p("You did the work: at least 3 full JAMB mocks every week for 4 weeks. Thank you for practising hard.")
            + _p(f"Your predicted score went from <b>{start_score}</b> to <b>{end_score}</b>, so as promised, "
                 f"<b>your next month of Pro is free</b>. Pro now runs until {esc(until_text)}.")
            + _button(app_url() + "/pro", "Keep going"))
    return {"subject": "Your next month of TOKLAK Pro is free", "html": _shell("A free month, as promised", body)}


def parent_report_email(student, week_text, lines, predicted, target, weak, stop_url):
    rows = "".join(f'<tr><td style="padding:6px 0;color:#475569">{esc(k)}</td><td style="padding:6px 0;text-align:right;font-weight:700">{esc(v)}</td></tr>'
                   for k, v in lines)
    goal = ""
    if predicted is not None:
        goal = _p(f"Predicted JAMB score: <b>{predicted}/400</b>" + (f" (target {target}/400)" if target else "") + ".")
    elif target:
        goal = _p(f"Target JAMB score: <b>{target}/400</b>. The prediction appears after a few full mocks.")
    weak_html = _p("Topics to work on: " + esc(", ".join(weak)) + ".") if weak else ""
    body = (_p(f"Here is {esc(student)}'s practice for the week {esc(week_text)}.")
            + f'<table style="width:100%;font-size:15px;border-collapse:collapse;margin:0 0 12px">{rows}</table>'
            + goal + weak_html
            + _p('<span style="color:#64748b;font-size:13px">You get this email because your child added your address in TOKLAK Pro. '
                 f'<a href="{esc(stop_url)}" style="color:#64748b">Stop these emails</a>.</span>'))
    return {"subject": f"{student}'s weekly TOKLAK CBT report", "html": _shell("Weekly practice report", body)}
