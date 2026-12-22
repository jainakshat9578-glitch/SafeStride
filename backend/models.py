"""Pydantic request and response models. Field names match API_CONTRACT.md exactly."""

from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints, model_validator

# strict=True: reject "30" for an integer, `true` for a number, etc. with a clear message.
# allow_inf_nan=False: Python's JSON parser accepts NaN/Infinity; coordinates must not.
Latitude = Annotated[float, Field(strict=True, ge=-90, le=90, allow_inf_nan=False)]
Longitude = Annotated[float, Field(strict=True, ge=-180, le=180, allow_inf_nan=False)]

PersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Destination = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{10}$")]

JourneyStatus = Literal["active", "completed", "cancelled"]
RiskLevel = Literal["low", "medium", "high"]


# ------------------------------------------------------------------------------ requests

class JourneyCreate(BaseModel):
    student_name: PersonName
    destination: Destination
    trusted_contact_name: PersonName
    trusted_contact_phone: Phone = Field(description="Exactly 10 digits")
    duration_minutes: int = Field(strict=True, ge=1, le=240)
    checkin_interval_minutes: int = Field(strict=True, ge=5, le=60)
    start_latitude: Latitude
    start_longitude: Longitude
    destination_latitude: Latitude
    destination_longitude: Longitude

    model_config = {
        "json_schema_extra": {
            "example": {
                "student_name": "Alex",
                "destination": "College Bus Stop",
                "trusted_contact_name": "Parent",
                "trusted_contact_phone": "9999999999",
                "duration_minutes": 30,
                "checkin_interval_minutes": 10,
                "start_latitude": 24.58,
                "start_longitude": 73.68,
                "destination_latitude": 24.59,
                "destination_longitude": 73.69,
            }
        }
    }


class CheckinRequest(BaseModel):
    """All fields are optional so a bare "I AM SAFE" tap works without location or battery."""

    latitude: Optional[Latitude] = None
    longitude: Optional[Longitude] = None
    battery_level: Optional[int] = Field(default=None, strict=True, ge=0, le=100)
    network_available: Optional[bool] = Field(default=None, strict=True)

    @model_validator(mode="after")
    def _coordinates_come_as_a_pair(self):
        # A lone latitude is meaningless and would store half a location.
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together")
        return self

    model_config = {
        "json_schema_extra": {
            "example": {"latitude": 24.585, "longitude": 73.685, "battery_level": 65, "network_available": True}
        }
    }


# ----------------------------------------------------------------------------- responses

class HealthResponse(BaseModel):
    status: str
    app: str
    version: str


class Anomaly(BaseModel):
    type: str
    severity: str
    description: str
    detected_at: Optional[str] = None


class Escalation(BaseModel):
    """An in-app record that escalation is warranted. It is NOT a sent message."""

    escalation_id: str
    level: int
    status: Literal["recorded_in_app"] = "recorded_in_app"
    reason: str
    trusted_contact_name: str
    notification_sent: bool = False  # always False: no messaging provider is configured
    requires_user_confirmation: bool
    message: str
    recorded_at: str


class JourneyCreated(BaseModel):
    journey_id: str
    status: JourneyStatus
    destination: str
    start_time: str
    expected_arrival: str
    next_checkin: Optional[str]
    safety_score: int
    checkin_interval_minutes: int


class Coordinates(BaseModel):
    latitude: float
    longitude: float


class Route(BaseModel):
    start: Coordinates
    destination: Coordinates


class JourneyDetail(BaseModel):
    journey_id: str
    student_name: str
    destination: str
    status: JourneyStatus
    start_time: str
    expected_arrival: str
    trusted_contact_name: str
    trusted_contact_phone: str
    next_checkin: Optional[str]
    safety_score: int
    escalation_level: int
    checkin_interval_minutes: int
    total_checkins: int
    missed_checkins: int
    route: Route
    completed_at: Optional[str] = None
    final_safety_score: Optional[int] = None


class CheckinResponse(BaseModel):
    success: bool
    message: str
    journey_status: JourneyStatus
    next_checkin: Optional[str]
    safety_score: int
    checkin_number: int


class CompleteResponse(BaseModel):
    success: bool
    message: str
    journey_id: str
    status: JourneyStatus
    completed_at: str
    final_safety_score: int


class SafetyResponse(BaseModel):
    risk_level: RiskLevel
    risk_score: int
    detected_anomalies: list[Anomaly]
    recommended_action: str
    safety_score: int
    escalation_level: int
    next_escalation_at: Optional[str]
    escalation: Optional[Escalation] = None
    # "safety_engine" once safety/engine.py is wired in; "temporary_fallback" until then.
    assessment_source: Literal["safety_engine", "temporary_fallback"]


class JourneyListItem(BaseModel):
    """Same shape for every status; fields that don't apply are null."""

    journey_id: str
    student_name: str
    destination: str
    status: JourneyStatus
    start_time: str
    next_checkin: Optional[str]
    completed_at: Optional[str]
    safety_score: int
    final_safety_score: Optional[int]


class JourneyList(BaseModel):
    journeys: list[JourneyListItem]
    total: int
    limit: int
    offset: int


class ErrorResponse(BaseModel):
    error: str
    detail: Optional[str] = None
