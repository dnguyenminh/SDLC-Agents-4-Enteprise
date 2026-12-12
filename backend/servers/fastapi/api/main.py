import os
from urllib.parse import urlparse

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse

from api.lifespan import app_lifespan
from api.middlewares import SessionAuthMiddleware, UserConfigEnvUpdateMiddleware
from api.v1.auth.router import API_V1_AUTH_ROUTER
from api.v1.mock.router import API_V1_MOCK_ROUTER
from api.v1.ppt.router import API_V1_PPT_ROUTER
from api.v1.webhook.router import API_V1_WEBHOOK_ROUTER
from utils.get_env import (
    get_app_data_directory_env,
    get_sentry_dsn_env,
    get_sentry_send_default_pii_env,
    get_sentry_traces_sample_rate_env,
)
from utils.cors_policy import (
    DEFAULT_ALLOWED_ORIGINS,  # noqa: F401  (re-exported for backward compatibility)
    allowed_origins,
    is_cross_site_request,
    warn_if_allowed_origins_unset,
)
from utils.mime_types import init_sandbox_safe_mimetypes
from utils.path_helpers import get_resource_path
from utils.simple_auth import (
    SESSION_COOKIE_NAME,
    get_session_cookie_samesite,
)


init_sandbox_safe_mimetypes()


def _maybe_init_sentry() -> None:
    sentry_dsn = get_sentry_dsn_env()
    if not sentry_dsn:
        return

    try:
        import sentry_sdk
    except Exception:
        # Sentry SDK is optional in some runtime targets.
        return

    traces_sample_rate = get_sentry_traces_sample_rate_env()
    send_default_pii = get_sentry_send_default_pii_env()
    try:
        parsed_sample_rate = (
            float(traces_sample_rate) if traces_sample_rate is not None else 1.0
        )
    except ValueError:
        parsed_sample_rate = 1.0

    parsed_send_default_pii = (
        send_default_pii.lower() == "true" if send_default_pii is not None else True
    )

    sentry_sdk.init(
        dsn=sentry_dsn,
        send_default_pii=parsed_send_default_pii,
        traces_sample_rate=parsed_sample_rate,
    )


_maybe_init_sentry()

app = FastAPI(lifespan=app_lifespan)

# Routers
app.include_router(API_V1_PPT_ROUTER)
app.include_router(API_V1_WEBHOOK_ROUTER)
app.include_router(API_V1_MOCK_ROUTER)
app.include_router(API_V1_AUTH_ROUTER)

# Mount app_data and static assets (direct FastAPI access; nginx also serves /static in Docker).
app_data_dir = get_app_data_directory_env()
if app_data_dir:
    os.makedirs(app_data_dir, exist_ok=True)
    app.mount("/app_data", StaticFiles(directory=app_data_dir), name="app_data")

static_dir = get_resource_path("static")
if os.path.isdir(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

# Middlewares
# SA4E-445 SEC-04 (MED-01): a wildcard origin combined with allow_credentials
# lets any site send credentialed cross-origin requests. The origin allowlist
# is read from FASTAPI_ALLOWED_ORIGINS; when it is not set the app falls back
# to the safe local development origins (the app must still boot in dev/CI).
# The policy itself lives in utils/cors_policy.py (RES-07).

# Methods / headers the app actually uses (no wildcards).
ALLOWED_CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
ALLOWED_CORS_HEADERS = ["Authorization", "Content-Type", "X-Provider-Api-Key"]


def _allowed_origins() -> list[str]:
    """Trusted browser origins (see utils.cors_policy.allowed_origins)."""
    return allowed_origins()


def _request_origin(request: Request) -> str | None:
    """Origin of the caller: the Origin header, else the Referer host, else None."""
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin:
        return origin
    referer = (request.headers.get("referer") or "").strip()
    if referer:
        parsed = urlparse(referer)
        if parsed.scheme and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}"
    return None


def _is_trusted_request_origin(request: Request) -> bool:
    """True when the caller is same-origin or on the trusted origin allowlist."""
    origin = _request_origin(request)
    if origin is None:
        # NEW-04: no Origin/Referer means either a non-browser client (curl,
        # MCP clients, server-to-server calls) or a browser navigation whose
        # initiator sets ``Referrer-Policy: no-referrer`` — the browser then
        # sends neither header. Only the browser case can be identified, and
        # only through the unforgeable Sec-Fetch-Site header.
        return not is_cross_site_request(request)
    if origin in _allowed_origins():
        return True
    return origin == str(request.base_url).rstrip("/")


@app.middleware("http")
async def csrf_origin_guard_middleware(request: Request, call_next):
    """SA4E-445 SEC-05 (LOW-01) + RES-05 — Origin/Referer allowlist guard.

    Only active when the operator explicitly set SDLC_SESSION_COOKIE_SAMESITE=lax
    (the escape hatch that lets the session cookie travel on a cross-site
    top-level navigation). With the default SameSite=Strict the browser never
    attaches the session cookie to a cross-site request, so this check would be
    redundant.

    RES-05: the guard applies to EVERY HTTP method, not only to the
    state-changing ones. ``GET /api/v1/ppt/images/generate`` performs a DB
    write, so a method allow-list would leave a state-changing GET unguarded.
    The previous ``STATE_CHANGING_METHODS`` constant was therefore REMOVED
    instead of being extended — an explicit allow-list of methods is exactly
    the kind of list that silently misses the next state-changing GET.

    RES-06 (middleware order): Starlette's ``add_middleware`` INSERTS every
    new registration at index 0 of ``app.user_middleware``, so the LAST
    registered middleware ends up as the FIRST element of
    ``app.user_middleware``. ``build_middleware_stack`` then wraps the router
    in REVERSED order, so the FIRST element of ``app.user_middleware`` is the
    OUTERMOST layer. Therefore the LAST registered middleware is the OUTERMOST
    one, and the FIRST registered middleware is the innermost of the user
    middlewares.
    The resulting runtime order (outer -> inner) is::

        static_icon_fallback -> SessionAuth -> UserConfigEnvUpdate -> CORS
        -> csrf_origin_guard -> router

    The CSRF guard is therefore INNER relative to CORSMiddleware: the outer
    CORS layer post-processes the inner 403 and adds the CORS headers
    (Access-Control-Allow-Origin for an allowlisted origin).
    """
    if get_session_cookie_samesite() != "lax":
        return await call_next(request)
    if SESSION_COOKIE_NAME not in request.cookies:
        return await call_next(request)
    if _is_trusted_request_origin(request):
        return await call_next(request)
    return JSONResponse(
        status_code=403,
        content={"detail": "Cross-origin request blocked"},
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=True,
    allow_methods=ALLOWED_CORS_METHODS,
    allow_headers=ALLOWED_CORS_HEADERS,
)

# SA4E-445 RES-07: the app must still boot with the safe local default, but the
# operator has to know that the deployment runs on that fallback instead of an
# explicitly configured allowlist. Reported once, when the application boots.
warn_if_allowed_origins_unset()

app.add_middleware(UserConfigEnvUpdateMiddleware)
app.add_middleware(SessionAuthMiddleware)


@app.middleware("http")
async def static_icon_fallback_middleware(request: Request, call_next):
    """Serve placeholder when icon paths are missing (e.g. renamed Phosphor icons)."""
    response = await call_next(request)
    if response.status_code != 404:
        return response
    path = request.url.path
    if not path.startswith("/static/icons/"):
        return response
    placeholder = get_resource_path("static/icons/placeholder.svg")
    if not os.path.isfile(placeholder):
        return response
    return FileResponse(placeholder, media_type="image/svg+xml")
