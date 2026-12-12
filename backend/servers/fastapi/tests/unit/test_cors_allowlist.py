"""SA4E-445 SEC-04 (MED-01) — FastAPI CORS must use an explicit origin allowlist.

A wildcard origin combined with ``allow_credentials=True`` lets any site send
credentialed cross-origin requests. The middleware must reflect an ALLOWED
origin and must NOT reflect a disallowed one, and the wildcard must be gone.
"""

import sys

import pytest
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from _api_main_stubs import STUB_TARGETS, reload_api_main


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


def _reload_app(monkeypatch, origins):
    """Rebuild the app with the given FASTAPI_ALLOWED_ORIGINS value."""
    if origins is None:
        monkeypatch.delenv("FASTAPI_ALLOWED_ORIGINS", raising=False)
    else:
        monkeypatch.setenv("FASTAPI_ALLOWED_ORIGINS", origins)
    return reload_api_main()


def _cors_kwargs(app):
    for middleware in app.user_middleware:
        if middleware.cls is CORSMiddleware:
            return middleware.kwargs
    raise AssertionError("CORSMiddleware is not registered on the app")


def test_cors_reflects_an_allowed_origin(monkeypatch):
    module = _reload_app(monkeypatch, "https://trusted.example")
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers={"Origin": "https://trusted.example"},
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "https://trusted.example"
    assert response.headers.get("access-control-allow-credentials") == "true"


def test_cors_does_not_reflect_a_disallowed_origin(monkeypatch):
    module = _reload_app(monkeypatch, "https://trusted.example")
    client = TestClient(module.app)

    response = client.get(
        "/api/v1/auth/status",
        headers={"Origin": "https://evil.example"},
    )

    assert response.headers.get("access-control-allow-origin") is None


def test_cors_allowlist_has_no_wildcard(monkeypatch):
    module = _reload_app(monkeypatch, "https://trusted.example")
    kwargs = _cors_kwargs(module.app)

    assert "*" not in kwargs["allow_origins"]
    assert kwargs["allow_origins"] == ["https://trusted.example"]
    assert "*" not in kwargs["allow_methods"]
    assert "*" not in kwargs["allow_headers"]


def test_cors_falls_back_to_safe_local_defaults(monkeypatch):
    module = _reload_app(monkeypatch, None)
    kwargs = _cors_kwargs(module.app)

    assert "*" not in kwargs["allow_origins"]
    assert "http://localhost:3000" in kwargs["allow_origins"]
    assert "http://127.0.0.1:3000" in kwargs["allow_origins"]
    assert "http://localhost:5173" in kwargs["allow_origins"]
    assert "http://127.0.0.1:5173" in kwargs["allow_origins"]


def test_cors_allowlist_is_trimmed_and_strips_trailing_slash(monkeypatch):
    module = _reload_app(monkeypatch, " https://trusted.example/ , https://second.example ")
    kwargs = _cors_kwargs(module.app)

    assert kwargs["allow_origins"] == [
        "https://trusted.example",
        "https://second.example",
    ]
