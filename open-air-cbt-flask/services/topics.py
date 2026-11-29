"""
Weakness tracking. After every finished exam the topic results are added to user_topic_stats,
and /api/weak-topics reads back the student's weakest topics (lowest accuracy, at least 3 attempts).
"""
from . import supa
from .config import demo_mode, iso, utcnow
from .quota import SUBJECT_SLUGS

LABEL_TO_SLUG = {
    "use of english": "english", "english": "english", "mathematics": "mathematics", "physics": "physics",
    "chemistry": "chemistry", "biology": "biology", "economics": "economics", "government": "government",
    "literature in english": "literature", "literature": "literature",
}
SUBJECT_LABELS = {
    "english": "Use of English", "mathematics": "Mathematics", "physics": "Physics", "chemistry": "Chemistry",
    "biology": "Biology", "economics": "Economics", "government": "Government", "literature": "Literature in English",
}
MIN_ATTEMPTS = 3

_demo = {}               # local preview only: (user_id, subject, topic) -> [attempts, correct]


def rows_from_result(topics):
    """
    The exam result stores topics like {"Mathematics::Algebra": {"correct": 4, "total": 6}}.
    Returns [{"subject": "mathematics", "topic": "Algebra", "attempts": 6, "correct": 4}, ...] (merged, cleaned).
    """
    merged = {}
    if not isinstance(topics, dict):
        return []
    for key, value in list(topics.items())[:80]:
        if not isinstance(value, dict) or "::" not in str(key):
            continue
        label, topic = str(key).split("::", 1)
        topic = topic.strip()[:80]
        slug = LABEL_TO_SLUG.get(label.strip().lower())
        if not slug or slug not in SUBJECT_SLUGS or not topic or topic.lower() == "general":
            continue
        try:
            attempts = int(value.get("total", 0))
            correct = int(value.get("correct", 0))
        except (TypeError, ValueError):
            continue
        attempts = min(max(attempts, 0), 500)
        correct = min(max(correct, 0), attempts)
        if attempts == 0:
            continue
        item = merged.setdefault((slug, topic), {"subject": slug, "topic": topic, "attempts": 0, "correct": 0})
        item["attempts"] += attempts
        item["correct"] += correct
    return list(merged.values())


def record(user_id, topics):
    """Add one finished exam's topic results to the student's totals."""
    rows = rows_from_result(topics)
    if not rows:
        return 0
    if demo_mode():
        for r in rows:
            cell = _demo.setdefault((user_id, r["subject"], r["topic"]), [0, 0])
            cell[0] += r["attempts"]
            cell[1] += r["correct"]
        return len(rows)
    supa.rpc("bump_topic_stats", {"p_user": user_id, "p_rows": rows})
    return len(rows)


def weakest(user_id, limit=3):
    """The student's weakest topics, lowest accuracy first. Only topics with enough attempts count."""
    if demo_mode():
        raw = [{"subject": s, "topic": t, "attempts_count": v[0], "correct_count": v[1]}
               for (u, s, t), v in _demo.items() if u == user_id and v[0] >= MIN_ATTEMPTS]
    else:
        raw = supa.select("user_topic_stats", "subject,topic,attempts_count,correct_count,last_practiced",
                          [("user_id", "eq." + user_id), ("attempts_count", f"gte.{MIN_ATTEMPTS}")], limit=500)
    out = []
    for r in raw:
        attempts, correct = int(r["attempts_count"]), int(r["correct_count"])
        if attempts < MIN_ATTEMPTS:
            continue
        out.append({"subject": r["subject"], "label": SUBJECT_LABELS.get(r["subject"], r["subject"]), "topic": r["topic"],
                    "attempts": attempts, "correct": correct, "accuracy": round(correct / attempts * 100)})
    out.sort(key=lambda x: (x["accuracy"], -x["attempts"]))
    return out[:limit]
