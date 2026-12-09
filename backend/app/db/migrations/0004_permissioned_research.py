"""Migration 0004: Permissioned research & audit log table."""
import sqlite3

VERSION = 4
DESCRIPTION = "Add research_requests table for permission-gated legal and technical research"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS research_requests (
        id TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        target_url TEXT NOT NULL,
        target_domain TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('legal_research', 'tech_research')),
        permission_status TEXT NOT NULL CHECK(
            permission_status IN ('pending', 'approved', 'denied', 'completed', 'failed')
        ),
        approved_at TEXT,
        summary TEXT,
        sources_json TEXT NOT NULL DEFAULT '[]',
        disclaimer TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_research_updated ON research_requests(updated_at DESC);"
    )
