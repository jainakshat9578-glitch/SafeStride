"""Single integration point between the backend and the safety module.

The backend never contains safety logic of its own. It calls `assess()`, which:

  1. Imports `calculate_safety_score` from `safety/engine.py` (owned by Member 3), and
  2. if that module does not exist yet (or misbehaves), uses `_temporary_fallback()`.

>>> TO FINISH INTEGRATION <<<
  Once safety/engine.py exists and exposes `calculate_safety_score(journey_data, checkins) -> dict`
  (signature from API_CONTRACT.md section 6), no backend change is needed. The adapter picks it
  up on the next server start and `assessment_source` in /safety responses flips from
  "temporary_fallback" to "safety_engine". After that, delete the whole TEMPORARY FALLBACK
  section at the bottom of this file and the FALLBACK_* settings in config.py.

Inputs passed to the engine:
  journey_data: every column of the journeys row, plus "evaluated_at" (ISO 8601 UTC "now").
                Engines should use evaluated_at instead of reading the clock themselves.
  checkins:     list of check-in dicts, oldest first.
Output the backend reads from the engine's dict:
  required: safety_score (0-100), risk_score (0-100), detected_anomalies (list), escalation_level (0-3)
  optional: risk_level ("low"|"medium"|"high"), recommended_action (str),
            next_escalation_at (ISO 8601 UTC string)
"""

import importlib
import logging
import math
from dataclasses import dataclass
from datetime import timedelta
from typing import Callable, Optional

from . import config, timeutils

logger = logging.getLogger("safestride")


@dataclass
class Assessment:
    safety_score: int
    risk_score: int
    risk_level: str
    escalation_level: int
    detected_anomalies: list[dict]
    recommended_action: str
    source: str  # "safety_engine" or "temporary_fallback"
    next_escalation_at: Optional[str] = None


# --------------------------------------------------------------------------- engine loading

_engine_fn: Optional[Callable] = None
_engine_checked = False


def _load_engine() -> Optional[Callable]:
    """Import the real engine once. Returns None if it is not available yet."""
    global _engine_fn, _engine_checked
    if _engine_checked:
        return _engine_fn
    _engine_checked = True
    try:
        module = importlib.import_module("safety.engine")
        fn = getattr(module, "calculate_safety_score")
        if not callable(fn):
            raise TypeError("safety.engine.calculate_safety_score is not callable")
        _engine_fn = fn
        logger.info("Safety engine loaded from safety/engine.py")
    except ModuleNotFoundError as exc:
        # Only "safety" / "safety.engine" missing is expected; a missing dependency
        # INSIDE the engine should be loud.
        if exc.name in ("safety", "safety.engine"):
            logger.warning("safety/engine.py not found. Using TEMPORARY FALLBACK safety assessment.")
        else:
            logger.error("safety.engine failed to import (missing %s). Using fallback.", exc.name)
    except Exception:
        logger.exception("safety.engine could not be loaded. Using TEMPORARY FALLBACK assessment.")
    return _engine_fn


def _risk_level(risk_score: int) -> str:
    """Bands from API_CONTRACT.md: low 0-30, medium 31-60, high 61-100."""
    if risk_score <= 30:
        return "low"
    if risk_score <= 60:
        return "medium"
    return "high"


_DEFAULT_ACTIONS = {
    0: "Journey is on track. Keep checking in at the scheduled times.",
    1: "A check-in is due soon. Tap 'I am safe' when you can.",
    2: "Check in now to confirm you are safe.",
    3: "Check-in is overdue. Contact the trusted contact now, or tap 'I am safe' if you are fine.",
}


def _clamp(value, low: int, high: int) -> int:
    return max(low, min(high, int(value)))


def _normalize(raw: dict) -> Assessment:
    """Validate the engine's dict. Raises KeyError/TypeError/ValueError if it is malformed."""
    safety_score = _clamp(raw["safety_score"], 0, 100)
    risk_score = _clamp(raw["risk_score"], 0, 100)
    escalation_level = _clamp(raw["escalation_level"], 0, 3)
    anomalies = [
        {
            "type": str(a.get("type", "unknown")),
            "severity": str(a.get("severity", "low")),
            "description": str(a.get("description", "")),
            "detected_at": a.get("detected_at"),
        }
        for a in raw["detected_anomalies"]
    ]
    return Assessment(
        safety_score=safety_score,
        risk_score=risk_score,
        risk_level=raw.get("risk_level") or _risk_level(risk_score),
        escalation_level=escalation_level,
        detected_anomalies=anomalies,
        recommended_action=raw.get("recommended_action") or _DEFAULT_ACTIONS[escalation_level],
        source="safety_engine",
        next_escalation_at=raw.get("next_escalation_at"),
    )


def assess(journey: dict, checkins: list[dict]) -> Assessment:
    """Assess a journey right now. Never raises; falls back if the engine fails."""
    now = timeutils.utcnow()
    engine = _load_engine()
    if engine is not None:
        try:
            # grace_period_minutes keeps the engine's "overdue" rule identical to the one
            # the backend uses when it records an escalation (config.GRACE_PERIOD_MINUTES).
            raw = engine(
                {**journey, "evaluated_at": timeutils.to_iso(now), "grace_period_minutes": config.GRACE_PERIOD_MINUTES},
                checkins,
            )
            return _normalize(raw)
        except Exception:
            # A bug in the engine must not take the whole API down during a demo.
            logger.exception("safety.engine.calculate_safety_score failed. Using fallback for this request.")
    return _temporary_fallback(journey, checkins, now)


# =========================================================================== TEMPORARY FALLBACK
# Everything below exists only until safety/engine.py is available. DELETE IT AFTER INTEGRATION.
# It is deliberately simple and is not a substitute for the real engine.
# ==============================================================================================

_BATTERY_LOW = 20
_BATTERY_CRITICAL = 10
_ROUTE_DEVIATION_METERS = 500
_LATE_ARRIVAL_MINUTES = 15


def _distance_to_route_m(lat: float, lon: float, journey: dict) -> float:
    """Distance from a point to the straight start->destination segment, in meters.

    Uses a flat-earth approximation around the point, accurate to well under 1% at
    walking distances. The straight line is a crude stand-in for a real route.
    """
    r = 6_371_000.0
    cos_lat = math.cos(math.radians(lat))

    def to_xy(p_lat: float, p_lon: float) -> tuple[float, float]:
        return (math.radians(p_lon - lon) * cos_lat * r, math.radians(p_lat - lat) * r)

    ax, ay = to_xy(journey["start_latitude"], journey["start_longitude"])
    bx, by = to_xy(journey["destination_latitude"], journey["destination_longitude"])
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    # t = how far along the segment the point projects (0 = start, 1 = destination)
    t = 0.0 if length_sq == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length_sq))
    return math.hypot(ax + t * dx, ay + t * dy)


def _temporary_fallback(journey: dict, checkins: list[dict], now) -> Assessment:
    anomalies: list[dict] = []
    risk = 0
    now_iso = timeutils.to_iso(now)
    active = journey["status"] == "active"

    def add(kind: str, severity: str, points: int, description: str) -> None:
        nonlocal risk
        risk += points
        anomalies.append({"type": kind, "severity": severity, "description": description, "detected_at": now_iso})

    # Overdue check-in (only meaningful while the journey is active)
    minutes_overdue = 0
    if active and journey["next_checkin"]:
        due = timeutils.parse_iso(journey["next_checkin"])
        minutes_overdue = int((now - due).total_seconds() // 60)
        if minutes_overdue > config.GRACE_PERIOD_MINUTES:
            add("missed_checkin", "high", 40,
                f"Check-in is {minutes_overdue} minutes overdue (grace period {config.GRACE_PERIOD_MINUTES} min).")
    if journey["missed_checkins"] > 0:
        add("missed_checkin", "medium", min(30, 10 * journey["missed_checkins"]),
            f"{journey['missed_checkins']} earlier check-in(s) arrived after the grace period.")

    latest = checkins[-1] if checkins else None
    if latest:
        battery = latest.get("battery_level")
        if battery is not None and battery < _BATTERY_CRITICAL:
            add("battery_low", "high", 25, f"Battery critically low at {battery}%.")
        elif battery is not None and battery < _BATTERY_LOW:
            add("battery_low", "medium", 15, f"Battery level is below {_BATTERY_LOW}% ({battery}%).")
        if latest.get("network_available") is False:
            add("network_unavailable", "medium", 15, "Device reported no network at the last check-in.")
        if latest.get("latitude") is not None and latest.get("longitude") is not None:
            off = _distance_to_route_m(latest["latitude"], latest["longitude"], journey)
            if off > _ROUTE_DEVIATION_METERS:
                add("route_deviation", "high", 25,
                    f"Last check-in was about {round(off)} m from the direct route.")

    if active:
        late_by = (now - timeutils.parse_iso(journey["expected_arrival"])).total_seconds() / 60
        if late_by > _LATE_ARRIVAL_MINUTES:
            add("time_deviation", "medium", 15,
                f"Journey is {int(late_by)} minutes past the expected arrival time.")

    risk = _clamp(risk, 0, 100)

    # Escalation ladder: 0 normal, 1 reminder, 2 warning, 3 trusted-contact escalation.
    level = 0
    if active and journey["next_checkin"]:
        if minutes_overdue > config.GRACE_PERIOD_MINUTES + config.FALLBACK_CONTACT_AFTER_MINUTES:
            level = 3
        elif minutes_overdue > config.GRACE_PERIOD_MINUTES:
            level = 2
        elif minutes_overdue >= -config.FALLBACK_REMINDER_LEAD_MINUTES:
            level = 1
    if risk > 60:
        level = max(level, 3)
    elif risk > 30:
        level = max(level, 2)

    # When the next escalation step is expected, if the check-in stays overdue.
    next_escalation_at = None
    if active and journey["next_checkin"] and level < 3:
        due = timeutils.parse_iso(journey["next_checkin"])
        step = config.GRACE_PERIOD_MINUTES + (config.FALLBACK_CONTACT_AFTER_MINUTES if level == 2 else 0)
        candidate = due + timedelta(minutes=step)
        if candidate > now:
            next_escalation_at = timeutils.to_iso(candidate)

    return Assessment(
        safety_score=100 - risk,
        risk_score=risk,
        risk_level=_risk_level(risk),
        escalation_level=level,
        detected_anomalies=anomalies,
        recommended_action=_DEFAULT_ACTIONS[level],
        source="temporary_fallback",
        next_escalation_at=next_escalation_at,
    )
