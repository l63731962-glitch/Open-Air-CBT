"""
Usage counters and "who is online right now".

* track("api_requests") adds one to a counter. Counters are gathered in memory and saved to
  Supabase every 30 seconds (one small call per counter), so the app stays fast.
* touch(user_id, state) is called by the heartbeat the app sends every ~45 seconds.
  One row per student, so a student on a phone and a laptop counts as ONE live user.
  "Live" means a heartbeat in the last 100 seconds. Students on /admin are not counted.
"""
import atexit
import threading
import time

from . import supa
from .config import demo_mode, iso, supabase_configured, utcnow
from datetime import timedelta

LIVE_WINDOW_SECONDS = 100

_lock = threading.Lock()
_waiting = {}            # counters waiting to be saved: key -> amount
_demo_sums = {}          # counters when there is no Supabase (local preview)
_demo_max = {}
_presence = {}           # local preview only: user_id -> (time, state)
_flusher_started = False
_last_peak = 0.0


# ----------------------------- counters -----------------------------
def track(key, by=1):
    """Add `by` to the counter called `key` (for example "api_requests")."""
    global _flusher_started
    if not by:
        return
    if not supabase_configured():
        with _lock:
            _demo_sums[key] = _demo_sums.get(key, 0) + by
        return
    with _lock:
        _waiting[key] = _waiting.get(key, 0) + by
        if not _flusher_started:
            _flusher_started = True
            threading.Thread(target=_flush_loop, daemon=True).start()
            atexit.register(flush)


def _flush_loop():
    while True:
        time.sleep(30)
        flush()


def flush():
    """Save the waiting counters to Supabase."""
    if not supabase_configured():
        return
    with _lock:
        items = list(_waiting.items())
        _waiting.clear()
    for key, amount in items:
        try:
            supa.rpc("incr_usage", {"p_key": key, "p_by": amount})
        except Exception:
            with _lock:                       # saving failed: keep the amount for the next round
                _waiting[key] = _waiting.get(key, 0) + amount


def record_max(key, value):
    """Remember the biggest value seen today (used for the peak number of live students)."""
    if not supabase_configured():
        _demo_max[key] = max(_demo_max.get(key, 0), value)
        return
    supa.rpc("max_usage", {"p_key": key, "p_val": value})


def demo_counters():
    return dict(_demo_sums), dict(_demo_max)


# ----------------------------- who is online -----------------------------
def touch(user_id, state):
    """Mark this student as online. state is "browsing", "exam" or "admin"."""
    if demo_mode():
        _presence[user_id] = (time.time(), state)
    else:
        supa.upsert("presence", {"user_id": user_id, "last_seen": iso(utcnow()), "state": state}, "user_id")
    maybe_peak()


def live_stats():
    """Returns {"live": how many students are online, "inExam": how many of them are in an exam}."""
    if demo_mode():
        cutoff = time.time() - LIVE_WINDOW_SECONDS
        live = [s for (t, s) in _presence.values() if t > cutoff and s != "admin"]
        return {"live": len(live), "inExam": len([s for s in live if s == "exam"])}
    since = iso(utcnow() - timedelta(seconds=LIVE_WINDOW_SECONDS))
    base = [("last_seen", "gt." + since), ("state", "neq.admin")]
    return {"live": supa.count("presence", base), "inExam": supa.count("presence", base + [("state", "eq.exam")])}


def maybe_peak(force=False):
    """At most once a minute, remember the number of live students if it is a new daily peak."""
    global _last_peak
    if not force and time.time() - _last_peak < 60:
        return
    _last_peak = time.time()

    def work():
        try:
            record_max("peak_live", live_stats()["live"])
        except Exception:
            pass                                # not important enough to crash anything
    threading.Thread(target=work, daemon=True).start()
