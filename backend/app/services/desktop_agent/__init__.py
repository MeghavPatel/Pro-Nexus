"""
NEXUS Phase 4 Safe Desktop Agent package.
Batch 4A: Transactional File Organizer & 24-hour Verified Undo.
Batch 4B: Restricted Windows UI Automation (HWND+PID+Exe verified).
"""
from app.services.desktop_agent.organizer import (
    ORGANIZER_ALLOWED_FOLDERS,
    execute_organize_plan,
    list_undo_batches,
    preview_organize,
    undo_organize_batch,
)
from app.services.desktop_agent.uia_agent import (
    ALLOWED_UIA_ACTIONS,
    UIAAccessDeniedError,
    execute_uia_plan,
    inspect_window_controls,
    list_allowlisted_windows,
    stage_uia_action,
    verify_bound_window,
)

__all__ = [
    "ALLOWED_UIA_ACTIONS",
    "ORGANIZER_ALLOWED_FOLDERS",
    "UIAAccessDeniedError",
    "execute_organize_plan",
    "execute_uia_plan",
    "inspect_window_controls",
    "list_allowlisted_windows",
    "list_undo_batches",
    "preview_organize",
    "stage_uia_action",
    "undo_organize_batch",
    "verify_bound_window",
]
