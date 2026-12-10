"""Migration 0007: Level 2 Action Layer audit log table (action, target, result, created_at)."""
import sqlite3

VERSION = 7
DESCRIPTION = "Add bounded action_logs table recording action, target, result, and timestamp"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS action_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL CHECK(action IN ('open_app', 'open_folder', 'open_url', 'rejected')),
        target TEXT NOT NULL,
        result TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_action_logs_created ON action_logs(id DESC);"
    )
