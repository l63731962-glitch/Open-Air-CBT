"""
Paystack: ONE one-time payment of N5,000 that activates the student's account for life.

There is no subscription, no plan code and no renewal. The steps are:
  1. initialize()  asks Paystack for a checkout page for exactly 500000 kobo (= N5,000), in naira,
                   with Card, Bank Transfer and USSD switched on. We send the student there.
  2. The student pays. Paystack sends them back to /billing/callback AND (a little later) calls our
     webhook /api/paystack/webhook with a "charge.success" event.
  3. activate() asks Paystack "did this reference really succeed?" (GET /transaction/verify/<reference>)
     and, if yes, permanently turns on is_activated for that student. It is safe to run many times
     for the same reference: the database only activates once.
"""
import hashlib
import hmac
import secrets
from urllib.parse import quote

import requests

from . import supa
from .config import PAYSTACK_CHANNELS, PRICE_KOBO, PRO_DAYS, PRO_PRICE_KOBO, app_url, env, format_date
from .license import valid_device_id
from .mailer import activated_email, pro_started_email, send_email

PRODUCTS = {"lifetime": "open-air-cbt-lifetime-activation", "pro": "toklak-pro-30-days"}
from .usage import track


def configured():
    return bool(env("PAYSTACK_SECRET_KEY"))


def _call(method, path, body=None):
    """Talk to the Paystack API. Returns the "data" part of the answer."""
    base = env("PAYSTACK_API_BASE", "https://api.paystack.co").rstrip("/")
    response = requests.request(method, base + path, json=body, timeout=15,
                                headers={"Authorization": "Bearer " + env("PAYSTACK_SECRET_KEY")})
    try:
        answer = response.json()
    except ValueError:
        answer = {}
    if response.status_code >= 400 or not answer.get("status"):
        raise RuntimeError(answer.get("message") or f"Paystack {response.status_code}")
    return answer.get("data") or {}


def initialize(email, user_id, device_id, purpose="lifetime"):
    """Start a payment. purpose "lifetime" (N5,000 once) or "pro" (N2,000 for 30 days of TOKLAK Pro).
    Returns {"url": the Paystack checkout address, "reference": ...}."""
    pro = purpose == "pro"
    reference = ("oap_" if pro else "oac_") + secrets.token_hex(9)
    body = {
        "email": email,
        "amount": PRO_PRICE_KOBO if pro else PRICE_KOBO,   # 500000 kobo = N5,000 once; or 200000 kobo = N2,000 for Pro
        "currency": "NGN",
        "reference": reference,
        "callback_url": app_url() + "/billing/callback",
        "channels": PAYSTACK_CHANNELS,          # card, bank transfer, USSD
        "metadata": {"user_id": user_id, "device_id": device_id if valid_device_id(device_id) else None,
                     "product": PRODUCTS["pro" if pro else "lifetime"]},
    }
    data = _call("POST", "/transaction/initialize", body)
    return {"url": data["authorization_url"], "reference": reference}


def valid_signature(raw_body, signature):
    """Paystack signs every webhook with HMAC-SHA512 of the raw body using your secret key."""
    if not signature:
        return False
    expected = hmac.new(env("PAYSTACK_SECRET_KEY").encode(), raw_body, hashlib.sha512).hexdigest()
    return hmac.compare_digest(expected, signature)


def activate(reference):
    """
    Verify a payment with Paystack and, if it succeeded, activate the student for life.
    Returns a dict: {"ok": True/False, "pending": bool, "already": bool, "message": text}
    """
    data = _call("GET", "/transaction/verify/" + quote(reference, safe=""))
    status = data.get("status")
    if status != "success":
        pending = status in ("pending", "ongoing", "processing", "queued")
        message = "The payment was not completed." if status == "abandoned" else f"Payment status: {status}."
        return {"ok": False, "pending": pending, "message": message}
    metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
    is_pro = metadata.get("product") == PRODUCTS["pro"] or str(data.get("reference") or reference).startswith("oap_")
    needed = PRO_PRICE_KOBO if is_pro else PRICE_KOBO
    if data.get("currency") != "NGN" or int(data.get("amount") or 0) < needed:
        return {"ok": False, "message": "The amount paid does not match the price."}

    email = ((data.get("customer") or {}).get("email") or "").lower()
    user_id = metadata.get("user_id")
    if not user_id and email:
        row = supa.select_one("profiles", "id", [("email", "eq." + email)])
        user_id = row["id"] if row else None
    if not user_id:
        return {"ok": False, "message": f"Could not match this payment to an account. Keep reference {reference} and contact support."}

    if is_pro:
        return _apply_pro(data, reference, user_id, email)

    is_new = supa.rpc("apply_payment", {
        "p_user": user_id, "p_ref": data.get("reference") or reference, "p_amount": int(data["amount"]),
        "p_fees": int(data["fees"]) if data.get("fees") is not None else None,
        "p_raw": {"channel": data.get("channel"), "paid_at": data.get("paid_at"), "email": email},
        "p_device": metadata.get("device_id"),
    })
    if is_new:
        track("payments_ok")
        if not email:
            row = supa.select_one("profiles", "email", [("id", "eq." + user_id)])
            email = row["email"] if row else ""
        if email:
            mail = activated_email(int(data["amount"]) / 100, data.get("reference") or reference)
            send_email(email, mail["subject"], mail["html"])
        return {"ok": True}
    return {"ok": True, "already": True}


def _apply_pro(data, reference, user_id, email):
    """A verified TOKLAK Pro payment: add 30 days of Pro (the database makes sure it is only counted once)."""
    is_new = supa.rpc("apply_pro_payment", {
        "p_user": user_id, "p_ref": data.get("reference") or reference, "p_amount": int(data["amount"]),
        "p_fees": int(data["fees"]) if data.get("fees") is not None else None,
        "p_raw": {"channel": data.get("channel"), "paid_at": data.get("paid_at"), "email": email}, "p_days": PRO_DAYS,
    })
    if not is_new:
        return {"ok": True, "already": True, "pro": True}
    track("pro_payments_ok")
    row = supa.select_one("profiles", "email,pro_until", [("id", "eq." + user_id)]) or {}
    email = email or row.get("email") or ""
    if email:
        mail = pro_started_email(format_date(row["pro_until"], long_month=True) if row.get("pro_until") else "", int(data["amount"]) / 100,
                                 data.get("reference") or reference)
        send_email(email, mail["subject"], mail["html"])
    return {"ok": True, "pro": True}
