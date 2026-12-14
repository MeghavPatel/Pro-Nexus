"""
NEXUS AI Model Registry & Validation Rules.
Centralizes supported model metadata, role classification, RAM admission floors,
system prompt routing, and strict chat allowlist enforcement.
"""
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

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
    capabilities: Tuple[str, ...] = ("general_chat",)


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
        capabilities=("fast_chat", "general_chat", "low_ram"),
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
        capabilities=("coding", "long_context", "low_ram"),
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
        capabilities=("reasoning", "structured_json", "heavy_ram"),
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
        capabilities=("experimental", "reasoning", "low_ram"),
    ),
    "qwen2.5:0.5b": ModelSpec(
        tag="qwen2.5:0.5b",
        display_name="Qwen 2.5:0.5B",
        role="fast_assistant",
        role_label="Ultra-Fast Quick Assistant",
        is_chat_allowed=True,
        requires_confirmation=False,
        min_ram_gb=2.0,
        is_experimental=False,
        system_prompt=None,
        capabilities=("fast_chat", "ultra_light", "low_ram"),
    ),
    "qwen2.5:3b": ModelSpec(
        tag="qwen2.5:3b",
        display_name="Qwen 2.5:3B",
        role="general_reasoning",
        role_label="Balanced 3B Assistant",
        is_chat_allowed=True,
        requires_confirmation=False,
        min_ram_gb=2.5,
        is_experimental=False,
        system_prompt=None,
        capabilities=("reasoning", "structured_json", "balanced"),
    ),
    "qwen2.5-coder:7b": ModelSpec(
        tag="qwen2.5-coder:7b",
        display_name="Qwen 2.5 Coder 7B",
        role="restricted_coding",
        role_label="Heavy Coding (Restricted 7B)",
        is_chat_allowed=True,
        requires_confirmation=True,
        min_ram_gb=4.0,
        is_experimental=False,
        system_prompt=(
            "You are NEXUS Coding Assistant (7B). Provide thorough, accurate engineering solutions "
            "with minimal filler."
        ),
        warning_message=(
            "Qwen 2.5 Coder 7B (~4.7 GB) is heavy for 16 GB shared DDR4 systems and will run slowly on CPU. "
            "At least 4.0 GB of free system RAM is required."
        ),
        capabilities=("coding", "reasoning", "structured_json", "heavy_ram"),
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
        capabilities=("embeddings_only",),
    ),
}


_NON_CHAT_EMBED_HINTS = ("embed", "bge-", "mxbai", "e5-", "nomic-embed", "snowflake-arctic-embed")


def build_custom_model_spec(tag: str, size_gb: Optional[float] = None) -> ModelSpec:
    """
    Build a safe dynamic ModelSpec for a verified locally installed custom model
    (.gguf file inside backend/models/ or installed model in local Ollama).
    Models >= 2.2 GB automatically require explicit confirmation + >= 4.0 GB free RAM.
    """
    clean_tag = (tag or "").strip()
    low = clean_tag.lower()
    is_embed = any(hint in low for hint in _NON_CHAT_EMBED_HINTS)
    heavy = bool(size_gb is not None and size_gb >= 2.2)

    display = clean_tag
    if low.startswith("gguf:"):
        display = clean_tag[5:].replace("_", " ").replace("-", " ")
        role_label = f"Custom Local GGUF ({size_gb:.2f} GB)" if size_gb else "Custom Local GGUF"
    else:
        role_label = f"Local Installed Model ({size_gb:.2f} GB)" if size_gb else "Local Installed Model"

    caps: List[str] = ["general_chat"]
    if is_embed:
        role = "memory_embeddings"
        role_label = "Embeddings Only (Non-Chat)"
        caps = ["embeddings_only"]
    elif heavy:
        role = "custom_heavy"
        role_label = f"{role_label} · Confirm >= 4GB RAM"
        caps = ["reasoning", "heavy_ram"]
        if "coder" in low or "code" in low:
            caps.append("coding")
    else:
        role = "custom_local"
        caps = ["fast_chat", "low_ram"]
        if "coder" in low or "code" in low:
            caps.append("coding")

    return ModelSpec(
        tag=clean_tag,
        display_name=display[:64],
        role=role,
        role_label=role_label,
        is_chat_allowed=not is_embed,
        requires_confirmation=heavy,
        min_ram_gb=4.0 if heavy else 2.0,
        is_experimental=False,
        system_prompt=None,
        capabilities=tuple(caps),
        warning_message=(
            f"Custom model '{display}' (~{size_gb:.2f} GB) exceeds lightweight limits and requires "
            "explicit confirmation + at least 4.0 GB free RAM on shared-memory laptops."
            if heavy
            else None
        ),
    )


def validate_chat_model(
    model_name: Optional[str],
    is_explicit_confirmation: bool = False,
    discovered_specs: Optional[Dict[str, ModelSpec]] = None,
) -> ModelSpec:
    """
    Validate a requested model name against built-in MODEL_REGISTRY or verified locally installed custom models.
    - Defaults to gemma3:1b when model_name is None or blank.
    - Rejects unknown/uninstalled model names with ValueError.
    - Rejects non-chat embedding models with ValueError.
    - Enforces explicit user confirmation for heavy/restricted models.
    """
    target = (model_name or "").strip() or DEFAULT_CHAT_MODEL

    spec = MODEL_REGISTRY.get(target)
    if spec is None and discovered_specs:
        spec = discovered_specs.get(target)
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


def build_identity_prompt(spec: ModelSpec) -> str:
    """Build the universal local-first NEXUS identity block combined with any role prompt."""
    identity = (
        f"You are NEXUS, a local-first assistant running on the user's PC. "
        f"Current model: {spec.tag}. "
        "You do not have live system data unless it is given to you in this prompt. "
        "Never claim to be a cloud service or Alibaba Cloud."
    )
    if spec.system_prompt:
        return f"{identity}\n\n{spec.system_prompt}"
    return identity


def inject_system_prompt(
    messages: List[Dict[str, str]],
    spec: ModelSpec
) -> List[Dict[str, str]]:
    """
    Return a fresh message list with NEXUS identity + role system prompt prepended once.
    Does not mutate or duplicate existing stored conversation history.
    """
    copied = [dict(m) for m in messages]
    sys_content = build_identity_prompt(spec)

    if copied and copied[0].get("role") == "system":
        existing = copied[0].get("content", "")
        if "You are NEXUS, a local-first assistant" in existing:
            return copied
        copied[0] = {"role": "system", "content": f"{sys_content}\n\n{existing}".strip()}
        return copied

    return [{"role": "system", "content": sys_content}] + copied
