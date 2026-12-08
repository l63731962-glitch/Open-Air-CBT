"""
The Saturday National Mock (TOKLAK Pro).

  * Every Saturday, Pro students can START a full JAMB mock between NATIONAL_OPEN_HOUR and NATIONAL_CLOSE_HOUR
    (Nigerian time, see services/config.py). It lasts 2 hours, like the real UTME. One attempt per student per Saturday.
  * Everybody gets the SAME paper in each subject that week (built once, then saved in national_papers).
  * The answers never leave the server until the student submits. The server marks the paper, so the ranking
    cannot be faked from a phone (unlike normal practice tests, which are marked on the device so they work offline).
  * Ranking: this Saturday's Top 20. Monthly prizes: each student's best Saturday score in the month, Top 3
    (a faster time wins a tie). You pay the prizes yourself; /admin/pro shows the winners and their emails.
"""
from datetime import date, datetime, timedelta

from . import leaderboard, paper, supa, syllabus
from .config import (NATIONAL_CLOSE_HOUR, NATIONAL_OPEN_HOUR, NATIONAL_SECONDS, WAT, demo_mode, iso, parse_iso, to_ms, utcnow)

LETTERS = ("A", "B", "C", "D")
GRACE_SECONDS = 600             # a submission up to 10 minutes after the clock ends still counts (slow network)

_demo_papers, _demo_attempts = {}, {}      # local preview only


class NationalError(Exception):
    def __init__(self, status, message, code=None):
        super().__init__(message)
        self.status, self.message, self.code = status, message, code


def saturday_of(dt=None):
    """The Saturday (as a date) of the week that holds `dt` (Nigerian time; the week here runs Sunday to Saturday)."""
    d = (dt or utcnow()).astimezone(WAT).date()
    return d + timedelta(days=(5 - d.weekday()) % 7)            # Monday = 0 ... Saturday = 5, Sunday = 6


def window(now=None):
    """{"open": bool, "saturday": date, "opensAt": ms, "closesAt": ms} for the coming (or current) Saturday."""
    now = now or utcnow()
    sat = saturday_of(now)
    opens = datetime(sat.year, sat.month, sat.day, NATIONAL_OPEN_HOUR, tzinfo=WAT)
    closes = datetime(sat.year, sat.month, sat.day, NATIONAL_CLOSE_HOUR, tzinfo=WAT)
    if now >= closes:                                            # this Saturday is over: show next week's
        sat = sat + timedelta(days=7)
        opens, closes = opens + timedelta(days=7), closes + timedelta(days=7)
    return {"open": opens <= now < closes, "saturday": sat, "opensAt": to_ms(opens), "closesAt": to_ms(closes)}


def utme_subjects():
    return [s["slug"] for s in syllabus.SUBJECTS if "jamb" in s["exams"] and s["jamb"] > 0 and s["slug"] != "english"]


# ---------------------------------------------------------------------------
# The fixed weekly papers
# ---------------------------------------------------------------------------
def _paper(week, subject):
    """This week's paper for one subject (with answers). Built on first request, then the same for everyone."""
    key = week.isoformat()
    if demo_mode():
        if (key, subject) not in _demo_papers:
            _demo_papers[(key, subject)] = _build(subject)
        return _demo_papers[(key, subject)]
    row = supa.select_one("national_papers", "questions", [("week", "eq." + key), ("subject", "eq." + subject)])
    if row and row.get("questions"):
        return row["questions"]
    questions = _build(subject)
    if not questions:
        raise NationalError(503, f"Could not prepare the {syllabus.LABELS.get(subject, subject)} paper. Try again in a minute.")
    supa.upsert("national_papers", {"week": key, "subject": subject, "questions": questions}, "week,subject", ignore_duplicates=True)
    row = supa.select_one("national_papers", "questions", [("week", "eq." + key), ("subject", "eq." + subject)])
    return row["questions"] if row and row.get("questions") else questions      # someone else may have saved first: use theirs


def _build(subject):
    count = syllabus.jamb_count(subject)
    found, _source = paper.build("utme", subject, None, None, count)
    keep = ("id", "subject", "question", "options", "answer", "topic", "passage", "passageGroup", "source", "image", "year")
    return [{k: q[k] for k in keep if q.get(k) not in (None, "")} for q in found if q.get("answer") in LETTERS]


def _public(question):
    """A question as the student's phone receives it: everything except the answer."""
    return {k: v for k, v in question.items() if k != "answer"}


# ---------------------------------------------------------------------------
# Attempts
# ---------------------------------------------------------------------------
def _attempt(week, user_id):
    if demo_mode():
        return _demo_attempts.get((week.isoformat(), user_id))
    return supa.select_one("national_attempts", "*", [("week", "eq." + week.isoformat()), ("user_id", "eq." + user_id)])


def start(user, subjects, name, now=None):
    """Start (or resume) this Saturday's attempt. Returns {"questions", "subjects", "endsAt", "week"}."""
    now = now or utcnow()
    w = window(now)
    week = w["saturday"]
    existing = _attempt(week, user["id"])
    if existing and existing.get("submitted_at"):
        raise NationalError(409, "You have already taken this Saturday's National Mock. See your rank below.", "already_done")
    if existing:
        subjects = list(existing["subjects"])
        ends = parse_iso(existing["ends_at"]) if isinstance(existing["ends_at"], str) else existing["ends_at"]
        if now > ends + timedelta(seconds=GRACE_SECONDS):
            raise NationalError(409, "Your time for this Saturday's National Mock has ended.", "time_up")
    else:
        if not w["open"]:
            raise NationalError(403, f"The National Mock opens on Saturday from {NATIONAL_OPEN_HOUR}:00 to {NATIONAL_CLOSE_HOUR}:00 (Nigerian time).", "closed")
        allowed = utme_subjects()
        picked = []
        for slug in subjects or []:
            slug = str(slug).lower()
            if slug in allowed and slug not in picked:
                picked.append(slug)
        if len(picked) != 3:
            raise NationalError(400, "Choose exactly 3 subjects besides Use of English.")
        subjects = ["english"] + picked
        ends = now + timedelta(seconds=NATIONAL_SECONDS)
        row = {"week": week.isoformat(), "user_id": user["id"], "display_name": leaderboard.display_name(name, user["email"]),
               "subjects": subjects, "started_at": iso(now), "ends_at": iso(ends)}
        if demo_mode():
            _demo_attempts[(week.isoformat(), user["id"])] = dict(row, submitted_at=None)
        else:
            supa.upsert("national_attempts", row, "week,user_id", ignore_duplicates=True)
            again = _attempt(week, user["id"])
            if again and again.get("submitted_at"):
                raise NationalError(409, "You have already taken this Saturday's National Mock.", "already_done")
            if again:
                subjects, ends = list(again["subjects"]), parse_iso(again["ends_at"])
    questions = []
    for slug in subjects:
        questions += [_public(q) for q in _paper(week, slug)]
    return {"questions": questions, "subjects": subjects, "endsAt": to_ms(ends), "serverNow": to_ms(now), "week": week.isoformat()}


def submit(user, answers, now=None):
    """Mark this Saturday's attempt on the server. Returns {"score", "breakdown", "answers": {question id: correct letter}, "seconds"}."""
    now = now or utcnow()
    week = window(now)["saturday"]
    attempt = _attempt(week, user["id"])
    if not attempt:                                              # submitted just after the window rolled over to next week
        week = week - timedelta(days=7)
        attempt = _attempt(week, user["id"])
    if not attempt:
        raise NationalError(404, "No National Mock attempt was found for you this week.")
    key = {}
    breakdown = []
    total = 0
    for slug in attempt["subjects"]:
        qs = _paper(week, slug)
        correct = 0
        for q in qs:
            key[q["id"]] = q["answer"]
            if str(answers.get(q["id"], ""))[:1].upper() == q["answer"]:
                correct += 1
        mark = round(correct / len(qs) * 100) if qs else 0
        breakdown.append({"subject": slug, "correct": correct, "total": len(qs), "score": mark})
        total += mark
    if attempt.get("submitted_at"):                              # already marked (a retry after a network failure): same answer back
        return {"score": attempt["score"], "breakdown": attempt.get("breakdown") or breakdown, "answers": key, "seconds": attempt.get("seconds"),
                "already": True}
    started = parse_iso(attempt["started_at"]) if isinstance(attempt["started_at"], str) else attempt["started_at"]
    seconds = int(min(max((now - started).total_seconds(), 0), NATIONAL_SECONDS))
    late = now > (parse_iso(attempt["ends_at"]) if isinstance(attempt["ends_at"], str) else attempt["ends_at"]) + timedelta(seconds=GRACE_SECONDS)
    values = {"submitted_at": iso(now), "score": total, "seconds": seconds, "breakdown": breakdown}
    if demo_mode():
        attempt.update(values)
    else:
        supa.update("national_attempts", [("week", "eq." + week.isoformat()), ("user_id", "eq." + user["id"]), ("submitted_at", "is.null")], values)
    return {"score": total, "breakdown": breakdown, "answers": key, "seconds": seconds, "late": late}


# ---------------------------------------------------------------------------
# Rankings
# ---------------------------------------------------------------------------
def _rows(week_from, week_to=None):
    if demo_mode():
        return [dict(v) for (k, _u), v in _demo_attempts.items()
                if v.get("score") is not None and week_from.isoformat() <= k <= (week_to or week_from).isoformat()]
    filters = [("week", "gte." + week_from.isoformat()), ("week", "lte." + (week_to or week_from).isoformat()), ("score", "not.is.null")]
    return supa.select("national_attempts", "week,user_id,display_name,score,seconds", filters, order="score.desc,seconds.asc", limit=5000)


def board(user_id, now=None):
    """This Saturday's Top 20 (or last Saturday's, before this one opens), and the month's Top 3 so far."""
    now = now or utcnow()
    w = window(now)
    week = w["saturday"]
    today = now.astimezone(WAT).date()
    if today < week:                                             # before Saturday: show the last results
        week = week - timedelta(days=7)
    rows = sorted(_rows(week), key=lambda r: (-r["score"], r["seconds"]))
    top = [{"rank": i + 1, "name": r["display_name"], "score": r["score"], "seconds": r["seconds"], "isYou": r["user_id"] == user_id}
           for i, r in enumerate(rows[:20])]
    mine = next(({"rank": i + 1, "score": r["score"], "seconds": r["seconds"], "of": len(rows)} for i, r in enumerate(rows) if r["user_id"] == user_id), None)
    return {"week": week.isoformat(), "top": top, "you": mine, "window": {"open": w["open"], "opensAt": w["opensAt"], "closesAt": w["closesAt"],
            "saturday": w["saturday"].isoformat()}, "month": month_top(week, 3)}


def month_top(any_day, limit=3, with_ids=False):
    """Best Saturday score of each student in the month of `any_day`. Faster time wins a tie."""
    first = date(any_day.year, any_day.month, 1)
    last = (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    best = {}
    for r in _rows(first, last):
        old = best.get(r["user_id"])
        if not old or (r["score"], -r["seconds"]) > (old["score"], -old["seconds"]):
            best[r["user_id"]] = r
    ranked = sorted(best.values(), key=lambda r: (-r["score"], r["seconds"]))[:limit]
    out = []
    for i, r in enumerate(ranked):
        item = {"rank": i + 1, "name": r["display_name"], "score": r["score"], "seconds": r["seconds"], "week": r["week"]}
        if with_ids:
            item["userId"] = r["user_id"]
        out.append(item)
    return {"month": first.strftime("%B %Y"), "top": out}


def winners_for_owner(months_back=0):
    """The month's Top 3 with emails, so you can send the prizes. months_back=1 is last month."""
    today = utcnow().astimezone(WAT).date().replace(day=1)
    for _ in range(months_back):
        today = (today - timedelta(days=1)).replace(day=1)
    result = month_top(today, 3, with_ids=True)
    if not demo_mode() and result["top"]:
        ids = ",".join(x["userId"] for x in result["top"])
        emails = {r["id"]: r["email"] for r in supa.select("profiles", "id,email", [("id", "in.(" + ids + ")")], limit=10)}
        for item in result["top"]:
            item["email"] = emails.get(item["userId"])
    for item in result["top"]:
        item.pop("userId", None)
    return result
