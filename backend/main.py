"""SafeStride backend entry point.

Run from the repository root:
    uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
or:
    python -m backend.main

Swagger UI: http://127.0.0.1:8000/docs
"""

import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Make the repo root importable so `import safety.engine` works no matter how the
# server is launched (needed by safety_adapter.py).
_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from . import config, database  # noqa: E402
from .errors import register_error_handlers  # noqa: E402
from .routes import health, journeys  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    database.init_db()  # tables are created automatically on startup
    yield


app = FastAPI(
    title="SafeStride API",
    version=config.APP_VERSION,
    description=(
        "Privacy-first late-evening commute check-in coordination. "
        "Location is received only when the student submits a check-in; there is no continuous tracking. "
        "Escalations are in-app records only. No SMS, call or email is ever sent."
    ),
    lifespan=lifespan,
)

# CORS: the frontend is served from a different origin than this API. Credentials are
# not used (no cookies or auth), so wildcard-style matching is limited to local dev hosts.
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_EXTRA_ORIGINS,
    allow_origin_regex=config.CORS_ORIGIN_REGEX,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    allow_credentials=False,
)

register_error_handlers(app)
app.include_router(health.router)
app.include_router(journeys.router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000)
