"""
ALOC Station: the source of real JAMB / WAEC questions (API v1, https://aloc.com.ng/docs).
The API key stays on the server and never reaches the browser.

What ALOC's rules mean for this app (they are the reason for the shape of this file):
  * examType must be one of waec, neco, jamb, post_utme, state. The app says "utme", ALOC says "jamb".
  * GET /questions returns at most 15 questions per call (10 when random=true) and costs 1 credit per call.
  * A full paper (40 or 60 questions, balanced, no repeats) comes from POST /assessments/generate (5 credits).
  * Filtering by topic needs the Developer plan, so on the Free plan we filter the questions ourselves.
  * Subject names come from ALOC's own catalog (GET /subjects, free), so "english" finds ALOC's English subject.

If there is no ALOC_API_KEY at all, the app uses the built-in sample questions (mock_data.py).
If a key IS set and ALOC fails, the caller shows an error instead of serving sample questions to real students.
"""
import random
import re
import secrets
import threading
import time

import requests

from . import syllabus
from .config import env
from .usage import track

LETTERS = ["A", "B", "C", "D"]
BASE_DEFAULT = "https://dev.aloc.com.ng/api/v1"
EXAM_TYPES = {"utme": "jamb", "jamb": "jamb", "waec": "waec", "neco": "neco"}
LIST_MAX = 15            # most questions ALOC returns per list call
RANDOM_MAX = 10          # most questions ALOC returns per list call when random=true


class AlocError(Exception):
    """ALOC refused or could not be reached. .status is the HTTP status (0 = could not connect)."""

    def __init__(self, status, message):
        super().__init__(f"ALOC {status}: {message}")
        self.status = status


def has_key():
    key = env("ALOC_API_KEY")
    return bool(key) and key not in ("your_api_key_here", "aloc_live_your_key_here")


def _request(method, path, params=None, body=None, counter="aloc_question_calls"):
    base = env("ALOC_API_BASE", BASE_DEFAULT).rstrip("/")
    clean = {k: v for k, v in (params or {}).items() if v not in (None, "", False)}
    try:
        response = requests.request(method, base + path, params=clean, json=body, timeout=20,
                                    headers={"X-API-Key": env("ALOC_API_KEY"), "Accept": "application/json"})
    except requests.RequestException as error:
        raise AlocError(0, f"could not reach ALOC ({error.__class__.__name__})")
    if counter:
        track(counter)                                          # one tick per HTTP call: this is what costs credits
    if response.status_code >= 400:
        raise AlocError(response.status_code, response.text[:200].replace("\n", " "))
    try:
        return response.json()
    except ValueError:
        raise AlocError(response.status_code, "the reply was not JSON")


def _items(answer):
    """The list of questions inside any of ALOC's reply shapes."""
    if isinstance(answer, list):
        return answer
    if not isinstance(answer, dict):
        return []
    data = answer.get("data")
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        return data.get("questions") or data.get("items") or []
    return answer.get("questions") or []


def _pretty(text):
    return re.sub(r"\s+", " ", str(text).replace("-", " ").replace("_", " ")).strip().title()


def normalize(raw, fallback_subject):
    """One ALOC question -> our standard shape, or None if it is unusable."""
    if not isinstance(raw, dict):
        return None
    text = raw.get("text") or raw.get("question") or raw.get("body")
    qid = raw.get("id") or raw.get("_id")
    if not text or not qid:
        return None
    raw_options = raw.get("options") or raw.get("option") or {}
    options = {"A": "", "B": "", "C": "", "D": ""}
    if isinstance(raw_options, list):
        for i, item in enumerate(raw_options[:4]):
            options[LETTERS[i]] = item if isinstance(item, str) else str((item or {}).get("text") or (item or {}).get("value") or "")
    elif isinstance(raw_options, dict):
        for letter in LETTERS:
            options[letter] = str(raw_options.get(letter) or raw_options.get(letter.lower()) or "")
    answer = str(raw.get("correctAnswer") or raw.get("answer") or raw.get("correct") or "").strip().upper()[:1]
    if answer not in LETTERS or not options[answer]:
        return None
    meta = raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {}
    topic = meta.get("topic") or raw.get("topic")
    if isinstance(topic, list):
        topic = topic[0] if topic else None
    if isinstance(topic, dict):
        topic = topic.get("name")
    question = {"id": str(qid), "subject": str(fallback_subject).lower(), "question": str(text), "options": options, "answer": answer}
    if isinstance(topic, str) and topic.strip():
        question["topic"] = _pretty(topic)
    score = meta.get("difficultyScore") or raw.get("difficulty") or raw.get("difficultyRating")
    if score:
        question["difficulty"] = score
    year = raw.get("year") or raw.get("examyear")
    if year:
        try:
            question["year"] = int(year)
        except (TypeError, ValueError):
            pass
    exam = raw.get("examType") or raw.get("examtype") or raw.get("exam_type") or raw.get("exam")
    if isinstance(exam, str) and exam.strip():
        question["exam"] = exam.strip().lower()                  # which exam body the question really comes from (jamb, waec, neco)
    image = raw.get("imageUrl") or raw.get("image")
    if image:
        question["image"] = image
    if raw.get("hasPassage") and raw.get("section"):             # comprehension: the passage the question is about
        question["passage"] = str(raw["section"])
        if raw.get("category"):
            question["passageGroup"] = str(raw["category"])
    return question


def _normalized(answer, subject):
    return [q for q in (normalize(item, subject) for item in _items(answer)) if q]


# ---------------------------------------------------------------------------
# Subject names (ALOC's catalog is free to read, so we ask it what each subject is called)
# ---------------------------------------------------------------------------
_WORDS = {s["slug"]: s["aloc"] for s in syllabus.SUBJECTS if s["aloc"]}      # the names ALOC may use for each subject (services/syllabus.py)
_catalog = {"at": 0.0, "rows": []}
_catalog_lock = threading.Lock()


def _subject_rows():
    with _catalog_lock:
        fresh = time.time() - _catalog["at"] < (86400 if _catalog["rows"] else 600)
        if fresh:
            return _catalog["rows"]
        rows = []
        try:
            for row in _items(_request("GET", "/subjects", counter=None)):
                if isinstance(row, dict) and row.get("name"):
                    rows.append({"name": str(row["name"]), "display": str(row.get("displayName") or row["name"]).lower(),
                                 "ids": {str(row["name"]).lower(), *[str(a).lower() for a in (row.get("aliases") or [])]}})
        except AlocError:
            rows = []                                          # fall back to our own names; try the catalog again in 10 minutes
        _catalog.update(at=time.time(), rows=rows)
        return rows


def has_subject(slug):
    """
    False when ALOC has no past questions for this subject (the app then uses AI practice questions only).
    A subject with no ALOC names in services/syllabus.py never asks ALOC. If ALOC's catalog cannot be read, we just try.
    """
    wanted = _WORDS.get(slug)
    if not wanted:
        return False
    rows = _subject_rows()
    if not rows:
        return True
    for word in wanted:
        for row in rows:
            if word in row["ids"] or (word.replace("-", " ") in row["display"] and not (slug == "english" and "literature" in row["display"])):
                return True
    return False


def resolve_subject(slug):
    """Our subject slug -> the name ALOC uses for it."""
    wanted = _WORDS.get(slug, [slug])
    rows = _subject_rows()
    for word in wanted:                                         # exact name or alias first
        for row in rows:
            if word in row["ids"]:
                return row["name"]
    for word in wanted:                                         # then a match inside the display name
        for row in rows:
            if word.replace("-", " ") in row["display"] and not (slug == "english" and "literature" in row["display"]):
                return row["name"]
    return wanted[0] if slug == "english" else slug


# ---------------------------------------------------------------------------
# Getting questions
# ---------------------------------------------------------------------------
def _browse(exam, name, subject, year, topic, limit):
    """List calls (1 credit each). With a year we page through that year's paper; otherwise we ask for random batches of 10."""
    out, seen, cursor = [], set(), None
    use_random = not year
    page = RANDOM_MAX if use_random else LIST_MAX
    pages = min(6, -(-limit // page) + (2 if use_random else 0))
    for _ in range(pages):
        answer = _request("GET", "/questions", {"subject": name, "examType": exam, "year": year, "topic": topic, "limit": str(page),
                                                "random": "true" if use_random else None, "cursor": cursor})
        added = 0
        for q in _normalized(answer, subject):
            if q["id"] not in seen:
                seen.add(q["id"])
                out.append(q)
                added += 1
        if len(out) >= limit or (use_random and not added):
            break
        if not use_random:
            pagination = answer.get("pagination") if isinstance(answer, dict) else None
            cursor = (pagination or {}).get("nextCursor")
            if not cursor or (pagination or {}).get("hasMore") is False:
                break
    random.shuffle(out)
    return out[:limit]


def _preset(exam, subject, limit):
    if limit <= 10:
        return "micro_test_10"
    if exam == "jamb":
        return "jamb_english_60" if subject == "english" and limit > 40 else "jamb_standard_40"
    return "waec_standard_50"


def _generate(exam, name, subject, limit, once=False):
    """Balanced exam papers from ALOC's assessment engine (5 credits per paper, no repeated questions inside a paper)."""
    out, seen = [], set()
    for _ in range(1 if once else 3):
        answer = _request("POST", "/assessments/generate", body={"subject": name, "examType": exam, "preset": _preset(exam, subject, limit),
                                                                  "shuffleOptions": True, "seed": secrets.token_hex(8)})
        for q in _normalized(answer, subject):
            if q["id"] not in seen:
                seen.add(q["id"])
                out.append(q)
        if once or len(out) >= limit:
            break
    return out if once else out[:limit]


def _sample(exam, name, subject, year, limit):
    if exam == "neco" or year or limit <= RANDOM_MAX:           # NECO: plain list calls only (ALOC's paper presets are JAMB/WAEC shaped)
        return _browse(exam, name, subject, year, None, limit)
    try:
        return _generate(exam, name, subject, limit)
    except AlocError as error:
        if error.status in (400, 403, 404, 422):               # the paper engine says no: use plain list calls instead
            return _browse(exam, name, subject, year, None, min(limit, 30))
        raise


def _topic_matches(question, topic):
    words = [w for w in re.split(r"[^a-z0-9]+", topic.lower()) if len(w) > 2]
    haystack = f"{question.get('topic', '')} {question['question']}".lower()
    return bool(words) and all(w in haystack for w in words)


def _only_exam(questions, exam):
    """
    Keep only questions that really belong to `exam` (a NECO paper must contain NECO questions and nothing else).
    Each kept question is stamped with its exam body, so the exam screen can show e.g. "NECO 2014".
    """
    out = []
    for q in questions:
        if q.get("exam") and q["exam"] != exam:
            continue
        q["exam"] = exam
        out.append(q)
    return out


def fetch_questions(exam_type, subject, year, topic, limit):
    """`limit` questions for one subject. Raises AlocError when ALOC cannot supply them."""
    found = _only_exam(_fetch(exam_type, subject, year, topic, limit), EXAM_TYPES.get(exam_type, "jamb"))
    if year:                                                     # a past paper must only hold that year's questions
        try:
            wanted = int(year)
            found = [q for q in found if q.get("year") in (None, wanted)]
        except (TypeError, ValueError):
            pass
    return found


def _fetch(exam_type, subject, year, topic, limit):
    exam = EXAM_TYPES.get(exam_type, "jamb")
    name = resolve_subject(subject)
    limit = max(1, int(limit))
    if topic:
        try:
            found = _browse(exam, name, subject, year, topic, limit)
            if found:
                return found
        except AlocError as error:
            if error.status not in (400, 403, 422):             # 403 means this plan cannot filter by topic
                raise
        found = _sample(exam, name, subject, year, max(limit, 40))
        matched = [q for q in found if _topic_matches(q, topic)]
        return (matched if len(matched) >= min(5, limit) else found)[:limit]
    return _sample(exam, name, subject, year, limit)


def fetch_pack(subject, target=200, max_calls=8, seconds=40):
    """Questions for an offline pack: several balanced papers, de-duplicated, until `target` is reached."""
    name = resolve_subject(subject)
    deadline = time.time() + seconds
    plan = [("jamb", 60 if subject == "english" else 40), ("waec", 50)]
    out, seen, calls = [], set(), 0
    while len(out) < target and calls < max_calls and time.time() < deadline:
        exam, size = plan[calls % 2]
        calls += 1
        try:
            batch = _generate(exam, name, subject, size, once=True)
        except AlocError as error:
            if not out and error.status in (401, 402, 403, 429):
                raise
            continue
        for q in batch:
            if q["id"] not in seen and not q.get("image"):
                seen.add(q["id"])
                out.append(q)
    return out


def fetch_explanation(question_id):
    """ALOC's own worked solution (L3: 10 credits, Developer plan or higher)."""
    answer = _request("POST", f"/questions/{question_id}/explain", counter="aloc_explain_calls")
    data = answer.get("data") if isinstance(answer, dict) and isinstance(answer.get("data"), dict) else answer
    related = []
    for item in data.get("relatedTopics") or []:
        topic = item if isinstance(item, str) else (item or {}).get("name")
        if topic:
            related.append(topic)
    result = {"explanation": str(data.get("explanation") or data.get("solution") or ""), "relatedTopics": related}
    if data.get("commonMistake"):
        result["commonMistake"] = data["commonMistake"]
    return result
