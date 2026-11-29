"""
Activation keys: codes you can give (or sell) to students who pay you directly by bank transfer or through an agent.
Each key works once. A student types it on the payment page and their account is activated for life.

You create keys on the owner dashboard (/admin).  Key format:  OAC-7K3M-X9QP-4HWD
"""
import secrets

from . import supa
from .config import demo_mode, iso, utcnow

# No 0/O, 1/I/L, so keys are easy to read out over the phone.
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

_demo_keys = {}          # local preview only: code -> {note, createdAt, usedAt, usedBy}


def make_code():
    groups = ["".join(secrets.choice(ALPHABET) for _ in range(4)) for _ in range(3)]
    return "OAC-" + "-".join(groups)


def clean_code(text):
    """'oac 7k3m x9qp 4hwd' -> 'OAC-7K3M-X9QP-4HWD' (forgiving about spaces, dashes and small letters)."""
    raw = "".join(ch for ch in str(text or "").upper() if ch.isalnum())
    if raw.startswith("OAC"):
        raw = raw[3:]
    if len(raw) != 12:
        return ""
    return "OAC-" + "-".join(raw[i:i + 4] for i in (0, 4, 8))


def create(count, note):
    """Make `count` new keys and save them. Returns the list of codes."""
    codes = [make_code() for _ in range(count)]
    note = (note or "").strip()[:80] or None
    if demo_mode():
        for code in codes:
            _demo_keys[code] = {"note": note, "createdAt": iso(utcnow()), "usedAt": None, "usedBy": None}
    else:
        supa.upsert("activation_keys", [{"code": c, "note": note} for c in codes], "code")
    return codes


def recent(limit=60):
    """Newest keys first, for the owner dashboard. Student emails are partly hidden."""
    if demo_mode():
        rows = sorted(_demo_keys.items(), key=lambda kv: kv[1]["createdAt"], reverse=True)[:limit]
        return [{"code": c, "note": v["note"], "createdAt": v["createdAt"], "usedAt": v["usedAt"], "usedBy": v["usedBy"]} for c, v in rows]
    rows = supa.select("activation_keys", "code,note,created_at,used_at,profiles(email)", order="created_at.desc", limit=limit)
    out = []
    for r in rows:
        email = (r.get("profiles") or {}).get("email")
        out.append({"code": r["code"], "note": r.get("note"), "createdAt": r["created_at"], "usedAt": r.get("used_at"),
                    "usedBy": mask_email(email) if email else None})
    return out


def lookup(codes):
    """For the printable voucher sheet: the UNUSED keys among `codes`, as [{"code", "note"}], in the order given."""
    wanted = []
    for raw in codes:
        code = clean_code(raw)
        if code and code not in wanted:
            wanted.append(code)
    wanted = wanted[:100]
    if not wanted:
        return []
    if demo_mode():
        return [{"code": c, "note": _demo_keys[c]["note"]} for c in wanted if c in _demo_keys and not _demo_keys[c]["usedAt"]]
    rows = supa.select("activation_keys", "code,note,used_by", [("code", "in.(" + ",".join(wanted) + ")")])
    by_code = {r["code"]: r for r in rows if not r.get("used_by")}
    return [{"code": c, "note": by_code[c].get("note")} for c in wanted if c in by_code]


def redeem(code, user_id, device_id):
    """Use a key for this student. Returns "ok", "used" (already used) or "invalid" (no such key)."""
    if demo_mode():
        key = _demo_keys.get(code)
        if not key:
            return "invalid"
        if key["usedAt"]:
            return "used"
        key["usedAt"], key["usedBy"] = iso(utcnow()), "demo user"
        return "ok"
    result = supa.rpc("redeem_activation_key", {"p_code": code, "p_user": user_id, "p_device": device_id})
    return result if result in ("ok", "used", "invalid") else "invalid"


def mask_email(email):
    """'adaobi@gmail.com' -> 'adao***@gmail.com'"""
    if not email or "@" not in email:
        return "unknown"
    name, domain = email.split("@", 1)
    return name[:4] + "***@" + domain
