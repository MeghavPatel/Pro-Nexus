"""Migration 0003: Notes, to-dos, and visible reminders table."""
import sqlite3

VERSION = 3
DESCRIPTION = "Add notes_items table for user notes, to-dos, and visible reminders"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS notes_items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK(kind IN ('note', 'todo', 'reminder')),
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        is_done INTEGER NOT NULL DEFAULT 0,
        remind_at TEXT,
        notified_at TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_notes_kind_done ON notes_items(kind, is_done, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_notes_remind_at ON notes_items(remind_at);"
    )
