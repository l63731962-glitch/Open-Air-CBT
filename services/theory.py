"""
Limits for the WAEC theory grader: 1 free trial in total for students who have not activated,
15 per day (Nigerian time) for students who have. Every marked answer is saved in theory_grades.
"""
from . import supa
from .config import PRO_FAIR_USE_PER_DAY, THEORY_DAILY_LIMIT, THEORY_FREE_TRIALS, demo_mode, iso, start_of_today_wat, utcnow

_demo = []               # local preview only: [(user_id, time)]


def used_total(user_id):
    if demo_mode():
        return sum(1 for u, _ in _demo if u == user_id)
    return supa.count("theory_grades", [("user_id", "eq." + user_id)])


def used_today(user_id):
    start = start_of_today_wat()
    if demo_mode():
        return sum(1 for u, t in _demo if u == user_id and t >= start)
    return supa.count("theory_grades", [("user_id", "eq." + user_id), ("created_at", "gte." + iso(start))])


def quota(user_id, activated, is_pro=False):
    """What the page shows: {"activated", "used", "limit", "left", "unlimited"}. Pro has no daily limit (a fair-use cap stops abuse)."""
    if activated:
        used = used_today(user_id)
        limit = PRO_FAIR_USE_PER_DAY if is_pro else THEORY_DAILY_LIMIT
        return {"activated": True, "used": used, "limit": limit, "left": max(0, limit - used), "unlimited": bool(is_pro)}
    used = used_total(user_id)
    return {"activated": False, "used": used, "limit": THEORY_FREE_TRIALS, "left": max(0, THEORY_FREE_TRIALS - used)}


def record(user_id, subject, score, max_score):
    if demo_mode():
        _demo.append((user_id, utcnow()))
        return
    supa.insert("theory_grades", {"user_id": user_id, "subject": subject, "score": score, "max_score": max_score})
