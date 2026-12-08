"""
Weekly JAMB mock leaderboard: each student's best mock score of the week (a faster time wins a tie).
The week starts on Monday (Nigerian time). Names are what students typed, or a hidden version of their email.
"""
import re
from datetime import timedelta

from . import supa
from .config import demo_mode, week_start

_demo = {}               # local preview only: (user_id, week) -> row


def display_name(typed, email):
    """A safe public name: what the student typed (letters, digits, spaces), else 'adao***' from their email."""
    name = re.sub(r"[^A-Za-z0-9 ._'-]", "", str(typed or "")).strip()
    name = re.sub(r"\s+", " ", name)[:20].strip()
    if len(name) >= 2:
        return name
    local = str(email or "student").split("@")[0]
    return (local[:4] or "stud") + "***"


def record(user_id, name, score, seconds, finished_at=None):
    """Save a JAMB mock score for the week it was finished in (keeps the student's highest)."""
    week = week_start(finished_at)
    score, seconds = int(min(max(score, 0), 400)), int(min(max(seconds, 0), 86400))
    if demo_mode():
        old = _demo.get((user_id, week))
        if not old or score > old["score"] or (score == old["score"] and seconds < old["seconds"]):
            _demo[(user_id, week)] = {"user_id": user_id, "name": name, "score": score, "seconds": seconds}
        return
    supa.rpc("submit_weekly_score", {"p_user": user_id, "p_name": name, "p_week": week.isoformat(), "p_score": score, "p_time": seconds})


def top(user_id, limit=10):
    """The Top 10 for this week: [{"rank", "name", "score", "seconds", "isYou"}]."""
    week = week_start()
    if demo_mode():
        rows = [v for (u, w), v in _demo.items() if w == week]
        rows.sort(key=lambda r: (-r["score"], r["seconds"]))
        rows = [{"user_id": r["user_id"], "display_name": r["name"], "mock_score": r["score"], "time_taken_seconds": r["seconds"]} for r in rows[:limit]]
    else:
        rows = supa.select("weekly_leaderboard", "user_id,display_name,mock_score,time_taken_seconds",
                           [("week_start", "eq." + week.isoformat())], order="mock_score.desc,time_taken_seconds.asc", limit=limit)
    board = [{"rank": i + 1, "name": r["display_name"], "score": int(r["mock_score"]), "seconds": int(r["time_taken_seconds"]),
              "isYou": r["user_id"] == user_id} for i, r in enumerate(rows)]
    return {"weekStart": week.isoformat(), "weekEnd": (week + timedelta(days=6)).isoformat(), "top": board}
