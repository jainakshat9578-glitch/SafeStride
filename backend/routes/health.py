import logging
import sqlite3

from fastapi import APIRouter

from .. import config, database
from ..errors import ApiError
from ..models import HealthResponse

router = APIRouter(tags=["Health"])
logger = logging.getLogger("safestride")


@router.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness check. Also confirms the database can be opened, so a broken DB is not reported as healthy."""
    try:
        database.ping()
    except sqlite3.Error as exc:
        logger.error("Health check: database unreachable: %s", exc)
        raise ApiError(503, "Database unavailable", "The service is running but cannot reach its database.")
    return HealthResponse(status="ok", app=config.APP_NAME, version=config.APP_VERSION)
