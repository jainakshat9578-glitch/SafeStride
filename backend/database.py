"""SQLite setup, connection management and all SQL for SafeStride.

Only the built-in sqlite3 module is used. Every query is parameterized.
Route code never writes SQL; it calls the functions in this file.
"""

import logging
import sqlite3
from contextlib import contextmanager
from typing import Iterator, Optional

from . import config

logger = logging.getLogger("safestride")

SCHEMA = """
CREATE TABLE IF NOT EXISTS journeys (
    journey_id                TEXT PRIMARY KEY,
    student_name              TEXT NOT NULL,
    destination               TEXT NOT NULL,
    trusted_contact_name      TEXT NOT NULL,
    trusted_contact_phone     TEXT NOT NULL,
    duration_minutes          INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 240),
    checkin_interval_minutes  INTEGER NOT NULL CHECK (checkin_interval_minutes BETWEEN 5 AND 60),
    start_latitude            REAL NOT NULL CHECK (start_latitude BETWEEN -90 AND 90),
    start_longitude           REAL NOT NULL CHECK (start_longitude BETWEEN -180 AND 180),
    destination_latitude      REAL NOT NULL CHECK (destination_latitude BETWEEN -90 AND 90),
    destination_longitude     REAL NOT NULL CHECK (destination_longitude BETWEEN -180 AND 180),
    start_time                TEXT NOT NULL,
    expected_arrival          TEXT NOT NULL,
    next_checkin              TEXT,                       -- NULL once the journey is no longer active
    status                    TEXT NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active', 'completed', 'cancelled')),
    created_at                TEXT NOT NULL,
    -- Beyond the required columns: needed by the contract's complete/list responses
    completed_at              TEXT,
    final_safety_score        INTEGER,
    missed_checkins           INTEGER NOT NULL DEFAULT 0  -- check-ins that arrived after the grace period
);

CREATE TABLE IF NOT EXISTS checkins (
    checkin_id         TEXT PRIMARY KEY,
    journey_id         TEXT NOT NULL REFERENCES journeys(journey_id) ON DELETE CASCADE,
    latitude           REAL CHECK (latitude BETWEEN -90 AND 90),
    longitude          REAL CHECK (longitude BETWEEN -180 AND 180),
    battery_level      INTEGER CHECK (battery_level BETWEEN 0 AND 100),
    network_available  INTEGER CHECK (network_available IN (0, 1)),
    checkin_time       TEXT NOT NULL
);

-- In-app escalation records only. Nothing is sent to anyone (no SMS, call or email).
CREATE TABLE IF NOT EXISTS escalations (
    escalation_id    TEXT PRIMARY KEY,
    journey_id       TEXT NOT NULL REFERENCES journeys(journey_id) ON DELETE CASCADE,
    level            INTEGER NOT NULL CHECK (level BETWEEN 1 AND 3),
    reason           TEXT NOT NULL,
    trigger_due_at   TEXT NOT NULL,   -- the check-in deadline this escalation relates to
    created_at       TEXT NOT NULL,
    UNIQUE (journey_id, level, trigger_due_at)   -- one record per level per missed deadline
);

CREATE INDEX IF NOT EXISTS idx_checkins_journey ON checkins (journey_id, checkin_time);
CREATE INDEX IF NOT EXISTS idx_journeys_status  ON journeys (status, created_at);
"""


def _connect() -> sqlite3.Connection:
    path = config.db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    # check_same_thread=False: FastAPI runs sync routes in a thread pool. Each request
    # opens its own connection and closes it before returning, so none is ever shared.
    # isolation_level=None: we issue BEGIN/COMMIT ourselves for explicit transactions.
    conn = sqlite3.connect(path, timeout=5.0, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")  # off by default in SQLite
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def init_db() -> None:
    """Create the database file and tables if missing. Safe to call repeatedly."""
    conn = _connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")  # readers don't block the writer
        conn.executescript(SCHEMA)
    finally:
        conn.close()
    logger.info("Database ready at %s", config.db_path())


@contextmanager
def db_session(write: bool = True) -> Iterator[sqlite3.Connection]:
    """One transaction per request: commit on success, roll back on any exception.

    write=True takes the write lock up front (BEGIN IMMEDIATE), so two simultaneous
    check-ins for one journey are processed one after the other, not interleaved.
    """
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        try:
            yield conn
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()


def ping() -> None:
    """Raises sqlite3.Error if the database is unreachable (used by /api/health)."""
    with db_session(write=False) as conn:
        conn.execute("SELECT 1").fetchone()


# --------------------------------------------------------------------------- journeys

def insert_journey(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO journeys (
            journey_id, student_name, destination, trusted_contact_name, trusted_contact_phone,
            duration_minutes, checkin_interval_minutes,
            start_latitude, start_longitude, destination_latitude, destination_longitude,
            start_time, expected_arrival, next_checkin, status, created_at
        ) VALUES (
            :journey_id, :student_name, :destination, :trusted_contact_name, :trusted_contact_phone,
            :duration_minutes, :checkin_interval_minutes,
            :start_latitude, :start_longitude, :destination_latitude, :destination_longitude,
            :start_time, :expected_arrival, :next_checkin, :status, :created_at
        )
        """,
        row,
    )


def get_journey(conn: sqlite3.Connection, journey_id: str) -> Optional[dict]:
    row = conn.execute("SELECT * FROM journeys WHERE journey_id = ?", (journey_id,)).fetchone()
    return dict(row) if row else None


def list_journeys(conn: sqlite3.Connection, status: Optional[str], limit: int, offset: int) -> tuple[list[dict], int]:
    where, params = ("WHERE status = ?", [status]) if status else ("", [])
    total = conn.execute(f"SELECT COUNT(*) FROM journeys {where}", params).fetchone()[0]
    rows = conn.execute(
        f"SELECT * FROM journeys {where} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?",
        [*params, limit, offset],
    ).fetchall()
    return [dict(r) for r in rows], total


def update_after_checkin(conn: sqlite3.Connection, journey_id: str, next_checkin: str, missed_checkins: int) -> None:
    conn.execute(
        "UPDATE journeys SET next_checkin = ?, missed_checkins = ? WHERE journey_id = ?",
        (next_checkin, missed_checkins, journey_id),
    )


def mark_completed(conn: sqlite3.Connection, journey_id: str, completed_at: str, final_safety_score: int) -> None:
    conn.execute(
        """UPDATE journeys
           SET status = 'completed', completed_at = ?, final_safety_score = ?, next_checkin = NULL
           WHERE journey_id = ?""",
        (completed_at, final_safety_score, journey_id),
    )


# --------------------------------------------------------------------------- check-ins

def insert_checkin(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO checkins (checkin_id, journey_id, latitude, longitude, battery_level,
                              network_available, checkin_time)
        VALUES (:checkin_id, :journey_id, :latitude, :longitude, :battery_level,
                :network_available, :checkin_time)
        """,
        row,
    )


def get_checkins(conn: sqlite3.Connection, journey_id: str) -> list[dict]:
    """Check-ins oldest first. network_available is converted from 0/1/NULL to bool/None."""
    rows = conn.execute(
        "SELECT * FROM checkins WHERE journey_id = ? ORDER BY checkin_time, rowid", (journey_id,)
    ).fetchall()
    result = []
    for r in rows:
        d = dict(r)
        if d["network_available"] is not None:
            d["network_available"] = bool(d["network_available"])
        result.append(d)
    return result


def count_checkins(conn: sqlite3.Connection, journey_id: str) -> int:
    return conn.execute("SELECT COUNT(*) FROM checkins WHERE journey_id = ?", (journey_id,)).fetchone()[0]


# --------------------------------------------------------------------------- escalations

def record_escalation(conn: sqlite3.Connection, row: dict) -> dict:
    """Insert an escalation unless one exists for the same (journey, level, deadline).

    Returns the stored record, so repeated polling returns the original created_at.
    """
    conn.execute(
        """
        INSERT OR IGNORE INTO escalations (escalation_id, journey_id, level, reason, trigger_due_at, created_at)
        VALUES (:escalation_id, :journey_id, :level, :reason, :trigger_due_at, :created_at)
        """,
        row,
    )
    stored = conn.execute(
        "SELECT * FROM escalations WHERE journey_id = ? AND level = ? AND trigger_due_at = ?",
        (row["journey_id"], row["level"], row["trigger_due_at"]),
    ).fetchone()
    return dict(stored)
