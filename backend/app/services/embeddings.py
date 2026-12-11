"""
Phase 1 Semantic Embeddings Engine for NEXUS.

Safety & Hardware Rules:
- Always runs Secret Scrubber (`assert_no_secrets`) BEFORE any text leaves for embedding.
- Only talks to loopback Ollama (`/api/embeddings` on 127.0.0.1:11434) when telemetry
  admits inference and generation lock is idle; otherwise fails cleanly returning None so
  FTS5 / keyword fallback remains 100% available.
- Differentiates storage policies via `source_type` ('memory', 'conversation', 'project_doc', 'project_snippet').
"""
import hashlib
import json
import math
import re
import uuid
from typing import Any, Callable, Dict, List, Optional

import httpx

from app.core.config import MODEL_ROLES
from app.core.scrubber import assert_no_secrets
from app.db.database import get_db_cursor
from app.services.ai.factory import AIProviderFactory

VALID_SOURCE_TYPES = ("memory", "conversation", "project_doc", "project_snippet")
OLLAMA_BASE_URL = "http://127.0.0.1:11434"
DEFAULT_EMBED_MODEL = MODEL_ROLES.get("memory_embeddings", "nomic-embed-text:latest")


def content_sha256(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def cosine_similarity(vec_a: List[float], vec_b: List[float]) -> float:
    """Compute bounded cosine similarity cleanly in pure Python stdlib."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for a, b in zip(vec_a, vec_b):
        fa = float(a)
        fb = float(b)
        dot += fa * fb
        norm_a += fa * fa
        norm_b += fb * fb
    if norm_a <= 0.0 or norm_b <= 0.0:
        return 0.0
    sim = dot / (math.sqrt(norm_a) * math.sqrt(norm_b))
    return max(-1.0, min(1.0, sim))


async def generate_local_embedding(
    text: str,
    model_name: str = DEFAULT_EMBED_MODEL,
) -> Optional[List[float]]:
    """
    Generate an embedding vector using local Ollama (`nomic-embed-text:latest`).
    Scrubs secrets first (raises SecretDetectedError on credentials) and respects
    ResourceManager + generation lock headroom. Returns None if Ollama is unavailable.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return None
    assert_no_secrets(clean_text)

    if not re.match(r"^http://(?:127\.0\.0\.1|localhost):\d+$", OLLAMA_BASE_URL.rstrip("/")):
        return None

    factory = AIProviderFactory.get_instance()
    if factory.coordinator.is_locked:
        return None
    admitted, _reason = factory.resource_mgr.admit_task(task_type="embedding", estimated_ram_gb=0.35)
    if not admitted:
        return None

    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.post(
                f"{OLLAMA_BASE_URL.rstrip('/')}/api/embeddings",
                json={"model": model_name, "prompt": clean_text[:4000]},
            )
            if resp.status_code != 200:
                return None
            payload = resp.json()
            emb = payload.get("embedding")
            if isinstance(emb, list) and emb and all(isinstance(x, (int, float)) for x in emb):
                return [float(x) for x in emb]
    except Exception:
        return None
    return None


def upsert_embedding_record(
    source_type: str,
    source_id: str,
    text: str,
    vector: List[float],
    title: str = "",
    project_id: Optional[str] = None,
    model_name: str = DEFAULT_EMBED_MODEL,
) -> Dict[str, Any]:
    """Store validated non-secret text embedding in memory_embeddings."""
    if source_type not in VALID_SOURCE_TYPES:
        raise ValueError(f"Unsupported embedding source_type '{source_type}'.")
    if not vector:
        raise ValueError("Embedding vector cannot be empty.")

    assert_no_secrets(title, text)
    chash = content_sha256(text)
    preview = " ".join((text or "").split())[:240]
    vec_json = json.dumps([round(float(x), 6) for x in vector])
    emb_id = f"emb_{uuid.uuid4().hex[:10]}"

    with get_db_cursor() as cursor:
        cursor.execute(
            "SELECT id, content_hash FROM memory_embeddings WHERE source_type = ? AND source_id = ?",
            (source_type, source_id),
        )
        existing = cursor.fetchone()
        if existing and existing["content_hash"] == chash:
            return {"id": existing["id"], "status": "unchanged"}

        if existing:
            cursor.execute(
                """
                UPDATE memory_embeddings
                SET project_id = ?, title = ?, content_preview = ?, model_name = ?,
                    dim = ?, vector_json = ?, content_hash = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (project_id, title[:160], preview, model_name, len(vector), vec_json, chash, existing["id"]),
            )
            return {"id": existing["id"], "status": "updated"}

        cursor.execute(
            """
            INSERT INTO memory_embeddings
                (id, source_type, source_id, project_id, title, content_preview, model_name, dim, vector_json, content_hash)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (emb_id, source_type, source_id, project_id, title[:160], preview, model_name, len(vector), vec_json, chash),
        )
    return {"id": emb_id, "status": "inserted"}


def delete_embedding(source_type: str, source_id: str) -> None:
    """Remove stale vector rows whenever source memory/doc is updated or deleted."""
    with get_db_cursor() as cursor:
        cursor.execute(
            "DELETE FROM memory_embeddings WHERE source_type = ? AND source_id = ?",
            (source_type, source_id),
        )


def query_semantic_matches(
    query_vector: List[float],
    source_types: Optional[List[str]] = None,
    project_id: Optional[str] = None,
    limit: int = 10,
    min_score: float = 0.25,
) -> List[Dict[str, Any]]:
    """Score stored vectors cleanly with cosine similarity and project/source isolation."""
    if not query_vector:
        return []

    sql = (
        "SELECT id, source_type, source_id, project_id, title, content_preview, model_name, vector_json "
        "FROM memory_embeddings WHERE 1=1"
    )
    params: List[Any] = []
    if source_types:
        placeholders = ",".join("?" for _ in source_types)
        sql += f" AND source_type IN ({placeholders})"
        params.extend(source_types)
    if project_id is not None:
        sql += " AND project_id = ?"
        params.append(project_id)

    with get_db_cursor() as cursor:
        cursor.execute(sql, tuple(params))
        rows = cursor.fetchall()

    scored: List[Dict[str, Any]] = []
    for r in rows:
        try:
            vec = json.loads(r["vector_json"])
            score = cosine_similarity(query_vector, vec)
        except Exception:
            continue
        if score >= min_score:
            scored.append({
                "source_type": r["source_type"],
                "source_id": r["source_id"],
                "project_id": r["project_id"],
                "title": r["title"],
                "content_preview": r["content_preview"],
                "model_name": r["model_name"],
                "semantic_score": round(score, 4),
            })

    scored.sort(key=lambda item: item["semantic_score"], reverse=True)
    return scored[: max(1, limit)]


async def index_text_safely(
    source_type: str,
    source_id: str,
    text: str,
    title: str = "",
    project_id: Optional[str] = None,
    embed_fn: Optional[Callable[[str], Any]] = None,
) -> Dict[str, Any]:
    """
    Scrub secrets before embedding and store vector if embedding backend succeeds.
    Raises SecretDetectedError on credentials before touching any embedder or DB table.
    """
    assert_no_secrets(title, text)
    if embed_fn is not None:
        vec = await embed_fn(text)
    else:
        vec = await generate_local_embedding(text)
    if not vec:
        return {"indexed": False, "reason": "embedding_unavailable"}
    res = upsert_embedding_record(
        source_type=source_type,
        source_id=source_id,
        text=text,
        vector=vec,
        title=title,
        project_id=project_id,
    )
    return {"indexed": True, **res}
