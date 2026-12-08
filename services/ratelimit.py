"""
A tiny "slow down" guard that lives in memory (fine for one Render server).

allow("code:ada@gmail.com", 3, 600)  ->  True if this key has been used fewer than 3 times in the last 600 seconds.
"""
import threading
import time

_hits = {}                 # key -> list of times (in seconds) when it was used
_lock = threading.Lock()


def allow(key, max_hits, window_seconds):
    now = time.time()
    with _lock:
        recent = [t for t in _hits.get(key, []) if now - t < window_seconds]
        if len(recent) >= max_hits:
            _hits[key] = recent
            return False
        recent.append(now)
        _hits[key] = recent
        # Now and then, forget keys nobody has used for a while so memory stays small.
        if len(_hits) > 5000:
            for old_key in [k for k, v in _hits.items() if not v or now - v[-1] > window_seconds]:
                del _hits[old_key]
        return True
