"""
Who is signed in?

After a student types the right 6-digit code we remember them in Flask's "session": a small cookie
that is signed with SECRET_KEY, so it cannot be faked. This file reads and writes that cookie and
loads the student's account details (are they activated? are they the owner?).
"""
from flask import g, request, session

from . import supa
from .config import admin_email, demo_mode, is_admin_email, supabase_configured


def sign_in(user_id, email):
    session.clear()
    session.permanent = True            # stays signed in for 30 days
    session["uid"] = user_id
    session["email"] = email


def sign_out():
    session.clear()


def session_user():
    """Cheap check (no database): returns {"id", "email"} from the cookie, or None."""
    if demo_mode():
        uid = request.cookies.get("demo_uid", "demo-admin")
        email = admin_email() if uid == "demo-admin" else f"{uid}@demo.test"
        return {"id": uid, "email": email}
    uid, email = session.get("uid"), session.get("email")
    if not uid or not email:
        return None
    return {"id": uid, "email": email}


def get_auth():
    """
    Full account details, or None when signed out:
      {"id", "email", "isActivated", "activatedAt", "isAdmin", "isPro", "proUntil"}
    The owner (ADMIN_EMAIL) always counts as activated and as Pro.
    """
    if "auth" in g.__dict__:
        return g.auth                    # already worked out during this request
    g.auth = _load_auth()
    return g.auth


def _load_auth():
    user = session_user()
    if not user:
        return None
    is_admin = is_admin_email(user["email"])
    if demo_mode():
        from . import pro
        activated = request.cookies.get("demo_free") != "1" or is_admin
        until = pro.demo_until(user["id"])
        return {"id": user["id"], "email": user["email"], "isActivated": activated, "activatedAt": None, "isAdmin": is_admin,
                "isPro": is_admin or pro.active(until), "proUntil": until.isoformat() if until else None}
    if not supabase_configured():
        return None
    from . import pro
    profile = supa.select_one("profiles", "is_activated,activated_at,pro_until", [("id", "eq." + user["id"])])
    if profile is None:                  # first time we see this student: create their profile row
        supa.upsert("profiles", {"id": user["id"], "email": user["email"].lower()}, "id")
        profile = {"is_activated": False, "activated_at": None, "pro_until": None}
    return {"id": user["id"], "email": user["email"].lower(), "isActivated": bool(profile.get("is_activated")) or is_admin,
            "activatedAt": profile.get("activated_at"), "isAdmin": is_admin,
            "isPro": is_admin or pro.active(profile.get("pro_until")), "proUntil": profile.get("pro_until")}
