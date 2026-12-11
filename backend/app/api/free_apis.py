"""
Multiple Free APIs Connector Endpoints (/api/free-tools/*).
Protected by X-NEXUS-Token and HostValidationMiddleware.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services.free_apis import (
    execute_free_tool_query,
    get_free_tools_catalog,
    save_free_api_key,
)

router = APIRouter(prefix="/api/free-tools", tags=["FreeOnlineAPIs"])


class SaveKeyRequest(BaseModel):
    slot: str
    api_key: str = ""


class ToolQueryRequest(BaseModel):
    tool_id: str
    query: str


@router.get("/catalog")
def get_catalog():
    return get_free_tools_catalog()


@router.post("/keys")
def set_free_api_key(req: SaveKeyRequest):
    try:
        return save_free_api_key(req.slot, req.api_key)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/query")
async def run_free_tool(req: ToolQueryRequest):
    try:
        return await execute_free_tool_query(req.tool_id, req.query)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
