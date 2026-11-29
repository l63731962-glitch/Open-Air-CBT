"""
Offline subject packs: 200+ real questions for one subject, bundled into one compressed download.

ALOC charges credits for every call, so a pack is built ONCE and shared by every student:
  memory (fast)  ->  Supabase table offline_packs (survives restarts and sleeping servers)  ->  build from ALOC.
A pack is rebuilt at most once every 30 days (past questions do not change).
Without an ALOC key the built-in sample questions are used and the pack says so.
If a key is set and ALOC fails, an error is raised (we never hand out a sample pack as if it were real).
"""
import base64
import gzip
import json
import os
import tempfile
import threading
import time

from . import aloc, mock_data, supa
from .config import OFFLINE_PACK_TARGET, demo_mode, iso, parse_iso, to_ms, utcnow

TTL_SECONDS = 30 * 24 * 3600      # a pack is rebuilt at most once a month per subject (saves ALOC credits)
_locks = {}                       # one lock per subject, so a slow Mathematics build never blocks Biology
_locks_guard = threading.Lock()
_memory = {}                      # subject -> (built_at_seconds, bundle_bytes)


def _lock_for(subject):
    with _locks_guard:
        return _locks.setdefault(subject, threading.Lock())


def _file(subject):
    return os.path.join(tempfile.gettempdir(), "oa_packs", f"{subject}.json.gz")


def _slim(question):
    """Only what the exam screen needs. Pictures are left out because they would not load offline."""
    return {k: question[k] for k in ("id", "subject", "question", "options", "answer", "topic", "year", "difficulty", "passage")
            if question.get(k) not in (None, "")}


def _build(subject):
    if aloc.has_key():
        questions, source = [_slim(q) for q in aloc.fetch_pack(subject, OFFLINE_PACK_TARGET)], "aloc"
        if not questions:
            raise RuntimeError("ALOC sent no questions for " + subject)
    else:
        questions, source = [_slim(q) for q in mock_data.mock_questions(subject, None, None, 15)], "mock"
    bundle = {"subject": subject, "source": source, "count": len(questions), "builtAt": to_ms(utcnow()), "questions": questions}
    return gzip.compress(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), compresslevel=6)


# ----------------------------- Supabase copy (so a restart does not cost credits again) -----------------------------
def _db_load(subject):
    if demo_mode():
        return None
    try:
        row = supa.select_one("offline_packs", "bundle,built_at,source", [("subject", "eq." + subject)])
    except supa.SupabaseError:
        return None                                     # table not created yet: just build it
    if not row or row.get("source") != "aloc":
        return None
    built = parse_iso(row["built_at"]).timestamp()
    if time.time() - built > TTL_SECONDS:
        return None
    return base64.b64decode(row["bundle"]), built


def _db_save(subject, data):
    if demo_mode():
        return
    try:
        supa.upsert("offline_packs", {"subject": subject, "source": "aloc", "bundle": base64.b64encode(data).decode("ascii"),
                                      "built_at": iso(utcnow())}, "subject")
    except supa.SupabaseError:
        pass


def get_bundle(subject):
    """The gzip-compressed JSON bundle for a subject."""
    now = time.time()
    with _lock_for(subject):
        hit = _memory.get(subject)
        if hit and now - hit[0] < TTL_SECONDS:
            return hit[1]
        saved = _db_load(subject)
        if saved:
            _memory[subject] = (saved[1], saved[0])
            return saved[0]
        path = _file(subject)
        try:
            if aloc.has_key() and os.path.exists(path) and now - os.path.getmtime(path) < TTL_SECONDS:
                with open(path, "rb") as handle:
                    data = handle.read()
                _memory[subject] = (os.path.getmtime(path), data)
                return data
        except OSError:
            pass
        data = _build(subject)
        _memory[subject] = (now, data)
        if aloc.has_key():
            _db_save(subject, data)
            try:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "wb") as handle:
                    handle.write(data)
            except OSError:
                pass
        return data
