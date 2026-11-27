import requests

from .config import env


class SupabaseError(Exception):
    """Raised when Supabase answers with an error or cannot be reached."""


_session = requests.Session()
TIMEOUT = 15


def _base():
    return env("SUPABASE_URL").strip().rstrip("/")


def _headers(key, extra=None):
    key = (key or "").strip()
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = "Bearer " + key
    if extra:
        headers.update(extra)
    return headers


def _service_key():
    return env("SUPABASE_SERVICE_ROLE_KEY").strip()


def _send(method, path, key, params=None, json_body=None, extra_headers=None):
    url = _base() + path
    try:
        response = _session.request(
            method,
            url,
            params=params,
            json=json_body,
            headers=_headers(key, extra_headers),
            timeout=TIMEOUT,
        )
    except requests.RequestException as error:
        raise SupabaseError(f"Could not reach Supabase: {error}")
    return response


def _check(response, what):
    if response.status_code >= 400:
        raise SupabaseError(f"Supabase {what} failed ({response.status_code}): {response.text[:300]}")


def _filter_list(filters):
    if not filters:
        return []
    if isinstance(filters, dict):
        return list(filters.items())
    return list(filters)


def select(table, columns="*", filters=None, order=None, limit=None):
    params = [("select", columns)] + _filter_list(filters)
    if order:
        params.append(("order", order))
    if limit:
        params.append(("limit", str(limit)))
    response = _send("GET", "/rest/v1/" + table, _service_key(), params=params)
    _check(response, f"read from {table}")
    return response.json()


def select_one(table, columns="*", filters=None):
    rows = select(table, columns, filters, limit=1)
    return rows[0] if rows else None


def count(table, filters=None):
    params = [("select", "*")] + _filter_list(filters)
    response = _send(
        "GET",
        "/rest/v1/" + table,
        _service_key(),
        params=params,
        extra_headers={"Prefer": "count=exact", "Range-Unit": "items", "Range": "0-0"},
    )
    _check(response, f"count in {table}")
    content_range = response.headers.get("Content-Range", "")
    total = content_range.split("/")[-1]
    return int(total) if total.isdigit() else 0


def upsert(table, rows, on_conflict, ignore_duplicates=False):
    if isinstance(rows, dict):
        rows = [rows]
    resolution = "ignore-duplicates" if ignore_duplicates else "merge-duplicates"
    response = _send(
        "POST",
        "/rest/v1/" + table,
        _service_key(),
        params=[("on_conflict", on_conflict)],
        json_body=rows,
        extra_headers={"Prefer": f"resolution={resolution},return=minimal"},
    )
    _check(response, f"save to {table}")


def update(table, filters, values):
    response = _send(
        "PATCH",
        "/rest/v1/" + table,
        _service_key(),
        params=_filter_list(filters),
        json_body=values,
        extra_headers={"Prefer": "return=minimal"},
    )
    _check(response, f"update {table}")


def delete(table, filters):
    response = _send(
        "DELETE",
        "/rest/v1/" + table,
        _service_key(),
        params=_filter_list(filters),
        extra_headers={"Prefer": "return=minimal"},
    )
    _check(response, f"delete from {table}")


def rpc(function_name, args=None):
    response = _send("POST", "/rest/v1/rpc/" + function_name, _service_key(), json_body=args or {})
    _check(response, f"function {function_name}")
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None


def create_login_code(email):
    response = _send(
        "POST",
        "/auth/v1/admin/generate_link",
        _service_key(),
        json_body={"type": "magiclink", "email": email},
    )
    if response.status_code >= 400:
        raise SupabaseError(f"generate_link failed ({response.status_code}): {response.text[:300]}")
    if not response.text.strip():
        raise SupabaseError(f"Empty response from Supabase ({response.status_code}) at {response.url}")
    data = response.json()
    code = data.get("email_otp") or (data.get("properties") or {}).get("email_otp")
    return code


def check_login_code(email, code):
    response = _send(
        "POST",
        "/auth/v1/verify",
        env("SUPABASE_ANON_KEY").strip(),
        json_body={"type": "email", "email": email, "token": code},
    )
    if response.status_code >= 400:
        return None
    data = response.json()
    user = data.get("user")
    if not user or not user.get("id"):
        return None
    return user
