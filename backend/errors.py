"""Uniform error responses: every failure is {"error": "...", "detail": "..."}."""

import logging
import sqlite3

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("safestride")


class ApiError(Exception):
    """Raise from route code to return a specific status code and message."""

    def __init__(self, status_code: int, error: str, detail: str | None = None):
        super().__init__(error)
        self.status_code = status_code
        self.error = error
        self.detail = detail


def _response(status_code: int, error: str, detail: str | None = None, **extra) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"error": error, "detail": detail, **extra})


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError):
        return _response(exc.status_code, exc.error, exc.detail)

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_: Request, exc: StarletteHTTPException):
        # Covers unknown routes (404) and wrong methods (405).
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return _response(exc.status_code, message)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError):
        # Only field names and messages are returned. Pydantic's default output echoes
        # the submitted values, which here can include coordinates and phone numbers.
        fields = []
        for err in exc.errors():
            location = [str(part) for part in err["loc"] if part != "body"]
            fields.append({"field": ".".join(location) or "body", "message": err["msg"]})
        summary = "; ".join(f"{f['field']}: {f['message']}" for f in fields)
        return _response(422, "Validation failed", summary, fields=fields)

    @app.exception_handler(sqlite3.Error)
    async def handle_db_error(_: Request, exc: sqlite3.Error):
        logger.error("Database error: %s", exc)
        if isinstance(exc, sqlite3.OperationalError) and "locked" in str(exc).lower():
            return _response(503, "Database busy", "Please retry in a moment.")
        return _response(500, "Database error", "The request could not be completed. Please try again.")

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_: Request, exc: Exception):
        logger.exception("Unhandled error")
        return _response(500, "Internal server error", "Something went wrong on the server.")
