"""
Notes, To-Dos, and Visible Reminders endpoints.
"""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from typing import Optional
from app.services.notes import NotesService

router = APIRouter(prefix="/api/notes", tags=["Notes"])


class CreateNoteRequest(BaseModel):
    kind: str = "note"
    title: str
    content: str = ""
    remind_at: Optional[str] = None


class UpdateNoteRequest(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    is_done: Optional[bool] = None
    remind_at: Optional[str] = None


@router.get("")
@router.get("/")
def list_notes(
    kind: Optional[str] = Query(None),
    include_done: bool = True,
):
    try:
        return NotesService.list_items(kind=kind, include_done=include_done)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/due")
def get_due_reminders(now_iso: Optional[str] = None):
    return NotesService.list_due_reminders(now_iso=now_iso)


@router.post("")
@router.post("/")
def create_note(req: CreateNoteRequest):
    try:
        return NotesService.create_item(
            kind=req.kind,
            title=req.title,
            content=req.content,
            remind_at=req.remind_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/{item_id}")
def update_note(item_id: str, req: UpdateNoteRequest):
    updated = NotesService.update_item(
        item_id=item_id,
        title=req.title,
        content=req.content,
        is_done=req.is_done,
        remind_at=req.remind_at,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Note item not found")
    return updated


@router.delete("/{item_id}")
def delete_note(item_id: str):
    if not NotesService.delete_item(item_id):
        raise HTTPException(status_code=404, detail="Note item not found")
    return {"status": "deleted", "id": item_id}
