"""UTC time helpers. All timestamps are stored and returned as ISO 8601 strings ending in 'Z'."""

from datetime import datetime, timezone

_FORMAT = "%Y-%m-%dT%H:%M:%SZ"


def utcnow() -> datetime:
    """Current UTC time, truncated to whole seconds.

    Always call this as `timeutils.utcnow()` (not `from ... import utcnow`) so tests
    can monkeypatch it to simulate time passing.
    """
    return datetime.now(timezone.utc).replace(microsecond=0)


def to_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime(_FORMAT)


def parse_iso(value: str) -> datetime:
    return datetime.strptime(value, _FORMAT).replace(tzinfo=timezone.utc)
