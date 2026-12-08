"""
Settings, constants and small time helpers.

Everything that comes from environment variables (the "Environment" tab on Render)
is read in this file, so you only have to look here to see what the app needs.
"""
import math
import os
import re
from datetime import datetime, timedelta, timezone

# ---------------------------------------------------------------------------
# Product settings. To change the price, change PRICE_NGN and nothing else.
# ---------------------------------------------------------------------------
PRICE_NGN = 5000                  # one-time payment: pay once, use forever
PRICE_KOBO = PRICE_NGN * 100      # Paystack counts in kobo (100 kobo = N1), so this is 500000
FREE_QUESTIONS_PER_SUBJECT = 10   # free demo: this many free questions in each subject
PAYSTACK_CHANNELS = ["card", "bank_transfer", "ussd"]   # ways to pay on the Paystack page

# The exact sentence shown everywhere the price is mentioned.
PRICE_LINE = f"\u20a6{PRICE_NGN:,} One-Time Payment \u2014 Pay Once, Use Forever (No Monthly Fees)"

# TOKLAK Pro: an optional monthly pass ON TOP of the lifetime activation (score target, predictor, guarantee,
# parent report, Saturday National Mock, unlimited AI). To change the price, change PRO_PRICE_NGN.
PRO_PRICE_NGN = 2000
PRO_PRICE_KOBO = PRO_PRICE_NGN * 100
PRO_DAYS = 30                     # one payment (or one Pro key) = this many days of Pro
PRO_FAIR_USE_PER_DAY = 100        # "unlimited" AI for Pro still stops at this many theory markings a day (protects your AI bill from abuse)
GUARANTEE_WEEKS = 4               # "Improve or next month is free": the student must do...
GUARANTEE_MOCKS_PER_WEEK = 3      # ...at least this many full JAMB mocks in EACH of those weeks
NATIONAL_OPEN_HOUR = 10           # Saturday National Mock: students may START between 10:00 and 20:00 (Nigerian time)
NATIONAL_CLOSE_HOUR = 20
NATIONAL_SECONDS = 7200           # 2 hours, like the real UTME


# ---------------------------------------------------------------------------
# Environment variables
# ---------------------------------------------------------------------------
def env(name, default=""):
    """Read an environment variable, trimmed. Returns `default` when it is missing or empty."""
    value = os.environ.get(name)
    if value is None:
        return default
    value = value.strip()
    return value if value else default


def admin_emails():
    """The owners' emails. ADMIN_EMAIL can hold several, separated by commas. Only these accounts can open /admin."""
    raw = env("ADMIN_EMAIL", "anyanwumichael1800@gmail.com")
    return [e.strip().lower() for e in raw.split(",") if e.strip()]


def admin_email():
    """The main owner's email (the first one in ADMIN_EMAIL). The daily report email goes here."""
    return admin_emails()[0]


def is_admin_email(email):
    return bool(email) and email.strip().lower() in admin_emails()


def supabase_configured():
    """True when all three Supabase keys are set."""
    return bool(env("SUPABASE_URL") and env("SUPABASE_ANON_KEY") and env("SUPABASE_SERVICE_ROLE_KEY"))


def demo_mode():
    """Local preview only: needs DEMO_MODE=true AND no Supabase keys. Never set DEMO_MODE on Render."""
    return env("DEMO_MODE") == "true" and not supabase_configured()


def is_dev():
    """True on your own computer (demo mode or FLASK_DEBUG=1). Used to print emails to the screen instead of sending."""
    return demo_mode() or env("FLASK_DEBUG").lower() in ("1", "true")


# ---------------------------------------------------------------------------
# AI (tutor explanations + WAEC theory grader). OpenAI is used when OPENAI_API_KEY is set, otherwise Gemini.
# ---------------------------------------------------------------------------
THEORY_FREE_TRIALS = 1            # unactivated students: this many theory markings in total
THEORY_DAILY_LIMIT = 15           # activated students: this many theory markings per day
BATTLE_QUESTIONS = 10             # questions in a 1v1 speed battle
BATTLE_SECONDS = 180              # 3 minutes
OFFLINE_PACK_TARGET = 200         # questions we try to put in one offline subject pack (stops asking ALOC once reached)
try:
    AI_QUESTION_CALLS_PER_DAY = max(0, int(os.environ.get("AI_QUESTION_CALLS_PER_DAY", "300")))   # most AI calls (writing + checking) per day to fill gaps in the real question bank
except ValueError:
    AI_QUESTION_CALLS_PER_DAY = 300


def openai_key():
    return env("OPENAI_API_KEY")


def gemini_key():
    return env("GEMINI_API_KEY")


def openai_model():
    """Any OpenAI chat model that accepts images. Change it with OPENAI_MODEL if you want a stronger one."""
    return env("OPENAI_MODEL", "gpt-4o-mini")


def gemini_model():
    return env("GEMINI_MODEL", "gemini-2.5-flash")


def ai_provider():
    """'openai', 'gemini' or '' (no AI key set)."""
    if openai_key():
        return "openai"
    if gemini_key():
        return "gemini"
    return ""


def app_url():
    """The public address of the site, without a trailing slash."""
    return env("APP_URL", "http://localhost:5000").rstrip("/")


def _pick(value, allowed, default):
    value = (value or "").lower()
    return value if value in allowed else default


def _positive_number(value, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if number > 0 else default


def server_config():
    """Which plans you are on (used by the cost meter). Update the env variables when you upgrade."""
    return {
        "renderPlan": _pick(env("RENDER_PLAN"), ("free", "starter", "standard", "pro"), "free"),
        "workspace": _pick(env("RENDER_WORKSPACE"), ("hobby", "pro"), "hobby"),
        "resendPlan": _pick(env("RESEND_PLAN"), ("free", "pro", "pro100"), "free"),
        "supabasePlan": _pick(env("SUPABASE_PLAN"), ("free", "pro"), "free"),
        "usdNgn": _positive_number(env("USD_NGN_RATE"), 1500),
        "alocNgnPerCall": _positive_number(env("ALOC_COST_NGN_PER_CALL"), 0),
    }


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------
def js_round(x):
    """Round like JavaScript's Math.round (halves go up). Python's own round() rounds halves to even."""
    return int(math.floor(x + 0.5))


def utcnow():
    return datetime.now(timezone.utc)


def iso(dt):
    """Datetime -> '2026-11-26T21:30:00.000Z' (the format Supabase filters like)."""
    dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (dt.microsecond // 1000)


def parse_iso(text):
    """Supabase timestamp text -> aware datetime. Works on any Python 3.9+ (handles 'Z' and long fractions)."""
    text = str(text).strip().replace("Z", "+00:00").replace(" ", "T")
    match = re.match(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(.*)$", text)
    if not match:
        return datetime.fromisoformat(text)
    base, fraction, zone = match.groups()
    fraction = ((fraction or ".0")[1:] + "000000")[:6]
    zone = zone or "+00:00"
    if re.match(r"^[+-]\d{2}$", zone):
        zone += ":00"
    return datetime.fromisoformat(f"{base}.{fraction}{zone}")


def to_ms(dt):
    """Datetime -> milliseconds since 1970 (what JavaScript's Date.getTime() gives)."""
    return int(dt.timestamp() * 1000)


# Nigeria has no daylight saving, so West Africa Time is always UTC+1.
WAT = timezone(timedelta(hours=1))


def format_date(value, long_month=False, with_year=True):
    """'2026-11-26T...' -> '26 Nov 2026' (or '26 November 2026'), shown in Nigerian time."""
    dt = value if isinstance(value, datetime) else parse_iso(value)
    dt = dt.astimezone(WAT)
    month = dt.strftime("%B" if long_month else "%b")
    return f"{dt.day} {month} {dt.year}" if with_year else f"{dt.day} {month}"


def number_with_commas(n):
    """5000 -> '5,000'. Whole numbers only show decimals if they have some."""
    if float(n).is_integer():
        return f"{int(n):,}"
    return f"{n:,.2f}".rstrip("0").rstrip(".")


def naira_text(n):
    """5000 -> '₦5,000' (rounded to whole naira)."""
    return "₦" + f"{js_round(n):,}"


def week_start(dt=None):
    """The Monday (Nigerian time) of the week that contains `dt` (default: now), as a date."""
    dt = (dt or utcnow()).astimezone(WAT)
    return (dt - timedelta(days=dt.weekday())).date()


def start_of_today_wat():
    """Midnight tonight-so-far in Nigerian time, as an aware datetime (used for the daily limits)."""
    now = utcnow().astimezone(WAT)
    return now.replace(hour=0, minute=0, second=0, microsecond=0)
