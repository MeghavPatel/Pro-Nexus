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


class WorkspaceIntelligenceRequest(BaseModel):
    root_path: str
    query: str = ""
    max_matches: int = 8


_STACK_MANIFESTS = {
    "package.json": "Node.js / JS-TS",
    "tsconfig.json": "TypeScript",
    "requirements.txt": "Python (pip)",
    "pyproject.toml": "Python (pyproject)",
    "cargo.toml": "Rust",
    "go.mod": "Go",
}


@router.post("/intelligence")
def project_intelligence(req: WorkspaceIntelligenceRequest) -> Dict[str, Any]:
    """
    Read-only Project Intelligence helper:
    Extracts folder stats, detected stack manifests, README preview, and bounded keyword snippet hits.
    Never writes, executes, or escapes _validate_root(req.root_path).
    """
    root = _validate_root(req.root_path)
    q = (req.query or "").strip().lower()
    cap_matches = max(1, min(req.max_matches, 20))

    extension_counts: Dict[str, int] = {}
    detected_stack: List[str] = []
    readme_preview = ""
    matches: List[Dict[str, Any]] = []
    total_files = 0

    for current, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
        for fname in sorted(filenames):
            if fname.startswith("."):
                continue
            total_files += 1
            if total_files > MAX_FILES:
                continue
            full = Path(current) / fname
            try:
                rel = full.relative_to(root).as_posix()
                size = full.stat().st_size
            except OSError:
                continue

            low_name = fname.lower()
            ext = full.suffix.lower().lstrip(".") or "no_ext"
            extension_counts[ext] = extension_counts.get(ext, 0) + 1

            if low_name in _STACK_MANIFESTS and _STACK_MANIFESTS[low_name] not in detected_stack:
                detected_stack.append(_STACK_MANIFESTS[low_name])

            is_readme = not readme_preview and low_name in ("readme.md", "readme.txt", "readme")
            need_text = is_readme or (bool(q) and len(matches) < cap_matches)
            if not need_text or size > MAX_FILE_BYTES * 2:
                continue

            try:
                raw = full.read_bytes()[:MAX_FILE_BYTES]
                if b"\x00" in raw:
                    continue
                text = raw.decode("utf-8", errors="replace")
            except OSError:
                continue

            if is_readme:
                readme_preview = text[:2400]

            if q and len(matches) < cap_matches:
                for idx, line in enumerate(text.splitlines(), start=1):
                    if q in line.lower():
                        matches.append({
                            "path": rel,
                            "line": idx,
                            "snippet": line.strip()[:180],
                        })
                        if len(matches) >= cap_matches:
                            break

    return {
        "root_path": str(root),
        "folder_name": root.name,
        "file_count": min(total_files, MAX_FILES),
        "truncated": total_files > MAX_FILES,
        "detected_stack": detected_stack,
        "extension_counts": dict(sorted(extension_counts.items(), key=lambda x: x[1], reverse=True)[:10]),
        "readme_preview": readme_preview,
        "query": req.query.strip(),
        "matches": matches,
        "read_only": True,
    }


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
