import json
from pathlib import Path
from typing import Any

import pytest


# The Presenton FastAPI service is asyncio-only by design: it uses
# ``aiohttp.ClientSession`` (``services/image_generation_service.py``) and
# ``asyncio.to_thread``, neither of which can run on trio.
#
# anyio's own ``anyio_backend`` fixture is declared as
# ``@pytest.fixture(scope="module", params=get_available_backends())``, i.e. it
# parametrizes over *every* async backend that happens to be installed in the
# environment. That makes the collected test matrix depend on the machine and
# adds ``[trio]`` variants of every ``@pytest.mark.anyio`` test which can never
# pass on this asyncio-only service.
#
# Overriding the fixture below keeps the very same two-dimensional matrix (so
# the collected test count and the test ids stay stable and environment
# independent) while pinning the actual execution backend to asyncio.
_ASYNC_BACKEND_MATRIX = ("asyncio", "trio")


@pytest.fixture(scope="session", params=_ASYNC_BACKEND_MATRIX)
def anyio_backend() -> str:
    """Run every anyio test on asyncio, whatever backend label it was collected under.

    The scope must be at least as wide as anyio's module-scoped fixture, hence
    "session".
    """
    return "asyncio"


class FakeAsyncSession:
    def __init__(self, get_results: dict[Any, Any] | None = None):
        self._get_results = get_results or {}
        self.added: list[Any] = []
        self.added_all: list[Any] = []
        self.deleted: list[Any] = []
        self.commit_count = 0

    async def get(self, _model: Any, key: Any):
        return self._get_results.get(key)

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    def add_all(self, objs: list[Any]) -> None:
        self.added_all.extend(list(objs))

    async def delete(self, obj: Any) -> None:
        self.deleted.append(obj)

    async def commit(self) -> None:
        self.commit_count += 1

    async def refresh(self, _obj: Any) -> None:
        return None

    async def execute(self, *_args: Any, **_kwargs: Any):
        class _EmptyResult:
            def scalars(self):
                return self

            def all(self):
                return []

            def __iter__(self):
                return iter([])

        return _EmptyResult()

    async def scalars(self, *_args: Any, **_kwargs: Any):
        return []


@pytest.fixture
def fake_async_session() -> FakeAsyncSession:
    return FakeAsyncSession()


@pytest.fixture
def snapshots_dir() -> Path:
    return Path(__file__).parent / "regression" / "snapshots"


@pytest.fixture
def load_snapshot(snapshots_dir: Path):
    def _load(name: str) -> dict[str, Any]:
        path = snapshots_dir / name
        return json.loads(path.read_text(encoding="utf-8"))

    return _load
