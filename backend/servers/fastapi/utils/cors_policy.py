"""CORS / Origin allowlist policy for the FastAPI application.

SA4E-445 SEC-04 (MED-01) and RES-07: the wildcard origin was replaced by an
explicit allowlist read from ``FASTAPI_ALLOWED_ORIGINS``. When the variable is
not set the application falls back to the safe local development origins and
logs a WARNING, so the operator knows the deployment runs on that fallback
instead of an explicitly configured allowlist.

The allowlist is resolved on EVERY call: the CORSMiddleware captures it once
at import time (middleware configuration) while the CSRF Origin guard reads it
per request. Keeping the resolution in one place makes that difference
explicit instead of accidental.

SA4E-445 NEW-04: the browser-controlled ``Sec-Fetch-Site`` request header is
the third signal of the CSRF Origin guard (a cross-site top-level navigation
whose initiator sets ``Referrer-Policy: no-referrer`` sends neither ``Origin``
nor ``Referer``). Its interpretation lives here as well, so the whole
origin-trust policy stays in one module.
"""

import logging
import os

from fastapi import Request

logger = logging.getLogger(__name__)

#: Name of the environment variable holding the trusted browser origins.
ALLOWED_ORIGINS_ENV = "FASTAPI_ALLOWED_ORIGINS"

#: Value of the ``Sec-Fetch-Site`` request header that marks a cross-site request.
CROSS_SITE_FETCH_SITE = "cross-site"

#: Safe local development origins used when FASTAPI_ALLOWED_ORIGINS is unset.
DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)


def allowed_origins() -> list[str]:
    """Trusted browser origins (comma separated env var, trimmed, no trailing /)."""
    raw = os.getenv(ALLOWED_ORIGINS_ENV, "")
    origins = [
        origin.strip().rstrip("/")
        for origin in raw.split(",")
        if origin.strip()
    ]
    if not origins:
        return list(DEFAULT_ALLOWED_ORIGINS)
    return origins


def is_allowed_origins_configured() -> bool:
    """True when FASTAPI_ALLOWED_ORIGINS holds at least one origin."""
    return bool(os.getenv(ALLOWED_ORIGINS_ENV, "").strip())


def is_cross_site_request(request: Request) -> bool:
    """True when the browser reports the request as a cross-site request.

    ``Sec-Fetch-*`` are forbidden request headers: a page can neither
    suppress nor forge them, so the value is browser-controlled.

    ``same-origin`` and ``same-site`` are trusted. ``none`` is a
    user-initiated navigation (typed URL, bookmark) and is therefore NOT
    treated as cross-site: blocking it would break legitimate bookmark
    navigation, and the default ``SameSite=Strict`` cookie already covers
    that risk. An absent header means a non-browser client (curl, MCP client,
    server-to-server call), which is not cross-site either.
    """
    value = (request.headers.get("sec-fetch-site") or "").strip().lower()
    return value == CROSS_SITE_FETCH_SITE


def warn_if_allowed_origins_unset() -> None:
    """Log a WARNING when the operator did not configure the origin allowlist.

    The application must still boot with the safe local default, so this never
    raises - it only reports the fallback.
    """
    if is_allowed_origins_configured():
        return
    logger.warning(
        "%s is not set; the CORS origin allowlist falls back to the safe local "
        "development origins (%s). Set it explicitly for every deployment.",
        ALLOWED_ORIGINS_ENV,
        ", ".join(DEFAULT_ALLOWED_ORIGINS),
    )
