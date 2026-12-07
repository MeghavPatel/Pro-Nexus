"""
Package-level test bootstrap for NEXUS backend tests.

Ensures `NEXUS_DB_PATH` points to a temporary session SQLite database BEFORE any
`app.*` module or singleton (such as ResourceManager) is imported during test discovery
or package imports, guaranteeing `backend/data/nexus.db` is never touched.
"""
import atexit
import os
import tempfile
from pathlib import Path

_PRODUCTION_DB_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "nexus.db"
).resolve()

_SESSION_TMPDIR = None


def ensure_session_test_db() -> Path:
    """Bind NEXUS_DB_PATH to a session-scoped temp directory if unset or pointing to production DB."""
    global _SESSION_TMPDIR
    current = os.environ.get("NEXUS_DB_PATH", "").strip()
    if current:
        try:
            if Path(current).resolve() != _PRODUCTION_DB_PATH:
                return Path(current)
        except Exception:
            pass

    if _SESSION_TMPDIR is None:
        _SESSION_TMPDIR = tempfile.TemporaryDirectory(
            prefix="nexus_test_session_",
            ignore_cleanup_errors=True,
        )
        atexit.register(_SESSION_TMPDIR.cleanup)

    session_db = Path(_SESSION_TMPDIR.name) / "session_nexus.db"
    os.environ["NEXUS_DB_PATH"] = str(session_db)
    return session_db


ensure_session_test_db()
