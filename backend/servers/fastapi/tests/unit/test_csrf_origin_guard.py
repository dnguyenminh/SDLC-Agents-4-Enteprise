"""SA4E-445 RES-05 / RES-06 / RES-07 / NEW-04 — FastAPI CSRF Origin guard.

RES-05: in ``lax`` mode the Origin/Referer guard must cover EVERY HTTP method,
not only the state-changing ones — ``GET /api/v1/ppt/images/generate`` performs
a DB write behind a GET, so a method allow-list leaves a state-changing GET
unguarded.

RES-06: the CSRF guard is INNER relative to CORSMiddleware. Starlette's
``add_middleware`` inserts every new registration at index 0 of
``app.user_middleware`` (so the LAST registered middleware is its FIRST
element) and ``build_middleware_stack`` wraps the router in reversed order
(so the FIRST element of ``app.user_middleware`` is the OUTERMOST layer).
The LAST registered middleware is therefore the OUTERMOST one. The inner 403
is post-processed by the outer CORS layer.

RES-07: the app must still boot with the safe local default and log a WARNING
when FASTAPI_ALLOWED_ORIGINS is not set.

NEW-04: a cross-site top-level navigation whose initiator sets
``Referrer-Policy: no-referrer`` sends neither ``Origin`` nor ``Referer``. The
guard must then fall back to the browser-controlled ``Sec-Fetch-Site`` header:
``cross-site`` is untrusted, while ``same-origin`` / ``same-site`` / ``none``
and a missing header (curl / MCP / server-to-server) stay trusted.
"""

import logging
import sys

import pytest
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from _api_main_stubs import STUB_TARGETS, reload_api_main
from utils.simple_auth import SESSION_COOKIE_NAME


@pytest.fixture(scope="module", autouse=True)
def _isolate_stubbed_modules():
    """Undo the optional heavy-dependency stubs once this module is done."""
    saved = {name: sys.modules.get(name) for name in STUB_TARGETS}
    yield
    for name, module in saved.items():
        if module is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = module


def _reload_app(monkeypatch, origins="https://trusted.example"):
    """Rebuild the app with the given FASTAPI_ALLOWED_ORIGINS value.

    ``origins=None`` leaves the variable untouched, so a caller can test the
    "operator never configured the allowlist" path.
    """
    if origins is None:
        monkeypatch.delenv("FASTAPI_ALLOWED_ORIGINS", raising=False)
    else:
        monkeypatch.setenv("FASTAPI_ALLOWED_ORIGINS", origins)
    return reload_api_main()


def _cookie_headers(origin=None, referer=None, fetch_site=None):
    headers = {"Cookie": f"{SESSION_COOKIE_NAME}=session-token"}
    if origin is not None:
        headers["Origin"] = origin
    if referer is not None:
        headers["Referer"] = referer
    if fetch_site is not None:
        headers["Sec-Fetch-Site"] = fetch_site
    return headers


def test_lax_mode_blocks_a_cross_origin_get_with_a_session_cookie(monkeypatch):
    """RES-05 — a GET is guarded exactly like a POST in lax mode."""
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(origin="https://evil.example"),
    )

    assert response.status_code == 403


def test_lax_mode_blocks_a_cross_origin_get_referenced_by_an_untrusted_referer(monkeypatch):
    """RES-05 — the Referer fallback is guarded as well."""
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(referer="https://evil.example/page"),
    )

    assert response.status_code == 403


def test_lax_mode_allows_a_same_origin_get(monkeypatch):
    """RES-05 — the same origin is still served."""
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(origin="http://testserver"),
    )

    assert response.status_code == 200


def test_lax_mode_allows_a_get_without_origin_and_referer(monkeypatch):
    """RES-05 / NEW-04 — curl / MCP clients / server-to-server calls stay allowed.

    Such a client sends neither ``Origin``/``Referer`` nor ``Sec-Fetch-Site``;
    the missing-header fallback must keep it working.
    """
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get("/api/v1/auth/status", headers=_cookie_headers())

    assert response.status_code == 200


def test_lax_mode_blocks_a_cross_site_fetch_without_origin_and_referer(monkeypatch):
    """NEW-04 — a no-referrer cross-site navigation is blocked.

    The initiator page sets ``Referrer-Policy: no-referrer``, so the browser
    sends neither ``Origin`` nor ``Referer``; ``Sec-Fetch-Site: cross-site``
    is the only remaining (and unforgeable) signal.
    """
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(fetch_site="cross-site"),
    )

    assert response.status_code == 403


def test_lax_mode_allows_a_same_origin_fetch_without_origin_and_referer(monkeypatch):
    """NEW-04 — ``Sec-Fetch-Site: same-origin`` stays trusted."""
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(fetch_site="same-origin"),
    )

    assert response.status_code == 200


def test_lax_mode_allows_a_user_initiated_fetch_without_origin_and_referer(monkeypatch):
    """NEW-04 — ``Sec-Fetch-Site: none`` (typed URL / bookmark) stays trusted.

    Blocking it would break legitimate bookmark navigation, and the default
    ``SameSite=Strict`` cookie already covers that risk.
    """
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(fetch_site="none"),
    )

    assert response.status_code == 200


def test_strict_mode_keeps_the_guard_inactive_for_a_cross_site_fetch(monkeypatch):
    """NEW-04 — the guard stays inactive in the default ``SameSite=Strict`` mode."""
    monkeypatch.delenv("SDLC_SESSION_COOKIE_SAMESITE", raising=False)
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(fetch_site="cross-site"),
    )

    assert response.status_code == 200


def test_lax_mode_allows_an_allowlisted_origin_for_a_cross_site_fetch(monkeypatch):
    """NEW-04 — the Origin allowlist wins over ``Sec-Fetch-Site``.

    A browser reports ``cross-site`` for a redirected top-level navigation to
    an allowlisted origin; the allowlist must not be broken by that.
    """
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch, origins="https://trusted.example")
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(origin="https://trusted.example", fetch_site="cross-site"),
    )

    assert response.status_code == 200


def test_strict_mode_keeps_the_guard_inactive(monkeypatch):
    """RES-05 — the default SameSite=Strict mode is unchanged."""
    monkeypatch.delenv("SDLC_SESSION_COOKIE_SAMESITE", raising=False)
    module = _reload_app(monkeypatch)
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(origin="https://evil.example"),
    )

    assert response.status_code != 403


def test_the_state_changing_method_allow_list_is_gone(monkeypatch):
    """RES-05 — the method filter was removed, not extended."""
    module = _reload_app(monkeypatch)
    assert not hasattr(module, "STATE_CHANGING_METHODS")


def test_guard_403_carries_the_cors_header_for_an_allowlisted_origin(monkeypatch):
    """RES-06 — the inner 403 is post-processed by the outer CORS layer.

    The CORSMiddleware captures its allowlist when the application is built;
    the guard resolves the allowlist per request. Changing the environment
    after the app was built therefore makes the guard refuse an origin that
    the CORS layer still allows. The 403 can only carry the CORS header when
    CORSMiddleware is the OUTER layer (a guard placed outside would return
    its own response without any CORS header).
    """
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_app(monkeypatch, origins="https://trusted.example")
    client = TestClient(module.app)
    monkeypatch.setenv("FASTAPI_ALLOWED_ORIGINS", "https://other.example")

    response = client.get(
        "/api/v1/auth/status",
        headers=_cookie_headers(origin="https://trusted.example"),
    )

    assert response.status_code == 403
    assert response.headers.get("access-control-allow-origin") == "https://trusted.example"


def test_cors_middleware_is_outer_than_the_origin_guard(monkeypatch):
    """RES-06 — the documented middleware order is the real one."""
    module = _reload_app(monkeypatch)
    middlewares = module.app.user_middleware

    cors_index = next(i for i, mw in enumerate(middlewares) if mw.cls is CORSMiddleware)
    guard_index = next(
        i
        for i, mw in enumerate(middlewares)
        if mw.kwargs.get("dispatch") is module.csrf_origin_guard_middleware
    )

    # Starlette wraps the router in reversed order: the first entry is outermost.
    assert cors_index < guard_index


def test_app_boots_and_warns_when_allowed_origins_env_is_unset(monkeypatch, caplog):
    """RES-07 — boot with the safe local default, but report the fallback."""
    with caplog.at_level(logging.WARNING, logger="utils.cors_policy"):
        module = _reload_app(monkeypatch, origins=None)

    assert module.app is not None
    assert any(
        "FASTAPI_ALLOWED_ORIGINS" in record.getMessage() for record in caplog.records
    ), "expected a startup warning about the missing origin allowlist"


def test_app_does_not_warn_when_allowed_origins_env_is_set(monkeypatch, caplog):
    """RES-07 — an explicitly configured allowlist produces no warning."""
    with caplog.at_level(logging.WARNING, logger="utils.cors_policy"):
        module = _reload_app(monkeypatch, origins="https://trusted.example")

    assert module.app is not None
    assert not any(
        "FASTAPI_ALLOWED_ORIGINS" in record.getMessage() for record in caplog.records
    )
