"""Migration 0002: Persistent chat history tables and synchronized FTS5 search index."""
import sqlite3

VERSION = 2
DESCRIPTION = "Add conversations, messages, and FTS5 search index with triggers"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        project_id TEXT,
        model_name TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        model_name TEXT,
        provider TEXT,
        tokens_per_second REAL,
        eval_count INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );
    """)

    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_conversations_updated "
        "ON conversations(archived, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_conversations_project "
        "ON conversations(project_id, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_messages_conv_id "
        "ON messages(conversation_id, id);"
    )

    cursor.execute("""
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        conversation_id UNINDEXED,
        content='messages',
        content_rowid='id',
        tokenize='unicode61'
    );
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content, conversation_id)
        VALUES (new.id, new.content, new.conversation_id);
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_messages_ad AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id)
        VALUES ('delete', old.id, old.content, old.conversation_id);
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_messages_au AFTER UPDATE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content, conversation_id)
        VALUES ('delete', old.id, old.content, old.conversation_id);
        INSERT INTO messages_fts(rowid, content, conversation_id)
        VALUES (new.id, new.content, new.conversation_id);
    END;
    """)
