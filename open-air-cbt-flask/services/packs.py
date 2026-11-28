"""
Offline subject packs: 200+ real questions for one subject, bundled into one compressed download.

The bundle is built from ALOC Station (several calls, de-duplicated), kept in memory and in a temp file for
7 days (so the next student gets it instantly and ALOC is not called again), and sent gzip-compressed.
Without an ALOC key (or when ALOC is down) the built-in sample questions are used and the pack says so.
"""
import gzip
import json
import os
import tempfile
import threading
import time

from . import aloc, mock_data
from .config import OFFLINE_PACK_TARGET, to_ms, utcnow
from .usage import track

TTL_SECONDS = 7 * 24 * 3600      # a pack is built at most once a week per subject and shared by every student (saves ALOC credits)
MAX_ALOC_CALLS = 8
BUILD_SECONDS = 40           # stop asking ALOC after this long (the request must finish inside the server timeout)
_locks = {}                  # one lock per subject, so a slow Mathematics build never blocks Biology
_locks_guard = threading.Lock()
_memory = {}                 # subject -> (built_at_seconds, bundle_bytes)


def _lock_for(subject):
    with _locks_guard:
        return _locks.setdefault(subject, threading.Lock())


def _file(subject):
    return os.path.join(tempfile.gettempdir(), "oa_packs", f"{subject}.json.gz")


def _slim(question):
    """Only what the exam screen needs. Pictures are left out because they would not load offline."""
    keep = {k: question[k] for k in ("id", "subject", "question", "options", "answer", "topic", "year", "difficulty") if question.get(k) not in (None, "")}
    return keep


def _build(subject):
    questions, seen, source = [], set(), "mock"
    deadline = time.time() + BUILD_SECONDS
    if aloc.has_key():
        for call in range(MAX_ALOC_CALLS):
            if len(questions) >= OFFLINE_PACK_TARGET or time.time() > deadline:
                break
            exam_type = "utme" if call % 2 == 0 else "waec"
            try:
                track("aloc_question_calls")
                batch = aloc.fetch_questions(exam_type, subject, None, None, 50)
            except Exception:
                continue
            for q in batch:
                key = q["id"]
                if key in seen or q.get("image"):             # skip repeats and questions that need a picture
                    continue
                seen.add(key)
                questions.append(_slim(q))
        if questions:
            source = "aloc"
    if not questions:                                          # no key / ALOC down: the built-in sample questions
        texts = set()
        for q in mock_data.mock_questions(subject, None, None, 15):
            if q["question"] not in texts:
                texts.add(q["question"])
                questions.append(_slim(q))
    bundle = {"subject": subject, "source": source, "count": len(questions), "builtAt": to_ms(utcnow()), "questions": questions}
    return gzip.compress(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), compresslevel=6)


def get_bundle(subject):
    """The gzip-compressed JSON bundle for a subject (built at most once every 12 hours)."""
    now = time.time()
    with _lock_for(subject):
        hit = _memory.get(subject)
        if hit and now - hit[0] < TTL_SECONDS:
            return hit[1]
        path = _file(subject)
        try:
            if os.path.exists(path) and now - os.path.getmtime(path) < TTL_SECONDS:
                with open(path, "rb") as handle:
                    data = handle.read()
                _memory[subject] = (os.path.getmtime(path), data)
                return data
        except OSError:
            pass
        data = _build(subject)
        _memory[subject] = (now, data)
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as handle:
                handle.write(data)
        except OSError:
            pass
        return data
