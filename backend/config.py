"""Runtime configuration, read from environment variables (optionally via a .env file)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv

# Looks for a .env file starting in backend/ and walking up to the repo root.
load_dotenv()

logger = logging.getLogger("safestride")

APP_NAME = "SafeStride"
APP_VERSION = "1.0.0"

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "data" / "safestride.db"


def _int_env(name: str, default: int) -> int:
    """Read a non-negative integer env var, falling back to the default if unset or invalid."""
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        logger.warning("Ignoring invalid %s=%r; using %d", name, raw, default)
        return default
    if value < 0:
        logger.warning("Ignoring negative %s=%d; using %d", name, value, default)
        return default
    return value


def db_path() -> Path:
    """Database location. Read on every call so tests can point it at a temp file."""
    raw = os.getenv("SAFESTRIDE_DB_PATH")
    return Path(raw) if raw else DEFAULT_DB_PATH


# Minutes after a check-in's due time before it is treated as missed.
GRACE_PERIOD_MINUTES = _int_env("GRACE_PERIOD_MINUTES", 5)

# Used ONLY by the temporary fallback assessor in safety_adapter.py.
FALLBACK_REMINDER_LEAD_MINUTES = _int_env("FALLBACK_REMINDER_LEAD_MINUTES", 2)
FALLBACK_CONTACT_AFTER_MINUTES = _int_env("FALLBACK_CONTACT_AFTER_MINUTES", 10)

# Any port on localhost / 127.0.0.1 is allowed so a static dev server (Live Server,
# `python -m http.server`, Vite) works without configuration.
CORS_ORIGIN_REGEX = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
CORS_EXTRA_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
