"""
Read-Only Project Folder Helper API for NEXUS.
Allows inspecting only a user-chosen folder with strict path-traversal containment,
binary rejection, and size caps. Never writes, executes, or scans outside the picked root.
"""
import os
from pathlib import Path
from typing import Any, Dict, List
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/workspace", tags=["WorkspaceReadOnly"])

SKIP_DIRS = {
    ".git",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    ".next",
    ".idea",
    ".vs",
}

MAX_FILES = 300
MAX_FILE_BYTES = 32768  # 32 KB safe context window slice

BLOCKED_PREFIXES = (
    "c:\\windows",
    "c:\\program files",
    "c:\\program files (x86)",
    "/etc",
    "/usr",
    "/bin",
    "/sbin",
    "/system",
)


def _validate_root(root_path: str) -> Path:
    try:
        root = Path(root_path).expanduser().resolve(strict=True)
    except Exception:
        raise HTTPException(status_code=404, detail="Selected folder does not exist.")
    if not root.is_dir():
        raise HTTPException(status_code=400, detail="Selected path is not a directory.")

    norm = str(root).lower().rstrip("\\/")
    if len(norm) <= 3 and norm.endswith(":"):
        raise HTTPException(status_code=403, detail="Drive root scanning is blocked; pick a project folder.")
    for blocked in BLOCKED_PREFIXES:
        if norm == blocked or norm.startswith(blocked + "\\") or norm.startswith(blocked + "/"):
            raise HTTPException(status_code=403, detail="System directory access is blocked.")
    return root


class WorkspaceTreeRequest(BaseModel):
    root_path: str


class WorkspaceReadRequest(BaseModel):
    root_path: str
    relative_path: str


@router.post("/tree")
def list_folder_tree(req: WorkspaceTreeRequest) -> Dict[str, Any]:
    root = _validate_root(req.root_path)
    files: List[Dict[str, Any]] = []
    truncated = False

    for current, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
        for fname in sorted(filenames):
            if fname.startswith("."):
                continue
            full = Path(current) / fname
            try:
                rel = full.relative_to(root).as_posix()
                size = full.stat().st_size
            except OSError:
                continue
            files.append({"path": rel, "size_bytes": size})
            if len(files) >= MAX_FILES:
                truncated = True
                break
        if truncated:
            break

    return {
        "root_path": str(root),
        "folder_name": root.name,
        "file_count": len(files),
        "truncated": truncated,
        "files": files,
    }


@router.post("/read")
def read_folder_file(req: WorkspaceReadRequest) -> Dict[str, Any]:
    root = _validate_root(req.root_path)
    try:
        target = (root / req.relative_path).resolve(strict=True)
    except Exception:
        raise HTTPException(status_code=404, detail="File not found inside selected folder.")

    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(status_code=403, detail="Access outside selected folder is blocked.")

    raw = target.read_bytes()
    truncated = len(raw) > MAX_FILE_BYTES
    slice_bytes = raw[:MAX_FILE_BYTES]

    if b"\x00" in slice_bytes:
        raise HTTPException(status_code=415, detail="Binary files are not supported in code preview.")

    text = slice_bytes.decode("utf-8", errors="replace")
    return {
        "relative_path": target.relative_to(root).as_posix(),
        "size_bytes": len(raw),
        "truncated": truncated,
        "content": text,
    }
