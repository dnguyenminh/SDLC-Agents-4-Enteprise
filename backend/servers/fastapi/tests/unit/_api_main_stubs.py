"""Test helper — import ``api.main`` without the heavy server dependencies.

``api.main`` wires the CORS / session-auth middleware stack together with the
presentation, webhook and mock routers. Those routers (and the DB lifespan)
pull in the full server dependency set (sqlmodel, openai, aiohttp, fastmcp,
alembic, ...), which is not installed in every unit-test environment.

The CORS policy and the CSRF Origin guard live in ``api.main`` itself and do
not depend on those routers, so this helper stubs ONLY the unrelated heavy
imports — and only when the real import actually fails. The real ``api.main``
(and the real auth router) are always used.
"""

import importlib
import sys
import types

from fastapi import APIRouter

#: Modules that are stubbed when the heavy server dependencies are missing.
STUB_TARGETS = (
    "api.lifespan",
    "api.v1.mock.router",
    "api.v1.ppt.router",
    "api.v1.webhook.router",
)

_ROUTER_ATTRIBUTES = {
    "api.v1.mock.router": "API_V1_MOCK_ROUTER",
    "api.v1.ppt.router": "API_V1_PPT_ROUTER",
    "api.v1.webhook.router": "API_V1_WEBHOOK_ROUTER",
}


def _install_lifespan_stub() -> None:
    module = types.ModuleType("api.lifespan")

    async def app_lifespan(_app):
        yield

    module.app_lifespan = app_lifespan
    sys.modules["api.lifespan"] = module


def _install_router_stubs() -> None:
    for name in ("api.v1.mock.router", "api.v1.ppt.router", "api.v1.webhook.router"):
        module = types.ModuleType(name)
        setattr(module, _ROUTER_ATTRIBUTES[name], APIRouter())
        sys.modules[name] = module


def import_api_main():
    """Import ``api.main``, stubbing the heavy deps only when necessary."""
    try:
        return importlib.import_module("api.main")
    except ImportError:
        _install_lifespan_stub()
        _install_router_stubs()
        sys.modules.pop("api.main", None)
        return importlib.import_module("api.main")


def reload_api_main():
    """Re-execute ``api.main`` so module-level env-driven config is re-read."""
    module = import_api_main()
    try:
        return importlib.reload(module)
    except ImportError:
        # The heavy dependencies are still missing — install the stubs and retry.
        _install_lifespan_stub()
        _install_router_stubs()
        return importlib.reload(module)


__all__ = ["STUB_TARGETS", "import_api_main", "reload_api_main"]
