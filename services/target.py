"""
TOKLAK Pro: the student's score target, the predicted JAMB score, and today's study plan.

Predicted JAMB score (out of 400)
  A UTME score is four subjects, each marked out of 100. For each of the student's four subjects (English plus their
  three chosen subjects) we take their recent results in that subject (newest counts most) and add the four together.
  It needs at least one result in each of the four subjects; until then the page says which subjects are missing.
  This is an estimate from practice tests, not a promise of the real score. The page says so.

Cut-off marks
  You (the owner) type them on /admin/pro, because they change every year. The app never guesses one.
  A student can also type their own target score.
"""
from datetime import timedelta

from . import supa, syllabus, topics
from .config import WAT, demo_mode, iso, parse_iso, start_of_today_wat, utcnow

RECENT_PER_SUBJECT = 6          # results per subject that count towards the prediction
DECAY = 0.75                    # each older result counts 75% as much as the one after it
MIN_QUESTIONS = 10              # a subject result with fewer questions than this is ignored (too noisy)
HISTORY_WEEKS = 8

_demo_profile = {}              # local preview only: user_id -> {"target":..., "parent_email":...}
_demo_targets = []              # local preview only: course cut-offs


# ---------------------------------------------------------------------------
# Results and the predictor
# ---------------------------------------------------------------------------
def results_for(user_id, days=120):
    """The student's synced results (newest first): [{"mode", "finishedAt" (datetime), "subjects", "total", "max", "durationUsed"}]."""
    if demo_mode():
        return []
    since = iso(utcnow() - timedelta(days=days))
    rows = supa.select("exam_results", "mode,exam_type,finished_at,subjects,total,max,duration_used",
                       [("user_id", "eq." + user_id), ("finished_at", "gte." + since)], order="finished_at.desc", limit=600)
    out = []
    for r in rows:
        try:
            when = parse_iso(r["finished_at"])
        except (TypeError, ValueError):
            continue
        out.append({"mode": r.get("mode"), "examType": r.get("exam_type"), "finishedAt": when, "subjects": r.get("subjects") or [],
                    "total": r.get("total") or 0, "max": r.get("max") or 0, "durationUsed": r.get("duration_used") or 0})
    return out


def subject_estimates(results, as_of=None):
    """{subject slug: estimated mark out of 100} from results finished on or before `as_of`."""
    seen = {}
    for r in sorted(results, key=lambda x: x["finishedAt"], reverse=True):
        if as_of and r["finishedAt"] > as_of:
            continue
        for s in r["subjects"]:
            if not isinstance(s, dict) or int(s.get("total") or 0) < MIN_QUESTIONS:
                continue
            slug = str(s.get("subject"))
            try:
                score = float(s.get("score"))
            except (TypeError, ValueError):
                continue
            seen.setdefault(slug, [])
            if len(seen[slug]) < RECENT_PER_SUBJECT:
                seen[slug].append(min(max(score, 0), 100))
    out = {}
    for slug, scores in seen.items():
        weights = [DECAY ** i for i in range(len(scores))]
        out[slug] = sum(w * x for w, x in zip(weights, scores)) / sum(weights)
    return out


def predict(results, four, as_of=None):
    """(predicted score out of 400 or None, {slug: mark}, [missing slugs])"""
    est = subject_estimates(results, as_of)
    missing = [s for s in four if s not in est]
    if missing:
        return None, {s: round(est[s]) for s in four if s in est}, missing
    return round(sum(est[s] for s in four)), {s: round(est[s]) for s in four}, []


def history(results, four, weeks=HISTORY_WEEKS):
    """The predicted score at the end of each of the last `weeks` weeks: [{"week": "2026-11-30", "score": 231 or None}]."""
    now = utcnow()
    points = []
    for back in range(weeks - 1, -1, -1):
        as_of = now - timedelta(days=7 * back)
        score, _, _ = predict(results, four, as_of)
        points.append({"week": as_of.astimezone(WAT).date().isoformat(), "score": score})
    return points


def mocks_between(results, start, end):
    """Full JAMB mocks (the 4-subject mock and the Saturday National Mock) finished in [start, end)."""
    return sum(1 for r in results if r["mode"] in ("jamb", "national") and start <= r["finishedAt"] < end)


# ---------------------------------------------------------------------------
# The student's own settings (target and parent email live on their profile)
# ---------------------------------------------------------------------------
def profile_extras(user_id):
    if demo_mode():
        return dict(_demo_profile.get(user_id, {}))
    row = supa.select_one("profiles", "target,parent_email,parent_report_at", [("id", "eq." + user_id)]) or {}
    return row


def clean_target(data):
    """What the student sent -> a safe target dict, or (None, error text)."""
    try:
        score = int(data.get("score"))
    except (TypeError, ValueError):
        return None, "Enter your target score (100 to 400)."
    if not 100 <= score <= 400:
        return None, "Your target score must be between 100 and 400."
    utme = {s["slug"] for s in syllabus.SUBJECTS if "jamb" in s["exams"] and s["jamb"] > 0 and s["slug"] != "english"}
    picked = []
    for slug in data.get("subjects") or []:
        slug = str(slug).lower()
        if slug in utme and slug not in picked:
            picked.append(slug)
    if len(picked) != 3:
        return None, "Choose exactly 3 subjects besides Use of English."
    exam_date = str(data.get("examDate") or "")[:10] or None
    if exam_date:
        try:
            parse_iso(exam_date + "T00:00:00Z")
        except ValueError:
            exam_date = None
    clip = lambda v, n: " ".join(str(v or "").split())[:n]
    return {"university": clip(data.get("university"), 80), "course": clip(data.get("course"), 80), "score": score,
            "subjects": picked, "examDate": exam_date}, None


def save_target(user_id, target):
    if demo_mode():
        _demo_profile.setdefault(user_id, {})["target"] = target
        return
    supa.update("profiles", [("id", "eq." + user_id)], {"target": target})


def save_parent_email(user_id, email):
    if demo_mode():
        _demo_profile.setdefault(user_id, {})["parent_email"] = email
        return
    supa.update("profiles", [("id", "eq." + user_id)], {"parent_email": email, "parent_report_at": None})


# ---------------------------------------------------------------------------
# Course cut-offs (owner-managed)
# ---------------------------------------------------------------------------
def course_list():
    if demo_mode():
        return list(_demo_targets)
    return supa.select("course_targets", "id,university,course,cutoff,note", order="university.asc", limit=2000)


def add_course(university, course, cutoff, note):
    row = {"university": university, "course": course, "cutoff": cutoff, "note": note or None}
    if demo_mode():
        row["id"] = len(_demo_targets) + 1
        _demo_targets.append(row)
        return
    supa.upsert("course_targets", row, "university,course")


def delete_course(course_id):
    if demo_mode():
        _demo_targets[:] = [r for r in _demo_targets if r["id"] != course_id]
        return
    supa.delete("course_targets", [("id", f"eq.{course_id}")])


# ---------------------------------------------------------------------------
# The whole Pro picture for one student
# ---------------------------------------------------------------------------
def four_subjects(target, results):
    """English plus the student's three subjects: from their target, else from their latest JAMB mock."""
    if target and len(target.get("subjects") or []) == 3:
        return ["english"] + list(target["subjects"])
    for r in results:
        if r["mode"] in ("jamb", "national"):
            others = [s.get("subject") for s in r["subjects"] if isinstance(s, dict) and s.get("subject") != "english"]
            if len(others) == 3:
                return ["english"] + others
    return None


def daily_plan(user_id, four, marks, target_score, predicted):
    """
    Today's plan: a short list the dashboard ticks off by itself (from the student's results today).
    Each item says what to do and how to recognise it as done: {"id", "text", "mode", "subject", "topic", "minQuestions"}.
    """
    today = utcnow().astimezone(WAT)
    items = []
    weekday = today.weekday()                                    # Monday = 0 ... Saturday = 5
    if weekday == 5:
        items.append({"id": "national", "text": "Take the Saturday National Mock", "mode": "national", "minQuestions": 100})
    elif weekday in (1, 3):
        items.append({"id": "mock", "text": "Take a full JAMB mock (2 hours)", "mode": "jamb", "minQuestions": 100})
    try:
        weak = [w for w in topics.weakest(user_id, 6) if not four or w["subject"] in four]
    except Exception:
        weak = []
    if weak:
        w = weak[0]
        items.append({"id": "drill", "text": f"Drill your weakest topic: {w['topic']} ({w['label']}), 10 questions",
                      "mode": "topic", "subject": w["subject"], "topic": w["topic"], "minQuestions": 10})
    if four and marks:
        known = [s for s in four if s in marks]
        if known:
            weakest_subject = min(known, key=lambda s: marks[s])
            items.append({"id": "subject", "text": f"Practise {syllabus.LABELS.get(weakest_subject, weakest_subject)}, 20 questions "
                                                   f"(your lowest subject at about {marks[weakest_subject]}/100)",
                          "mode": "waec", "subject": weakest_subject, "minQuestions": 20})
    if four and not marks:
        items.append({"id": "start", "text": "Take one practice test in each of your 4 subjects so we can predict your score",
                      "mode": "any", "minQuestions": 10})
    gap = (target_score - predicted) if (target_score and predicted is not None) else None
    if gap is not None and gap > 0:
        per_day = min(150, 40 + (gap // 10) * 10)
    else:
        per_day = 40
    return {"items": items, "questionsPerDay": per_day, "date": today.date().isoformat()}


def overview(user_id, pro_until=None):
    """Everything the Pro page shows: target, prediction, history, plan and the guarantee progress."""
    from . import pro                                            # (pro imports this module too)
    extras = profile_extras(user_id)
    target = extras.get("target") if isinstance(extras.get("target"), dict) else None
    results = results_for(user_id)
    four = four_subjects(target, results)
    predicted, marks, missing = predict(results, four) if four else (None, {}, [])
    target_score = target.get("score") if target else None
    days_left = None
    if target and target.get("examDate"):
        try:
            days_left = (parse_iso(target["examDate"] + "T00:00:00+01:00").date() - utcnow().astimezone(WAT).date()).days
        except ValueError:
            days_left = None
    return {
        "target": target, "four": four, "predicted": predicted, "marks": marks, "missing": missing,
        "gap": (target_score - predicted) if (target_score and predicted is not None) else None,
        "history": history(results, four) if four else [],
        "plan": daily_plan(user_id, four, marks, target_score, predicted),
        "daysToExam": days_left,
        "parentEmail": extras.get("parent_email"),
        "guarantee": pro.guarantee_progress(user_id, results),
        "today": start_of_today_wat().date().isoformat(),
    }
