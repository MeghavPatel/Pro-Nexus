"""
NEXUS AI Model Registry & Validation Rules.
Centralizes supported model metadata, role classification, RAM admission floors,
system prompt routing, and strict chat allowlist enforcement.
"""
from dataclasses import dataclass
from typing import Dict, List, Optional

DEFAULT_CHAT_MODEL = "gemma3:1b"


class ConfirmationRequiredError(ValueError):
    """Raised when a restricted model (e.g., phi4-mini:latest) is requested without explicit confirmation."""
    pass


@dataclass(frozen=True)
class ModelSpec:
    """Immutable specification for a known NEXUS model tag."""
    tag: str
    display_name: str
    role: str
    role_label: str
    is_chat_allowed: bool
    requires_confirmation: bool
    min_ram_gb: float
    is_experimental: bool = False
    system_prompt: Optional[str] = None
    warning_message: Optional[str] = None


MODEL_REGISTRY: Dict[str, ModelSpec] = {
    "gemma3:1b": ModelSpec(
        tag="gemma3:1b",
        display_name="Gemma 3:1B",
        role="default_assistant",
        role_label="General Assistant (Default)",
        is_chat_allowed=True,
        requires_confirmation=False,
        min_ram_gb=2.0,
        is_experimental=False,
        system_prompt=None,
    ),
    "qwen2.5-coder:1.5b": ModelSpec(
        tag="qwen2.5-coder:1.5b",
        display_name="Qwen 2.5 Coder 1.5B",
        role="coding_assistant",
        role_label="Coding Assistant",
        is_chat_allowed=True,
        requires_confirmation=False,
        min_ram_gb=2.0,
        is_experimental=False,
        system_prompt=(
            "You are NEXUS Coding Assistant, powered by Qwen 2.5 Coder 1.5B. "
            "Write clean, accurate, well-structured code. Explain key technical decisions concisely, "
            "respect edge cases, and never invent unverified APIs or file paths."
        ),
    ),
    "phi4-mini:latest": ModelSpec(
        tag="phi4-mini:latest",
        display_name="Phi-4 Mini",
        role="restricted_reasoning",
        role_label="Advanced Reasoning (Restricted)",
        is_chat_allowed=True,
        requires_confirmation=True,
        min_ram_gb=4.0,
        is_experimental=False,
        system_prompt=(
            "You are NEXUS Restricted Reasoning Assistant. Analyze problems methodically "
            "and deliver structured, concise reasoning."
        ),
        warning_message=(
            "Phi-4 Mini (~4.8 GB RAM peak) is restricted: it may run noticeably slower and consume "
            "substantial memory. At least 4.0 GB of free system RAM is required."
        ),
    ),
    "qwen3:1.7b": ModelSpec(
        tag="qwen3:1.7b",
        display_name="Qwen 3:1.7B",
        role="optional",
        role_label="Experimental",
        is_chat_allowed=True,
        requires_confirmation=False,
        min_ram_gb=2.0,
        is_experimental=True,
        system_prompt=None,
        warning_message="Optional experimental model; latency and output quality may vary.",
    ),
    "nomic-embed-text:latest": ModelSpec(
        tag="nomic-embed-text:latest",
        display_name="Nomic Embed Text",
        role="memory_embeddings",
        role_label="Embeddings Only (Non-Chat)",
        is_chat_allowed=False,
        requires_confirmation=False,
        min_ram_gb=2.0,
        is_experimental=False,
        warning_message="Embedding model reserved for Phase 2.6 vector indexing; cannot be used for chat.",
    ),
}


def validate_chat_model(
    model_name: Optional[str],
    is_explicit_confirmation: bool = False
) -> ModelSpec:
    """
    Validate a requested model name against the strict chat allowlist.
    - Defaults to gemma3:1b when model_name is None or blank.
    - Rejects unknown/unlisted model names with ValueError.
    - Rejects non-chat models (such as nomic-embed-text:latest) with ValueError.
    - Enforces explicit user confirmation for restricted models (Phi-4-mini).
    """
    target = (model_name or "").strip() or DEFAULT_CHAT_MODEL

    spec = MODEL_REGISTRY.get(target)
    if spec is None:
        allowed = ", ".join(m.tag for m in MODEL_REGISTRY.values() if m.is_chat_allowed)
        raise ValueError(
            f"Unsupported model '{target}'. Allowed chat models: {allowed}."
        )

    if not spec.is_chat_allowed:
        raise ValueError(
            f"Model '{target}' has role '{spec.role}' and cannot be selected for chat inference."
        )

    if spec.requires_confirmation and not is_explicit_confirmation:
        raise ConfirmationRequiredError(
            f"Model '{target}' is restricted and requires explicit user confirmation before loading. "
            f"{spec.warning_message or ''}"
        )

    return spec


def inject_system_prompt(
    messages: List[Dict[str, str]],
    spec: ModelSpec
) -> List[Dict[str, str]]:
    """
    Return a fresh message list with the model's role system prompt prepended.
    Does not mutate or duplicate existing stored conversation history.
    """
    copied = [dict(m) for m in messages]
    if not spec.system_prompt:
        return copied

    if copied and copied[0].get("role") == "system" and copied[0].get("content") == spec.system_prompt:
        return copied

    return [{"role": "system", "content": spec.system_prompt}] + copied
