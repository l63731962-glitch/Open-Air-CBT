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
from .config import PAYSTACK_CHANNELS, PRICE_KOBO, app_url, env
from .license import valid_device_id
from .mailer import activated_email, send_email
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


def initialize(email, user_id, device_id):
    """Start a payment. Returns {"url": the Paystack checkout address, "reference": ...}."""
    reference = "oac_" + secrets.token_hex(9)
    body = {
        "email": email,
        "amount": PRICE_KOBO,                   # 500000 kobo = N5,000, charged once
        "currency": "NGN",
        "reference": reference,
        "callback_url": app_url() + "/billing/callback",
        "channels": PAYSTACK_CHANNELS,          # card, bank transfer, USSD
        "metadata": {"user_id": user_id, "device_id": device_id if valid_device_id(device_id) else None,
                     "product": "open-air-cbt-lifetime-activation"},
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
    if data.get("currency") != "NGN" or int(data.get("amount") or 0) < PRICE_KOBO:
        return {"ok": False, "message": "The amount paid does not match the activation price."}

    metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
    email = ((data.get("customer") or {}).get("email") or "").lower()
    user_id = metadata.get("user_id")
    if not user_id and email:
        row = supa.select_one("profiles", "id", [("email", "eq." + email)])
        user_id = row["id"] if row else None
    if not user_id:
        return {"ok": False, "message": f"Could not match this payment to an account. Keep reference {reference} and contact support."}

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
