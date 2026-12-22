"""Rule-based safety evaluation for SafeStride.

Everything here is deterministic and explainable. There is no machine
learning. There is no continuous tracking: route assessment compares one
checkpoint coordinate supplied by the caller with an expected reference.

Missing information (unknown battery, unknown network, no coordinates) is
reported as "unavailable"/"unknown" and adds nothing to the risk score.

All public functions return JSON-serializable dicts. Datetimes may be passed
as ``datetime`` objects or ISO-8601 strings. Naive and timezone-aware values
must not be mixed in a single comparison (``ValueError``).
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional, Union

DateLike = Union[datetime, str]

# ---------------------------------------------------------------------------
# Configuration defaults
# ---------------------------------------------------------------------------
DEFAULT_GRACE_PERIOD_MINUTES = 10
DEFAULT_APPROACHING_WINDOW_MINUTES = 15
DEFAULT_MAX_DEVIATION_M = 300
DEFAULT_CONFIRMATION_WAIT_MINUTES = 10  # same default as evaluate_escalation
BATTERY_WARNING_MAX = 30  # 15..30 inclusive -> warning
BATTERY_CRITICAL_BELOW = 15  # < 15 -> critical
EARTH_RADIUS_M = 6_371_000.0

# Risk points per anomaly (see evaluate_safety).
SCORE_OVERDUE = 40
SCORE_DEVIATION = 30
SCORE_BATTERY_CRITICAL = 25
SCORE_BATTERY_WARNING = 10
SCORE_OFFLINE = 15
SCORE_MULTIPLE_BONUS = 15  # added when two or more anomalies are present
MEDIUM_THRESHOLD = 25
HIGH_THRESHOLD = 60

# Escalation actions.
ACTION_NORMAL = "normal_monitoring"
ACTION_REMINDER = "checkin_reminder"
ACTION_CONFIRMATION = "contact_confirmation"
ACTION_TRUSTED = "trusted_contact_escalation"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _to_datetime(value: DateLike, name: str) -> datetime:
    """Convert a datetime or ISO-8601 string to ``datetime``."""
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value)
        except ValueError as exc:
            raise ValueError(f"{name} is not a valid ISO-8601 datetime: {value!r}") from exc
    raise ValueError(f"{name} must be a datetime or ISO-8601 string")

def _pair(a: DateLike, b: DateLike, a_name: str, b_name: str) -> tuple[datetime, datetime]:
    """Parse two datetimes and make sure they are comparable."""
    da, db = _to_datetime(a, a_name), _to_datetime(b, b_name)
    if (da.tzinfo is None) != (db.tzinfo is None):
        raise ValueError(f"{a_name} and {b_name} must both be timezone-aware or both naive")
    return da, db

def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)

# ---------------------------------------------------------------------------
# 1. Check-in status
# ---------------------------------------------------------------------------
def evaluate_checkin_status(
    checkin_due_at: DateLike,
    current_time: DateLike,
    grace_period_minutes: float = DEFAULT_GRACE_PERIOD_MINUTES,
    approaching_window_minutes: float = DEFAULT_APPROACHING_WINDOW_MINUTES,
) -> dict:
    """Classify a scheduled check-in.

    * ``on_time``: more than ``approaching_window_minutes`` before the deadline.
    * ``approaching_deadline``: inside that window, through the end of the
      grace period (``due + grace``). A missed deadline is not yet "overdue".
    * ``overdue``: later than ``due + grace``.
    """
    due, now = _pair(checkin_due_at, current_time, "checkin_due_at", "current_time")
    if grace_period_minutes < 0 or approaching_window_minutes < 0:
        raise ValueError("grace and approaching window must be >= 0")
    grace_end = due + timedelta(minutes=grace_period_minutes)
    if now > grace_end:
        status = "overdue"
    elif now >= due - timedelta(minutes=approaching_window_minutes):
        status = "approaching_deadline"
    else:
        status = "on_time"
    minutes_past_due = (now - due).total_seconds() / 60.0
    return {
        "status": status,
        "minutes_past_due": round(minutes_past_due, 2),
        "grace_period_minutes": grace_period_minutes,
        "grace_ends_at": grace_end.isoformat(),
    }

# ---------------------------------------------------------------------------
# 2. Route deviation (checkpoint based)
# ---------------------------------------------------------------------------
def haversine_distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in metres between two WGS-84 points."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))

def _valid_coord(coord: Any) -> bool:
    try:
        lat, lon = coord
    except (TypeError, ValueError):
        return False
    return _is_number(lat) and _is_number(lon) and -90 <= lat <= 90 and -180 <= lon <= 180

def assess_route_deviation(
    current_checkpoint: Optional[tuple],
    expected_reference: Optional[tuple],
    max_deviation_m: float = DEFAULT_MAX_DEVIATION_M,
) -> dict:
    """Compare ONE checkpoint ``(lat, lon)`` with an expected reference point.

    This is a point-in-time check, not continuous route monitoring. Missing or
    invalid coordinates give ``location_unavailable``.
    """
    if not _valid_coord(current_checkpoint) or not _valid_coord(expected_reference):
        return {
            "status": "location_unavailable",
            "distance_m": None,
            "max_deviation_m": max_deviation_m,
            "note": "Checkpoint-based assessment; coordinates missing or invalid.",
        }
    distance = haversine_distance_m(*current_checkpoint, *expected_reference)
    return _route_result(distance, max_deviation_m)

def _route_result(distance_m: Optional[float], max_deviation_m: float) -> dict:
    if not _is_number(distance_m) or distance_m < 0:
        status, distance_m = "location_unavailable", None
    elif distance_m > max_deviation_m:
        status = "deviation_detected"
    else:
        status = "normal"
    return {
        "status": status,
        "distance_m": None if distance_m is None else round(distance_m, 1),
        "max_deviation_m": max_deviation_m,
        "note": "Checkpoint-based assessment, not continuous route monitoring.",
    }

# ---------------------------------------------------------------------------
# 3. Battery
# ---------------------------------------------------------------------------
def assess_battery(battery_level: Optional[float]) -> dict:
    """Classify battery percentage (0-100).

    ``None`` or an invalid value means unavailable (browsers often cannot
    read battery state); it is never treated as low.
    """
    if not _is_number(battery_level) or not 0 <= battery_level <= 100:
        return {"status": "unavailable", "level": None}
    if battery_level < BATTERY_CRITICAL_BELOW:
        status = "critical"
    elif battery_level <= BATTERY_WARNING_MAX:
        status = "warning"
    else:
        status = "normal"
    return {"status": status, "level": battery_level}

# ---------------------------------------------------------------------------
# 4. Connectivity
# ---------------------------------------------------------------------------
def assess_connectivity(network_available: Optional[bool]) -> dict:
    """Classify the device-reported network state.

    ``connected`` only means the device reports a connection. It does not
    guarantee that the SafeStride backend is reachable.
    """
    if network_available is True:
        status = "connected"
    elif network_available is False:
        status = "offline"
    else:
        status = "unknown"
    return {
        "status": status,
        "note": "Device-reported only; backend reachability is not guaranteed.",
    }

# ---------------------------------------------------------------------------
# 5. Risk assessment
# ---------------------------------------------------------------------------
def evaluate_safety(
    checkin_due_at: Optional[DateLike],
    current_time: DateLike,
    battery_level: Optional[float],
    network_available: Optional[bool],
    distance_from_route_m: Optional[float] = None,
    max_deviation_m: float = DEFAULT_MAX_DEVIATION_M,
    grace_period_minutes: float = DEFAULT_GRACE_PERIOD_MINUTES,
    approaching_window_minutes: float = DEFAULT_APPROACHING_WINDOW_MINUTES,
) -> dict:
    """Combine all signals into an explainable risk assessment.

    Points: overdue check-in 40, route deviation 30, critical battery 25,
    offline 15, low battery 10. Two or more anomalies add 15. Score is capped
    at 100. Level: LOW < 25, MEDIUM 25-59, HIGH >= 60. Unavailable or unknown
    inputs add nothing. ``checkin_due_at=None`` means no check-in is scheduled.

    Returns ``risk_level``, ``risk_score``, ``detected_anomalies``,
    ``recommended_action`` and a ``signals`` breakdown.
    """
    anomalies: list[str] = []
    score = 0

    if checkin_due_at is None:
        checkin = {"status": "not_scheduled"}
    else:
        checkin = evaluate_checkin_status(
            checkin_due_at, current_time, grace_period_minutes, approaching_window_minutes
        )
        if checkin["status"] == "overdue":
            anomalies.append("missed_checkin")
            score += SCORE_OVERDUE

    route = _route_result(distance_from_route_m, max_deviation_m)
    if route["status"] == "deviation_detected":
        anomalies.append("route_deviation")
        score += SCORE_DEVIATION

    battery = assess_battery(battery_level)
    if battery["status"] == "critical":
        anomalies.append("battery_critical")
        score += SCORE_BATTERY_CRITICAL
    elif battery["status"] == "warning":
        anomalies.append("battery_low")
        score += SCORE_BATTERY_WARNING

    network = assess_connectivity(network_available)
    if network["status"] == "offline":
        anomalies.append("network_offline")
        score += SCORE_OFFLINE

    if len(anomalies) >= 2:
        score += SCORE_MULTIPLE_BONUS
    score = min(score, 100)

    if score >= HIGH_THRESHOLD:
        level = "HIGH"
    elif score >= MEDIUM_THRESHOLD:
        level = "MEDIUM"
    else:
        level = "LOW"

    return {
        "risk_level": level,
        "risk_score": score,
        "detected_anomalies": anomalies,
        "recommended_action": _recommend(level, anomalies, checkin["status"]),
        "signals": {
            "checkin": checkin["status"],
            "route": route["status"],
            "battery": battery["status"],
            "connectivity": network["status"],
        },
    }

def _recommend(level: str, anomalies: list[str], checkin_status: str) -> str:
    if level == "HIGH":
        return "Ask the student to confirm they are safe; if no reply, notify the trusted contact."
    if level == "MEDIUM":
        return "Send a check-in prompt and keep monitoring."
    if anomalies:
        return "No action needed beyond a gentle reminder (e.g. charge the phone)."
    if checkin_status == "approaching_deadline":
        return "Remind the student that a check-in is due soon."
    return "Continue normal monitoring."

# ---------------------------------------------------------------------------
# 6. Escalation policy
# ---------------------------------------------------------------------------
def evaluate_escalation(
    checkin_due_at: DateLike,
    current_time: DateLike,
    risk_level: str = "LOW",
    grace_period_minutes: float = DEFAULT_GRACE_PERIOD_MINUTES,
    confirmation_wait_minutes: float = 10,
    checkin_completed: bool = False,
    reminder_sent_at: Optional[DateLike] = None,
    confirmation_requested_at: Optional[DateLike] = None,
    trusted_contact_notified_at: Optional[DateLike] = None,
    approaching_window_minutes: float = DEFAULT_APPROACHING_WINDOW_MINUTES,
) -> dict:
    """Recommend the next escalation step. Nothing is sent from here.

    Ladder: normal monitoring -> check-in reminder -> contact confirmation ->
    trusted contact escalation. The caller passes the timestamps of steps it
    already performed. A step is never recommended twice, so ``should_act`` is
    False when the recommended step was already done or is awaiting a reply.

    * Reminder: approaching deadline or inside the grace period.
    * Confirmation: overdue past grace, or risk_level HIGH.
    * Trusted contact: confirmation was requested at least
      ``confirmation_wait_minutes`` ago, no reply, and the check-in is still
      overdue past grace. Risk signals alone never skip the confirmation step.
    """
    status = evaluate_checkin_status(
        checkin_due_at, current_time, grace_period_minutes, approaching_window_minutes
    )["status"]
    now = _to_datetime(current_time, "current_time")

    def result(action: str, should_act: bool, reason: str) -> dict:
        return {"action": action, "should_act": should_act, "reason": reason, "checkin_status": status}

    if checkin_completed:
        return result(ACTION_NORMAL, False, "Check-in completed.")
    if trusted_contact_notified_at is not None:
        return result(ACTION_TRUSTED, False, "Trusted contact already notified; not repeating.")

    overdue = status == "overdue"
    needs_confirmation = overdue or risk_level == "HIGH"

    if needs_confirmation:
        if confirmation_requested_at is None:
            return result(ACTION_CONFIRMATION, True, "Ask the student to confirm they are safe.")
        requested, _ = _pair(confirmation_requested_at, now, "confirmation_requested_at", "current_time")
        waited = (now - requested).total_seconds() / 60.0
        if overdue and waited >= confirmation_wait_minutes:
            return result(
                ACTION_TRUSTED, True,
                "Check-in still overdue and confirmation unanswered; escalate to trusted contact.",
            )
        return result(ACTION_CONFIRMATION, False, "Confirmation already requested; waiting for a reply.")

    if status == "approaching_deadline":
        if reminder_sent_at is None:
            return result(ACTION_REMINDER, True, "Check-in due soon or within the grace period.")
        return result(ACTION_REMINDER, False, "Reminder already sent.")

    return result(ACTION_NORMAL, False, "No escalation needed.")

# ---------------------------------------------------------------------------
# 7. Offline events
# ---------------------------------------------------------------------------
def prepare_offline_events(events: Iterable[Any]) -> dict:
    """Validate, de-duplicate and order pending offline check-in events.

    Each event must be a dict with a non-empty string ``event_id`` and a
    timezone-aware ISO-8601 string ``timestamp``. Other fields are kept as-is.
    The original timestamp string is preserved. The first occurrence of an
    ``event_id`` wins; later copies are reported in ``duplicate_event_ids``.
    Input is not modified.

    Returns ``events`` (chronological, ties broken by event_id),
    ``duplicate_event_ids``, ``invalid`` (index + errors) and counts.
    """
    seen: set[str] = set()
    valid: list[tuple[datetime, str, dict]] = []
    duplicates: list[str] = []
    invalid: list[dict] = []
    total = 0

    for index, event in enumerate(events):
        total += 1
        errors: list[str] = []
        parsed = None
        event_id = None
        if not isinstance(event, dict):
            errors.append("event must be an object")
        else:
            event_id = event.get("event_id")
            if not isinstance(event_id, str) or not event_id.strip():
                errors.append("event_id must be a non-empty string")
            ts = event.get("timestamp")
            if not isinstance(ts, str):
                errors.append("timestamp must be an ISO-8601 string")
            else:
                try:
                    parsed = datetime.fromisoformat(ts)
                    if parsed.tzinfo is None:
                        errors.append("timestamp must include a timezone offset")
                except ValueError:
                    errors.append("timestamp is not valid ISO-8601")
        if errors:
            invalid.append({"index": index, "errors": errors})
            continue
        if event_id in seen:
            if event_id not in duplicates:
                duplicates.append(event_id)
            continue
        seen.add(event_id)
        valid.append((parsed, event_id, dict(event)))

    valid.sort(key=lambda item: (item[0], item[1]))
    return {
        "events": [item[2] for item in valid],
        "duplicate_event_ids": duplicates,
        "invalid": invalid,
        "total_received": total,
        "accepted_count": len(valid),
    }

# ---------------------------------------------------------------------------
# 8. Backend entry point (API_CONTRACT.md section 6)
# ---------------------------------------------------------------------------
# Escalation ladder position -> numeric level used by the API.
_ESCALATION_LEVELS = {ACTION_NORMAL: 0, ACTION_REMINDER: 1, ACTION_CONFIRMATION: 2, ACTION_TRUSTED: 3}

# Engine anomaly code -> (API anomaly type, severity).
_ANOMALY_TYPES = {
    "missed_checkin": ("missed_checkin", "high"),
    "route_deviation": ("route_deviation", "high"),
    "battery_critical": ("battery_low", "high"),
    "battery_low": ("battery_low", "medium"),
    "network_offline": ("network_unavailable", "medium"),
}


def _nearest_point_on_segment(point: tuple, start: tuple, end: tuple) -> tuple:
    """Point on the straight line ``start``->``end`` that is closest to ``point``.

    All arguments are ``(lat, lon)``. A local flat projection around ``point`` is used to
    find the closest spot, which is accurate at journey scale. The actual distance is
    then measured with ``haversine_distance_m``.
    """
    lat0, lon0 = point
    k = math.cos(math.radians(lat0))
    ax, ay = (start[1] - lon0) * k, start[0] - lat0
    bx, by = (end[1] - lon0) * k, end[0] - lat0
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    # t: how far along the segment the point projects (0 = start, 1 = destination).
    t = 0.0 if length_sq == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length_sq))
    return (start[0] + t * (end[0] - start[0]), start[1] + t * (end[1] - start[1]))


def _iso_z(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def calculate_safety_score(journey_data: dict, checkins: list) -> dict:
    """Assess one journey for the backend, using only the functions above.

    ``journey_data`` is a journey record with these keys: ``status``, ``next_checkin``,
    ``checkin_interval_minutes``, ``start_latitude``/``start_longitude``,
    ``destination_latitude``/``destination_longitude``.
    Optional keys: ``evaluated_at`` (ISO-8601, defaults to now in UTC),
    ``grace_period_minutes`` (defaults to ``DEFAULT_GRACE_PERIOD_MINUTES``) and
    ``confirmation_requested_at`` (when the app asked the student to confirm).

    ``checkins`` is a list of dicts, oldest first, with ``latitude``, ``longitude``,
    ``battery_level`` and ``network_available``. Only the LATEST check-in is used, so the
    result describes the last known state and no movement trail is built.

    Returns ``safety_score`` (100 - risk_score), ``risk_score``, ``risk_level`` (lowercase),
    ``detected_anomalies`` (objects with type, severity, description, detected_at),
    ``escalation_level`` (0-3), ``recommended_action``, ``next_escalation_at`` (or None)
    and the engine's ``signals`` breakdown. Nothing is sent to anyone.

    Check-in timing rules:
    * Journeys that are not ``active`` have no scheduled check-in, so no overdue signal.
    * The "approaching deadline" window is capped at half the check-in interval. With the
      default 15-minute window a 10-minute interval would be "approaching" all the time.
    * If ``confirmation_requested_at`` is not supplied and the check-in is overdue, the
      confirmation request is taken to start when the grace period ended. This lets the
      ladder reach trusted-contact escalation after ``DEFAULT_CONFIRMATION_WAIT_MINUTES``.
    """
    evaluated_at = journey_data.get("evaluated_at")
    now = _to_datetime(evaluated_at if evaluated_at is not None else datetime.now(timezone.utc), "evaluated_at")
    stamp = evaluated_at if isinstance(evaluated_at, str) else _iso_z(now)

    active = journey_data.get("status", "active") == "active"
    due = journey_data.get("next_checkin") if active else None
    grace = journey_data.get("grace_period_minutes", DEFAULT_GRACE_PERIOD_MINUTES)

    window = DEFAULT_APPROACHING_WINDOW_MINUTES
    interval = journey_data.get("checkin_interval_minutes")
    if _is_number(interval) and interval > 0:
        window = min(window, interval / 2)

    latest = checkins[-1] if checkins else {}
    battery = latest.get("battery_level")
    network = latest.get("network_available")
    if not isinstance(network, bool):
        network = None

    # Distance of the latest check-in from the straight start->destination line.
    distance = None
    point = (latest.get("latitude"), latest.get("longitude"))
    start = (journey_data.get("start_latitude"), journey_data.get("start_longitude"))
    end = (journey_data.get("destination_latitude"), journey_data.get("destination_longitude"))
    if _valid_coord(point) and _valid_coord(start) and _valid_coord(end):
        distance = haversine_distance_m(*point, *_nearest_point_on_segment(point, start, end))

    result = evaluate_safety(
        due, now, battery, network, distance,
        grace_period_minutes=grace, approaching_window_minutes=window,
    )

    # Plain-language details for each anomaly code the engine reported.
    details = {
        "route_deviation": f"Last check-in was about {round(distance or 0)} m from the direct route.",
        "battery_critical": f"Battery critically low at {battery}%.",
        "battery_low": f"Battery is low at {battery}%.",
        "network_offline": "Device reported no network at the last check-in.",
    }
    if due is not None:
        minutes_late = evaluate_checkin_status(due, now, grace, window)["minutes_past_due"]
        details["missed_checkin"] = f"Check-in is {round(minutes_late)} minutes past due (grace period {grace:g} min)."
    anomalies = [
        {
            "type": _ANOMALY_TYPES[code][0],
            "severity": _ANOMALY_TYPES[code][1],
            "description": details.get(code, code),
            "detected_at": stamp,
        }
        for code in result["detected_anomalies"]
    ]

    level = 0
    next_escalation_at = None
    if due is not None:
        overdue = result["signals"]["checkin"] == "overdue"
        grace_end = _to_datetime(due, "next_checkin") + timedelta(minutes=grace)
        requested_at = journey_data.get("confirmation_requested_at")
        if requested_at is None and overdue:
            requested_at = grace_end
        decision = evaluate_escalation(
            due, now, result["risk_level"],
            grace_period_minutes=grace,
            confirmation_wait_minutes=DEFAULT_CONFIRMATION_WAIT_MINUTES,
            confirmation_requested_at=requested_at,
            approaching_window_minutes=window,
        )
        level = _ESCALATION_LEVELS[decision["action"]]

        # When the next ladder step is due, if the check-in stays overdue.
        upcoming = None
        if level < 2:
            upcoming = grace_end
        elif level == 2 and overdue and requested_at is not None:
            upcoming = _to_datetime(requested_at, "confirmation_requested_at") + timedelta(
                minutes=DEFAULT_CONFIRMATION_WAIT_MINUTES
            )
        if upcoming is not None and upcoming > now:
            next_escalation_at = _iso_z(upcoming)

    return {
        "safety_score": 100 - result["risk_score"],
        "risk_score": result["risk_score"],
        "risk_level": result["risk_level"].lower(),
        "detected_anomalies": anomalies,
        "escalation_level": level,
        "recommended_action": result["recommended_action"],
        "next_escalation_at": next_escalation_at,
        "signals": result["signals"],
    }
