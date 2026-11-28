"""
The offline licence.

When a student has paid (or used an activation key) the server gives each of their devices a small
signed "licence" text. The app saves it on the device and checks the signature locally, so an activated
student can keep using the app with NO internet connection, forever.

How the signing works (you do not need to understand the maths):
  * The server has a secret signing key (made from SECRET_KEY, so it stays the same after every restart).
  * It signs the text  {"uid": ..., "did": <device id>, "act": true}  and sends it to the device.
  * The device holds the matching PUBLIC key (it is sent to the page in OA_CONFIG.licenseKey).
    A public key can only CHECK signatures, never create them, so nobody can fake a licence.
  * The licence includes the device id, so a licence copied to another phone does not work there.
"""
import base64
import hashlib
import hmac
import json
import re

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from .config import env, demo_mode, supabase_configured, utcnow

# The size of the P-256 curve; private keys must be a number between 1 and this value.
_CURVE_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
_DEVICE_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

_key_cache = {}


def secret_key():
    """The secret used to sign cookies and licences. Set SECRET_KEY on Render (any long random text)."""
    explicit = env("SECRET_KEY")
    if explicit:
        return explicit
    service_key = env("SUPABASE_SERVICE_ROLE_KEY")
    if service_key:
        # No SECRET_KEY set: make one from the Supabase service key (which is already secret).
        return hashlib.sha256(("open-air-cbt-secret:" + service_key).encode()).hexdigest()
    return "dev-only-secret-key-do-not-use-online"


def valid_device_id(device_id):
    """Device ids are random ids made by the app on each device."""
    return bool(device_id) and bool(_DEVICE_ID.match(str(device_id)))


def _b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _private_key():
    if "key" not in _key_cache:
        seed = hmac.new(secret_key().encode(), b"open-air-cbt-licence-key", hashlib.sha256).digest()
        number = int.from_bytes(seed, "big") % (_CURVE_ORDER - 1) + 1
        _key_cache["key"] = ec.derive_private_key(number, ec.SECP256R1())
    return _key_cache["key"]


def public_jwk():
    """The public half of the signing key, in the format the browser understands."""
    numbers = _private_key().public_key().public_numbers()
    return {
        "kty": "EC", "crv": "P-256",
        "x": _b64url(numbers.x.to_bytes(32, "big")),
        "y": _b64url(numbers.y.to_bytes(32, "big")),
    }


def issue(user_id, device_id):
    """Create the signed licence text for one student on one device."""
    if not valid_device_id(device_id):
        return None
    payload = {"v": 1, "uid": str(user_id), "did": device_id, "act": True, "iat": int(utcnow().timestamp())}
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode())
    der_signature = _private_key().sign(body.encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der_signature)
    # Browsers expect the signature as the two numbers r and s, 32 bytes each, glued together.
    signature = _b64url(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return body + "." + signature


def verify(token, user_id, device_id):
    """Check a licence on the server (used in tests). The browser does the same check in common.js."""
    try:
        body, signature = token.split(".")
        raw = base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4))
        r, s = int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")
        from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
        _private_key().public_key().verify(encode_dss_signature(r, s), body.encode(), ec.ECDSA(hashes.SHA256()))
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        return payload.get("act") is True and payload.get("uid") == str(user_id) and payload.get("did") == device_id
    except Exception:
        return False
