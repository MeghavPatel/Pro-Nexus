"""Migration 0009: Persistent custom application allowlist (Phase 2)."""
import sqlite3

VERSION = 9
DESCRIPTION = "Add action_allowlist table for user-approved local applications"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS action_allowlist (
        id TEXT PRIMARY KEY,
        app_key TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        executable_path TEXT NOT NULL,
        aliases_json TEXT NOT NULL DEFAULT '[]',
        added_by TEXT NOT NULL DEFAULT 'user_picker',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)

    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_action_allowlist_key "
        "ON action_allowlist(app_key);"
    )
