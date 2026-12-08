"""Migration 0001: Baseline NEXUS tables and non-destructive lookup indexes."""
import sqlite3

VERSION = 1
DESCRIPTION = "Initial baseline schema and lookup indexes"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        status TEXT DEFAULT 'planning',
        spec_json TEXT DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS discovery_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        title TEXT NOT NULL,
        initial_prompt TEXT,
        status TEXT DEFAULT 'in_progress',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS discovery_answers (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        question_text TEXT NOT NULL,
        answer_type TEXT NOT NULL,
        answer_value TEXT NOT NULL,
        is_confirmed INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(session_id) REFERENCES discovery_sessions(id) ON DELETE CASCADE
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        project_id TEXT,
        key TEXT NOT NULL,
        content TEXT NOT NULL,
        source TEXT DEFAULT 'user',
        confidence REAL DEFAULT 1.0,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS resource_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        cpu_percent REAL,
        ram_used_gb REAL,
        ram_total_gb REAL,
        active_workers INTEGER DEFAULT 0,
        event_type TEXT DEFAULT 'heartbeat'
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)

    # Non-destructive performance & foreign-key lookup indexes
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_memories_active_cat_proj "
        "ON memories(is_active, category, project_id, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_discovery_sessions_proj "
        "ON discovery_sessions(project_id, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_discovery_answers_session "
        "ON discovery_answers(session_id, question_id);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_resource_logs_ts "
        "ON resource_logs(timestamp DESC);"
    )
