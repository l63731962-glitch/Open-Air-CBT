"""
ALOC Station: the source of real JAMB / WAEC questions. The API key stays on the server and never reaches the browser.
If there is no key (or ALOC is down) the app uses its built-in sample questions from mock_data.py.
"""
import random

import requests

from .config import env

LETTERS = ["A", "B", "C", "D"]


def has_key():
    key = env("ALOC_API_KEY")
    return bool(key) and key != "your_api_key_here"


def _get(path, params=None):
    base = env("ALOC_API_BASE", "https://dev.aloc.com.ng/api/v1").rstrip("/")
    clean = {k: v for k, v in (params or {}).items() if v}
    response = requests.get(base + path, params=clean, timeout=15,
                            headers={"X-API-Key": env("ALOC_API_KEY"), "Accept": "application/json"})
    if response.status_code >= 400:
        raise RuntimeError(f"ALOC {response.status_code}")
    return response.json()


def normalize(raw, fallback_subject):
    """ALOC answers in a few different shapes. Turn one question into our standard shape, or None if it is unusable."""
    if not isinstance(raw, dict):
        return None
    text = raw.get("question") or raw.get("text") or raw.get("body")
    if not text:
        return None
    raw_options = raw.get("options") or raw.get("option") or {}
    options = {"A": "", "B": "", "C": "", "D": ""}
    if isinstance(raw_options, list):
        for i, item in enumerate(raw_options[:4]):
            options[LETTERS[i]] = item if isinstance(item, str) else str((item or {}).get("text") or (item or {}).get("value") or "")
    elif isinstance(raw_options, dict):
        for letter in LETTERS:
            options[letter] = str(raw_options.get(letter) or raw_options.get(letter.lower()) or "")
    answer = str(raw.get("answer") or raw.get("correctAnswer") or raw.get("correct") or "").strip().upper()[:1]
    if answer not in LETTERS:
        return None
    topic = raw.get("topic")
    if isinstance(topic, list):
        topic = topic[0] if topic else None
    if isinstance(topic, dict):
        topic = topic.get("name")
    subject = raw.get("subject")
    if isinstance(subject, dict):
        subject = subject.get("slug")
    year = raw.get("examyear") or raw.get("year")
    question = {
        "id": str(raw.get("id") or raw.get("_id")),
        "subject": str(subject or fallback_subject).lower(),
        "question": str(text),
        "options": options,
        "answer": answer,
    }
    if topic or raw.get("section"):
        question["topic"] = topic if isinstance(topic, str) else raw.get("section")
    if raw.get("difficulty") or raw.get("difficultyRating"):
        question["difficulty"] = raw.get("difficulty") or raw.get("difficultyRating")
    if year:
        try:
            question["year"] = int(year)
        except (TypeError, ValueError):
            pass
    if raw.get("image"):
        question["image"] = raw["image"]
    return question


def fetch_questions(exam_type, subject, year, topic, limit):
    answer = _get("/questions", {"examType": exam_type, "subject": subject, "year": year, "topic": topic, "limit": str(limit)})
    if isinstance(answer, list):
        items = answer
    else:
        data = answer.get("data")
        items = data if isinstance(data, list) else (data or {}).get("questions") or answer.get("questions") or []
    questions = [q for q in (normalize(item, subject) for item in items) if q]
    random.shuffle(questions)
    return questions[:limit]


def fetch_explanation(question_id):
    answer = _get(f"/questions/{question_id}/explain")
    data = answer.get("data") or answer
    related = []
    for item in data.get("relatedTopics") or []:
        name = item if isinstance(item, str) else (item or {}).get("name")
        if name:
            related.append(name)
    result = {"explanation": str(data.get("explanation") or ""), "relatedTopics": related}
    if data.get("commonMistake"):
        result["commonMistake"] = data["commonMistake"]
    return result
