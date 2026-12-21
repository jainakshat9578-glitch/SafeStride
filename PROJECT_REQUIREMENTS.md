# SafeStride - Project Requirements Document

## 1. Project Overview

**SafeStride** is a privacy-first web application designed to enhance student safety during late-evening commutes. The application intelligently monitors commute journeys, detects anomalies, and manages check-in coordination without requiring continuous location broadcasting. It provides a safety net for students traveling alone during low-visibility hours while respecting their privacy.

## 2. Problem Analysis

### Current Challenges
- Students leaving late-night laboratories or peripheral transit hubs face safety risks in poorly illuminated areas
- Continuous location tracking compromises privacy and exposes users to stalking risks
- Static check-in systems fail silently when battery depletes, cellular coverage drops, or routes deviate
- No intelligent system to detect journey anomalies and escalate appropriately
- Existing solutions either over-share location data or provide inadequate safety coverage

### Risk Factors
- Battery depletion during commute
- Cellular dead zones
- Unexpected route deviations
- Missed check-ins due to distraction or emergency
- Poor lighting conditions

## 3. Proposed Solution

A web application that:
- Uses checkpoint-based location sampling instead of continuous tracking
- Implements intelligent anomaly detection using multiple signals (location, time, battery, connectivity)
- Manages offline check-in queuing for unreliable connectivity
- Provides configurable escalation levels with user-defined trusted contacts
- Offers explainable safety scoring to build user trust

## 4. Target Users

- University students commuting between campus buildings, labs, and residences
- Students using late-night transportation (buses, shuttles, walking)
- Student groups organizing late-evening study sessions or events
- University safety departments seeking non-intrusive monitoring solutions

## 5. Complete Functional Requirements

### 5.1 Core Journey Management
1. **Journey Creation**
   - Create new journeys with student name, destination, estimated duration
   - Set trusted contact information (name, phone, email, relationship)
   - Configure check-in intervals (default: 15 minutes)
   - Set grace period for missed check-ins (default: 5 minutes)

2. **Checkpoint Management**
   - Define start location (automatic from current location)
   - Define destination location
   - Optional intermediate checkpoints
   - Store checkpoint coordinates with timestamps

3. **Active Journey Dashboard**
   - Real-time journey status display
   - Countdown timer to next check-in
   - Current safety score visualization
   - Detected anomalies list
   - Battery level indicator
   - Network connectivity status

### 5.2 Safety Monitoring Features
4. **Location Monitoring**
   - Request browser location permission
   - Collect location at checkpoints only (not continuous)
   - Calculate route deviation using Haversine formula
   - Threshold: >500m deviation triggers warning

5. **Check-in System**
   - Manual "I AM SAFE" check-in button
   - Automatic check-in reminder notifications
   - Missed check-in detection with grace period
   - Offline check-in queuing in LocalStorage

6. **Risk Assessment**
   - Battery risk: <20% = warning, <10% = critical
   - Network connectivity: offline > 5 minutes = warning
   - Time deviation: >15 minutes behind schedule = warning
   - Route deviation: >500m from expected path = warning
   - Multiple simultaneous anomalies = higher escalation

### 5.3 Escalation System
7. **Escalation Levels**
   - **Level 0: Normal** - Journey progressing as expected
   - **Level 1: Reminder** - Check-in due in 2 minutes
   - **Level 2: Warning** - Missed check-in or minor anomaly
   - **Level 3: Trusted Contact** - Multiple anomalies or critical issue
   
8. **Contact Actions**
   - User confirmation before contacting trusted contacts
   - Contact method selection (call, SMS, email)
   - Provide last known location and journey details
   - Include safety score and detected anomalies

### 5.4 Data Management
9. **Journey History**
   - Complete journey logs with timestamps
   - Anomaly records and resolutions
   - Contact escalation history
   - Export journey summary

10. **Offline Support**
    - LocalStorage for pending check-ins
    - Offline anomaly detection
    - Automatic sync when connectivity returns
    - Conflict resolution for concurrent updates

### 5.5 User Interface
11. **Dashboard Features**
    - Responsive mobile-first design
    - Clear safety status indicators
    - Interactive journey map (Leaflet/OpenStreetMap)
    - Emergency contact quick access
    - Demo mode toggle

## 6. Non-Functional Requirements

### 6.1 Performance
- Page load time < 3 seconds
- Check-in response time < 1 second
- Offline operation capability
- Efficient geolocation calculations

### 6.2 Privacy
- No continuous location tracking
- Location data encrypted at rest
- User control over data sharing
- Automatic data deletion after journey completion (configurable)
- No third-party analytics or tracking

### 6.3 Reliability
- 99% uptime during demo
- Graceful degradation when device features unavailable
- Comprehensive error handling
- Data persistence during network interruptions

### 6.4 Usability
- Intuitive mobile interface
- Clear safety status indicators
- Minimal user input required
- Accessible design (WCAG 2.1 AA compliance target)
- Comprehensive help and instructions

### 6.5 Security
- Input validation on all endpoints
- XSS protection
- SQL injection prevention
- Secure contact information storage
- Browser security headers

## 7. Detailed Feature Descriptions

### 7.1 Journey Creation Workflow
1. User enters journey details (name, destination, estimated time)
2. System requests location permission
3. User adds trusted contact information
4. System calculates initial route and checkpoints
5. Journey starts with initial safety score (100)

### 7.2 Active Journey Monitoring
- **Every 15 minutes**: Check-in reminder
- **Every checkpoint**: Location validation
- **Continuous**: Battery and connectivity monitoring
- **Real-time**: Safety score recalculation

### 7.3 Anomaly Detection Logic
```pseudocode
if battery < 20%: score -= 10
if battery < 10%: score -= 20
if offline > 5min: score -= 15
if time_deviation > 15min: score -= 10
if route_deviation > 500m: score -= 25
if missed_checkin: score -= 30

if score < 70: Level 2 Warning
if score < 50: Level 3 Contact Escalation
```

### 7.4 Offline Check-in Queue
1. When offline, check-ins stored in LocalStorage
2. Queue includes: timestamp, location, journey_id
3. On connectivity restore, sync to server
4. Server processes with original timestamps
5. Conflict resolution: server timestamp wins

## 8. User Journey and Application Workflow

### Phase 1: Journey Setup (5 minutes)
1. User opens web app
2. Clicks "Start New Journey"
3. Enters destination and estimated time
4. Adds trusted contact
5. Reviews safety settings
6. Confirms and starts journey

### Phase 2: Active Commute (Variable)
1. App shows active journey dashboard
2. Periodic check-in reminders
3. Location collected at checkpoints
4. Automatic anomaly detection
5. Safety score updates in real-time

### Phase 3: Anomaly Response
1. Warning appears for minor anomalies
2. User can acknowledge or check in
3. For critical issues, contact escalation initiated
4. User confirms before contacting trusted contact
5. Escalation includes journey details and last location

### Phase 4: Journey Completion
1. User arrives at destination
2. Manually marks journey complete
3. System generates journey summary
4. Data archived to history
5. Option to delete location data

## 9. Frontend Requirements

### 9.1 Core Components
- **Dashboard Page**: Main interface with journey status
- **Journey Creation Form**: Start new journey
- **Journey History View**: Past journeys list
- **Settings Page**: User preferences and contacts
- **Emergency View**: Critical alert interface

### 9.2 Technical Requirements
- HTML5 semantic markup
- CSS3 with responsive design (mobile-first)
- Vanilla JavaScript (no frameworks)
- Leaflet.js for map visualization
- OpenStreetMap tiles via CDN
- Browser Geolocation API
- Network Information API (where supported)
- LocalStorage for offline data
- Service Worker for offline capability (stretch goal)

### 9.3 UI/UX Specifications
- Color scheme: Safety-focused (green = safe, yellow = warning, red = critical)
- Clear typography hierarchy
- Touch-friendly buttons (>44px)
- Status indicators with icons
- Progress indicators for check-ins
- Map integration showing route and current location
- Demo mode with simulated data

## 10. Backend Requirements

### 10.1 API Endpoints

#### Journey Management
- `POST /journeys` - Create new journey
- `GET /journeys/{journey_id}` - Get journey details
- `PUT /journeys/{journey_id}` - Update journey status
- `DELETE /journeys/{journey_id}` - Cancel journey
- `GET /journeys/{journey_id}/checkpoints` - Get checkpoints
- `POST /journeys/{journey_id}/checkpoints` - Add checkpoint
- `POST /journeys/{journey_id}/checkins` - Record check-in
- `GET /journeys/{journey_id}/history` - Get journey history

#### Safety Monitoring
- `POST /anomalies` - Report anomaly
- `GET /journeys/{journey_id}/safety-score` - Get current safety score
- `POST /escalations` - Initiate contact escalation
- `GET /journeys/{journey_id}/escalations` - Get escalation history

#### Contact Management
- `POST /contacts` - Add trusted contact
- `GET /contacts` - List trusted contacts
- `PUT /contacts/{contact_id}` - Update contact
- `DELETE /contacts/{contact_id}` - Remove contact

#### System Status
- `GET /health` - System health check
- `GET /status` - API status

### 10.2 Data Models

#### Journey Model
```python
{
    "id": "uuid",
    "user_id": "string",
    "student_name": "string",
    "destination": "string",
    "estimated_duration_minutes": int,
    "start_time": "datetime",
    "end_time": "datetime",
    "status": "active|completed|cancelled",
    "safety_score": int,
    "escalation_level": int,
    "created_at": "datetime",
    "updated_at": "datetime"
}
```

#### Checkpoint Model
```python
{
    "id": "uuid",
    "journey_id": "uuid",
    "latitude": float,
    "longitude": float,
    "expected_time": "datetime",
    "actual_time": "datetime",
    "deviation_meters": float,
    "created_at": "datetime"
}
```

#### Check-in Model
```python
{
    "id": "uuid",
    "journey_id": "uuid",
    "timestamp": "datetime",
    "latitude": float,
    "longitude": float,
    "battery_level": int,
    "network_status": "online|offline",
    "is_manual": bool,
    "created_at": "datetime"
}
```

#### Contact Model
```python
{
    "id": "uuid",
    "user_id": "string",
    "name": "string",
    "phone": "string",
    "email": "string",
    "relationship": "string",
    "is_primary": bool,
    "created_at": "datetime"
}
```

## 11. Database Requirements

### 11.1 SQLite Schema

```sql
-- Journeys table
CREATE TABLE journeys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    destination TEXT NOT NULL,
    estimated_duration_minutes INTEGER NOT NULL,
    start_time TIMESTAMP NOT NULL,
    end_time TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'active',
    safety_score INTEGER DEFAULT 100,
    escalation_level INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Checkpoints table
CREATE TABLE checkpoints (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    expected_time TIMESTAMP NOT NULL,
    actual_time TIMESTAMP,
    deviation_meters REAL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (journey_id) REFERENCES journeys(id)
);

-- Checkins table
CREATE TABLE checkins (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL,
    timestamp TIMESTAMP NOT NULL,
    latitude REAL,
    longitude REAL,
    battery_level INTEGER,
    network_status TEXT,
    is_manual BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (journey_id) REFERENCES journeys(id)
);

-- Contacts table
CREATE TABLE contacts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    relationship TEXT,
    is_primary BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Anomalies table
CREATE TABLE anomalies (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL,
    anomaly_type TEXT NOT NULL,
    severity INTEGER NOT NULL,
    description TEXT,
    resolved BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (journey_id) REFERENCES journeys(id)
);

-- Escalations table
CREATE TABLE escalations (
    id TEXT PRIMARY KEY,
    journey_id TEXT NOT NULL,
    contact_id TEXT NOT NULL,
    level INTEGER NOT NULL,
    message TEXT,
    sent_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (journey_id) REFERENCES journeys(id),
    FOREIGN KEY (contact_id) REFERENCES contacts(id)
);
```

### 11.2 Indexes
- `journeys(user_id, status)`
- `checkpoints(journey_id)`
- `checkins(journey_id, timestamp)`
- `anomalies(journey_id, created_at)`

## 12. Safety Intelligence Requirements

### 12.1 Risk Assessment Module

#### Input Signals
1. **Location Data**: Checkpoint coordinates and timestamps
2. **Temporal Data**: Scheduled vs actual timings
3. **Device Data**: Battery level, network status
4. **User Data**: Check-in compliance, manual interventions

#### Calculation Logic
```python
def calculate_safety_score(journey):
    score = 100
    
    # Time deviation penalty
    if journey.time_deviation > 15:
        score -= 10
    elif journey.time_deviation > 30:
        score -= 20
    
    # Route deviation penalty
    if journey.route_deviation > 500:
        score -= 25
    elif journey.route_deviation > 1000:
        score -= 40
    
    # Battery penalty
    if journey.battery_level < 10:
        score -= 20
    elif journey.battery_level < 20:
        score -= 10
    
    # Network penalty
    if journey.offline_duration > 300:  # 5 minutes
        score -= 15
    
    # Check-in penalty
    if journey.missed_checkins > 0:
        score -= (journey.missed_checkins * 30)
    
    return max(0, score)  # Ensure non-negative
```

### 12.2 Anomaly Detection Rules

#### Rule 1: Route Deviation
```python
def detect_route_deviation(checkpoint, expected_location):
    distance = haversine(
        checkpoint.latitude, checkpoint.longitude,
        expected_location.latitude, expected_location.longitude
    )
    return distance > 500  # meters
```

#### Rule 2: Temporal Deviation
```python
def detect_time_deviation(actual_time, expected_time):
    deviation = abs((actual_time - expected_time).total_seconds() / 60)
    return deviation > 15  # minutes
```

#### Rule 3: Battery Risk
```python
def detect_battery_risk(battery_level):
    if battery_level is None:
        return False
    return battery_level < 20
```

#### Rule 4: Network Risk
```python
def detect_network_risk(last_online, current_time):
    if last_online is None:
        return False
    offline_duration = (current_time - last_online).total_seconds()
    return offline_duration > 300  # 5 minutes
```

### 12.3 Escalation Decision Tree
1. **Score ≥ 80**: Level 0 - Normal
2. **70 ≤ Score < 80**: Level 1 - Reminder (check-in due soon)
3. **50 ≤ Score < 70**: Level 2 - Warning (anomaly detected)
4. **Score < 50**: Level 3 - Contact Escalation (critical)
5. **Manual trigger**: Immediate Level 3 (user-initiated emergency)

## 13. Offline Handling Requirements

### 13.1 LocalStorage Structure
```javascript
{
    "pending_checkins": [
        {
            "journey_id": "uuid",
            "timestamp": "ISO8601",
            "latitude": 0.0,
            "longitude": 0.0,
            "battery_level": 100,
            "network_status": "offline",
            "is_manual": true
        }
    ],
    "pending_anomalies": [
        {
            "journey_id": "uuid",
            "anomaly_type": "missed_checkin",
            "severity": 2,
            "description": "Missed check-in at 22:30",
            "detected_at": "ISO8601"
        }
    ],
    "last_sync": "ISO8601",
    "sync_queue": []
}
```

### 13.2 Sync Strategy
1. **On App Load**: Check connectivity, attempt sync
2. **On Connectivity Change**: Trigger sync
3. **Manual Sync**: User-initiated from dashboard
4. **Conflict Resolution**: Server timestamp takes precedence
5. **Retry Logic**: Exponential backoff for failed syncs

### 13.3 Offline Operations
- Check-in recording to LocalStorage
- Anomaly detection based on available data
- Countdown timers continue
- Safety score calculation with available signals
- User interface indicates offline status

## 14. API Requirements

### 14.1 Request/Response Formats

#### Create Journey Request
```json
POST /journeys
{
    "student_name": "Jane Doe",
    "destination": "University Dormitory",
    "estimated_duration_minutes": 45,
    "start_location": {
        "latitude": 40.7128,
        "longitude": -74.0060
    },
    "check_in_interval_minutes": 15,
    "grace_period_minutes": 5,
    "trusted_contacts": [
        {
            "name": "John Smith",
            "phone": "+1234567890",
            "email": "john@example.com",
            "relationship": "Friend",
            "is_primary": true
        }
    ]
}
```

#### Create Journey Response
```json
{
    "journey_id": "uuid",
    "status": "active",
    "safety_score": 100,
    "next_check_in": "2024-01-15T22:30:00Z",
    "dashboard_url": "/dashboard/journey/uuid"
}
```

### 14.2 Error Handling
- **400 Bad Request**: Invalid input data
- **401 Unauthorized**: Missing or invalid authentication
- **404 Not Found**: Resource not found
- **409 Conflict**: Resource conflict
- **422 Unprocessable Entity**: Validation error
- **500 Internal Server Error**: Server error

### 14.3 Rate Limiting
- 100 requests per minute per IP
- 1000 requests per hour per IP
- Exponential backoff on rate limit exceedance

## 15. Privacy and Security Requirements

### 15.1 Privacy Principles
1. **Data Minimization**: Collect only necessary data
2. **Purpose Limitation**: Use data only for safety purposes
3. **Storage Limitation**: Delete location data after journey completion
4. **User Control**: Users can delete their data at any time
5. **Transparency**: Clear privacy policy and data usage explanation

### 15.2 Security Measures
1. **Input Validation**: All user inputs validated
2. **SQL Injection Prevention**: Parameterized queries only
3. **XSS Protection**: Content Security Policy headers
4. **CORS Configuration**: Restrict to trusted origins
5. **HTTPS Enforcement**: All communications encrypted
6. **Security Headers**: HSTS, X-Frame-Options, etc.

### 15.3 Data Protection
- Location data encrypted at rest
- Contact information stored securely
- No sensitive data in logs
- Regular security review of code

## 16. Three-Member Responsibility Division

### Member 1: Backend and REST APIs
**Primary Responsibilities:**
- FastAPI application setup and configuration
- Database schema design and implementation
- All API endpoint development
- Data validation with Pydantic
- Error handling and logging
- API documentation

**Owns:**
- `backend/` directory
- `backend/main.py` - Main application file
- `backend/models.py` - Pydantic models
- `backend/database.py` - Database connection and queries
- `backend/routers/` - API route handlers
- `backend/config.py` - Configuration management

**Deliverables:**
- Functional REST API with all endpoints
- SQLite database with proper schema
- Comprehensive error handling
- API documentation

### Member 2: Frontend and UI/UX
**Primary Responsibilities:**
- Responsive HTML/CSS/JavaScript implementation
- Leaflet.js map integration
- Dashboard interface development
- Journey creation forms
- Mobile-first responsive design
- Browser API integration (Geolocation, Network Info)

**Owns:**
- `frontend/` directory
- `frontend/index.html` - Main dashboard
- `frontend/css/` - Stylesheets
- `frontend/js/` - JavaScript modules
- `frontend/assets/` - Images and icons
- `frontend/demo/` - Demo mode simulation

**Deliverables:**
- Fully functional frontend interface
- Responsive mobile design
- Interactive map with route visualization
- Offline capability with LocalStorage
- Demo mode for presentation

### Member 3: Safety Intelligence and Testing
**Primary Responsibilities:**
- Safety scoring algorithm implementation
- Anomaly detection logic
- Offline event processing
- Test suite development
- Integration testing
- Performance optimization

**Owns:**
- `safety/` directory
- `safety/scoring.py` - Safety score calculation
- `safety/anomaly_detection.py` - Anomaly detection rules
- `safety/escalation.py` - Escalation logic
- `tests/` directory
- `tests/test_backend.py` - Backend tests
- `tests/test_frontend.py` - Frontend tests
- `tests/test_safety.py` - Safety logic tests

**Deliverables:**
- Functional safety scoring system
- Comprehensive test suite
- Offline sync implementation
- Performance monitoring
- Integration validation

## 17. Exact Folder Structure

```
safestride/
│
├── backend/
│   ├── __init__.py
│   ├── main.py              # FastAPI application
│   ├── config.py            # Configuration settings
│   ├── database.py          # Database connection and queries
│   ├── models.py            # Pydantic models
│   ├── schemas.py           # SQLAlchemy schemas (if needed)
│   ├── dependencies.py      # Dependency injection
│   ├── middleware.py        # Custom middleware
│   │
│   ├── routers/
│   │   ├── __init__.py
│   │   ├── journeys.py      # Journey endpoints
│   │   ├── checkins.py      # Check-in endpoints
│   │   ├── safety.py        # Safety monitoring endpoints
│   │   ├── contacts.py      # Contact management endpoints
│   │   └── system.py        # System status endpoints
│   │
│   └── utils/
│       ├── __init__.py
│       ├── validation.py    # Input validation utilities
│       ├── security.py      # Security utilities
│       └── helpers.py       # General helper functions
│
├── frontend/
│   ├── index.html           # Main dashboard
│   ├── create.html          # Journey creation form
│   ├── history.html         # Journey history
│   ├── settings.html        # User settings
│   ├── emergency.html       # Emergency view
│   │
│   ├── css/
│   │   ├── style.css        # Main stylesheet
│   │   ├── dashboard.css    # Dashboard-specific styles
│   │   ├── forms.css        # Form styles
│   │   └── responsive.css   # Responsive adjustments
│   │
│   ├── js/
│   │   ├── app.js           # Main application logic
│   │   ├── dashboard.js     # Dashboard functionality
│   │   ├── map.js           # Leaflet map integration
│   │   ├── offline.js       # Offline handling
│   │   ├── safety.js        # Safety monitoring
│   │   ├── api.js           # API communication
│   │   └── demo.js          # Demo mode simulation
│   │
│   ├── assets/
│   │   ├── icons/
│   │   ├── images/
│   │   └── fonts/
│   │
│   └── demo/
│       ├── demo-data.js     # Demo data simulation
│       └── demo-controls.js # Demo mode controls
│
├── safety/
│   ├── __init__.py
│   ├── scoring.py           # Safety score calculation
│   ├── anomaly_detection.py # Anomaly detection logic
│   ├── escalation.py        # Escalation decision tree
│   ├── offline_processing.py # Offline event processing
│   └── utils/
│       ├── geolocation.py   # Haversine distance calculation
│       └── risk_assessment.py # Risk factor assessment
│
├── tests/
│   ├── __init__.py
│   ├── conftest.py          # Test configuration
│   ├── test_backend.py      # Backend API tests
│   ├── test_safety.py       # Safety logic tests
│   ├── test_integration.py  # Integration tests
│   └── test_frontend/       # Frontend tests
│       ├── test_ui.html     # UI test page
│       └── test_functionality.js # Frontend functionality tests
│
├── requirements.txt         # Python dependencies
├── PROJECT_REQUIREMENTS.md  # This document
├── README.md               # Project overview
├── .env.example            # Environment variables template
├── .gitignore              # Git ignore rules
└── LICENSE                 # Project license
```

## 18. Integration Requirements

### 18.1 Frontend-Backend Integration
- REST API communication using Fetch API
- JSON request/response format
- CORS configuration for cross-origin requests
- Authentication state management
- Error handling and user feedback

### 18.2 Map Integration
- Leaflet.js via CDN
- OpenStreetMap tiles
- Route plotting between checkpoints
- Current location marker
- Geofence visualization
- Interactive map controls

### 18.3 Browser API Integration
- Geolocation API for position tracking
- Network Information API (if available)
- Battery Status API (if available)
- LocalStorage for offline data
- Service Workers for offline capability (stretch goal)

### 18.4 Safety Module Integration
- Real-time safety score updates
- Anomaly notification system
- Escalation workflow integration
- Offline sync coordination

## 19. Testing Requirements

### 19.1 Backend Testing
- **Unit Tests**: Individual function testing
- **Integration Tests**: API endpoint testing
- **Database Tests**: CRUD operation testing
- **Validation Tests**: Input validation testing
- **Error Handling**: Error response testing

### 19.2 Frontend Testing
- **UI Tests**: Interface functionality testing
- **Browser Compatibility**: Cross-browser testing
- **Responsive Design**: Mobile/desktop layout testing
- **JavaScript Tests**: Functionality testing
- **Offline Testing**: Offline mode testing

### 19.3 Safety Module Testing
- **Algorithm Tests**: Safety score calculation testing
- **Anomaly Detection**: Rule-based detection testing
- **Edge Cases**: Boundary condition testing
- **Performance**: Calculation speed testing

### 19.4 Integration Testing
- **End-to-End Tests**: Complete workflow testing
- **API Integration**: Frontend-backend communication testing
- **Offline Sync**: Data synchronization testing
- **Error Recovery**: Failure scenario testing

### 19.5 Test Coverage Goals
- Backend: 80% coverage
- Safety module: 90% coverage
- Critical paths: 100% coverage
- Integration points: 100% testing

## 20. Six-Hour Development Priorities

### Hour 1: Project Setup and Foundation
1. **All Members**: Review requirements and agree on interfaces
2. **Member 1**: FastAPI skeleton, basic endpoints, database setup
3. **Member 2**: HTML structure, CSS foundation, basic layout
4. **Member 3**: Test environment setup, safety module skeleton

### Hour 2: Core Functionality
1. **Member 1**: Complete CRUD operations for journeys and check-ins
2. **Member 2**: Journey creation form, dashboard layout
3. **Member 3**: Basic safety scoring, anomaly detection rules

### Hour 3: Integration and Data Flow
1. **Member 1**: API integration with frontend, CORS setup
2. **Member 2**: Map integration, location API integration
3. **Member 3**: Offline handling, LocalStorage implementation

### Hour 4: Safety Features
1. **Member 1**: Safety endpoints, escalation endpoints
2. **Member 2**: Safety dashboard, anomaly display
3. **Member 3**: Complete safety algorithms, escalation logic

### Hour 5: Polish and Testing
1. **Member 1**: Error handling, input validation, API documentation
2. **Member 2**: Responsive design, UX polish, demo mode
3. **Member 3**: Comprehensive testing, bug fixing, performance tuning

### Hour 6: Integration and Final Demo
1. **All Members**: Integration testing, bug fixes
2. **All Members**: Demo preparation, scenario testing
3. **All Members**: Final polish, documentation update

### Priority Order (Must-Have Features)
1. Journey creation and basic dashboard
2. Manual check-in functionality
3. Basic safety scoring
4. Offline check-in queuing
5. Map integration with route display
6. Trusted contact management
7. Demo mode for presentation

## 21. Final Hackathon Demonstration Scenario

### Demo Script (5-minute presentation)

#### Introduction (30 seconds)
"Good evening! We present SafeStride - a privacy-first safety application for students commuting during late hours. Our solution addresses the tension between safety and privacy by using intelligent checkpoint monitoring instead of continuous tracking."

#### Scenario Setup (60 seconds)
"Let me demonstrate with a typical scenario: Jane is leaving the computer lab at 10 PM to walk back to her dormitory 45 minutes away. She opens SafeStride and creates a new journey."

**Live Demo Actions:**
1. Open application
2. Create journey: "Jane Doe" → "University Dormitory" → 45 minutes
3. Add trusted contact: "Roommate, +1-555-0123"
4. Start journey

#### Active Journey Monitoring (90 seconds)
"Now Jane's journey is active. Notice the dashboard shows her safety score, next check-in countdown, and route map. The system will:
- Remind her to check in every 15 minutes
- Monitor her route using checkpoint locations only
- Track battery and network status
- Detect anomalies automatically"

**Live Demo Actions:**
1. Show dashboard with safety score (100)
2. Demonstrate manual "I AM SAFE" check-in
3. Show map with route and current location
4. Trigger simulated anomaly (battery low)

#### Anomaly Response (90 seconds)
"Oh no! Jane's battery drops below 10%. The system detects this and lowers her safety score. If she misses her next check-in, the system will escalate. Let's see what happens when multiple anomalies occur."

**Live Demo Actions:**
1. Show safety score dropping (100 → 80)
2. Simulate missed check-in
3. Show escalation to Level 2 (Warning)
4. Demonstrate contact escalation confirmation

#### Offline Capability (60 seconds)
"What if Jane enters a cellular dead zone? SafeStride continues working offline. Check-ins are queued locally and sync automatically when connectivity returns."

**Live Demo Actions:**
1. Switch to offline mode
2. Record check-in (shows "Offline - Will Sync")
3. Restore connectivity
4. Show automatic sync success

#### Conclusion (30 seconds)
"SafeStride provides intelligent safety monitoring while respecting privacy. No continuous tracking, comprehensive anomaly detection, and robust offline support. Thank you!"

### Demo Features to Highlight
1. Privacy-first design (checkpoints only, no continuous tracking)
2. Intelligent anomaly detection (multiple signal types)
3. Offline capability with automatic sync
4. Configurable escalation with user control
5. Responsive mobile interface
6. Clear safety visualization

## 22. Future Enhancements

### Short-term (Post-hackathon)
1. **User Authentication**: Account creation and login
2. **Push Notifications**: Browser push API for reminders
3. **SMS Integration**: Actual SMS alerts to trusted contacts
4. **Group Journeys**: Multiple students traveling together
5. **University Integration**: Campus safety department dashboard

### Medium-term
1. **Mobile App**: Native iOS/Android applications
2. **Real-time Sharing**: Optional live location sharing with contacts
3. **AI-Powered Predictions**: Machine learning for route prediction
4. **Emergency Services Integration**: Direct alert to campus police
5. **Multi-language Support**: International student accessibility

### Long-term
1. **Campus-wide Deployment**: University adoption
2. **Public Transportation Integration**: Bus/train schedule coordination
3. **Community Safety Network**: Neighborhood watch integration
4. **Advanced Analytics**: Safety hotspot identification
5. **IoT Integration**: Smart campus beacon integration

### Technical Enhancements
1. **Progressive Web App**: Improved offline capabilities
2. **WebSocket Support**: Real-time updates
3. **Database Migration**: PostgreSQL for production scale
4. **Containerization**: Docker deployment
5. **CI/CD Pipeline**: Automated testing and deployment

---

**Last Updated**: Hackathon development document  
**Version**: 1.0  
**Status**: Ready for implementation