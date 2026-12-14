"""
Level 2 Safe Action Layer endpoints (/api/actions/*).
Protected by HostValidationMiddleware and SessionAuthMiddleware (X-NEXUS-Token required).
"""
from typing import List, Optional
from fastapi import APIRouter, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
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
from app.services.desktop_agent import (
    UIAAccessDeniedError,
    execute_organize_plan,
    execute_uia_plan,
    inspect_window_controls,
    list_allowlisted_windows,
    list_undo_batches,
    preview_organize,
    stage_uia_action,
    undo_organize_batch,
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


class OrganizePreviewRequest(BaseModel):
    folder_key: str = "downloads"
    filter_keyword: Optional[str] = None
    target_subfolder: Optional[str] = None
    input_source: str = "unknown"


class OrganizeExecuteRequest(BaseModel):
    plan_id: str
    approved: bool = False


class DesktopInspectRequest(BaseModel):
    hwnd: int


class DesktopStageRequest(BaseModel):
    hwnd: int
    action: str = "focus_window"
    control_name: Optional[str] = None
    text: Optional[str] = None
    input_source: str = "unknown"


class DesktopExecuteRequest(BaseModel):
    plan_id: str
    approved: bool = False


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


@router.post("/organize/preview")
def preview_organize_endpoint(req: OrganizePreviewRequest):
    if req.input_source != "user_typed":
        raise HTTPException(
            status_code=403,
            detail="File organization requires explicit user_typed intent.",
        )
    try:
        return preview_organize(
            folder_key=req.folder_key,
            filter_keyword=req.filter_keyword,
            target_subfolder=req.target_subfolder,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/organize/execute")
def execute_organize_endpoint(req: OrganizeExecuteRequest):
    try:
        return execute_organize_plan(plan_id=req.plan_id, approved=req.approved)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/undo/batches")
def get_undo_batches(limit: int = Query(20, ge=1, le=100)):
    return list_undo_batches(limit=limit)


@router.post("/undo/{batch_id}")
def undo_batch_endpoint(batch_id: str):
    try:
        return undo_organize_batch(batch_id=batch_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/desktop/windows")
def get_desktop_windows(limit: int = Query(25, ge=1, le=50)):
    return list_allowlisted_windows(limit=limit)


@router.post("/desktop/inspect")
async def inspect_desktop_window(req: DesktopInspectRequest):
    try:
        return await run_in_threadpool(inspect_window_controls, req.hwnd)
    except UIAAccessDeniedError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/desktop/stage")
def stage_desktop_action(req: DesktopStageRequest):
    if req.input_source != "user_typed":
        raise HTTPException(
            status_code=403,
            detail="Desktop UI actions require explicit user_typed intent.",
        )
    try:
        return stage_uia_action(
            hwnd=req.hwnd,
            action=req.action,
            control_name=req.control_name,
            text=req.text,
            input_source=req.input_source,
        )
    except UIAAccessDeniedError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/desktop/execute")
async def execute_desktop_action(req: DesktopExecuteRequest):
    try:
        return await run_in_threadpool(execute_uia_plan, req.plan_id, req.approved)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except UIAAccessDeniedError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
