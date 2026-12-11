"""Migration 0008: FTS5 memory index and separated semantic vector storage (Phase 1)."""
import sqlite3

VERSION = 8
DESCRIPTION = "Add memories_fts FTS5 search index and memory_embeddings vector storage"


def upgrade(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        key,
        content,
        category UNINDEXED,
        content='memories',
        content_rowid='rowid',
        tokenize='unicode61'
    );
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_memories_ai AFTER INSERT ON memories BEGIN
        INSERT INTO memories_fts(rowid, key, content, category)
        VALUES (new.rowid, new.key, new.content, new.category);
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_memories_ad AFTER DELETE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, key, content, category)
        VALUES ('delete', old.rowid, old.key, old.content, old.category);
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_memories_au AFTER UPDATE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, key, content, category)
        VALUES ('delete', old.rowid, old.key, old.content, old.category);
        INSERT INTO memories_fts(rowid, key, content, category)
        VALUES (new.rowid, new.key, new.content, new.category);
    END;
    """)

    # Populate FTS5 index from any existing memories rows safely
    cursor.execute("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild');")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS memory_embeddings (
        id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL CHECK(source_type IN ('memory', 'conversation', 'project_doc', 'project_snippet')),
        source_id TEXT NOT NULL,
        project_id TEXT,
        title TEXT NOT NULL DEFAULT '',
        content_preview TEXT NOT NULL DEFAULT '',
        model_name TEXT NOT NULL,
        dim INTEGER NOT NULL CHECK(dim > 0),
        vector_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(source_type, source_id)
    );
    """)

    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_mem_emb_source "
        "ON memory_embeddings(source_type, project_id, updated_at DESC);"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_mem_emb_lookup "
        "ON memory_embeddings(source_id);"
    )
