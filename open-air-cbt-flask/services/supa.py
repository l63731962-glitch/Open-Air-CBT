"""
Talking to Supabase with plain `requests` (no Supabase library needed).

Supabase gives us two web APIs:
  * the database API (PostgREST):  {SUPABASE_URL}/rest/v1/<table>
  * the login API (GoTrue):        {SUPABASE_URL}/auth/v1/...

Filters are written the PostgREST way, as a list of (column, "operator.value") pairs, for example:
    [("user_id", "eq.123"), ("day", "gte.2026-11-01")]
"""
from urllib.parse import urlparse

import requests

from .config import env


class SupabaseError(Exception):
    """Raised when Supabase answers with an error or cannot be reached."""


_session = requests.Session()   # re-uses the connection, which makes requests faster
_session.headers["Accept-Encoding"] = "gzip, deflate"   # plain formats only, so the reply is always readable
TIMEOUT = 15                    # seconds


def _base():
    """The Supabase address, cleaned up. It must look like https://abcdefgh.supabase.co (nothing after .co)."""
    url = env("SUPABASE_URL").strip().strip("\"'").rstrip("/")
    if url and not url.startswith(("http://", "https://")):
        url = "https://" + url
    host = urlparse(url).hostname or ""
    if url.startswith("http://") and host not in ("localhost", "127.0.0.1"):
        url = "https://" + url[len("http://"):]          # hosted Supabase is https only
    for tail in ("/rest/v1", "/auth/v1"):                # people sometimes paste the API address by mistake
        if url.endswith(tail):
            url = url[: -len(tail)].rstrip("/")
    return url


def _headers(key, extra=None):
    """Every request needs the key in an 'apikey' header. Old-style keys (they start with 'eyJ') also go in 'Authorization'."""
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key
    if extra:
        headers.update(extra)
    return headers


def _service_key():
    return env("SUPABASE_SERVICE_ROLE_KEY")


def _send(method, path, key, params=None, json_body=None, extra_headers=None):
    url = _base() + path
    try:
        response = _session.request(method, url, params=params, json=json_body,
                                    headers=_headers(key, extra_headers), timeout=TIMEOUT,
                                    allow_redirects=False)
    except requests.RequestException as error:
        raise SupabaseError(f"Could not reach Supabase: {error}")
    return response


def _describe(response):
    """One line that says what Supabase really sent back. Safe to print: it never contains a key."""
    host = urlparse(response.request.url).netloc if response.request is not None else "?"
    kind = response.headers.get("Content-Type", "none")
    where = f", redirected to {response.headers['Location'][:120]}" if response.headers.get("Location") else ""
    snippet = response.text[:200].replace("\n", " ")
    return f"status {response.status_code} from {host}, content-type {kind}{where}, body starts: {snippet!r}"


def _check(response, what):
    if response.status_code >= 400:
        raise SupabaseError(f"Supabase {what} failed ({response.status_code}): {response.text[:300]}")
    if 300 <= response.status_code < 400:
        raise SupabaseError(f"Supabase {what} was redirected, so SUPABASE_URL is probably wrong: {_describe(response)}")


def _json(response, what):
    """Return the JSON body, or raise a clear SupabaseError (never a bare JSONDecodeError) when it is not JSON."""
    try:
        return response.json()
    except ValueError:
        raise SupabaseError(f"Supabase {what} did not send JSON, so SUPABASE_URL or the key is probably wrong: {_describe(response)}")


def _filter_list(filters):
    """Accept a dict or a list of pairs and return a list of pairs."""
    if not filters:
        return []
    if isinstance(filters, dict):
        return list(filters.items())
    return list(filters)


# ---------------------------------------------------------------------------
# Database: read
# ---------------------------------------------------------------------------
def select(table, columns="*", filters=None, order=None, limit=None):
    """Read rows. Returns a list of dicts. order example: 'paid_at.desc'."""
    params = [("select", columns)] + _filter_list(filters)
    if order:
        params.append(("order", order))
    if limit:
        params.append(("limit", str(limit)))
    response = _send("GET", "/rest/v1/" + table, _service_key(), params=params)
    _check(response, f"read from {table}")
    return _json(response, f"read from {table}")


def select_one(table, columns="*", filters=None):
    """Read one row (or None if there is no match)."""
    rows = select(table, columns, filters, limit=1)
    return rows[0] if rows else None


def count(table, filters=None):
    """How many rows match? (Supabase sends the number back in the Content-Range header.)"""
    params = [("select", "*")] + _filter_list(filters)
    response = _send("GET", "/rest/v1/" + table, _service_key(), params=params,
                     extra_headers={"Prefer": "count=exact", "Range-Unit": "items", "Range": "0-0"})
    _check(response, f"count in {table}")
    content_range = response.headers.get("Content-Range", "")     # looks like '0-0/42' or '*/0'
    total = content_range.split("/")[-1]
    return int(total) if total.isdigit() else 0


# ---------------------------------------------------------------------------
# Database: write
# ---------------------------------------------------------------------------
def upsert(table, rows, on_conflict, ignore_duplicates=False):
    """Insert rows; if a row with the same `on_conflict` column exists, update it (or skip it if ignore_duplicates)."""
    if isinstance(rows, dict):
        rows = [rows]
    resolution = "ignore-duplicates" if ignore_duplicates else "merge-duplicates"
    response = _send("POST", "/rest/v1/" + table, _service_key(), params=[("on_conflict", on_conflict)],
                     json_body=rows, extra_headers={"Prefer": f"resolution={resolution},return=minimal"})
    _check(response, f"save to {table}")


def update(table, filters, values):
    response = _send("PATCH", "/rest/v1/" + table, _service_key(), params=_filter_list(filters),
                     json_body=values, extra_headers={"Prefer": "return=minimal"})
    _check(response, f"update {table}")


def delete(table, filters):
    response = _send("DELETE", "/rest/v1/" + table, _service_key(), params=_filter_list(filters),
                     extra_headers={"Prefer": "return=minimal"})
    _check(response, f"delete from {table}")


def rpc(function_name, args=None):
    """Call a database function (the ones created in supabase/schema.sql). Returns its result."""
    response = _send("POST", "/rest/v1/rpc/" + function_name, _service_key(), json_body=args or {})
    _check(response, f"function {function_name}")
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Login API (we only use it to create and check the 6-digit codes)
# ---------------------------------------------------------------------------
def create_login_code(email):
    """Ask Supabase for a 6-digit code for this email. Returns the code, or None if it failed."""
    response = _send("POST", "/auth/v1/admin/generate_link", _service_key(),
                     json_body={"type": "magiclink", "email": email})
    _check(response, "generate_link")
    data = _json(response, "generate_link")
    if not isinstance(data, dict):
        raise SupabaseError(f"generate_link sent something unexpected: {_describe(response)}")
    code = data.get("email_otp") or (data.get("properties") or {}).get("email_otp")
    if not code:
        raise SupabaseError(f"generate_link worked but had no email_otp. Keys it sent: {sorted(data.keys())}")
    return str(code)


def check_login_code(email, code):
    """Check a 6-digit code. Returns the user dict (with 'id' and 'email') or None if the code is wrong or expired."""
    response = _send("POST", "/auth/v1/verify", env("SUPABASE_ANON_KEY"),
                     json_body={"type": "email", "email": email, "token": code})
    if response.status_code >= 400:
        return None
    _check(response, "verify code")
    data = _json(response, "verify code")
    user = data.get("user") if isinstance(data, dict) else None
    if not user or not user.get("id"):
        return None
    return user
