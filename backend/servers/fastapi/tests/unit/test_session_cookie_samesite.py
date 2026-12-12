"""SA4E-445 SEC-05 (LOW-01) — session cookie SameSite policy.

The session cookie defaulted to ``SameSite=lax`` without any CSRF defence.
The default is now ``strict``; ``lax`` stays available as an explicit,
env-gated escape hatch and, when enabled, the app enforces an Origin/Referer
allowlist on state-changing requests.
"""

import sys

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request
from starlette.responses import Response

from _api_main_stubs import STUB_TARGETS, reload_api_main
from utils.simple_auth import (
    SESSION_COOKIE_NAME,
    clear_session_cookie,
    get_session_cookie_samesite,
    set_session_cookie,
)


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


def _build_request(headers=None, method="GET", scheme="http", port=8000):
    raw_headers = [
        (key.lower().encode(), value.encode())
        for key, value in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": method,
        "scheme": scheme,
        "path": "/api/v1/auth/login",
        "raw_path": b"/api/v1/auth/login",
        "query_string": b"",
        "root_path": "",
        "headers": raw_headers,
        "client": ("127.0.0.1", 12345),
        "server": ("127.0.0.1", port),
    }
    return Request(scope)


def _reload_api_main(monkeypatch, origins="https://trusted.example"):
    monkeypatch.setenv("FASTAPI_ALLOWED_ORIGINS", origins)
    return reload_api_main()


def test_session_cookie_defaults_to_samesite_strict(monkeypatch):
    monkeypatch.delenv("SDLC_SESSION_COOKIE_SAMESITE", raising=False)
    response = Response()
    request = _build_request()

    set_session_cookie(response, "session-token", request)

    cookie = response.headers["set-cookie"]
    assert "SameSite=strict" in cookie
    assert "presenton_session=session-token" in cookie
    assert "HttpOnly" in cookie


def test_clear_session_cookie_uses_the_same_samesite_policy(monkeypatch):
    monkeypatch.delenv("SDLC_SESSION_COOKIE_SAMESITE", raising=False)
    response = Response()
    request = _build_request()

    clear_session_cookie(response, request)

    cookie = response.headers["set-cookie"]
    assert "SameSite=strict" in cookie
    assert f"{SESSION_COOKIE_NAME}=" in cookie


def test_samesite_escape_hatch_is_env_gated(monkeypatch):
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    assert get_session_cookie_samesite() == "lax"

    response = Response()
    set_session_cookie(response, "session-token", _build_request())
    assert "SameSite=lax" in response.headers["set-cookie"]


def test_unknown_samesite_value_falls_back_to_strict(monkeypatch):
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "none")
    assert get_session_cookie_samesite() == "strict"


def _login_request(client, origin):
    return client.post(
        "/api/v1/auth/login",
        headers={
            "Origin": origin,
            "Cookie": f"{SESSION_COOKIE_NAME}=session-token",
            "Content-Type": "application/json",
        },
        json={"username": "someone", "password": "whatever"},
    )


def test_origin_guard_blocks_cross_origin_state_change_in_lax_mode(monkeypatch):
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_api_main(monkeypatch)
    client = TestClient(module.app)

    response = _login_request(client, "https://evil.example")

    assert response.status_code == 403


def test_origin_guard_allows_trusted_origin_in_lax_mode(monkeypatch):
    monkeypatch.setenv("SDLC_SESSION_COOKIE_SAMESITE", "lax")
    module = _reload_api_main(monkeypatch)
    client = TestClient(module.app)

    response = _login_request(client, "https://trusted.example")

    assert response.status_code != 403


def test_origin_guard_is_inactive_in_the_default_strict_mode(monkeypatch):
    monkeypatch.delenv("SDLC_SESSION_COOKIE_SAMESITE", raising=False)
    module = _reload_api_main(monkeypatch)
    client = TestClient(module.app)

    response = _login_request(client, "https://evil.example")

    assert response.status_code != 403
