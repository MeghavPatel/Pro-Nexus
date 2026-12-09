"""
Persistent Conversation & SQLite FTS5 Search Service for NEXUS.
Reads and writes to `conversations`, `messages`, and `messages_fts` created by migration 0002.
"""
import re
import uuid
from typing import Any, Dict, List, Optional
from app.db.database import get_db_cursor


def _build_fts_match_query(raw_query: str) -> Optional[str]:
    """Convert raw user search text into a safe FTS5 prefix query."""
    tokens = [tok for tok in re.findall(r"\w+", raw_query or "", re.UNICODE) if tok]
    if not tokens:
        return None
    # Quote each token safely and enable prefix matching for responsive live search
    return " ".join(f'"{tok}"*' for tok in tokens[:8])


def _derive_auto_title(content: str, max_len: int = 48) -> str:
    clean = " ".join((content or "").strip().split())
    if not clean:
        return "New Chat"
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rstrip() + "…"


class ConversationService:
    """CRUD and FTS5 search over persisted chat history."""

    @staticmethod
    def create_conversation(
        title: str = "New Chat",
        project_id: Optional[str] = None,
        model_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        conv_id = f"conv_{uuid.uuid4().hex[:12]}"
        clean_title = (title or "New Chat").strip() or "New Chat"

        with get_db_cursor() as cursor:
            if project_id:
                cursor.execute("SELECT id FROM projects WHERE id = ?", (project_id,))
                if not cursor.fetchone():
                    project_id = None

            cursor.execute(
                """
                INSERT INTO conversations (id, title, project_id, model_name)
                VALUES (?, ?, ?, ?)
                """,
                (conv_id, clean_title, project_id, model_name),
            )
            cursor.execute(
                """
                SELECT id, title, project_id, model_name, archived, created_at, updated_at
                FROM conversations WHERE id = ?
                """,
                (conv_id,),
            )
            row = cursor.fetchone()

        return dict(row)

    @staticmethod
    def list_conversations(
        limit: int = 50,
        include_archived: bool = False,
        project_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        safe_limit = max(1, min(limit, 200))
        clauses = []
        params: List[Any] = []

        if not include_archived:
            clauses.append("c.archived = 0")
        if project_id:
            clauses.append("c.project_id = ?")
            params.append(project_id)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(safe_limit)

        with get_db_cursor() as cursor:
            cursor.execute(
                f"""
                SELECT
                    c.id,
                    c.title,
                    c.project_id,
                    c.model_name,
                    c.archived,
                    c.created_at,
                    c.updated_at,
                    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
                FROM conversations c
                {where_sql}
                ORDER BY datetime(c.updated_at) DESC, c.rowid DESC
                LIMIT ?
                """,
                params,
            )
            return [dict(r) for r in cursor.fetchall()]

    @staticmethod
    def get_conversation(conversation_id: str) -> Optional[Dict[str, Any]]:
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT id, title, project_id, model_name, archived, created_at, updated_at
                FROM conversations WHERE id = ?
                """,
                (conversation_id,),
            )
            conv_row = cursor.fetchone()
            if not conv_row:
                return None

            cursor.execute(
                """
                SELECT id, conversation_id, role, content, model_name, provider,
                       tokens_per_second, eval_count, created_at
                FROM messages
                WHERE conversation_id = ?
                ORDER BY id ASC
                """,
                (conversation_id,),
            )
            messages = [dict(m) for m in cursor.fetchall()]

        result = dict(conv_row)
        result["messages"] = messages
        return result

    @staticmethod
    def append_message(
        conversation_id: str,
        role: str,
        content: str,
        model_name: Optional[str] = None,
        provider: Optional[str] = None,
        tokens_per_second: Optional[float] = None,
        eval_count: Optional[int] = None,
    ) -> Optional[Dict[str, Any]]:
        if role not in ("user", "assistant", "system"):
            raise ValueError(f"Invalid role '{role}'. Must be user, assistant, or system.")

        with get_db_cursor() as cursor:
            cursor.execute("SELECT id, title FROM conversations WHERE id = ?", (conversation_id,))
            conv = cursor.fetchone()
            if not conv:
                return None

            cursor.execute(
                """
                INSERT INTO messages (
                    conversation_id, role, content, model_name, provider, tokens_per_second, eval_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (conversation_id, role, content, model_name, provider, tokens_per_second, eval_count),
            )
            msg_id = cursor.lastrowid

            new_title = conv["title"]
            if role == "user" and (conv["title"] in ("New Chat", "New Conversation", "")):
                new_title = _derive_auto_title(content)

            cursor.execute(
                """
                UPDATE conversations
                SET title = ?,
                    model_name = COALESCE(?, model_name),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (new_title, model_name, conversation_id),
            )

            cursor.execute(
                """
                SELECT id, conversation_id, role, content, model_name, provider,
                       tokens_per_second, eval_count, created_at
                FROM messages WHERE id = ?
                """,
                (msg_id,),
            )
            row = cursor.fetchone()

        data = dict(row)
        data["conversation_title"] = new_title
        return data

    @staticmethod
    def update_conversation(
        conversation_id: str,
        title: Optional[str] = None,
        archived: Optional[bool] = None,
    ) -> Optional[Dict[str, Any]]:
        with get_db_cursor() as cursor:
            cursor.execute("SELECT id FROM conversations WHERE id = ?", (conversation_id,))
            if not cursor.fetchone():
                return None

            updates: List[str] = []
            params: List[Any] = []
            if title is not None:
                clean = title.strip()
                if clean:
                    updates.append("title = ?")
                    params.append(clean)
            if archived is not None:
                updates.append("archived = ?")
                params.append(1 if archived else 0)

            if updates:
                updates.append("updated_at = CURRENT_TIMESTAMP")
                params.append(conversation_id)
                cursor.execute(
                    f"UPDATE conversations SET {', '.join(updates)} WHERE id = ?",
                    params,
                )

            cursor.execute(
                """
                SELECT id, title, project_id, model_name, archived, created_at, updated_at
                FROM conversations WHERE id = ?
                """,
                (conversation_id,),
            )
            return dict(cursor.fetchone())

    @staticmethod
    def delete_conversation(conversation_id: str) -> bool:
        with get_db_cursor() as cursor:
            cursor.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
            return cursor.rowcount > 0

    @staticmethod
    def search_conversations(query: str, limit: int = 25) -> List[Dict[str, Any]]:
        """
        Full-text search across messages via SQLite FTS5 (`messages_fts`) plus title fallback.
        Returns deduplicated conversations ordered by best rank / recency.
        """
        safe_limit = max(1, min(limit, 100))
        fts_query = _build_fts_match_query(query)
        if not fts_query:
            return []

        results_by_conv: Dict[str, Dict[str, Any]] = {}

        with get_db_cursor() as cursor:
            # 1. FTS5 search over indexed message bodies
            cursor.execute(
                """
                SELECT
                    c.id AS conversation_id,
                    c.title AS title,
                    c.model_name AS model_name,
                    c.updated_at AS updated_at,
                    snippet(messages_fts, 0, '«', '»', '…', 14) AS snippet,
                    bm25(messages_fts) AS rank_score
                FROM messages_fts
                JOIN messages m ON m.id = messages_fts.rowid
                JOIN conversations c ON c.id = m.conversation_id
                WHERE messages_fts MATCH ? AND c.archived = 0
                ORDER BY rank_score ASC, datetime(c.updated_at) DESC
                LIMIT ?
                """,
                (fts_query, safe_limit * 2),
            )
            for row in cursor.fetchall():
                cid = row["conversation_id"]
                if cid not in results_by_conv:
                    results_by_conv[cid] = {
                        "conversation_id": cid,
                        "title": row["title"],
                        "model_name": row["model_name"],
                        "updated_at": row["updated_at"],
                        "snippet": row["snippet"],
                        "match_source": "fts5",
                    }

            # 2. Title match fallback for conversations whose title matches query
            like_pattern = f"%{query.strip()}%"
            cursor.execute(
                """
                SELECT id AS conversation_id, title, model_name, updated_at
                FROM conversations
                WHERE archived = 0 AND title LIKE ?
                ORDER BY datetime(updated_at) DESC
                LIMIT ?
                """,
                (like_pattern, safe_limit),
            )
            for row in cursor.fetchall():
                cid = row["conversation_id"]
                if cid not in results_by_conv:
                    results_by_conv[cid] = {
                        "conversation_id": cid,
                        "title": row["title"],
                        "model_name": row["model_name"],
                        "updated_at": row["updated_at"],
                        "snippet": row["title"],
                        "match_source": "title",
                    }

        return list(results_by_conv.values())[:safe_limit]
