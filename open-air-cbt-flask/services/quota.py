"""
The free demo: every student gets FREE_QUESTIONS_PER_SUBJECT free questions in each subject
(once, not per day). When they are used up the student must activate to keep practising.
"""
from . import supa
from .config import FREE_QUESTIONS_PER_SUBJECT as CAP, demo_mode

SUBJECT_SLUGS = ["english", "mathematics", "physics", "chemistry", "biology", "economics", "government", "literature"]

_demo_used = {}          # local preview only: (user_id, subject) -> questions used


def clean_subject(subject):
    """Only known subjects count; anything else is treated as English."""
    subject = (subject or "").lower()
    return subject if subject in SUBJECT_SLUGS else "english"


def left_by_subject(user_id):
    """Returns {"english": 10, "mathematics": 4, ...}: free questions still available in each subject."""
    if demo_mode():
        return {s: max(0, CAP - _demo_used.get((user_id, s), 0)) for s in SUBJECT_SLUGS}
    rows = supa.select("demo_usage", "subject,used", [("user_id", "eq." + user_id)])
    used = {r["subject"]: int(r["used"]) for r in rows}
    return {s: max(0, CAP - used.get(s, 0)) for s in SUBJECT_SLUGS}


def left(user_id, subject):
    return left_by_subject(user_id)[clean_subject(subject)]


def take(user_id, subject, want):
    """Use up to `want` free questions. Returns how many were really granted (0 when none are left)."""
    subject = clean_subject(subject)
    if demo_mode():
        used = _demo_used.get((user_id, subject), 0)
        granted = max(0, min(want, CAP - used))
        _demo_used[(user_id, subject)] = used + granted
        return granted
    granted = supa.rpc("use_demo_questions", {"p_user": user_id, "p_subject": subject, "p_want": int(want), "p_cap": CAP})
    return int(granted or 0)
