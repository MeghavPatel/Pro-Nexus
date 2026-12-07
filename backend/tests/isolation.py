"""
Shared SQLite and singleton isolation utilities for NEXUS unittest suites.

Provides per-class/per-test temporary database isolation while restoring all
ResourceManager singleton references and shutdown scheduling hooks on exit.
"""
import gc
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest.mock import patch

from starlette.testclient import TestClient
from tests import ensure_session_test_db  # Ensures NEXUS_DB_PATH & test env are set before app imports

ensure_session_test_db()


def production_db_path() -> Path:
    return (Path(__file__).resolve().parent.parent / "data" / "nexus.db").resolve()


def get_test_session_token() -> str:
    return os.environ["NEXUS_SESSION_TOKEN"]


def create_test_client(app: Any, authenticated: bool = True, extra_headers: Optional[Dict[str, str]] = None) -> TestClient:
    headers: Dict[str, str] = {}
    if authenticated:
        headers["X-NEXUS-Token"] = get_test_session_token()
    if extra_headers:
        headers.update(extra_headers)
    return TestClient(app, headers=headers)


class IsolatedNexusDB:
    """
    Context / class-fixture manager that isolates a test class on its own fresh
    temporary SQLite database and clean ResourceManager singleton state.
    """

    def __init__(self, patch_shutdown: bool = True):
        self._patch_shutdown = patch_shutdown
        self._tmpdir: Optional[tempfile.TemporaryDirectory] = None
        self.db_path: Optional[Path] = None
        self._prev_env: Optional[str] = None
        self._prev_rm_instance: Any = None
        self._prev_api_resources_mgr: Any = None
        self._prev_api_ai_mgr: Any = None
        self._shutdown_patcher: Any = None
        self.shutdown_calls: List[float] = []

    def enter(self) -> "IsolatedNexusDB":
        self._prev_env = os.environ.get("NEXUS_DB_PATH")
        self._tmpdir = tempfile.TemporaryDirectory(
            prefix="nexus_test_isolated_",
            ignore_cleanup_errors=True,
        )
        self.db_path = Path(self._tmpdir.name) / "test_nexus.db"
        os.environ["NEXUS_DB_PATH"] = str(self.db_path)

        from app.db.database import init_db
        from app.services.resource_mgr import ResourceManager
        import app.api.resources as api_resources
        import app.api.ai_provider as api_ai_provider

        init_db()

        self._prev_rm_instance = ResourceManager._instance
        self._prev_api_resources_mgr = api_resources.mgr
        self._prev_api_ai_mgr = api_ai_provider.resource_mgr

        fresh_mgr = ResourceManager(prime_cpu_baseline=True)
        ResourceManager._instance = fresh_mgr
        api_resources.mgr = fresh_mgr
        api_ai_provider.resource_mgr = fresh_mgr

        if self._patch_shutdown:
            import app.api.system as api_system

            self.shutdown_calls.clear()

            def _mock_schedule(delay_sec: float = 0.5):
                self.shutdown_calls.append(delay_sec)
                return None

            self._shutdown_patcher = patch.object(
                api_system,
                "schedule_graceful_shutdown",
                side_effect=_mock_schedule,
            )
            self._shutdown_patcher.start()

        return self

    def exit(self) -> None:
        try:
            if self._shutdown_patcher is not None:
                self._shutdown_patcher.stop()
                self._shutdown_patcher = None

            from app.services.resource_mgr import ResourceManager
            import app.api.resources as api_resources
            import app.api.ai_provider as api_ai_provider

            ResourceManager._instance = self._prev_rm_instance
            if self._prev_api_resources_mgr is not None:
                api_resources.mgr = self._prev_api_resources_mgr
            if self._prev_api_ai_mgr is not None:
                api_ai_provider.resource_mgr = self._prev_api_ai_mgr
        finally:
            if self._prev_env is None:
                os.environ.pop("NEXUS_DB_PATH", None)
            else:
                os.environ["NEXUS_DB_PATH"] = self._prev_env

            # Release SQLite handles before cleaning temp directory on Windows
            gc.collect()
            if self.db_path is not None and self.db_path.exists():
                try:
                    with closing(sqlite3.connect(str(self.db_path))) as conn:
                        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                except Exception:
                    pass

            if self._tmpdir is not None:
                self._tmpdir.cleanup()
                self._tmpdir = None

    def __enter__(self) -> "IsolatedNexusDB":
        return self.enter()

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.exit()
