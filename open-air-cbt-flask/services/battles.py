"""
1v1 speed battles (10 questions, 3 minutes), played over plain HTTP polling.

How a battle goes:
  1. Player 1 creates a room  -> status "waiting", a 6-character room code, a WhatsApp invite link.
  2. Player 2 joins with the code -> status "active"; the 3 minutes start at that moment (started_at).
  3. Each player submits their answers once (the server marks them, so nobody can see the answers early).
  4. When both have finished (or the time + a short grace period is over) -> status "completed".

Everything is decided from the database row, so it works with one Gunicorn worker and survives restarts.
"""
import secrets
from datetime import timedelta

from . import supa
from .config import BATTLE_SECONDS, demo_mode, iso, parse_iso, to_ms, utcnow

GRACE_SECONDS = 20          # extra time for the network after the 3 minutes
WAIT_MINUTES = 30           # an empty room is forgotten after this long
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"        # capital letters and digits, without look-alikes (0/O, 1/I)

_demo = {}                  # local preview only: room_code -> row


class BattleError(Exception):
    def __init__(self, code, message, status=400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def clean_code(text):
    code = "".join(ch for ch in str(text or "").upper() if ch.isalnum())
    return code if len(code) == 6 else ""


def _new_code():
    return "".join(secrets.choice(ALPHABET) for _ in range(6))


# ----------------------------- storage (Supabase table "battles", or memory in the local preview) -----------------------------
def _load(code):
    code = clean_code(code)
    if not code:
        return None
    if demo_mode():
        row = _demo.get(code)
        return dict(row) if row else None
    return supa.select_one("battles", "*", [("room_code", "eq." + code)])


def _patch(code, values):
    if demo_mode():
        _demo[code].update(values)
    else:
        supa.update("battles", [("room_code", "eq." + code)], values)


def _members(row):
    return (row.get("player1_id"), row.get("player2_id"))


# ----------------------------- the rules -----------------------------
def create(user_id, name, subject, questions):
    """Make a new room. `questions` are full questions (with answers); they stay on the server."""
    code = ""
    for _ in range(8):
        candidate = _new_code()
        if not _load(candidate):
            code = candidate
            break
    if not code:
        raise BattleError("busy", "Could not make a room code. Try again.", 503)
    row = {"room_code": code, "subject": subject, "questions_json": questions, "player1_id": user_id, "player1_name": name,
           "player1_score": 0, "player1_finished": False, "player2_id": None, "player2_name": None, "player2_score": 0,
           "player2_finished": False, "status": "waiting"}
    if demo_mode():
        _demo[code] = dict(row, created_at=iso(utcnow()), started_at=None, player1_time=None, player2_time=None)
    else:
        supa.insert("battles", row)
    return code


def join(user_id, name, code):
    """Player 2 enters the room. Players who are already in the room simply come back to it."""
    row = _load(code)
    if not row:
        raise BattleError("not_found", "We could not find that room. Check the 6-character code.", 404)
    if user_id in _members(row):
        return row
    now = utcnow()
    if row["status"] != "waiting" or row.get("player2_id"):
        raise BattleError("full", "This battle already has two players.")
    if now > parse_iso(row["created_at"]) + timedelta(minutes=WAIT_MINUTES):
        raise BattleError("expired", "This room has expired. Ask your friend to make a new one.")
    values = {"player2_id": user_id, "player2_name": name, "status": "active", "started_at": iso(now)}
    if demo_mode():
        if _demo[row["room_code"]].get("player2_id"):
            raise BattleError("full", "This battle already has two players.")
        _demo[row["room_code"]].update(values)
    else:
        # Only succeeds while the seat is still empty, so two people cannot take it at once.
        supa.update("battles", [("room_code", "eq." + row["room_code"]), ("player2_id", "is.null"), ("status", "eq.waiting")], values)
    fresh = _load(row["room_code"])
    if not fresh or fresh.get("player2_id") != user_id:
        raise BattleError("full", "This battle already has two players.")
    return fresh


def _settle(row, now):
    """Finish battles whose time is over, and mark a battle completed once both players are done."""
    changes = {}
    if row["status"] == "active" and row.get("started_at"):
        if now > parse_iso(row["started_at"]) + timedelta(seconds=BATTLE_SECONDS + GRACE_SECONDS):
            for n in (1, 2):
                if not row[f"player{n}_finished"]:
                    changes[f"player{n}_finished"] = True
                    if row.get(f"player{n}_time") is None:
                        changes[f"player{n}_time"] = BATTLE_SECONDS
    both_done = changes.get("player1_finished", row["player1_finished"]) and changes.get("player2_finished", row["player2_finished"])
    if row["status"] != "completed" and row.get("player2_id") and both_done:
        changes["status"] = "completed"
    if changes:
        _patch(row["room_code"], changes)
        row.update(changes)
    return row


def _public_questions(row):
    return [{"id": q["id"], "question": q["question"], "options": q["options"], "topic": q.get("topic")} for q in row["questions_json"]]


def _winner(row, n):
    """'you', 'opponent' or 'tie' from the point of view of player n (only when the battle is completed)."""
    m = 3 - n
    mine = (row[f"player{n}_score"], -(row.get(f"player{n}_time") or BATTLE_SECONDS))
    theirs = (row[f"player{m}_score"], -(row.get(f"player{m}_time") or BATTLE_SECONDS))
    return "you" if mine > theirs else "opponent" if theirs > mine else "tie"


def view(row, user_id, include_questions=False):
    """What one player is allowed to see. Opponent scores stay hidden until the battle is completed."""
    now = utcnow()
    row = _settle(row, now)
    n = 1 if row["player1_id"] == user_id else 2
    m = 3 - n
    me_done = bool(row[f"player{n}_finished"])
    expired = row["status"] == "waiting" and now > parse_iso(row["created_at"]) + timedelta(minutes=WAIT_MINUTES)
    started = parse_iso(row["started_at"]) if row.get("started_at") else None
    completed = row["status"] == "completed"
    opponent = None
    if row.get(f"player{m}_id"):
        opponent = {"name": row.get(f"player{m}_name") or "Player", "finished": bool(row[f"player{m}_finished"]),
                    "score": row[f"player{m}_score"] if completed else None, "time": row.get(f"player{m}_time") if completed else None}
    return {
        "roomCode": row["room_code"], "subject": row["subject"], "status": "expired" if expired else row["status"],
        "serverNow": to_ms(now), "seconds": BATTLE_SECONDS, "total": len(row["questions_json"]),
        "startedAt": to_ms(started) if started else None,
        "endsAt": to_ms(started + timedelta(seconds=BATTLE_SECONDS)) if started else None,
        "you": {"name": row.get(f"player{n}_name") or "You", "finished": me_done,
                "score": row[f"player{n}_score"] if me_done else None, "time": row.get(f"player{n}_time") if me_done else None},
        "opponent": opponent,
        "questions": _public_questions(row) if include_questions and row["status"] == "active" and not me_done else None,
        "winner": _winner(row, n) if completed else None,
    }


def status(user_id, code, include_questions=False):
    row = _load(code)
    if not row:
        raise BattleError("not_found", "We could not find that room.", 404)
    if user_id not in _members(row):
        raise BattleError("not_member", "You are not in this battle.", 403)
    return view(row, user_id, include_questions)


def submit(user_id, code, answers):
    """Mark a player's answers (once). Returns their score and the correct answers."""
    row = _load(code)
    if not row:
        raise BattleError("not_found", "We could not find that room.", 404)
    if user_id not in _members(row):
        raise BattleError("not_member", "You are not in this battle.", 403)
    now = utcnow()
    row = _settle(row, now)
    n = 1 if row["player1_id"] == user_id else 2
    questions = row["questions_json"]
    review = [{"id": q["id"], "answer": q["answer"], "yours": (answers or {}).get(q["id"])} for q in questions]
    if row[f"player{n}_finished"]:                       # already submitted (or time ran out): just show the result again
        return {"score": row[f"player{n}_score"], "total": len(questions), "review": review, "timeUsed": row.get(f"player{n}_time")}
    if row["status"] != "active" or not row.get("started_at"):
        raise BattleError("not_active", "This battle has not started yet.")
    elapsed = (now - parse_iso(row["started_at"])).total_seconds()
    used = int(min(max(elapsed, 0), BATTLE_SECONDS))
    score = sum(1 for q in questions if str((answers or {}).get(q["id"], "")).upper() == q["answer"])
    _patch(row["room_code"], {f"player{n}_score": score, f"player{n}_finished": True, f"player{n}_time": used})
    _settle(_load(row["room_code"]), now)
    return {"score": score, "total": len(questions), "review": review, "timeUsed": used}
