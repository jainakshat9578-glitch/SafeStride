# SafeStride Tasks

This file tracks the development lifecycle of SafeStride as it is evidenced by the repository. It pairs with [design.md](design.md), which describes how the system works.

## How to read this file

- `[x]` means the work exists in the repository and can be checked in the named file. A file path is given where possible.
- `[ ]` means it is not done. It is tagged **Open** if it belongs to the current scope, or **Future** if it is a possible later enhancement.
- Work that was only verified by ad-hoc runs outside the repository is not ticked. Phase 7 explains this.
- No contributor names, dates or effort figures are recorded, because the repository does not establish them. The only history evidence used is the commit log and the branch names (`feature/backend`, `feature/frontend`, `feature/safety`).

## Progress summary

| Phase | Status |
|---|---|
| 1. Project setup and requirement analysis | Mostly complete. README is open. |
| 2. Frontend development | Core complete. Several extras open. |
| 3. Backend development | Core complete. Security and operations items open. |
| 4. Database integration | Complete for the current schema. Migration and retention open. |
| 5. Safety engine development | Core complete. Some functions unused. |
| 6. Frontend and backend integration | Complete for the seven endpoints. A few limits open. |
| 7. Testing and debugging | Safety unit tests only. Backend and frontend tests open. |
| 8. Final integration and documentation | In progress. |
| 9. Future enhancements | Not started. |

---

## Phase 1: Project Setup and Requirement Analysis

- [x] Initialize the repository with a `README.md` (commit "chore: initialize SafeStride repository").
- [x] Write `PROJECT_REQUIREMENTS.md`: problem analysis, feature list, team split, folder plan, demo scenario.
- [x] Write `API_CONTRACT.md`: seven endpoints, field names, validation rules, integration rules.
- [x] Choose the stack and pin dependencies in `requirements.txt` (FastAPI, Uvicorn, Pydantic, python-dotenv, pytest, httpx).
- [x] Split ownership into three modules: `backend/`, `frontend/` and `safety/`. Each was developed on its own branch and merged by pull request (see `git log`).
- [x] Decide the privacy rules that drive the design: checkpoint-only location, no continuous tracking, no claim of notifications that are not sent.
- [ ] **Open:** Write a real `README.md`. It currently holds only the title, and there are no run instructions outside `design.md` Appendix A.
- [ ] **Open:** Reconcile `PROJECT_REQUIREMENTS.md` with what was built. It lists many items that do not exist (see `design.md` section 10.3).
- [ ] **Open:** Add Kiro specification files if the submission expects them. None exist in the repository (no `.kiro/` directory).

## Phase 2: Frontend Development

Location: `frontend/`

### Layout and design system
- [x] Single-page shell with five views: Dashboard, Start journey, Active journey, Journey complete, History (`index.html`).
- [x] Dark theme, tokens and component styles (`css/variables.css`, `css/styles.css`).
- [x] Responsive layout: bottom navigation by default, sidebar from 960 px, and a 720 px breakpoint for content padding and two-column form rows (`css/styles.css`).
- [x] Reduced-motion rule, `aria-live` toast region, labelled controls and a native `<dialog>` for confirmations.
- [ ] **Open:** Accessibility audit of the full application. Only basic provisions are in place.

### Application modules
- [x] Configuration, endpoint builders and storage keys (`js/config.js`).
- [x] Helpers: escaping, formatting, phone normalization, `sms:` and `tel:` link builders (`js/utils.js`).
- [x] LocalStorage persistence for profile, journey, history and queue (`js/storage.js`).
- [x] Device access: single geolocation read, Battery Status API when present, online flag (`js/device.js`).
- [x] Toasts, confirmation dialog and button loading state (`js/ui.js`).
- [x] Application controller: state, navigation, rendering, timers (`js/app.js`).
- [x] API client with timeouts, `ApiError` and response normalizers (`js/api.js`).

### Features
- [x] Journey form with client-side validation and per-field error messages.
- [x] Phone normalization (spaces and optional `+91` removed, exactly 10 digits) with specific error messages.
- [x] One-time start-location capture with a labelled sample start point when permission is denied.
- [x] Countdown to the next check-in and a prominent **I AM SAFE** button.
- [x] Leaflet map with start and destination markers, and a text fallback when tiles cannot load.
- [x] Safety status card on the dashboard and on the active journey.
- [x] Safety assessment card: risk level, detected anomalies and recommended action, shown only for real backend assessments.
- [x] Escalation banner with wording that states no external notification has been sent.
- [x] User-initiated **Send SMS** and **Call contact** links (they open the device's own app).
- [x] Completion flow and a completion summary view.
- [x] History view that combines backend and on-device entries and labels the data source.
- [x] Offline banner, pending-sync counter, offline queue and automatic sync on reconnect.
- [x] Demo mode with simulated, labelled data that is never sent to the backend.
- [ ] **Open:** Journey cancellation in the UI. The schema allows `cancelled`, but there is no screen or endpoint.
- [ ] **Open:** Destination search or custom destinations. Only six built-in sample destinations exist.
- [ ] **Open:** Make the API base URL configurable at runtime (a constant in `js/config.js`).
- [ ] **Future:** Browser notifications or a service worker for reminders while the page is closed.
- [ ] **Future:** Settings screen, multiple trusted contacts, localisation.

## Phase 3: Backend Development

Location: `backend/`

- [x] FastAPI application, startup hook and Swagger UI (`main.py`).
- [x] Health endpoint that also checks the database, returning 503 when it is unreachable (`routes/health.py`).
- [x] Journey endpoints: create, list, detail, check-in, complete, safety (`routes/journeys.py`).
- [x] Pydantic request and response models with strict types, ranges and lengths (`models.py`).
- [x] Uniform error envelope for validation, HTTP, database and unexpected errors (`errors.py`).
- [x] CORS for local origins, extendable through `CORS_ORIGINS` (`main.py`, `config.py`).
- [x] Environment configuration through python-dotenv, with `.env.example` (`config.py`).
- [x] UTC ISO 8601 timestamp helpers (`timeutils.py`).
- [x] Missed check-in counting with a configurable grace period (`routes/journeys.py`).
- [x] In-app escalation records, one per level per missed deadline, with `notification_sent` always `false` (`routes/journeys.py`, `database.py`).
- [x] Adapter between the backend and the safety engine, with a degraded-mode fallback (`safety_adapter.py`).
- [x] Safe handling of malformed IDs (404) and database errors (no SQL or stack traces in responses).
- [ ] **Open:** A background scheduler, so overdue check-ins are noticed without a client polling.
- [ ] **Open:** Cancel endpoint, or removal of `cancelled` from the schema.
- [ ] **Open:** Remove or retire the fallback assessor and update the adapter's header comments, which still describe the engine as "not yet available".
- [ ] **Future:** Authentication and authorization, per-user data, rate limiting, TLS.
- [ ] **Future:** Structured logging beyond the basic `logging` setup.

## Phase 4: Database Integration

Location: `backend/database.py`

- [x] SQLite through the standard-library `sqlite3` module, no ORM.
- [x] Schema for `journeys`, `checkins` and `escalations`, created automatically at startup.
- [x] `CHECK` constraints for ranges and status values, foreign keys with `ON DELETE CASCADE`, and two indexes.
- [x] WAL mode, foreign keys on, 5-second busy timeout.
- [x] One transaction per request, with `BEGIN IMMEDIATE` for writes so concurrent check-ins are serialized.
- [x] Parameterized SQL only. The route layer contains no SQL.
- [x] Database files excluded from version control (`backend/.gitignore`).
- [ ] **Open:** A migration strategy. Tables are only created if missing, so a column change needs a manual migration.
- [ ] **Open:** Data retention and deletion (no endpoint, no scheduled cleanup).
- [ ] **Future:** Encryption at rest, backups, a server database for multi-user deployment.

## Phase 5: Safety Engine Development

Location: `safety/engine.py`, `safety/__init__.py`

- [x] Check-in status: `on_time`, `approaching_deadline`, `overdue`, with a configurable grace period (`evaluate_checkin_status`).
- [x] Haversine distance in metres (`haversine_distance_m`).
- [x] Route deviation against a threshold of 300 m (`assess_route_deviation`, and the distance path inside `calculate_safety_score`).
- [x] Battery classification: critical below 15 %, warning 15 to 30 %, unknown handled safely (`assess_battery`).
- [x] Connectivity classification from a device-reported flag (`assess_connectivity`).
- [x] Additive risk score with a multi-anomaly bonus, capped at 100, mapped to LOW, MEDIUM, HIGH (`evaluate_safety`).
- [x] Escalation ladder: normal, reminder, confirmation, trusted-contact step, with no repeated steps and no skipping from risk alone (`evaluate_escalation`).
- [x] Offline event preparation: validate, de-duplicate, order (`prepare_offline_events`).
- [x] Backend entry point `calculate_safety_score(journey_data, checkins)`, which maps the engine's results to API shapes: anomaly objects, lowercase risk level, escalation level 0 to 3, next escalation time.
- [x] Explainable output: each anomaly has a type, severity and description, and the engine returns a `signals` breakdown.
- [x] Package exports in `safety/__init__.py`.
- [ ] **Open:** Wire `prepare_offline_events` into the app. It is implemented and tested, but nothing calls it.
- [ ] **Open:** Unit tests for `calculate_safety_score` (the new composition layer).
- [ ] **Open:** A lateness signal against `expected_arrival`. It exists only in the fallback assessor, not in the engine.
- [ ] **Future:** Route deviation against a real road route instead of a straight line.
- [ ] **Future:** Calibrate thresholds on real, consented data before changing any values.

## Phase 6: Frontend and Backend Integration

- [x] Check-in uses `POST /api/journeys/{id}/checkin` (`js/config.js`).
- [x] History uses `GET /api/journeys`. No `/history` path and no `student_name` query is sent (`js/config.js`, `js/api.js`).
- [x] Create-journey payload uses the backend's field names exactly (`buildCreatePayload` in `js/api.js`).
- [x] Check-in payload uses `latitude`, `longitude`, `battery_level`, `network_available`, and the device's online flag is captured at check-in time (`js/api.js`, `js/app.js`).
- [x] Responses are read with the backend's field names: `next_checkin`, `total_checkins`, `checkin_number` (`js/api.js`).
- [x] A journey refresh no longer resets the check-in countdown (`normalizeJourney` keeps the backend's due time).
- [x] Safety response mapping: `escalation_level`, `risk_level`, anomalies, recommended action, escalation record (`normalizeSafety` in `js/api.js`).
- [x] Honest escalation wording: "An escalation record has been created. No external notification has been sent." (`js/app.js`).
- [x] Server-side 422 errors are mapped onto form fields in plain language (`showServerValidationErrors` in `js/app.js`).
- [x] Backend health is shown as connected only for a 2xx response (`ping` in `js/api.js`).
- [x] History is narrowed to this student's finished journeys and shows "not recorded" for unknown check-in counts (`js/app.js`).
- [x] Backend adapter calls the engine's `calculate_safety_score`, so `assessment_source` is `safety_engine` (`backend/safety_adapter.py`, `safety/engine.py`).
- [x] The engine and the backend use the same grace period (the adapter passes `GRACE_PERIOD_MINUTES`).
- [x] CORS allows local frontend origins on any port (`backend/main.py`, `backend/config.py`).
- [x] Frontend can be served by any static server, for example `python -m http.server` (Appendix A in `design.md`).
- [ ] **Open:** Keep the client's original check-in time. The backend uses its own clock, so queued check-ins are timed at sync.
- [ ] **Open:** Decide how the app behaves when GPS is denied at start, since the sample start point is sent as the journey's start and can cause a false route-deviation warning.
- [ ] **Open:** Align client and server limits (form minimum duration 5 minutes against API minimum 1 minute).
- [ ] **Open:** Verify cold-start behaviour when offline, since Leaflet and fonts load from CDNs.

## Phase 7: Testing and Debugging

### Automated tests in the repository
- [x] 24 pytest unit tests for the safety engine (`safety/tests/test_safety.py`): check-in status and grace period, battery, Haversine and route deviation, connectivity, combined anomalies, output shape, escalation ladder, and offline events.
- [x] Repair a corrupted assertion on line 103 of `safety/tests/test_safety.py` so the file can be collected (the assertion itself is unchanged).
- [ ] **Open:** Backend API tests (use `httpx` / `TestClient`, a temporary database through `SAFESTRIDE_DB_PATH`). `httpx` is in `requirements.txt` but no test uses it.
- [ ] **Open:** Tests for `backend/safety_adapter.py` (engine success, engine failure, fallback).
- [ ] **Open:** Tests for escalation record creation and its idempotence.
- [ ] **Open:** Frontend tests (unit tests for `api.js` and `utils.js`, and a browser end-to-end test).
- [ ] **Open:** Continuous integration that runs the tests on every push.
- [ ] **Open:** Create the `tests/` directory planned in `PROJECT_REQUIREMENTS.md`, or document that tests live next to their modules.

### Note on verification outside the repository
During integration, the HTTP API and the real frontend were exercised with ad-hoc scripts. They covered journey creation, check-in, offline queue and sync, safety assessment, escalation levels, completion and history, and they found and led to fixes for the mismatches listed in Phase 6. Those scripts were not committed, so no checkbox above is ticked on their account. Converting them into committed tests is the first two **Open** items in this section.

## Phase 8: Final Integration and Documentation

- [x] `design.md`: architecture, workflow, safety engine, API, database, privacy, testing and limitations.
- [x] `tasks.md` (this file).
- [x] State clearly in the UI and in the documents that notifications are not sent.
- [ ] **Open:** Replace the one-line `README.md` with an overview, run instructions and a link to these documents. Save it as UTF-8, since the current file is UTF-16 with a byte-order mark.
- [ ] **Open:** Update `API_CONTRACT.md` to match the implementation: risk bands, the safety-module function list, and the extra response fields (see `design.md` section 10.3).
- [ ] **Open:** Mark `PROJECT_REQUIREMENTS.md` as a planning document, or trim it to what exists.
- [ ] **Open:** Repository hygiene. Compiled `__pycache__/*.pyc` files under `safety/` are tracked in git and there is no root `.gitignore`.
- [ ] **Open:** Commit the integration changes. The working tree contains modifications to the frontend, backend adapter and safety engine that are not yet committed.
- [ ] **Open:** Prepare the demonstration script: start journey, check in, show the safety assessment, let a check-in go overdue, show the escalation record, complete, show history.

## Phase 9: Future Enhancements

None of these exist. They are listed so the boundary of the current system is clear.

### Notifications and reach
- [ ] **Future:** A real messaging channel (SMS or WhatsApp provider) with the contact's consent, delivery status and clear failure reporting. Until this exists the application must keep stating that nothing is sent.
- [ ] **Future:** Reminders that work when the page is closed (service worker, push notifications).
- [ ] **Future:** A view or link for the trusted contact.

### Reliability and safety logic
- [ ] **Future:** Server-side scheduler for missed check-ins.
- [ ] **Future:** Preserve client timestamps for offline check-ins.
- [ ] **Future:** Road-network routing for deviation checks.
- [ ] **Future:** Per-user thresholds and a review of the thresholds with real data.

### Platform and operations
- [ ] **Future:** Authentication, authorization and per-user data isolation.
- [ ] **Future:** TLS, rate limiting, security review, encryption at rest, retention policy.
- [ ] **Future:** Progressive web app packaging and cold-start offline support.
- [ ] **Future:** Container image, deployment pipeline and monitoring.
