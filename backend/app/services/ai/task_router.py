"""
Phase 2 Hybrid Deterministic-First Model Router & Transparent AI Decision Metadata.

Never replaces the deterministic Level 2 Action Router; only selects which chat-allowed
local model should handle an AI request while strictly respecting hardware admission
boundaries (`ResourceManager`) and user manual model overrides.
"""
import re
from typing import Any, Dict, List, Optional

from app.services.ai.benchmarks import (
    compute_auto_task_assignments,
    load_saved_benchmarks,
    load_task_assignments,
)
from app.services.ai.registry import DEFAULT_CHAT_MODEL, MODEL_REGISTRY, build_custom_model_spec
from app.services.resource_mgr import ResourceManager

_CODE_SIGNAL_RE = re.compile(
    r"(```|\bdef\s+\w+|\bclass\s+\w+|\bfunction\s+\w+|\bimport\s+\w+|\btraceback\b|\bstack\s*trace\b|"
    r"\brefactor\b|\bdebug\b|\btypescript\b|\bfastapi\b|\bsqlite\b|\belectron\b|\breact\b|"
    r"\.(?:py|ts|tsx|js|jsx|json|sql|css)\b)",
    re.IGNORECASE,
)

_REASONING_SIGNAL_RE = re.compile(
    r"(\barchitect\w*|\btrade[- ]?off\w*|\bcompare\b|\bdeep\s+analysis\b|\bdesign\s+review\b|"
    r"\bstep\s+by\s+step\b|\bsecurity\s+audit\b)",
    re.IGNORECASE,
)


def recommend_model_route(
    prompt: str,
    catalog_models: List[Dict[str, Any]],
    current_model: str = DEFAULT_CHAT_MODEL,
    auto_routing: bool = True,
    active_tab: str = "chat",
    has_code_context: bool = False,
    resource_mgr: Optional[ResourceManager] = None,
) -> Dict[str, Any]:
    """
    Deterministically select the optimal admitted local model and produce transparent
    provenance explaining why it was chosen and what telemetry/permission checks ran.
    """
    rm = resource_mgr or ResourceManager.get_instance()
    catalog_map = {m["name"]: m for m in catalog_models if isinstance(m, dict) and m.get("name")}
    installed_set = {name for name, m in catalog_map.items() if m.get("is_installed")}
    is_mock_catalog = any(m.get("is_mock") for m in catalog_models)

    def _spec_for(tag: str):
        if tag in MODEL_REGISTRY:
            return MODEL_REGISTRY[tag]
        entry = catalog_map.get(tag)
        if entry:
            return build_custom_model_spec(tag, size_gb=entry.get("size_gb"))
        return None

    def _is_usable(tag: str) -> bool:
        spec = _spec_for(tag)
        if not spec or not spec.is_chat_allowed:
            return False
        if not is_mock_catalog and catalog_map and tag not in installed_set:
            return False
        return True

    def _admit_for(tag: str) -> tuple[bool, Optional[str]]:
        spec = _spec_for(tag)
        floor = spec.min_ram_gb if spec else 2.0
        return rm.check_inference_admission(min_ram_override_gb=floor)

    text = (prompt or "").strip()
    is_code = bool(has_code_context or active_tab == "projects" or _CODE_SIGNAL_RE.search(text))
    is_reasoning = bool(_REASONING_SIGNAL_RE.search(text)) and len(text.split()) >= 6

    metrics = rm.sample_metrics() if hasattr(rm, "sample_metrics") else {}
    tier_info = ResourceManager.detect_hardware_tier(
        metrics.get("ram_total_gb") if isinstance(metrics, dict) else None,
        metrics.get("ram_available_gb") if isinstance(metrics, dict) else None,
    )
    allows_heavy_auto = bool(tier_info.get("allows_heavy_auto"))

    chosen_spec = _spec_for(current_model)
    chosen = chosen_spec.tag if chosen_spec and chosen_spec.is_chat_allowed else DEFAULT_CHAT_MODEL
    chosen_disp = (_spec_for(chosen) or MODEL_REGISTRY[DEFAULT_CHAT_MODEL]).display_name
    route_category = "manual"
    reason = f"Manual model selection ({chosen_disp})."
    is_task_override = False

    if auto_routing:
        task_slot = (
            "coding" if is_code else
            "reasoning" if is_reasoning else
            "quick_chat" if (len(text) <= 45 and not is_code) else
            "general_chat"
        )
        try:
            task_cfg = load_task_assignments()
            saved_bmarks = load_saved_benchmarks()
        except Exception:
            task_cfg = {"mode": "auto", "assignments": {}}
            saved_bmarks = {}

        manual_override = (
            task_cfg.get("assignments", {}).get(task_slot)
            if task_cfg.get("mode") == "manual"
            else None
        )
        if manual_override and _is_usable(manual_override):
            chosen = manual_override
            m_spec = _spec_for(chosen)
            route_category = f"task_{task_slot}"
            is_task_override = True
            reason = f"Settings Task Rule (Manual · {task_slot.replace('_', ' ')}) -> {m_spec.display_name if m_spec else chosen}."
        else:
            auto_plan = compute_auto_task_assignments(catalog_models, benchmarks_map=saved_bmarks, resource_mgr=rm)
            candidate = auto_plan["assignments"].get(task_slot)
            if candidate and _is_usable(candidate):
                chosen = candidate
                route_category = (
                    "coding_workstation" if (task_slot == "coding" and chosen == "qwen2.5-coder:7b") else
                    task_slot
                )
                reason = auto_plan["reasons"].get(task_slot, f"Criteria-ranked {task_slot} model.")
            elif is_code and _is_usable("qwen2.5-coder:1.5b"):
                chosen = "qwen2.5-coder:1.5b"
                route_category = "coding"
                reason = "Coding/project context detected -> Qwen 2.5 Coder 1.5B."
            else:
                chosen = DEFAULT_CHAT_MODEL if _is_usable(DEFAULT_CHAT_MODEL) else current_model
                route_category = "general_chat"
                reason = "General local assistant -> Gemma 3:1B (default low-latency)."

    admitted, admission_note = _admit_for(chosen)
    if not admitted and chosen != DEFAULT_CHAT_MODEL and _is_usable(DEFAULT_CHAT_MODEL):
        adm_default, note_default = _admit_for(DEFAULT_CHAT_MODEL)
        if adm_default:
            chosen = DEFAULT_CHAT_MODEL
            admitted = True
            admission_note = None
            reason = f"Hardware admission rejected heavier tier; stepped down cleanly to Gemma 3:1B ({note_default or 'RAM safe'})."

    spec = _spec_for(chosen) or MODEL_REGISTRY[DEFAULT_CHAT_MODEL]
    return {
        "selected_model": spec.tag,
        "display_name": spec.display_name,
        "route_category": route_category,
        "reason": reason,
        "admitted": admitted,
        "admission_note": admission_note,
        "requires_confirmation": spec.requires_confirmation,
        "is_task_override": is_task_override,
        "capabilities": list(spec.capabilities),
        "hardware_tier": tier_info["hardware_tier"],
        "permissions_used": ["loopback_inference_only", f"min_ram_{spec.min_ram_gb:.1f}gb"],
    }
