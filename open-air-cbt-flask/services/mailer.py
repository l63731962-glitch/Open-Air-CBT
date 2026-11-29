"""
Sending emails through Resend (https://resend.com) and the text of every email the app sends.
"""
import html
import requests

from .config import PRICE_LINE, PRICE_NGN, FREE_QUESTIONS_PER_SUBJECT, app_url, env, is_dev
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
    sender = env("RESEND_FROM", "OPEN AIR CBT <onboarding@resend.dev>")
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
<div style="background:linear-gradient(135deg,#059669,#2563EB);padding:18px 24px;color:#fff;font-weight:800;font-size:18px;letter-spacing:.3px">OPEN AIR CBT</div>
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
    return {"subject": f"{code} is your OPEN AIR CBT sign-in code", "html": _shell("Your sign-in code", body)}


def welcome_email():
    body = (_p("You can start practising right away: timed JAMB UTME and WAEC questions, with an on-device calculator and keyboard shortcuts.")
            + _p(f"Your free demo includes <b>{FREE_QUESTIONS_PER_SUBJECT} questions in every subject</b>. "
                 f"When you are ready for everything, activate once: <b>{esc(PRICE_LINE)}</b>.")
            + _button(app_url(), "Open the app"))
    return {"subject": "Welcome to OPEN AIR CBT", "html": _shell("Welcome aboard", body)}


def activated_email(amount_ngn=None, reference=None, method="paystack"):
    if method == "paystack" and amount_ngn:
        first = _p(f"We received your payment of <b>₦{int(amount_ngn):,}</b>.")
    else:
        first = _p("Your activation key was accepted.")
    body = (first + _p("Your account is now <b>activated for life</b>: full JAMB mock, unlimited practice, answer explanations. "
                       "No monthly fees, ever.")
            + (_p(f"Reference: <code>{esc(reference)}</code>") if reference else "")
            + _button(app_url(), "Start practising"))
    return {"subject": "You're activated: OPEN AIR CBT for life", "html": _shell("Thank you, you're activated", body)}


def admin_alert_email(lines, summary):
    colours = {"upgrade": "#DC2626", "watch": "#F59E0B"}
    boxes = "".join(
        f'<div style="border-left:4px solid {colours.get(l["level"], "#64748b")};padding:8px 12px;margin:10px 0;background:#f8fafc">'
        f'<b>{esc(l["title"])}</b><br><span style="font-size:14px">{esc(l["text"])}</span></div>' for l in lines)
    plural = "s" if len(lines) > 1 else ""
    return {"subject": f"OPEN AIR CBT: {len(lines)} usage warning{plural}",
            "html": _shell("Usage warnings", _p(esc(summary)) + boxes + _button(app_url() + "/admin", "Open the cost meter"))}
