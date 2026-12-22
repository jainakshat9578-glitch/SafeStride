# SafeStride Design Document

SafeStride is a privacy-first web application for students who travel late in the evening. It replaces continuous location sharing with scheduled, student-initiated check-ins, assesses each check-in with a rule-based engine, and records an escalation inside the app when a check-in is overdue.

**Scope of this document.** It describes the code in this repository (`backend/`, `frontend/`, `safety/`). Statements come from reading the code and from running it in a development environment. Nothing here describes a deployed system, because none exists. Features are labelled **Implemented**, **Partial** or **Not implemented**. Where the older planning documents (`PROJECT_REQUIREMENTS.md`, `API_CONTRACT.md`) disagree with the code, the code is the source of truth. Section 10.3 lists the differences.

## Contents

1. [Project Overview](#1-project-overview)
2. [System Architecture](#2-system-architecture)
3. [Technology Stack](#3-technology-stack)
4. [End-to-End Application Workflow](#4-end-to-end-application-workflow)
5. [Safety Engine Design](#5-safety-engine-design)
6. [API Design](#6-api-design)
7. [Database Design](#7-database-design)
8. [Privacy and Security Considerations](#8-privacy-and-security-considerations)
9. [Error Handling and Testing](#9-error-handling-and-testing)
10. [Limitations and Future Scope](#10-limitations-and-future-scope)
11. [Appendix A: Running Locally](#appendix-a-running-locally)
12. [Appendix B: Configuration Reference](#appendix-b-configuration-reference)

---

## 1. Project Overview

### 1.1 What SafeStride does

A student starts a journey by entering a destination, an expected duration, a check-in interval and a trusted contact. While the journey is active, the app shows a countdown to the next check-in and a large **I AM SAFE** button. Each press sends one checkpoint to the backend: an optional position, the battery level if the browser exposes it, and whether the device reports a network connection.

The backend stores the checkpoint and runs a deterministic safety engine over the journey. The engine produces a risk level, a list of detected anomalies, a recommended action and an escalation level from 0 to 3. If a check-in is overdue beyond a grace period, the backend also saves an **escalation record** in its database and returns it to the frontend, which shows a banner.

The student can open their phone's SMS or call app from the journey screen, pre-filled for the trusted contact. SafeStride does not send that message itself.

### 1.2 Problem being addressed

Late-evening routes to labs and transit hubs are often poorly lit. Continuous location broadcasting exposes the traveller to stalking risk. A static "check in later" reminder fails silently if the battery dies, the signal drops or the route changes. SafeStride tries a middle path: share a small number of deliberate checkpoints and make the reasoning behind every warning visible.

### 1.3 Target users

| User | Role in the system |
|---|---|
| Students travelling late in the evening | Primary user. Creates journeys, checks in, completes journeys. |
| Trusted contact (parent, friend, roommate) | Stored as a name and phone number on the journey. The student can contact them through the device's SMS or call app. The contact has no account, receives nothing automatically and has no screen of their own. |

### 1.4 Objectives and their status

| Objective | Status | How |
|---|---|---|
| No continuous location tracking | Implemented | Position is read with `getCurrentPosition` only at journey start and on each check-in (Section 8.1). |
| Scheduled check-ins with a countdown | Implemented | Interval chosen per journey (5 to 60 minutes accepted by the API; the form offers 5 to 30). |
| Detect missed check-ins | Implemented, evaluated on request | Computed when a check-in, the journey or the safety assessment is requested. There is no background scheduler (Section 10.2). |
| Detect route deviation | Implemented | Distance from the latest check-in to the straight start-to-destination line, using the Haversine formula. |
| Use battery and connectivity signals | Implemented | Battery level and the device-reported online flag from the latest check-in. |
| Explainable safety assessment | Implemented | Each anomaly carries a type, severity and plain-language description. The score is a sum of published point values. |
| Escalation ladder | Implemented as in-app records | Levels 0 to 3. Level 3 means "the trusted-contact step has been reached". Nothing is sent. |
| Offline check-in queue | Implemented in the browser | Check-ins and completions made offline are stored in LocalStorage and sent when connectivity returns (Section 4.7). |
| Journey history | Implemented | Backend list plus entries stored on the device. |
| Demo mode | Implemented | Simulated, clearly labelled journeys that never reach the backend. |

### 1.5 What SafeStride does not do

These limits apply to every section of this document.

- **The safety engine is rule-based.** It contains no machine-learning or AI model.
- **No SMS, WhatsApp, phone-call or other notification is sent to a trusted contact.** No messaging provider is integrated. The trusted contact's details are stored, which does not mean anything is delivered.
- **There is no guaranteed continuous or background GPS tracking.** Location is read only when the page is open and the student starts a journey or checks in.
- **It does not guarantee emergency detection or emergency response.** It does not contact emergency services.
- **It is not production-ready.** There is no authentication, authorization, rate limiting or TLS, and it has not been security-reviewed (Section 8.4).

---

## 2. System Architecture

### 2.1 Overview

```mermaid
flowchart LR
    subgraph Browser["Browser: frontend/"]
        UI["index.html and CSS"]
        APP["app.js controller"]
        MODS["config, utils, storage, device, api, demo, ui"]
        LS[("LocalStorage")]
    end

    subgraph Backend["FastAPI backend: backend/"]
        MAIN["main.py: CORS, error handlers, startup"]
        ROUTES["routes/health.py and routes/journeys.py"]
        DBM["database.py"]
        ADAPTER["safety_adapter.py"]
    end

    ENGINE["safety/engine.py: pure functions"]
    SQLITE[("SQLite file: backend/data/safestride.db")]
    EXT["Third-party hosts: unpkg, OpenStreetMap tiles, Google Fonts"]

    UI --> APP
    APP --> MODS
    MODS --> LS
    MODS -->|"JSON over HTTP"| MAIN
    MAIN --> ROUTES
    ROUTES --> DBM
    ROUTES --> ADAPTER
    DBM --> SQLITE
    ADAPTER --> ENGINE
    Browser -.->|"static assets and map tiles"| EXT
```

| Component | Responsibility | Owns |
|---|---|---|
| Frontend | UI, countdown, device APIs, local persistence, offline queue, demo mode | `frontend/` |
| Backend | HTTP API, validation, persistence, escalation records, error envelope | `backend/` |
| Safety engine | Risk assessment and escalation ladder as pure functions | `safety/engine.py` |
| Safety adapter | Translates journey rows to engine inputs and engine output to API shapes | `backend/safety_adapter.py` |
| Database | Journeys, check-ins and escalation records | `backend/data/safestride.db` (created at startup) |

The backend never contains safety rules. The engine has no server, no database and no I/O. `safety_adapter.py` is the only file that connects them.

### 2.2 Frontend architecture

The frontend is a static single-page application. There is no framework, bundler or package manager. `index.html` loads eight scripts with `defer`, in this order, and each script attaches one object to `window`:

| Script | Global | Responsibility |
|---|---|---|
| `js/config.js` | `SS_CONFIG` | API base URL (`http://127.0.0.1:8000`), endpoint builders, timeouts, LocalStorage keys, the built-in demo destination list |
| `js/utils.js` | `SSUtils` | DOM helpers, HTML escaping, date and countdown formatting, phone normalization (`normalizePhone`), `sms:` and `tel:` link builders |
| `js/storage.js` | `SSStorage` | LocalStorage reads and writes: profile, current journey, last completed journey, history, offline queue, demo flag |
| `js/device.js` | `SSDevice` | Geolocation (single read), Battery Status API when present, online flag, connection label |
| `js/api.js` | `SSApi` | All `fetch` calls, request payload builders, response normalizers, `ApiError` |
| `js/demo.js` | `SSDemo` | Simulated journey, check-in, completion and safety data for demo mode |
| `js/ui.js` | `SSUI` | Toasts, the confirmation `<dialog>`, button loading state |
| `js/app.js` | none | Controller: state, navigation, rendering, form handling, check-in and completion flows, offline sync, map |

**Views.** `index.html` contains five sections that `app.js` shows and hides: Dashboard, Start journey, Active journey, Journey complete and History. Navigation is a left sidebar from 960 px wide and a fixed bottom bar below that. A second breakpoint at 720 px only widens the content padding and puts form rows in two columns. The styling uses CSS custom properties in `css/variables.css` and a dark theme. A `prefers-reduced-motion` rule is present. Toasts use an `aria-live` region. The accessibility of the application as a whole has not been audited.

**State and timers.** `app.js` keeps one in-memory `state` object. A single `setInterval` fires every second. It updates the countdown. Every 30th tick it refreshes the safety assessment if a journey is active. Every 60th tick it re-reads the battery and pings the backend health endpoint. These timers run only while the page is open, and browsers may throttle them in background tabs.

**Map.** When the active view opens, Leaflet draws start and destination markers and a dashed straight line between them on OpenStreetMap tiles. If Leaflet failed to load, or the device is offline, a text fallback replaces the map.

**Local persistence.** LocalStorage keys are listed in `SS_CONFIG.STORAGE_KEYS`: `safestride.profile`, `safestride.currentJourney`, `safestride.lastCompleted`, `safestride.history` (at most 30 entries), `safestride.pendingQueue` and `safestride.demoMode`.

**Data source separation.** Every journey carries `source: 'backend'` or `source: 'demo'`. Demo journeys are labelled in the UI and are never sent to the backend. A failed backend call is never turned into a fake success.

### 2.3 Backend architecture

| File | Responsibility |
|---|---|
| `backend/main.py` | Creates the FastAPI app, applies CORS, registers error handlers and routers, calls `init_db()` on startup. Runnable with `python -m backend.main`. |
| `backend/routes/health.py` | `GET /api/health`. Pings the database and returns 503 if it is unreachable. |
| `backend/routes/journeys.py` | The six journey endpoints, escalation-record logic and missed check-in counting. |
| `backend/models.py` | Pydantic request and response models with strict field constraints. |
| `backend/database.py` | Schema, connection handling, transactions and every SQL statement (all parameterized). |
| `backend/safety_adapter.py` | Calls the safety engine and maps its output. Contains a degraded-mode fallback assessor (Section 5.8). |
| `backend/errors.py` | One error envelope, `{"error": ..., "detail": ...}`, for every failure path. |
| `backend/config.py` | Environment-driven settings (Appendix B). |
| `backend/timeutils.py` | UTC helpers. All timestamps are ISO 8601 strings ending in `Z`. |

Design choices that matter:

- **Synchronous route functions.** FastAPI runs them in a thread pool, so blocking `sqlite3` calls do not stall the event loop.
- **One connection per request, one transaction per request.** Write requests start with `BEGIN IMMEDIATE`, so two simultaneous check-ins on the same journey are processed one after the other. A rollback happens on any exception.
- **No scheduler.** Nothing runs between requests (Section 10.2).

### 2.4 Safety engine architecture

`safety/engine.py` is a library of pure functions with no side effects. It is imported by `safety_adapter.py` as `safety.engine`. `main.py` puts the repository root on `sys.path` so the import works regardless of how the server is started. The backend calls one function, `calculate_safety_score(journey_data, checkins)`, which composes the engine's other public functions (Section 5).

### 2.5 Database architecture

A single SQLite file accessed through the standard-library `sqlite3` module. There is no ORM. The schema is created with `CREATE TABLE IF NOT EXISTS` on every startup. The connection enables write-ahead logging (WAL), foreign keys and a 5-second busy timeout. Details are in Section 7.

### 2.6 Communication between components

| From | To | Mechanism |
|---|---|---|
| Frontend | Backend | `fetch` with JSON bodies to `http://127.0.0.1:8000`. A 10-second timeout applies (3.5 seconds for the health ping). |
| Frontend | Backend (cross-origin) | The page is served from a different origin (for example `http://127.0.0.1:5500`), so the backend allows CORS for `localhost` and `127.0.0.1` on any port. Further origins can be added through `CORS_ORIGINS`. A page opened from `file://` is not allowed. |
| Backend | Safety engine | In-process Python function call through the adapter. |
| Backend | Database | `sqlite3`, one connection per request. |
| Frontend | Third parties | Leaflet from unpkg (with integrity hashes), map tiles from OpenStreetMap, fonts from Google Fonts. |

### 2.7 Key design decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Checkpoint-based location, not tracking | Core privacy requirement. | The engine knows only the last reported point, so it cannot see a route being left between check-ins. |
| Rule-based, additive risk score | Every warning can be explained from a few published numbers. Behaviour is deterministic and unit-testable. | Thresholds are fixed constants. They have not been calibrated against real journeys. |
| Escalation as an in-app record | No messaging provider is integrated. Claiming a delivery that did not happen would be unsafe. | A trusted contact is never reached automatically. |
| Engine as a pure library behind an adapter | Frontend, backend and safety work could proceed independently. | The adapter must translate between two shapes (Section 5.7). |
| Overdue state evaluated on request | Keeps the backend a plain request and response service. | Overdue is noticed only when the page polls (every 30 seconds while open) or someone calls the API. |
| SQLite with per-request connections | Zero setup, adequate for a demo workload. | Not a multi-node design. |
| Vanilla JavaScript, no build step | Fast to run and read. | No type checking, no module system and no automated frontend tests. |
| Demo mode kept separate from backend data | The app can be shown without a server, without presenting simulated data as real. | Two code paths to maintain. |

---

## 3. Technology Stack

Versions are taken from `requirements.txt`.

| Layer | Technology | Version | Role |
|---|---|---|---|
| Frontend | HTML5, CSS3, plain JavaScript | n/a | UI, no framework, no bundler, no npm |
| Map | Leaflet | 1.9.4 (unpkg CDN, integrity-checked) | Start and destination markers |
| Map data | OpenStreetMap tiles | n/a | Base map |
| Fonts | Google Fonts: Inter, Plus Jakarta Sans | n/a | Typography |
| Backend language | Python | 3.11 or newer targeted (run on 3.14.6) | Backend and safety engine |
| Web framework | FastAPI | 0.168.4 | Routing, OpenAPI and Swagger UI at `/docs` |
| Server | Uvicorn | 0.58.0 | ASGI server |
| Validation | Pydantic | 2.13.4 | Request and response models |
| Configuration | python-dotenv | 1.2.4 | Loads an optional `.env` file |
| Database | SQLite through stdlib `sqlite3` | n/a | Persistence |
| Testing | pytest | 9.2.0 | Runs the safety unit tests |
| Testing | httpx | 0.29.0 | Listed in `requirements.txt`. No committed test uses it. |

**Browser APIs used:** Geolocation (single read), Battery Status (`navigator.getBattery`, where the browser provides it), `navigator.onLine` with `online` and `offline` events, `navigator.connection.effectiveType` (displayed as a label only), LocalStorage, Fetch with `AbortController`, and the `<dialog>` element.

**Not present in the repository:** an ORM, authentication libraries, a job scheduler, any SMS or messaging SDK, a service worker, a build toolchain and CI configuration.

---

## 4. End-to-End Application Workflow

```mermaid
sequenceDiagram
    actor S as Student
    participant FE as Browser frontend
    participant API as FastAPI backend
    participant AD as safety_adapter.py
    participant EN as safety/engine.py
    participant DB as SQLite

    S->>FE: Fill in the form and press Start journey
    FE->>FE: Validate, normalise the phone number, read position once
    FE->>API: POST /api/journeys
    API->>API: Pydantic validation
    API->>DB: INSERT journey with next_checkin = start + interval
    API-->>FE: 201 with journey_id, next_checkin, expected_arrival

    loop every 30 seconds while the page is open
        FE->>API: GET /api/journeys/{id}/safety
        API->>DB: Read journey and check-ins
        API->>AD: assess(journey, check-ins)
        AD->>EN: calculate_safety_score(journey, check-ins)
        EN-->>AD: scores, anomalies, escalation level
        API->>DB: INSERT escalation record if the check-in is overdue
        API-->>FE: assessment and escalation record
    end

    S->>FE: Press I AM SAFE
    FE->>FE: One position read, battery, online flag
    FE->>API: POST /api/journeys/{id}/checkin
    API->>DB: INSERT check-in and move next_checkin forward
    API-->>FE: next_checkin and checkin_number

    S->>FE: Complete journey
    FE->>API: POST /api/journeys/{id}/complete
    API->>DB: Set status completed and store the final score
    API-->>FE: completed_at and final_safety_score
```

### 4.1 Journey creation (frontend)

1. The form collects student name, destination, expected duration, check-in interval, trusted contact name and phone.
2. **Destination** is chosen from a built-in list of six sample destinations in `config.js` (labelled "demo dataset" in the form). There is no address search.
3. **Client-side validation** (`validateForm` in `app.js`): name at least 2 characters, a destination selected, duration 5 to 240 minutes, interval 5 to 60 minutes, contact name at least 2 characters, and a phone number that passes `normalizePhone`.
4. **Phone normalization.** Spaces, dashes, dots and brackets are removed, then one optional leading `+91`. The result must be exactly 10 digits. Failures show a specific message: empty, non-digit characters, a country code other than `+91`, or a wrong digit count.
5. **Start location** is read once with the browser's Geolocation API. If permission is denied or the read fails, the app proceeds with a labelled sample start point (`DEMO_START` in `config.js`) and the journey records `startLocationSource: 'demo-fallback'`. This sample point is sent to the backend as the journey's start coordinates (Section 10.2).
6. `api.js` builds the request with exactly the backend's field names and calls `POST /api/journeys`.
7. If the backend is unreachable, the user is offered demo mode in a confirmation dialog. Nothing is created unless they accept.
8. If the backend rejects the request with 422, each message is shown next to its form field.

### 4.2 Request validation (backend)

`JourneyCreate` in `backend/models.py` enforces the following. Unknown fields are ignored.

| Field | Rule |
|---|---|
| `student_name`, `trusted_contact_name` | string, trimmed, 1 to 100 characters |
| `destination` | string, trimmed, 1 to 200 characters |
| `trusted_contact_phone` | string matching `^\d{10}$` |
| `duration_minutes` | integer 1 to 240 (JSON strings such as `"30"` are rejected) |
| `checkin_interval_minutes` | integer 5 to 60 |
| `start_latitude`, `destination_latitude` | finite number, -90 to 90 |
| `start_longitude`, `destination_longitude` | finite number, -180 to 180 (`NaN` and `Infinity` are rejected) |

### 4.3 Journey storage

The backend generates a UUID v4 and sets, from one UTC clock reading:

- `start_time` = now
- `expected_arrival` = now + `duration_minutes`
- `next_checkin` = now + `checkin_interval_minutes`
- `status` = `active`

The row is inserted in one transaction. The response also carries `safety_score: 100`, a constant, because nothing can have gone wrong at the moment a journey starts.

### 4.4 Check-in handling

1. On **I AM SAFE**, the frontend reads the position once (the browser may return a cached position up to 60 seconds old, `maximumAge` in `device.js`), reads the battery if available and records `navigator.onLine`.
2. If the device is offline, the check-in goes to the offline queue (Section 4.7). Otherwise `POST /api/journeys/{id}/checkin` is sent, with `latitude` and `longitude` as a pair or not at all.
3. The backend takes the write lock and rejects the request with 400 if the journey is not `active`.
4. **Missed check-in counting.** Using the deadline as it stood before this check-in:
   - A check-in arriving no later than `next_checkin` plus the grace period (default 5 minutes) counts as on time.
   - Later than that counts as 1 missed check-in, plus 1 more for every further full interval of silence.
   - The count is added to `journeys.missed_checkins`.
5. The check-in row is inserted and `next_checkin` becomes the time of receipt plus the interval. The backend uses its own clock, not a timestamp from the client.
6. The journey is assessed again and the response returns `checkin_number` and the new `safety_score`.

### 4.5 Missed check-in detection, safety assessment and escalation

Overdue state is derived, not stored. Whenever the safety assessment runs, the engine compares `next_checkin` with the current time (Section 5). A check-in is overdue once `now > next_checkin + grace period`.

`GET /api/journeys/{id}/safety` runs inside a write transaction, because it may create an escalation record:

1. Load the journey and its check-ins and call `safety_adapter.assess`.
2. If the journey is active and the check-in is overdue past the grace period, the backend inserts one escalation record with `level = max(engine level, 2)`.
3. The table's `UNIQUE (journey_id, level, trigger_due_at)` constraint ensures there is at most one record per level per missed deadline, however often the endpoint is polled. A repeat call returns the stored record with its original timestamp.
4. A check-in changes `next_checkin`, so the previous deadline stops matching and a later overdue state starts a fresh set of records.

The record always has `notification_sent: false` and `status: "recorded_in_app"`. A level 3 record also sets `requires_user_confirmation: true`, and its message states that SafeStride has not contacted anyone and that the student should decide whether to contact the person themselves.

An escalation level of 2 can also arise from a HIGH risk score with no overdue check-in. In that case no escalation record is written.

### 4.6 Journey completion and history

**Completion.** After a confirmation dialog, `POST /api/journeys/{id}/complete` sets `status = completed`, stores `completed_at` and clears `next_checkin`. The final score is computed by assessing the journey as completed with no pending deadline. A late check-in therefore does not lower the final score, but anomalies from the last check-in (low battery, offline, route deviation) still do. A second completion returns 400.

**History.** `GET /api/journeys` returns journeys newest first, filterable by status and paginated. The list has no student filter. The frontend therefore:

- shows only finished journeys whose `student_name` equals the name stored in this browser's profile (case-insensitive). This is display filtering, not access control (Section 8.4).
- merges in entries stored on the device. When both exist for the same journey, the device's check-in count and duration are used, because the list endpoint carries neither.
- shows "not recorded" for a check-in count it does not know, rather than 0.

### 4.7 Offline check-in queue

Implemented in the browser (`app.js`, `storage.js`):

1. If `navigator.onLine` is false, or a request fails with a network error or timeout, a check-in or a completion is appended to `safestride.pendingQueue` with its payload. The UI shows an offline banner and a pending counter.
2. When the `online` event fires, or the user presses **Sync now**, the queue is sent in order, one request at a time. A network failure stops the run and keeps the remaining items. A server rejection (for example 404 or 400) records `lastError` on that item, keeps it and moves on.
3. The `network_available` value is captured at check-in time, so a check-in made offline reaches the backend labelled as offline.

Limits: the backend records a synced check-in at the time it is received, not when the student pressed the button. The page must be loaded while online, because Leaflet and the fonts come from CDNs. Reloading the page while offline has not been tested.

### 4.8 Demo mode

Demo mode is switched on from the sidebar or offered when the backend is unreachable at journey creation. Journeys, check-ins and completions are simulated in the browser by `demo.js`, tagged `source: 'demo'`, labelled "Demo data" and never sent to the backend. The safety assessment card is hidden for demo journeys, because no real assessment exists.

---

## 5. Safety Engine Design

### 5.1 Principles

- **Deterministic and rule-based.** The same inputs always give the same output. There is no learned model.
- **Explainable.** Every anomaly maps to a fixed number of points.
- **Checkpoint-based.** Route assessment compares one reported position with an expected line. It does not reconstruct a trail.
- **Unknown is not dangerous.** A missing battery value, network flag or coordinate adds nothing to the score. This is covered by unit tests.

### 5.2 Public functions in `safety/engine.py`

| Function | Purpose | Used by the backend? |
|---|---|---|
| `calculate_safety_score(journey_data, checkins)` | Backend entry point. Combines the functions below. | Yes. The only function the adapter calls. |
| `evaluate_safety(...)` | Risk score, level, anomaly codes, recommended action, signal breakdown | Yes, through `calculate_safety_score` |
| `evaluate_escalation(...)` | Next step on the escalation ladder | Yes, through `calculate_safety_score` |
| `evaluate_checkin_status(...)` | `on_time`, `approaching_deadline` or `overdue` | Yes, through the two functions above |
| `haversine_distance_m(...)` | Great-circle distance in metres | Yes, through `calculate_safety_score` |
| `assess_battery(...)`, `assess_connectivity(...)` | Classify one signal | Yes, inside `evaluate_safety` |
| `assess_route_deviation(checkpoint, reference, max)` | Compare two points | No. Implemented and tested, not called by the app. |
| `prepare_offline_events(events)` | Validate, de-duplicate and order queued events | No. Implemented and tested, not called by the app. The browser queue is handled in JavaScript and the backend has no bulk-upload endpoint. |

### 5.3 Inputs to `calculate_safety_score`

From `journey_data` (the journey row, plus two keys the adapter adds):

| Key | Use |
|---|---|
| `status` | Only `active` journeys have a check-in deadline. |
| `next_checkin` | The deadline. Absent for non-active journeys. |
| `checkin_interval_minutes` | Caps the "approaching" window (below). |
| `start_latitude`, `start_longitude`, `destination_latitude`, `destination_longitude` | The straight line used for route deviation. |
| `evaluated_at` (added by the adapter) | "Now", as an ISO 8601 UTC string. |
| `grace_period_minutes` (added by the adapter) | Backend setting `GRACE_PERIOD_MINUTES`, default 5. |
| `confirmation_requested_at` (optional) | If supplied, used as the time the student was asked to confirm. |

From `checkins`: only the latest entry is used, for `battery_level`, `network_available`, `latitude` and `longitude`. The result describes the last known state. The engine does not look at earlier check-ins.

### 5.4 Rules and constants

All values are constants at the top of `safety/engine.py`.

| Signal | Rule | Anomaly code | Points |
|---|---|---|---|
| Check-in | Overdue when `now > due + grace`. Backend grace is 5 minutes (engine default is 10). | `missed_checkin` | 40 |
| Route | Distance from the latest checkpoint to the nearest point on the straight start-to-destination line is greater than 300 m. | `route_deviation` | 30 |
| Battery | Below 15 % is critical. 15 to 30 % inclusive is a warning. Above 30 % is normal. Missing or invalid is "unavailable". | `battery_critical` / `battery_low` | 25 / 10 |
| Connectivity | The latest check-in reported `network_available = false`. Missing is "unknown". | `network_offline` | 15 |
| Combination | Two or more anomalies present | n/a | +15 |

Calculation details:

- **Check-in status.** `approaching_deadline` runs from `due - window` until `due + grace`. Anything earlier is `on_time`. The window is the smaller of 15 minutes and half the check-in interval, so a 10-minute interval does not report "approaching" for the whole journey.
- **Route distance.** The nearest point on the segment is found with a local flat projection, and the distance to it is measured with the Haversine formula (earth radius 6,371,000 m). The straight line is a simplification, because the engine has no road network.
- **Score.** Points are added, then `+15` if two or more anomalies exist, then capped at 100.
- **Risk level.** `LOW` below 25, `MEDIUM` from 25 to 59, `HIGH` from 60. The backend lowercases it.
- **Safety score.** `100 - risk_score`.

Worked examples, matching the live API output:

| Situation | Calculation | Result |
|---|---|---|
| Battery 12 %, device offline, check-in on time | 25 + 15 + 15 (two anomalies) | risk 55, `MEDIUM`, safety score 45 |
| The same, with the check-in 7 minutes past due | 40 + 25 + 15 + 15 | risk 95, `HIGH`, safety score 5 |

### 5.5 Escalation ladder

```mermaid
flowchart TD
    A["Journey active, next check-in due at T"] --> B{"Current time"}
    B -->|"before T minus window"| L0["Level 0: normal monitoring"]
    B -->|"T minus window up to T plus grace"| L1["Level 1: check-in reminder"]
    B -->|"after T plus grace"| L2["Level 2: ask the student to confirm. In-app escalation record created"]
    L2 -->|"confirmation wait of 10 minutes passed, still overdue"| L3["Level 3: trusted-contact step. In-app record only, nothing is sent"]
    H["Risk level HIGH while not overdue"] --> L2
    K["Student checks in"] --> L0
```

`evaluate_escalation` returns one of four actions, which `calculate_safety_score` maps to a level:

| Engine action | Level | Condition |
|---|---|---|
| `normal_monitoring` | 0 | Nothing due, or no deadline (journey not active) |
| `checkin_reminder` | 1 | Inside the approaching window or the grace period |
| `contact_confirmation` | 2 | Overdue past grace, or risk level `HIGH` |
| `trusted_contact_escalation` | 3 | Overdue, confirmation was requested at least 10 minutes ago |

Two rules are worth stating plainly:

- A HIGH risk score alone asks for confirmation (level 2). It never jumps straight to level 3.
- The engine is designed around a caller that remembers when it asked for confirmation. `calculate_safety_score` is stateless, so unless `confirmation_requested_at` is supplied it assumes the request began when the grace period ended. With the backend's 5-minute grace, level 2 starts 5 minutes after the due time and level 3 starts 15 minutes after it.

**Level 3 does not send anything.** The engine returns an action recommendation. The backend turns it into an in-app record. No code path in the repository sends a message to anyone.

### 5.6 Outputs

`calculate_safety_score` returns a JSON-serializable dict:

| Field | Meaning |
|---|---|
| `safety_score` | 0 to 100, `100 - risk_score` |
| `risk_score` | 0 to 100 |
| `risk_level` | `low`, `medium` or `high` |
| `detected_anomalies` | Objects with `type`, `severity`, `description`, `detected_at` |
| `escalation_level` | 0 to 3 |
| `recommended_action` | One sentence from the engine |
| `next_escalation_at` | When the next ladder step is due if the check-in stays overdue, or `null` |
| `signals` | The engine's breakdown: check-in, route, battery and connectivity status |

Engine anomaly codes map to API types as follows:

| Engine code | API `type` | `severity` |
|---|---|---|
| `missed_checkin` | `missed_checkin` | high |
| `route_deviation` | `route_deviation` | high |
| `battery_critical` | `battery_low` | high |
| `battery_low` | `battery_low` | medium |
| `network_offline` | `network_unavailable` | medium |

### 5.7 Integration with the backend

`safety_adapter.assess()` imports `safety.engine` once per process and calls `calculate_safety_score` with the journey row plus `evaluated_at` and `grace_period_minutes`. It validates the result, clamps scores and fills any missing optional field. Every response from `/safety` carries `assessment_source`, which is `safety_engine` when the engine produced the answer.

### 5.8 Degraded-mode fallback

If the engine cannot be imported, or raises while assessing, the adapter logs the error and answers with `_temporary_fallback()`. The response then reports `assessment_source: "temporary_fallback"` and the frontend shows a note on the assessment card. The fallback uses different thresholds from the engine (for example 500 m route deviation, battery below 20 % and 10 %, a 15-minute lateness check against the expected arrival, and a count of earlier late check-ins). It exists so the API keeps answering. It is not a second source of truth, and its comments mark it as temporary.

### 5.9 Engine limitations

- Straight-line route, no roads.
- Latest check-in only. Stale values persist until the next check-in.
- Connectivity is the device's own report, not proof that the backend is reachable.
- Thresholds are fixed and have not been validated on real data.
- The count of earlier missed check-ins is stored and returned but is not part of the score.
- No per-user tuning and no movement history.

---

## 6. API Design

Base URL: `http://127.0.0.1:8000`. JSON only. Timestamps are UTC ISO 8601 ending in `Z`. IDs are UUID v4 strings. Interactive documentation is served at `/docs`, and the OpenAPI schema at `/openapi.json`.

| Method | Path | Purpose | Success |
|---|---|---|---|
| GET | `/api/health` | Liveness and database reachability | 200 |
| POST | `/api/journeys` | Start a journey | 201 |
| GET | `/api/journeys` | Journey history. Query: `status` (`active`, `completed`, `cancelled`), `limit` 1 to 200 (default 50), `offset` 0 or more (default 0) | 200 |
| GET | `/api/journeys/{journey_id}` | Journey detail with live safety score | 200 |
| POST | `/api/journeys/{journey_id}/checkin` | Submit one check-in | 200 |
| POST | `/api/journeys/{journey_id}/complete` | Finish a journey | 200 |
| GET | `/api/journeys/{journey_id}/safety` | Safety assessment and escalation record | 200 |

### 6.1 Request and response responsibilities

**`POST /api/journeys`** takes the ten fields in Section 4.2. It returns `journey_id`, `status`, `destination`, `start_time`, `expected_arrival`, `next_checkin`, `safety_score` and `checkin_interval_minutes`.

**`POST /api/journeys/{id}/checkin`** takes four optional fields: `latitude`, `longitude` (both or neither), `battery_level` (integer 0 to 100) and `network_available` (boolean). An empty body `{}` is valid. It returns:

```json
{
  "success": true,
  "message": "Check-in recorded",
  "journey_status": "active",
  "next_checkin": "2026-12-22T06:46:48Z",
  "safety_score": 45,
  "checkin_number": 1
}
```

**`GET /api/journeys/{id}`** returns the journey, the trusted contact's name and phone, the route's start and destination coordinates, `total_checkins`, `missed_checkins`, `safety_score` (the final score once completed), `escalation_level` (0 unless active), `completed_at` and `final_safety_score`. It never returns the coordinates of check-ins.

**`GET /api/journeys/{id}/safety`** returns the assessment. Example with a check-in 7 minutes overdue, battery at 12 % and the device offline:

```json
{
  "risk_level": "high",
  "risk_score": 95,
  "detected_anomalies": [
    {
      "type": "missed_checkin",
      "severity": "high",
      "description": "Check-in is 7 minutes past due (grace period 5 min).",
      "detected_at": "2026-12-22T06:36:48Z"
    },
    {
      "type": "battery_low",
      "severity": "high",
      "description": "Battery critically low at 12%.",
      "detected_at": "2026-12-22T06:36:48Z"
    },
    {
      "type": "network_unavailable",
      "severity": "medium",
      "description": "Device reported no network at the last check-in.",
      "detected_at": "2026-12-22T06:36:48Z"
    }
  ],
  "recommended_action": "Ask the student to confirm they are safe; if no reply, notify the trusted contact.",
  "safety_score": 5,
  "escalation_level": 2,
  "next_escalation_at": "2026-12-22T06:44:48Z",
  "escalation": {
    "escalation_id": "3aaccb00-70cc-47fa-bd7f-06e3c1d471a6",
    "level": 2,
    "status": "recorded_in_app",
    "reason": "Check-in due at 2026-12-22T06:29:48Z is 7 minutes overdue.",
    "trusted_contact_name": "Rohan Sharma",
    "notification_sent": false,
    "requires_user_confirmation": false,
    "message": "Check-in is 7 minutes overdue. Please check in to confirm you are safe.",
    "recorded_at": "2026-12-22T06:36:48Z"
  },
  "assessment_source": "safety_engine"
}
```

The engine's own `recommended_action` text says "notify the trusted contact". This is guidance to the student, not a statement that SafeStride will do so. `escalation` is `null` when no check-in is overdue.

**`POST /api/journeys/{id}/complete`** takes no body and returns `success`, `message`, `journey_id`, `status`, `completed_at` and `final_safety_score`.

**`GET /api/journeys`** returns `journeys` (each with `journey_id`, `student_name`, `destination`, `status`, `start_time`, `next_checkin`, `completed_at`, `safety_score`, `final_safety_score`), plus `total`, `limit` and `offset`. It does not include the trusted contact or any coordinates.

### 6.2 Status codes and error envelope

Every failure returns `{"error": "<short message>", "detail": "<explanation or null>"}`.

| Status | When |
|---|---|
| 400 | Check-in or completion on a journey that is not active |
| 404 | Unknown journey ID, or an ID that is not a valid UUID (the same answer for both), or an unknown route |
| 405 | Wrong HTTP method for a route |
| 422 | Body or query validation failed. The envelope adds `fields`: a list of `{field, message}`. Submitted values are not echoed back. |
| 500 | Database error or unexpected exception. The response contains no SQL or stack trace. |
| 503 | Database locked for longer than the busy timeout, or unreachable from `/api/health` |

### 6.3 CORS

Allowed origins: `http://localhost` and `http://127.0.0.1` on any port, plus anything in `CORS_ORIGINS`. Allowed methods: `GET`, `POST`, `OPTIONS`. Allowed request header: `Content-Type`. Credentials are not used. A preflight from any other origin receives 400.

---

## 7. Database Design

SQLite file: `backend/data/safestride.db`, or the path in `SAFESTRIDE_DB_PATH`. The directory and tables are created at startup. `backend/.gitignore` excludes the `data/` directory, so database files are not committed.

```mermaid
erDiagram
    journeys ||--o{ checkins : "has"
    journeys ||--o{ escalations : "has"
    journeys {
        TEXT journey_id PK
        TEXT status
    }
    checkins {
        TEXT checkin_id PK
        TEXT journey_id FK
    }
    escalations {
        TEXT escalation_id PK
        TEXT journey_id FK
    }
```

### 7.1 `journeys`

One row per journey.

| Column | Type | Notes |
|---|---|---|
| `journey_id` | TEXT, primary key | UUID v4 |
| `student_name` | TEXT, required | |
| `destination` | TEXT, required | Destination name |
| `trusted_contact_name`, `trusted_contact_phone` | TEXT, required | Stored in plain text |
| `duration_minutes` | INTEGER | 1 to 240 |
| `checkin_interval_minutes` | INTEGER | 5 to 60 |
| `start_latitude`, `start_longitude`, `destination_latitude`, `destination_longitude` | REAL, required | Range-checked |
| `start_time`, `expected_arrival` | TEXT, required | ISO 8601 UTC |
| `next_checkin` | TEXT, nullable | `NULL` once the journey is no longer active |
| `status` | TEXT | `active` (default), `completed` or `cancelled` |
| `created_at` | TEXT, required | |
| `completed_at` | TEXT, nullable | Set on completion |
| `final_safety_score` | INTEGER, nullable | Set on completion |
| `missed_checkins` | INTEGER, default 0 | Late check-ins, see Section 4.4 |

The last three columns go beyond the columns first planned. They exist because the API returns those values.

### 7.2 `checkins`

One row per check-in. This is the only place a student's reported position is stored.

| Column | Type | Notes |
|---|---|---|
| `checkin_id` | TEXT, primary key | UUID v4 |
| `journey_id` | TEXT, foreign key to `journeys`, `ON DELETE CASCADE` | |
| `latitude`, `longitude` | REAL, nullable | Range-checked, both present or both absent |
| `battery_level` | INTEGER, nullable | 0 to 100 |
| `network_available` | INTEGER, nullable | 0, 1 or `NULL` for unknown |
| `checkin_time` | TEXT, required | Server time when the request was handled |

### 7.3 `escalations`

In-app escalation records. They are not messages.

| Column | Type | Notes |
|---|---|---|
| `escalation_id` | TEXT, primary key | |
| `journey_id` | TEXT, foreign key, `ON DELETE CASCADE` | |
| `level` | INTEGER | 1 to 3 (the backend currently writes 2 or 3) |
| `reason` | TEXT | Human-readable cause |
| `trigger_due_at` | TEXT | The check-in deadline that was missed |
| `created_at` | TEXT | |

`UNIQUE (journey_id, level, trigger_due_at)` makes record creation idempotent.

### 7.4 Indexes, integrity and concurrency

Indexes: `idx_checkins_journey (journey_id, checkin_time)` and `idx_journeys_status (status, created_at)`. `CHECK` constraints repeat the range rules at the database level. Foreign keys are switched on per connection. WAL mode lets readers proceed while a write is in progress. A 5-second busy timeout applies.

### 7.5 What is and is not stored

- Stored: journey details, one position per check-in, battery and network flag per check-in, escalation records.
- Not stored: a continuous location trail, device identifiers, IP addresses, accounts or credentials.
- Not implemented: schema migrations (tables are only created if missing, so changing a column needs a manual migration), data retention limits, deletion endpoints and encryption at rest. The `cancelled` status is allowed by the schema, but no endpoint or screen sets it.

### 7.6 Browser storage

LocalStorage on the student's device holds the profile (student name, contact name and phone), the current journey including its coordinates and trusted contact, the last completed journey, up to 30 history entries, the pending offline queue and the demo flag.

---

## 8. Privacy and Security Considerations

### 8.1 Location collection

- **Only deliberate reads.** `getCurrentPosition` is called at journey start and on each **I AM SAFE** press. The code never calls `watchPosition` and runs no background location task or service worker.
- **Cached positions.** The read allows a browser-cached position up to 60 seconds old, with high-accuracy mode off.
- **Optional.** A check-in without a position is valid. A denied permission does not block a journey.
- **Minimization at the API.** Check-in coordinates are stored but never returned by any endpoint. Responses expose only the journey's start and destination coordinates, and only on the detail endpoint.
- **Third-party requests.** The page requests Leaflet from unpkg, map tiles from OpenStreetMap and fonts from Google Fonts. The tile requests reveal the map area being viewed to the tile server. SafeStride adds no analytics or tracking code.

### 8.2 Validation and injection safety

- **Server.** Pydantic enforces types, ranges and lengths. Strict mode rejects values of the wrong JSON type. Every SQL statement is parameterized. Error responses do not echo submitted values or SQL.
- **Client.** The form validates before sending. The code escapes user-supplied text with `escapeHtml` wherever it builds HTML strings, and most fields are set with `textContent`.
- **Identifiers.** A path ID that is not a valid UUID gets the same 404 as an unknown ID.
- **Contact links.** The `sms:` and `tel:` links are built from the stored phone number with every character other than digits and `+` removed, and the message text is URL-encoded.

### 8.3 Trusted contact

The contact's name and phone are stored on the journey and in the browser. On the active-journey screen, **Send SMS** and **Call contact** are plain `sms:` and `tel:` links. The SMS link opens the device's messaging app with a pre-filled draft, and the call link opens the dialler. The student reviews and sends the message or places the call themselves. SafeStride cannot tell whether the message was sent or received. No notification is delivered to the contact by the application.

### 8.4 Current security limitations

These are known and unaddressed. They are the main reasons the project must not be treated as production-ready.

- **No authentication or authorization.** Anyone who can reach the API can call every endpoint. `GET /api/journeys` returns every journey's ID, student name and destination, and `GET /api/journeys/{id}` returns the trusted contact's phone number and the route coordinates.
- **History scoping is cosmetic.** The frontend filters the list by name after downloading it.
- **No rate limiting** and **no TLS.** The default setup is plain HTTP on a local address.
- **No encryption at rest** for the database or LocalStorage. Names, phone numbers and coordinates are stored in plain text.
- **No retention or deletion.** Data stays until someone removes the database file.
- **Open demo defaults.** CORS is limited to local origins by default, which is appropriate only for local development.
- **No security review or dependency audit** has been done.

---

## 9. Error Handling and Testing

### 9.1 Backend

`backend/errors.py` registers handlers so every failure uses the envelope in Section 6.2: an `ApiError` class for deliberate errors, HTTP exceptions (unknown route, wrong method), request validation errors, SQLite errors (a locked database becomes 503, anything else 500) and a catch-all that returns 500 and logs the traceback server-side. A transaction rolls back on any exception.

### 9.2 Frontend

- `api.js` wraps `fetch` in a timeout and converts failures to `ApiError` with a code: `NETWORK_ERROR` and `TIMEOUT` are retryable, an HTTP error carries its status.
- Retryable failures on check-in and completion queue the action. On journey creation they open the "Backend unavailable" dialog, which offers demo mode.
- A 422 on creation is shown next to the matching form field. Other errors show a toast.
- Background refreshes (journey details, safety, history) fail quietly and keep the last known data on screen.
- The header pills show device connectivity and backend health. A non-2xx health response (for example 503) is shown as not connected.

### 9.3 Automated tests in the repository

| Location | Content |
|---|---|
| `safety/tests/test_safety.py` | 24 pytest unit tests of the safety engine |

Run with `python -m pytest safety/tests`. The 24 tests passed when last run in this environment (Python 3.14.6, pytest 9.2.0). They cover:

- check-in status and the grace period, and ISO string and mixed time zone handling
- critical, low and unknown battery values
- the Haversine distance, route deviation thresholds, and missing or invalid coordinates
- offline and unknown connectivity
- multiple simultaneous anomalies, and JSON-serializable output
- each step of the escalation ladder, including reminders not repeating, the confirmation wait, completed check-ins and a configurable grace period
- duplicate, out-of-order and invalid offline events

**Not covered by committed automated tests:**

- the backend API, database layer and validation
- `calculate_safety_score` and the adapter's mapping (only the functions it composes are tested)
- the frontend (there is no frontend test code)
- `assess_route_deviation` is tested, but `calculate_safety_score` does not use it

There is no top-level `tests/` directory, although `PROJECT_REQUIREMENTS.md` planned one.

### 9.4 Integration verification outside the repository

During integration, the HTTP API and the real frontend in a browser were exercised with ad-hoc scripts that were not committed. They covered journey creation, check-in, offline queue and sync, safety assessment, escalation levels 2 and 3, completion and history. Those scripts are not part of the repository, so their results cannot be reproduced from it. The browser run used Chromium-based Edge only. Other browsers and devices, and Python versions other than 3.14.6, have not been tested.

---

## 10. Limitations and Future Scope

### 10.1 Implemented, partial and not implemented

| Capability | Status |
|---|---|
| Journey creation, check-in, completion, history | **Implemented** |
| Countdown and **I AM SAFE** check-in | **Implemented** |
| Rule-based safety engine with explainable output | **Implemented** |
| Route deviation (straight line, 300 m) | **Implemented** |
| Battery and connectivity signals | **Implemented**, where the browser exposes them. The Battery API is not available in every browser. |
| Escalation levels 0 to 3 as in-app records | **Implemented** |
| Offline queue and automatic sync | **Implemented** in the browser |
| Demo mode | **Implemented** |
| Map with start and destination | **Implemented**, needs network access for tiles |
| Reminders when the page is closed | **Not implemented** |
| Automatic SMS, WhatsApp, voice call or email to the trusted contact | **Not implemented** |
| Authentication and per-user data | **Not implemented** |
| Background scheduler for missed check-ins | **Not implemented** |
| Journey cancellation | **Not implemented.** The schema allows the status. |
| Custom destination search | **Not implemented.** Six built-in sample destinations. |
| Settings page, profile management, multiple trusted contacts | **Not implemented** |
| Engine use of `prepare_offline_events` | **Not implemented.** The function exists and is tested. |
| Machine-learning or AI-based assessment | **Not implemented.** The engine is deliberately rule-based. |
| Backend and frontend automated tests | **Not implemented** |

### 10.2 Known technical limitations

1. **Overdue state is noticed lazily.** Nothing evaluates a journey between requests. With the page closed, nothing happens. With it open, the next poll (up to 30 seconds) finds the overdue state.
2. **Escalation records are written by polling.** The first poll after the grace period creates the level 2 record. Level 3 appears from the first poll at least 10 minutes later.
3. **Check-in times are server times.** A check-in queued offline is recorded when it is synced, and the engine sees it with that time.
4. **Demo start point.** If location permission is denied at journey start, the labelled sample start coordinates are sent as the journey start. A later real position far from them could be reported as a route deviation.
5. **Straight-line route.** A real walking route that curves away from the line can trigger a deviation. The engine has no map data.
6. **Phone numbers are India-centric.** The API requires exactly 10 digits and the form accepts an optional `+91`.
7. **Client and server limits differ slightly.** The API accepts durations from 1 minute and intervals up to 60 minutes. The form requires 5 minutes or more and offers intervals up to 30.
8. **Third-party assets need a connection.** Leaflet and fonts load from CDNs. Behaviour on a cold, offline page load has not been tested.
9. **Frontend API base URL is a constant** in `frontend/js/config.js`. Changing the backend address means editing that file.
10. **Fallback assessor is still present** in `safety_adapter.py`, and some of the adapter's header comments describe the earlier "until the engine exists" state.

### 10.3 Documentation status

| Document | Status |
|---|---|
| `README.md` | Contains only the project title. The file is saved as UTF-16 with a byte-order mark, which some tools and Git hosts may not display as text. |
| `API_CONTRACT.md` | Matches the endpoints and core fields. It predates the final implementation: its risk bands (low 0 to 30, medium 31 to 60, high 61 to 100) differ from the engine's (below 25, 25 to 59, 60 and above). Its section 6 lists four safety functions (`calculate_safety_score`, `detect_anomalies`, `calculate_distance`, `should_escalate`), and only the first exists. The responses in the implementation also include fields the contract does not list: `escalation_level` on the journey detail, `escalation` and `assessment_source` on the safety response. The `time_deviation` anomaly type appears only in the fallback assessor. |
| `PROJECT_REQUIREMENTS.md` | Written before implementation. It is a plan, not a description. It lists endpoints, files and features that do not exist (contacts, escalations and anomaly endpoints, `PUT` and `DELETE` on journeys, rate limiting, 401 responses, encryption at rest, a service worker, a `tests/` directory, `routers/`). Its thresholds also differ from the code: it says 500 m for route deviation and 20 % and 10 % for battery, while the engine uses 300 m and 30 % and 15 %. |

### 10.4 Future scope (planned, not built)

- A real notification channel for trusted contacts, added only with explicit consent from the contact, delivery receipts and clear failure reporting. Until then the app must keep saying that nothing is sent.
- A server-side scheduler so overdue check-ins are detected without the page open, and push notifications or a service worker for reminders.
- Authentication, per-user data, TLS, rate limiting, encryption at rest and a data-retention policy.
- Preserving the client's original check-in time for offline check-ins.
- Wiring `prepare_offline_events` into a bulk-sync endpoint.
- Journey cancellation and a settings and profile screen.
- Destination search and routing against a road network, with deviation measured against the real route.
- Calibrating thresholds on real, consented data before changing the engine.
- Backend and frontend automated tests, plus CI.
- Retiring the fallback assessor once the engine has proved stable.

---

## Appendix A: Running Locally

Prerequisite: Python 3.11 or newer.

```powershell
# from the repository root
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# terminal 1: backend (http://127.0.0.1:8000, Swagger UI at /docs)
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000

# terminal 2: frontend (any static server works)
python -m http.server 5500 --bind 127.0.0.1 --directory frontend
# then open http://127.0.0.1:5500

# safety unit tests
python -m pytest safety/tests
```

Open the frontend through the HTTP server, not by double-clicking `index.html`, because the backend does not allow `file://` origins. The browser asks for location permission when a journey starts.

## Appendix B: Configuration Reference

Read by `backend/config.py`, optionally from a `.env` file (see `backend/.env.example`).

| Variable | Default | Effect |
|---|---|---|
| `SAFESTRIDE_DB_PATH` | `backend/data/safestride.db` | Database file location |
| `GRACE_PERIOD_MINUTES` | `5` | Minutes after the due time before a check-in counts as missed. Passed to the engine, and used when counting missed check-ins and creating escalation records. |
| `CORS_ORIGINS` | empty | Extra allowed origins, comma separated |
| `FALLBACK_REMINDER_LEAD_MINUTES` | `2` | Used only by the fallback assessor |
| `FALLBACK_CONTACT_AFTER_MINUTES` | `10` | Used only by the fallback assessor |
