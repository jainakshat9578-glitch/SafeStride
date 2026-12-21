"""Journey, check-in, completion, safety and history endpoints."""

import uuid
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Query

from .. import config, database, safety_adapter, timeutils
from ..errors import ApiError
from ..models import (
    CheckinRequest,
    CheckinResponse,
    CompleteResponse,
    Coordinates,
    Escalation,
    JourneyCreate,
    JourneyCreated,
    JourneyDetail,
    JourneyList,
    JourneyListItem,
    JourneyStatus,
    Route,
    SafetyResponse,
)

router = APIRouter(prefix="/api/journeys", tags=["Journeys"])


# ------------------------------------------------------------------------------ helpers

def _load_journey(conn, journey_id: str) -> dict:
    """Fetch a journey or raise 404. Malformed IDs get the same 404 as unknown ones,
    so the API never reveals anything about how IDs are structured."""
    try:
        canonical = str(uuid.UUID(journey_id))
    except ValueError:
        raise ApiError(404, "Journey not found", "No journey exists with that ID.")
    journey = database.get_journey(conn, canonical)
    if journey is None:
        raise ApiError(404, "Journey not found", "No journey exists with that ID.")
    return journey


def _require_active(journey: dict, action: str) -> None:
    if journey["status"] != "active":
        raise ApiError(400, "Journey is not active", f"Cannot {action}: journey is already {journey['status']}.")


def _grace() -> timedelta:
    return timedelta(minutes=config.GRACE_PERIOD_MINUTES)


def _missed_in_this_gap(journey: dict, now) -> int:
    """How many check-in slots were missed between the due time and now.

    A check-in arriving within the grace period is on time (0 missed). After that,
    every further full interval of silence counts as one more missed check-in.
    """
    due = timeutils.parse_iso(journey["next_checkin"])
    late_by = now - due - _grace()
    if late_by <= timedelta(0):
        return 0
    return 1 + int(late_by // timedelta(minutes=journey["checkin_interval_minutes"]))


def _escalation_if_overdue(conn, journey: dict, assessment: safety_adapter.Assessment, now) -> Optional[Escalation]:
    """Record (once per level per missed deadline) an in-app escalation when a check-in is overdue.

    This is a database record plus API response data for the frontend to display.
    Nothing is sent to anyone. No SMS, call or email provider is configured.
    """
    if journey["status"] != "active" or not journey["next_checkin"]:
        return None
    due = timeutils.parse_iso(journey["next_checkin"])
    if now <= due + _grace():
        return None

    level = max(assessment.escalation_level, 2)  # overdue past grace is at least a warning
    minutes_overdue = int((now - due).total_seconds() // 60)
    contact = journey["trusted_contact_name"]
    reason = f"Check-in due at {journey['next_checkin']} is {minutes_overdue} minutes overdue."
    stored = database.record_escalation(conn, {
        "escalation_id": str(uuid.uuid4()),
        "journey_id": journey["journey_id"],
        "level": level,
        "reason": reason,
        "trigger_due_at": journey["next_checkin"],
        "created_at": timeutils.to_iso(now),
    })

    if level >= 3:
        message = (f"Check-in is {minutes_overdue} minutes overdue. SafeStride has not contacted anyone. "
                   f"Review the situation and confirm whether to contact {contact} yourself.")
    else:
        message = f"Check-in is {minutes_overdue} minutes overdue. Please check in to confirm you are safe."
    return Escalation(
        escalation_id=stored["escalation_id"],
        level=stored["level"],
        reason=stored["reason"],
        trusted_contact_name=contact,
        notification_sent=False,
        requires_user_confirmation=level >= 3,
        message=message,
        recorded_at=stored["created_at"],
    )


def _detail(journey: dict, total_checkins: int, assessment: safety_adapter.Assessment) -> JourneyDetail:
    done = journey["status"] != "active"
    return JourneyDetail(
        journey_id=journey["journey_id"],
        student_name=journey["student_name"],
        destination=journey["destination"],
        status=journey["status"],
        start_time=journey["start_time"],
        expected_arrival=journey["expected_arrival"],
        trusted_contact_name=journey["trusted_contact_name"],
        trusted_contact_phone=journey["trusted_contact_phone"],
        next_checkin=journey["next_checkin"],
        safety_score=journey["final_safety_score"] if journey["final_safety_score"] is not None else assessment.safety_score,
        escalation_level=0 if done else assessment.escalation_level,
        checkin_interval_minutes=journey["checkin_interval_minutes"],
        total_checkins=total_checkins,
        missed_checkins=journey["missed_checkins"],
        route=Route(
            start=Coordinates(latitude=journey["start_latitude"], longitude=journey["start_longitude"]),
            destination=Coordinates(latitude=journey["destination_latitude"], longitude=journey["destination_longitude"]),
        ),
        completed_at=journey["completed_at"],
        final_safety_score=journey["final_safety_score"],
    )


# ----------------------------------------------------------------------------- endpoints

@router.post("", response_model=JourneyCreated, status_code=201, summary="Start a journey")
def create_journey(body: JourneyCreate) -> JourneyCreated:
    now = timeutils.utcnow()
    row = {
        "journey_id": str(uuid.uuid4()),
        **body.model_dump(),
        "start_time": timeutils.to_iso(now),
        # Expected arrival = start + estimated duration.
        "expected_arrival": timeutils.to_iso(now + timedelta(minutes=body.duration_minutes)),
        # First check-in is due one interval after the journey starts.
        "next_checkin": timeutils.to_iso(now + timedelta(minutes=body.checkin_interval_minutes)),
        "status": "active",
        "created_at": timeutils.to_iso(now),
    }
    with database.db_session() as conn:
        database.insert_journey(conn, row)
    return JourneyCreated(
        journey_id=row["journey_id"],
        status="active",
        destination=row["destination"],
        start_time=row["start_time"],
        expected_arrival=row["expected_arrival"],
        next_checkin=row["next_checkin"],
        safety_score=100,  # nothing can have gone wrong at the moment a journey starts
        checkin_interval_minutes=row["checkin_interval_minutes"],
    )


@router.get("", response_model=JourneyList, summary="Journey history")
def list_journeys(
    status: Optional[JourneyStatus] = Query(None, description="Filter by status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> JourneyList:
    with database.db_session(write=False) as conn:
        journeys, total = database.list_journeys(conn, status, limit, offset)
        items = []
        for j in journeys:
            if j["final_safety_score"] is not None:
                score = j["final_safety_score"]
            elif j["status"] == "active":
                score = safety_adapter.assess(j, database.get_checkins(conn, j["journey_id"])).safety_score
            else:
                score = 100
            items.append(JourneyListItem(
                journey_id=j["journey_id"],
                student_name=j["student_name"],
                destination=j["destination"],
                status=j["status"],
                start_time=j["start_time"],
                next_checkin=j["next_checkin"],
                completed_at=j["completed_at"],
                safety_score=score,
                final_safety_score=j["final_safety_score"],
            ))
    return JourneyList(journeys=items, total=total, limit=limit, offset=offset)


@router.get("/{journey_id}", response_model=JourneyDetail, summary="Journey details")
def get_journey(journey_id: str) -> JourneyDetail:
    with database.db_session(write=False) as conn:
        journey = _load_journey(conn, journey_id)
        checkins = database.get_checkins(conn, journey["journey_id"])
    assessment = safety_adapter.assess(journey, checkins)
    return _detail(journey, len(checkins), assessment)


@router.post("/{journey_id}/checkin", response_model=CheckinResponse, summary="Submit a check-in")
def submit_checkin(journey_id: str, body: CheckinRequest) -> CheckinResponse:
    now = timeutils.utcnow()
    with database.db_session() as conn:  # write lock held: concurrent check-ins are serialized
        journey = _load_journey(conn, journey_id)
        _require_active(journey, "check in")

        # Count missed check-ins using the deadline as it stood BEFORE this check-in.
        missed = journey["missed_checkins"] + _missed_in_this_gap(journey, now)
        next_checkin = timeutils.to_iso(now + timedelta(minutes=journey["checkin_interval_minutes"]))

        # Only the data the journey needs is stored: one point per check-in the student chose to send.
        database.insert_checkin(conn, {
            "checkin_id": str(uuid.uuid4()),
            "journey_id": journey["journey_id"],
            "latitude": body.latitude,
            "longitude": body.longitude,
            "battery_level": body.battery_level,
            "network_available": None if body.network_available is None else int(body.network_available),
            "checkin_time": timeutils.to_iso(now),
        })
        database.update_after_checkin(conn, journey["journey_id"], next_checkin, missed)

        journey = {**journey, "next_checkin": next_checkin, "missed_checkins": missed}
        checkins = database.get_checkins(conn, journey["journey_id"])

    assessment = safety_adapter.assess(journey, checkins)
    return CheckinResponse(
        success=True,
        message="Check-in recorded",
        journey_status=journey["status"],
        next_checkin=next_checkin,
        safety_score=assessment.safety_score,
        checkin_number=len(checkins),
    )


@router.post("/{journey_id}/complete", response_model=CompleteResponse, summary="Complete a journey")
def complete_journey(journey_id: str) -> CompleteResponse:
    now = timeutils.utcnow()
    with database.db_session() as conn:
        journey = _load_journey(conn, journey_id)
        _require_active(journey, "complete")
        checkins = database.get_checkins(conn, journey["journey_id"])

        # Score the journey as it ends: arriving is the opposite of an overdue check-in,
        # so assess it as completed with no pending deadline.
        finished = {**journey, "status": "completed", "next_checkin": None}
        final_score = safety_adapter.assess(finished, checkins).safety_score
        database.mark_completed(conn, journey["journey_id"], timeutils.to_iso(now), final_score)

    return CompleteResponse(
        success=True,
        message="Journey completed successfully",
        journey_id=journey["journey_id"],
        status="completed",
        completed_at=timeutils.to_iso(now),
        final_safety_score=final_score,
    )


@router.get("/{journey_id}/safety", response_model=SafetyResponse, summary="Safety assessment")
def get_safety(journey_id: str) -> SafetyResponse:
    now = timeutils.utcnow()
    # Write session: an overdue check-in records an escalation (idempotent per deadline).
    with database.db_session() as conn:
        journey = _load_journey(conn, journey_id)
        checkins = database.get_checkins(conn, journey["journey_id"])
        assessment = safety_adapter.assess(journey, checkins)
        escalation = _escalation_if_overdue(conn, journey, assessment, now)

    level = max(assessment.escalation_level, escalation.level) if escalation else assessment.escalation_level
    return SafetyResponse(
        risk_level=assessment.risk_level,
        risk_score=assessment.risk_score,
        detected_anomalies=assessment.detected_anomalies,
        recommended_action=assessment.recommended_action,
        safety_score=assessment.safety_score,
        escalation_level=level,
        next_escalation_at=assessment.next_escalation_at,
        escalation=escalation,
        assessment_source=assessment.source,
    )
