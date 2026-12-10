"""
Level 2 Safe Action Layer endpoints (/api/actions/*).
Protected by HostValidationMiddleware and SessionAuthMiddleware (X-NEXUS-Token required).
"""
from typing import Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from app.services.actions import (
    ALLOWED_FOLDERS,
    APP_ALLOWLIST,
    execute_confirmed_suggestion,
    execute_pending_plan,
    list_action_logs,
    route_level2_message,
)

router = APIRouter(prefix="/api/actions", tags=["Level2Actions"])


class ActionRouteRequest(BaseModel):
    message: str
    input_source: str = "unknown"


class ExecutePlanRequest(BaseModel):
    plan_id: str
    approved: bool = False
    edited_query: Optional[str] = None


class ConfirmSuggestionRequest(BaseModel):
    action: str
    target: str


@router.post("/route")
async def route_and_execute_action(req: ActionRouteRequest):
    """
    Evaluate a user-typed message before chat LLM.
    Only explicit `input_source == 'user_typed'` inputs may execute allowlisted Level 2 actions.
    """
    return await route_level2_message(req.message, input_source=req.input_source)


@router.post("/execute-plan")
def execute_plan_endpoint(req: ExecutePlanRequest):
    try:
        return execute_pending_plan(req.plan_id, approved=req.approved, edited_query=req.edited_query)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/confirm-suggestion")
def confirm_suggestion_endpoint(req: ConfirmSuggestionRequest):
    try:
        return execute_confirmed_suggestion(req.action, req.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/logs")
def get_action_logs(limit: int = Query(50, ge=1, le=500)):
    return list_action_logs(limit=limit)


@router.get("/allowlist")
def get_allowlist():
    return {
        "apps": [{"id": k, "display": v["display"]} for k, v in APP_ALLOWLIST.items()],
        "folders": sorted({v[0] for v in ALLOWED_FOLDERS.values()}),
    }
