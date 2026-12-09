"""
Notes, To-Dos, and Visible Reminders Service for NEXUS.
All reminders remain explicit and user-visible (no silent background actions).
"""
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from app.db.database import get_db_cursor


class NotesService:
    @staticmethod
    def list_items(kind: Optional[str] = None, include_done: bool = True) -> List[Dict[str, Any]]:
        clauses: List[str] = []
        params: List[Any] = []

        if kind:
            if kind not in ("note", "todo", "reminder"):
                raise ValueError(f"Invalid note kind '{kind}'")
            clauses.append("kind = ?")
            params.append(kind)
        if not include_done:
            clauses.append("is_done = 0")

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with get_db_cursor() as cursor:
            cursor.execute(
                f"""
                SELECT id, kind, title, content, is_done, remind_at, notified_at, created_at, updated_at
                FROM notes_items
                {where_sql}
                ORDER BY is_done ASC, datetime(updated_at) DESC, rowid DESC
                """,
                params,
            )
            return [dict(r) for r in cursor.fetchall()]

    @staticmethod
    def create_item(
        kind: str,
        title: str,
        content: str = "",
        remind_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        if kind not in ("note", "todo", "reminder"):
            raise ValueError(f"Invalid kind '{kind}'. Must be note, todo, or reminder.")
        clean_title = (title or "").strip()
        if not clean_title:
            raise ValueError("Title cannot be empty.")

        item_id = f"note_{uuid.uuid4().hex[:12]}"
        clean_remind = remind_at.strip() if remind_at and remind_at.strip() else None

        with get_db_cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO notes_items (id, kind, title, content, is_done, remind_at)
                VALUES (?, ?, ?, ?, 0, ?)
                """,
                (item_id, kind, clean_title, (content or "").strip(), clean_remind),
            )
            cursor.execute(
                """
                SELECT id, kind, title, content, is_done, remind_at, notified_at, created_at, updated_at
                FROM notes_items WHERE id = ?
                """,
                (item_id,),
            )
            return dict(cursor.fetchone())

    @staticmethod
    def update_item(
        item_id: str,
        title: Optional[str] = None,
        content: Optional[str] = None,
        is_done: Optional[bool] = None,
        remind_at: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        with get_db_cursor() as cursor:
            cursor.execute("SELECT id FROM notes_items WHERE id = ?", (item_id,))
            if not cursor.fetchone():
                return None

            updates: List[str] = []
            params: List[Any] = []
            if title is not None and title.strip():
                updates.append("title = ?")
                params.append(title.strip())
            if content is not None:
                updates.append("content = ?")
                params.append(content.strip())
            if is_done is not None:
                updates.append("is_done = ?")
                params.append(1 if is_done else 0)
            if remind_at is not None:
                updates.append("remind_at = ?")
                params.append(remind_at.strip() or None)

            if updates:
                updates.append("updated_at = CURRENT_TIMESTAMP")
                params.append(item_id)
                cursor.execute(f"UPDATE notes_items SET {', '.join(updates)} WHERE id = ?", params)

            cursor.execute(
                """
                SELECT id, kind, title, content, is_done, remind_at, notified_at, created_at, updated_at
                FROM notes_items WHERE id = ?
                """,
                (item_id,),
            )
            return dict(cursor.fetchone())

    @staticmethod
    def list_due_reminders(now_iso: Optional[str] = None) -> List[Dict[str, Any]]:
        """Return active reminders whose remind_at <= now that have not been completed."""
        cutoff = now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M")
        with get_db_cursor() as cursor:
            cursor.execute(
                """
                SELECT id, kind, title, content, is_done, remind_at, notified_at, created_at, updated_at
                FROM notes_items
                WHERE kind = 'reminder'
                  AND is_done = 0
                  AND remind_at IS NOT NULL
                  AND remind_at <= ?
                ORDER BY remind_at ASC
                """,
                (cutoff,),
            )
            return [dict(r) for r in cursor.fetchall()]

    @staticmethod
    def delete_item(item_id: str) -> bool:
        with get_db_cursor() as cursor:
            cursor.execute("DELETE FROM notes_items WHERE id = ?", (item_id,))
            return cursor.rowcount > 0
