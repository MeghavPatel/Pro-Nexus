"""
SQLite PRAGMA user_version Migration Runner, WAL-Safe Backup/Restore & Integrity Tools.
"""
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import sqlite3
from typing import Any, Callable, Dict, List, Optional


MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


@dataclass(frozen=True)
class MigrationStep:
    version: int
    name: str
    description: str
    upgrade: Callable[[sqlite3.Cursor], None]


def discover_migrations(migrations_dir: Optional[Path] = None) -> List[MigrationStep]:
    """Load numbered migration files (`0001_*.py`) sorted by strictly ascending integer version."""
    target_dir = migrations_dir or MIGRATIONS_DIR
    steps: List[MigrationStep] = []
    seen_versions: set[int] = set()

    for path in sorted(target_dir.glob("[0-9]*_*.py")):
        spec = importlib.util.spec_from_file_location(f"nexus_migration_{path.stem}", path)
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Unable to load migration module: {path}")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)

        version = getattr(module, "VERSION", None)
        upgrade_fn = getattr(module, "upgrade", None)
        description = getattr(module, "DESCRIPTION", path.stem)

        if not isinstance(version, int) or version <= 0 or not callable(upgrade_fn):
            raise RuntimeError(f"Invalid migration module format: {path.name}")
        if version in seen_versions:
            raise RuntimeError(f"Duplicate migration VERSION={version} in {path.name}")

        seen_versions.add(version)
        steps.append(
            MigrationStep(
                version=version,
                name=path.stem,
                description=str(description),
                upgrade=upgrade_fn,
            )
        )

    steps.sort(key=lambda s: s.version)
    return steps


def create_db_backup(
    db_path: Path,
    backup_dir: Optional[Path] = None,
    max_keep: int = 5,
    tag: str = "pre_migration",
) -> Optional[Path]:
    """Create a WAL-consistent SQLite backup copy before schema changes."""
    if not db_path.exists() or db_path.stat().st_size == 0:
        return None

    target_dir = backup_dir or (db_path.parent / "backups")
    target_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S_%fZ")

    with closing(sqlite3.connect(str(db_path))) as src_conn:
        src_ver = src_conn.execute("PRAGMA user_version;").fetchone()[0]
        backup_path = target_dir / f"nexus_v{src_ver}_{tag}_{ts}.db"
        with closing(sqlite3.connect(str(backup_path))) as dst_conn:
            src_conn.backup(dst_conn)

    if max_keep > 0:
        existing = sorted(
            target_dir.glob("nexus_v*.db"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for stale in existing[max_keep:]:
            try:
                stale.unlink()
            except OSError:
                pass

    return backup_path


def restore_db_backup(backup_path: Path, target_db_path: Path) -> None:
    """Restore a SQLite backup file cleanly into target_db_path via sqlite3.backup."""
    if not backup_path.exists():
        raise FileNotFoundError(f"Backup file not found: {backup_path}")
    target_db_path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(str(backup_path))) as src_conn:
        with closing(sqlite3.connect(str(target_db_path))) as dst_conn:
            src_conn.backup(dst_conn)


def verify_db_integrity(db_path: Path) -> Dict[str, Any]:
    """Inspect SQLite integrity, foreign-key violations, and schema version."""
    with closing(sqlite3.connect(str(db_path))) as conn:
        conn.execute("PRAGMA foreign_keys = ON;")
        integrity_rows = [r[0] for r in conn.execute("PRAGMA integrity_check;").fetchall()]
        fk_violations = [tuple(r) for r in conn.execute("PRAGMA foreign_key_check;").fetchall()]
        user_version = conn.execute("PRAGMA user_version;").fetchone()[0]
        fk_enabled = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]

    return {
        "integrity_ok": integrity_rows == ["ok"],
        "integrity_messages": integrity_rows,
        "foreign_key_violations": fk_violations,
        "foreign_keys_enabled": bool(fk_enabled),
        "user_version": int(user_version),
        "journal_mode": str(journal_mode),
    }


def prune_resource_logs(db_path: Path, max_rows: int = 2000) -> int:
    """Enforce bounded retention on resource_logs while retaining newest entries."""
    if max_rows < 0:
        raise ValueError("max_rows must be non-negative")
    with closing(sqlite3.connect(str(db_path))) as conn:
        conn.execute("PRAGMA foreign_keys = ON;")
        cur = conn.cursor()
        try:
            cur.execute(
                """
                DELETE FROM resource_logs
                WHERE id NOT IN (
                    SELECT id FROM resource_logs ORDER BY id DESC LIMIT ?
                );
                """,
                (max_rows,),
            )
            deleted = cur.rowcount if cur.rowcount and cur.rowcount > 0 else 0
            conn.commit()
            return deleted
        finally:
            cur.close()


def run_migrations(
    db_path: Path,
    migrations: Optional[List[MigrationStep]] = None,
    auto_backup: bool = True,
) -> Dict[str, Any]:
    """
    Apply all pending numbered migrations transactionally using PRAGMA user_version.
    Creates an automatic backup copy before modifying any non-empty existing database.
    """
    steps = migrations if migrations is not None else discover_migrations()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    had_existing_data = db_path.exists() and db_path.stat().st_size > 0

    with closing(sqlite3.connect(str(db_path), isolation_level=None, check_same_thread=False)) as check_conn:
        check_conn.execute("PRAGMA journal_mode = WAL;")
        check_conn.execute("PRAGMA foreign_keys = ON;")
        check_conn.execute("PRAGMA synchronous = NORMAL;")
        initial_version = int(check_conn.execute("PRAGMA user_version;").fetchone()[0])

    pending = [step for step in steps if step.version > initial_version]
    backup_path: Optional[Path] = None

    if pending and auto_backup and had_existing_data:
        backup_path = create_db_backup(db_path)

    applied: List[int] = []
    if pending:
        with closing(sqlite3.connect(str(db_path), isolation_level=None, check_same_thread=False)) as conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode = WAL;")
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute("PRAGMA synchronous = NORMAL;")

            for step in pending:
                conn.execute("BEGIN IMMEDIATE;")
                cur = conn.cursor()
                try:
                    step.upgrade(cur)
                    cur.execute(f"PRAGMA user_version = {int(step.version)};")
                    conn.execute("COMMIT;")
                    applied.append(step.version)
                except Exception:
                    try:
                        conn.execute("ROLLBACK;")
                    except Exception:
                        pass
                    raise
                finally:
                    cur.close()

    with closing(sqlite3.connect(str(db_path))) as ver_conn:
        final_version = int(ver_conn.execute("PRAGMA user_version;").fetchone()[0])

    return {
        "initial_version": initial_version,
        "final_version": final_version,
        "applied_versions": applied,
        "backup_path": str(backup_path) if backup_path else None,
    }
