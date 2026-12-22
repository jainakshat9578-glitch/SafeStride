"""Tests for the SafeStride safety engine."""

import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

from safety.engine import (
    assess_battery,
    assess_connectivity,
    assess_route_deviation,
    evaluate_checkin_status,
    evaluate_escalation,
    evaluate_safety,
    haversine_distance_m,
    prepare_offline_events,
)

DUE = datetime(2025, 1, 10, 17, 0, tzinfo=timezone.utc)

def at(minutes):
    return DUE + timedelta(minutes=minutes)

def run(now=at(-60), battery=80, network=True, distance=None, **kw):
    return evaluate_safety(DUE, now, battery, network, distance, **kw)

# --- check-in ---------------------------------------------------------------
def test_normal_checkin():
    assert evaluate_checkin_status(DUE, at(-60))["status"] == "on_time"
    r = run()
    assert r["risk_level"] == "LOW" and r["risk_score"] == 0
    assert r["detected_anomalies"] == []

def test_approaching_deadline():
    assert evaluate_checkin_status(DUE, at(-5))["status"] == "approaching_deadline"

def test_overdue_checkin():
    assert evaluate_checkin_status(DUE, at(11))["status"] == "overdue"
    r = run(now=at(30))
    assert "missed_checkin" in r["detected_anomalies"]
    assert r["risk_level"] == "MEDIUM"

def test_grace_period_behaviour():
    # Past the deadline but inside grace: not overdue, no anomaly.
    assert evaluate_checkin_status(DUE, at(5))["status"] == "approaching_deadline"
    assert run(now=at(10))["detected_anomalies"] == []
    assert run(now=at(10.5))["detected_anomalies"] == ["missed_checkin"]
    # Configurable grace.
    assert run(now=at(20), grace_period_minutes=30)["detected_anomalies"] == []
    assert evaluate_checkin_status(DUE, at(20), grace_period_minutes=30)["status"] != "overdue"

def test_iso_strings_and_mixed_timezone_error():
    assert evaluate_checkin_status(DUE.isoformat(), at(30).isoformat())["status"] == "overdue"
    with pytest.raises(ValueError):
        evaluate_checkin_status(DUE, datetime(2025, 1, 10, 18, 0))

def test_no_checkin_scheduled():
    r = evaluate_safety(None, at(0), 80, True)
    assert r["risk_level"] == "LOW"

# --- battery ----------------------------------------------------------------
def test_critical_battery():
    assert assess_battery(14.9)["status"] == "critical"
    r = run(battery=5)
    assert r["detected_anomalies"] == ["battery_critical"]
    assert r["risk_level"] == "MEDIUM"

def test_low_battery():
    assert assess_battery(15)["status"] == "warning"
    assert assess_battery(30)["status"] == "warning"
    assert assess_battery(30.1)["status"] == "normal"
    r = run(battery=20)
    assert r["detected_anomalies"] == ["battery_low"]
    assert r["risk_level"] == "LOW"

def test_unknown_battery_is_not_danger():
    for bad in (None, -1, 101, "x", True, float("nan")):
        assert assess_battery(bad)["status"] == "unavailable"
    r = run(battery=None)
    assert r["risk_score"] == 0 and r["detected_anomalies"] == []

# --- route ------------------------------------------------------------------
def test_haversine_known_distance():
    # One degree of latitude is about 111.2 km.
    assert haversine_distance_m(0, 0, 1, 0) == pytest.approx(111195, rel=0.001)
    assert haversine_distance_m(51.5, -0.1, 51.5, -0.1) == 0

def test_route_deviation():
    r = run(distance=500)
    assert r["detected_anomalies"] == ["route_deviation"]
    assert r["risk_level"] == "MEDIUM"
    assert run(distance=300)["detected_anomalies"] == []
    assert run(distance=500, max_deviation_m=1000)["detected_anomalies"] == []

def test_route_from_coordinates():
    far = assess_route_deviation((51.5, -0.1), (51.51, -0.1))
    assert far["status"] == "deviation_detected"
    near = assess_route_deviation((51.5, -0.1), (51.5005, -0.1))
    asser                                                                                                                                                                                                                                                                                                                                                                           t near["status"] == "normal"

def test_missing_coordinates():
    assert assess_route_deviation(None, (1, 1))["status"] == "location_unavailable"
    assert assess_route_deviation((1, 1), None)["status"] == "location_unavailable"
    assert assess_route_deviation((95, 0), (1, 1))["status"] == "location_unavailable"
    r = run(distance=None)
    assert r["signals"]["route"] == "location_unavailable"
    assert r["risk_score"] == 0

# --- connectivity -----------------------------------------------------------
def test_offline_connectivity():
    assert assess_connectivity(False)["status"] == "offline"
    assert assess_connectivity(True)["status"] == "connected"
    assert assess_connectivity(None)["status"] == "unknown"
    r = run(network=False)
    assert r["detected_anomalies"] == ["network_offline"]
    assert r["risk_level"] == "LOW"
    assert run(network=None)["risk_score"] == 0

# --- combined ---------------------------------------------------------------
def test_multiple_simultaneous_anomalies():
    r = run(now=at(40), battery=5, network=False, distance=800)
    assert set(r["detected_anomalies"]) == {
        "missed_checkin", "route_deviation", "battery_critical", "network_offline",
    }
    assert r["risk_level"] == "HIGH"
    assert r["risk_score"] == 100
    assert r["recommended_action"]

def test_output_shape_and_json():
    r = run(now=at(40), battery=5, network=False, distance=800)
    assert {"risk_level", "risk_score", "detected_anomalies", "recommended_action"} <= set(r)
    json.dumps(r)
    json.dumps(evaluate_escalation(DUE, at(40)))
    json.dumps(prepare_offline_events([]))

# --- escalation -------------------------------------------------------------
def test_escalation_normal():
    r = evaluate_escalation(DUE, at(-60))
    assert r["action"] == "normal_monitoring" and not r["should_act"]

def test_escalation_reminder_not_repeated():
    r = evaluate_escalation(DUE, at(-5))
    assert r["action"] == "checkin_reminder" and r["should_act"]
    again = evaluate_escalation(DUE, at(-4), reminder_sent_at=at(-5))
    assert again["action"] == "checkin_reminder" and not again["should_act"]

def test_escalation_confirmation_then_trusted_contact():
    first = evaluate_escalation(DUE, at(15))
    assert first["action"] == "contact_confirmation" and first["should_act"]
    waiting = evaluate_escalation(DUE, at(20), confirmation_requested_at=at(15))
    assert waiting["action"] == "contact_confirmation" and not waiting["should_act"]
    esc = evaluate_escalation(DUE, at(26), confirmation_requested_at=at(15))
    assert esc["action"] == "trusted_contact_escalation" and esc["should_act"]
    done = evaluate_escalation(
        DUE, at(40), confirmation_requested_at=at(15), trusted_contact_notified_at=at(26)
    )
    assert done["action"] == "trusted_contact_escalation" and not done["should_act"]

def test_escalation_completed_and_high_risk_only():
    assert evaluate_escalation(DUE, at(60), checkin_completed=True)["action"] == "normal_monitoring"
    # High risk alone asks for confirmation; it does not jump to the trusted contact.
    r = evaluate_escalation(DUE, at(-60), risk_level="HIGH")
    assert r["action"] == "contact_confirmation"
    r = evaluate_escalation(DUE, at(-30), risk_level="HIGH", confirmation_requested_at=at(-60))
    assert r["action"] == "contact_confirmation" and not r["should_act"]

def test_escalation_configurable_grace():
    assert evaluate_escalation(DUE, at(20), grace_period_minutes=30)["action"] == "checkin_reminder"

# --- offline events ---------------------------------------------------------
def ev(event_id, ts, **extra):
    return {"event_id": event_id, "timestamp": ts, **extra}

def test_duplicate_offline_events():
    events = [
        ev("a", "2025-01-10T17:00:00+00:00", note="first"),
        ev("a", "2025-01-10T17:05:00+00:00", note="dup"),
        ev("b", "2025-01-10T17:01:00+00:00"),
    ]
    out = prepare_offline_events(events)
    assert out["duplicate_event_ids"] == ["a"]
    assert [e["event_id"] for e in out["events"]] == ["a", "b"]
    assert out["events"][0]["note"] == "first"
    assert out["accepted_count"] == 2 and out["total_received"] == 3

def test_chronological_ordering_and_timestamp_preserved():
    events = [
        ev("c", "2025-01-10T18:00:00Z"),
        ev("a", "2025-01-10T12:00:00-05:00"),  # 17:00 UTC
        ev("b", "2025-01-10T17:30:00+00:00"),
    ]
    original = [dict(e) for e in events]
    out = prepare_offline_events(events)
    assert [e["event_id"] for e in out["events"]] == ["a", "b", "c"]
    assert out["events"][0]["timestamp"] == "2025-01-10T12:00:00-05:00"
    assert events == original  # input untouched

def test_invalid_offline_events():
    out = prepare_offline_events([
        "nope",
        {"timestamp": "2025-01-10T17:00:00+00:00"},
        ev("x", "not-a-date"),
        ev("y", "2025-01-10T17:00:00"),  # naive
        ev("", "2025-01-10T17:00:00+00:00"),
        ev("ok", "2025-01-10T17:00:00+00:00"),
    ])
    assert [i["index"] for i in out["invalid"]] == [0, 1, 2, 3, 4]
    assert out["accepted_count"] == 1
