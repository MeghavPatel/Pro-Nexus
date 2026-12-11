"""
Level 2 Safe Action Layer endpoints (/api/actions/*).
Protected by HostValidationMiddleware and SessionAuthMiddleware (X-NEXUS-Token required).
"""
from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from app.services.actions import (
    ALLOWED_FOLDERS,
    APP_ALLOWLIST,
    add_custom_allowlist_app,
    delete_custom_allowlist_app,
    execute_confirmed_suggestion,
    execute_pending_plan,
    list_action_logs,
    list_custom_allowlist_apps,
    list_trusted_web_hosts,
    revoke_trusted_web_host,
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
    scope: str = "once"


class ConfirmSuggestionRequest(BaseModel):
    action: str
    target: str


class AddCustomAppRequest(BaseModel):
    display_name: str
    executable_path: str
    aliases: Optional[List[str]] = None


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
        return execute_pending_plan(
            req.plan_id,
            approved=req.approved,
            edited_query=req.edited_query,
            scope=req.scope,
        )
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
        "apps": [{"id": k, "display": v["display"], "custom": False} for k, v in APP_ALLOWLIST.items()],
        "custom_apps": list_custom_allowlist_apps(),
        "folders": sorted({v[0] for v in ALLOWED_FOLDERS.values()}),
        "trusted_hosts": list_trusted_web_hosts(),
    }


@router.delete("/trusted-hosts/{host}")
def delete_trusted_host(host: str):
    if not revoke_trusted_web_host(host):
        raise HTTPException(status_code=404, detail="Trusted host not found.")
    return {"status": "revoked", "host": host, "trusted_hosts": list_trusted_web_hosts()}


@router.post("/allowlist/add")
def add_custom_app(req: AddCustomAppRequest):
    try:
        return add_custom_allowlist_app(
            display_name=req.display_name,
            executable_path=req.executable_path,
            aliases=req.aliases,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/allowlist/{app_id}")
def remove_custom_app(app_id: str):
    if not delete_custom_allowlist_app(app_id):
        raise HTTPException(status_code=404, detail="Custom app not found.")
    return {"status": "deleted", "id": app_id}
