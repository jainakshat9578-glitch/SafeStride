# SafeStride API Contract

## Base URL
`http://127.0.0.1:8000`

## Authentication
*Note: For hackathon simplicity, authentication is omitted. In production, implement JWT or session-based auth.*

## Error Responses
All endpoints return the following error format on failure (HTTP 4xx/5xx):
```json
{
  "error": "Error description",
  "detail": "Additional details if available"
}
```

## 1. Health Check

### GET `/api/health`
Check if the API is running.

**Response:**
```json
{
  "status": "ok",
  "app": "SafeStride",
  "version": "1.0.0"
}
```

**Status Codes:**
- 200: API is healthy

## 2. Journey Management

### POST `/api/journeys`
Start a new journey.

**Request Body:**
```json
{
  "student_name": "Alex",
  "destination": "College Bus Stop",
  "trusted_contact_name": "Parent",
  "trusted_contact_phone": "9999999999",
  "duration_minutes": 30,
  "checkin_interval_minutes": 10,
  "start_latitude": 24.58,
  "start_longitude": 73.68,
  "destination_latitude": 24.59,
  "destination_longitude": 73.69
}
```

**Field Validation:**
- `student_name`: string, required, max 100 chars
- `destination`: string, required, max 200 chars
- `trusted_contact_name`: string, required, max 100 chars
- `trusted_contact_phone`: string, required, 10 digits
- `duration_minutes`: integer, required, min 1, max 240
- `checkin_interval_minutes`: integer, required, min 5, max 60
- `start_latitude`: float, required, range -90 to 90
- `start_longitude`: float, required, range -180 to 180
- `destination_latitude`: float, required, range -90 to 90
- `destination_longitude`: float, required, range -180 to 180

**Response (201 Created):**
```json
{
  "journey_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "active",
  "destination": "College Bus Stop",
  "start_time": "2024-01-15T22:00:00Z",
  "expected_arrival": "2024-01-15T22:30:00Z",
  "next_checkin": "2024-01-15T22:10:00Z",
  "safety_score": 100,
  "checkin_interval_minutes": 10
}
```

### GET `/api/journeys/{journey_id}`
Get details of a specific journey.

**Path Parameters:**
- `journey_id`: UUID string

**Response (200 OK):**
```json
{
  "journey_id": "550e8400-e29b-41d4-a716-446655440000",
  "student_name": "Alex",
  "destination": "College Bus Stop",
  "status": "active",
  "start_time": "2024-01-15T22:00:00Z",
  "expected_arrival": "2024-01-15T22:30:00Z",
  "trusted_contact_name": "Parent",
  "trusted_contact_phone": "9999999999",
  "next_checkin": "2024-01-15T22:10:00Z",
  "safety_score": 85,
  "checkin_interval_minutes": 10,
  "total_checkins": 2,
  "missed_checkins": 0,
  "route": {
    "start": {"latitude": 24.58, "longitude": 73.68},
    "destination": {"latitude": 24.59, "longitude": 73.69}
  }
}
```

**Status Codes:**
- 200: Journey found
- 404: Journey not found

### POST `/api/journeys/{journey_id}/complete`
Mark a journey as completed.

**Path Parameters:**
- `journey_id`: UUID string

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Journey completed successfully",
  "journey_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "completed_at": "2024-01-15T22:28:00Z",
  "final_safety_score": 92
}
```

**Status Codes:**
- 200: Journey completed
- 400: Journey already completed or cancelled
- 404: Journey not found

## 3. Check-in Operations

### POST `/api/journeys/{journey_id}/checkin`
Submit a check-in for an active journey.

**Path Parameters:**
- `journey_id`: UUID string

**Request Body:**
```json
{
  "latitude": 24.585,
  "longitude": 73.685,
  "battery_level": 65,
  "network_available": true
}
```

**Field Validation:**
- `latitude`: float, optional, range -90 to 90
- `longitude`: float, optional, range -180 to 180
- `battery_level`: integer, optional, range 0-100
- `network_available`: boolean, optional

**Response (200 OK):**
```json
{
  "success": true,
  "message": "Check-in recorded",
  "journey_status": "active",
  "next_checkin": "2024-01-15T22:20:00Z",
  "safety_score": 88,
  "checkin_number": 3
}
```

**Status Codes:**
- 200: Check-in recorded
- 400: Journey not active
- 404: Journey not found

## 4. Safety Assessment

### GET `/api/journeys/{journey_id}/safety`
Get current safety assessment for a journey.

**Path Parameters:**
- `journey_id`: UUID string

**Response (200 OK):**
```json
{
  "risk_level": "low",
  "risk_score": 25,
  "detected_anomalies": [
    {
      "type": "battery_low",
      "severity": "medium",
      "description": "Battery level is below 20%",
      "detected_at": "2024-01-15T22:15:00Z"
    }
  ],
  "recommended_action": "Charge device if possible",
  "safety_score": 75,
  "escalation_level": 1,
  "next_escalation_at": "2024-01-15T22:25:00Z"
}
```

**Risk Levels:**
- `low`: score 0-30
- `medium`: score 31-60
- `high`: score 61-100

**Anomaly Types:**
- `missed_checkin`
- `route_deviation`
- `battery_low`
- `network_unavailable`
- `time_deviation`

**Status Codes:**
- 200: Assessment available
- 404: Journey not found

## 5. History and Listing

### GET `/api/journeys`
Get all journeys for the current session/user.

**Query Parameters:**
- `status`: optional, filter by status (active, completed, cancelled)
- `limit`: optional, max number to return (default: 50)
- `offset`: optional, pagination offset (default: 0)

**Response (200 OK):**
```json
{
  "journeys": [
    {
      "journey_id": "550e8400-e29b-41d4-a716-446655440000",
      "student_name": "Alex",
      "destination": "College Bus Stop",
      "status": "completed",
      "start_time": "2024-01-15T22:00:00Z",
      "completed_at": "2024-01-15T22:28:00Z",
      "final_safety_score": 92
    },
    {
      "journey_id": "660e8400-e29b-41d4-a716-446655440001",
      "student_name": "Alex",
      "destination": "Library",
      "status": "active",
      "start_time": "2024-01-15T23:00:00Z",
      "next_checkin": "2024-01-15T23:10:00Z",
      "safety_score": 100
    }
  ],
  "total": 2,
  "limit": 50,
  "offset": 0
}
```

## 6. Safety Module Integration

### Safety Functions Interface
The safety module must expose the following Python functions for the backend to import:

```python
def calculate_safety_score(journey_data: dict, checkins: list) -> dict:
    """
    Calculate safety score based on journey data and check-in history.
    
    Args:
        journey_data: Journey information including start/destination coordinates
        checkins: List of check-in records with timestamps and locations
    
    Returns:
        {
            "safety_score": int (0-100),
            "risk_score": int (0-100),
            "detected_anomalies": list,
            "escalation_level": int (0-3)
        }
    """
    pass

def detect_anomalies(journey_data: dict, latest_checkin: dict) -> list:
    """
    Detect anomalies based on latest check-in data.
    
    Args:
        journey_data: Journey information
        latest_checkin: Most recent check-in data
    
    Returns:
        List of anomaly objects with type, severity, description
    """
    pass

def calculate_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """
    Calculate Haversine distance between two coordinates in meters.
    """
    pass

def should_escalate(anomalies: list, safety_score: int) -> dict:
    """
    Determine if escalation is needed based on anomalies and safety score.
    
    Returns:
        {
            "escalate": bool,
            "level": int (0-3),
            "message": str,
            "contact_action": str
        }
    """
    pass
```

## Integration Rules

1. **Backend Responsibilities:**
   - Implement all API endpoints
   - Handle database operations (SQLite)
   - Input validation and error handling
   - Import and call safety module functions
   - Manage session state (for hackathon simplicity)

2. **Frontend Responsibilities:**
   - Call backend API using `fetch()`
   - Handle API errors gracefully
   - Display appropriate user feedback
   - Implement offline queuing in LocalStorage
   - Integrate browser APIs (Geolocation, Battery, Network)

3. **Safety Module Responsibilities:**
   - Expose reusable Python functions
   - Implement risk assessment algorithms
   - No separate server or database
   - No modification of backend files
   - Pure calculation functions only

4. **Data Consistency:**
   - Use JSON for all API communication
   - Consistent field naming across all modules
   - ISO 8601 format for all timestamps
   - UUID format for all IDs
   - Coordinate precision: 6 decimal places

5. **Error Handling:**
   - Frontend: Show user-friendly error messages
   - Backend: Return appropriate HTTP status codes
   - Safety module: Raise exceptions for invalid inputs
   - All: Log errors for debugging

## Development Workflow

1. **Backend Developer:**
   - Create FastAPI app with endpoints
   - Implement database schema
   - Add input validation
   - Integrate safety module functions
   - Write API tests

2. **Frontend Developer:**
   - Create HTML/CSS/JS interface
   - Implement API calls with `fetch()`
   - Add Leaflet.js map integration
   - Implement offline queuing
   - Create demo mode

3. **Safety Module Developer:**
   - Implement safety scoring algorithm
   - Create anomaly detection rules
   - Write unit tests for safety functions
   - Optimize geolocation calculations
   - Document function interfaces

## Testing Endpoints

Use the following test data for development:

```json
// Test journey creation
{
  "student_name": "Test Student",
  "destination": "Test Destination",
  "trusted_contact_name": "Test Contact",
  "trusted_contact_phone": "1234567890",
  "duration_minutes": 30,
  "checkin_interval_minutes": 10,
  "start_latitude": 24.580000,
  "start_longitude": 73.680000,
  "destination_latitude": 24.590000,
  "destination_longitude": 73.690000
}

// Test check-in
{
  "latitude": 24.585000,
  "longitude": 73.685000,
  "battery_level": 75,
  "network_available": true
}
```

## Version
This contract applies to SafeStride version 1.0.0 (hackathon release).

---

**Last Updated**: Hackathon development  
**Maintainer**: Integration Lead  
**Status**: Active - All team members must follow this contract