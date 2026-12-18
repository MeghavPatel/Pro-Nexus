"""
AI Provider API endpoints for NEXUS.
Phase 2.4: Safe Multi-Model AI Integration, Backend Validation, Concurrency Locking,
Resource Admission Gating, SSE Streaming, and Clean Upstream Cancellation.
"""
from fastapi import APIRouter, HTTPException, Request
from starlette.responses import StreamingResponse
from pydantic import BaseModel
from typing import List, Dict, Any, Optional, AsyncGenerator
from contextlib import aclosing
import json
import asyncio
from app.services.ai.base import BaseAIProvider
from app.services.ai.factory import AIProviderFactory
from app.services.ai.benchmarks import (
    TASK_DEFINITIONS,
    compute_auto_task_assignments,
    load_saved_benchmarks,
    load_task_assignments,
    run_local_model_benchmarks,
    save_task_assignments,
)
from app.services.ai.setup import (
    get_hardware_setup_status,
    pull_and_benchmark_catalog_model,
    set_setup_dismissed,
)
from app.services.ai.registry import (
    ConfirmationRequiredError,
    MODEL_REGISTRY,
    ModelSpec,
    build_custom_model_spec,
    validate_chat_model,
)
from app.services.ai.task_router import recommend_model_route
from app.services.timeline import record_timeline_event

async def _validate_request_model(model_name: Optional[str], is_explicit_confirmation: bool = False) -> ModelSpec:
    target = (model_name or "").strip()
    if not target or target in MODEL_REGISTRY:
        return validate_chat_model(model_name, is_explicit_confirmation=is_explicit_confirmation)

    # Check active provider's locally discovered custom models (.gguf or installed Ollama tags)
    try:
        cat = await provider.get_catalog_status()
        discovered = {
            m["name"]: build_custom_model_spec(m["name"], size_gb=m.get("size_gb"))
            for m in cat.get("models", [])
            if isinstance(m, dict) and m.get("name") and m.get("is_installed")
        }
    except Exception:
        discovered = {}

    return validate_chat_model(
        model_name,
        is_explicit_confirmation=is_explicit_confirmation,
        discovered_specs=discovered,
    )
from app.services.resource_mgr import ResourceManager

router = APIRouter(prefix="/api/ai", tags=["AI Provider"])
factory = AIProviderFactory.get_instance()
resource_mgr = ResourceManager.get_instance()


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    model_name: Optional[str] = "gemma3:1b"
    temperature: Optional[float] = 0.7
    max_tokens: Optional[int] = 256
    is_explicit_confirmation: Optional[bool] = False


class LoadModelRequest(BaseModel):
    model_name: str
    is_explicit_confirmation: Optional[bool] = False


class SwitchModelRequest(BaseModel):
    model_name: str
    is_explicit_confirmation: Optional[bool] = False


class ProviderModeRequest(BaseModel):
    mode: str  # "auto", "embedded", "ollama", "mock"


class RouteDecisionRequest(BaseModel):
    prompt: str = ""
    current_model: str = "gemma3:1b"
    auto_routing: bool = True
    active_tab: str = "chat"
    has_code_context: bool = False


class BenchmarkRunRequest(BaseModel):
    model_names: Optional[List[str]] = None


class TaskAssignmentsRequest(BaseModel):
    mode: str = "auto"  # "auto" | "manual"
    assignments: Optional[Dict[str, str]] = None


class SetupDismissRequest(BaseModel):
    dismissed: bool = True


class SetupPullRequest(BaseModel):
    model_tag: str
    confirm_license: bool = False
    run_benchmark: bool = True
    input_source: str = "unknown"


class IdleUnloadRequest(BaseModel):
    idle_seconds: int = 300
    reason: str = "mini_mode_idle"


class DynamicAIProviderProxy(BaseAIProvider):
    """
    Transparent proxy exposing the active AI provider (Ollama, Embedded GGUF, or Mock).
    Delegates ownership state directly to the authoritative underlying provider
    without maintaining stale shadow copies.
    """
    def __init__(self, provider_factory: AIProviderFactory):
        self._factory = provider_factory
        self._preferred_selected_model: Optional[str] = None

    async def _resolve_provider_for_model(self, model_name: Optional[str]) -> BaseAIProvider:
        if self._factory.mode in ("mock", "ollama", "embedded"):
            return await self._factory.get_active_provider()

        target = (model_name or "").strip() or "gemma3:1b"
        ollama = self._factory.ollama_provider
        embedded = self._factory.embedded_provider

        ollama_avail = await ollama.is_available()
        embedded_avail = await embedded.is_available()

        if target.startswith("gguf:") and embedded_avail:
            return embedded

        if ollama_avail:
            try:
                ollama_models = await ollama.list_models()
                ollama_names = {m.get("name") for m in ollama_models if isinstance(m, dict)}
                if not ollama_names or target in ollama_names:
                    return ollama
            except Exception:
                return ollama

        if embedded_avail and embedded._resolve_model(target) is not None:
            return embedded

        return await self._factory.get_active_provider()

    async def _enforce_single_residence_before(self, target_prov: BaseAIProvider) -> None:
        if self._factory.mode != "auto":
            return
        ollama = self._factory.ollama_provider
        embedded = self._factory.embedded_provider
        if target_prov is ollama and embedded.loaded_model is not None:
            await embedded.shutdown()
        elif target_prov is embedded and getattr(ollama, "_nexus_managed_model", None):
            try:
                await ollama.unload_model(ollama._nexus_managed_model)
            except Exception:
                pass

    def _sync_owner(self) -> BaseAIProvider:
        if self._factory.mode == "mock":
            return self._factory.mock_provider
        if self._factory.mode == "embedded":
            return self._factory.embedded_provider
        if self._factory.mode == "ollama":
            return self._factory.ollama_provider
        active_id = self._factory.coordinator.active_provider_id
        if active_id == "embedded":
            return self._factory.embedded_provider
        if active_id == "mock":
            return self._factory.mock_provider
        if active_id == "ollama":
            return self._factory.ollama_provider
        if self._factory.embedded_provider.loaded_model is not None:
            return self._factory.embedded_provider
        return self._factory.ollama_provider

    @property
    def provider_id(self) -> str:
        return self._sync_owner().provider_id

    @property
    def display_name(self) -> str:
        return self._sync_owner().display_name

    @property
    def loaded_model(self) -> Optional[str]:
        if self._factory.mode == "mock":
            return self._factory.mock_provider.loaded_model
        if self._factory.mode == "embedded":
            return self._factory.embedded_provider.loaded_model
        if self._factory.mode == "ollama":
            return self._factory.ollama_provider.loaded_model
        if self._factory.ollama_provider.loaded_model is not None:
            return self._factory.ollama_provider.loaded_model
        if self._factory.embedded_provider.loaded_model is not None:
            return self._factory.embedded_provider.loaded_model
        return self._factory.mock_provider.loaded_model

    async def is_available(self) -> bool:
        active = await self._factory.get_active_provider()
        return await active.is_available()

    async def detect_hardware(self) -> Dict[str, Any]:
        active = await self._factory.get_active_provider()
        return await active.detect_hardware()

    async def list_models(self) -> List[Dict[str, Any]]:
        if self._factory.mode in ("mock", "ollama", "embedded"):
            active = await self._factory.get_active_provider()
            return await active.list_models()
        cat = await self.get_catalog_status()
        return [m for m in cat.get("models", []) if m.get("is_installed")]

    async def get_catalog_status(self) -> Dict[str, Any]:
        if self._factory.mode in ("mock", "ollama", "embedded"):
            active = await self._factory.get_active_provider()
            return await active.get_catalog_status()

        ollama = self._factory.ollama_provider
        embedded = self._factory.embedded_provider
        ollama_avail = await ollama.is_available()
        embedded_avail = await embedded.is_available()

        if not ollama_avail and not embedded_avail:
            return await self._factory.mock_provider.get_catalog_status()

        if ollama_avail and not embedded_avail:
            return await ollama.get_catalog_status()

        if embedded_avail and not ollama_avail:
            return await embedded.get_catalog_status()

        # Merge Ollama models + local backend/models/*.gguf models cleanly
        ollama_cat = await ollama.get_catalog_status()
        embed_cat = await embedded.get_catalog_status()

        embed_by_name = {
            m["name"]: m
            for m in embed_cat.get("models", [])
            if isinstance(m, dict) and m.get("name")
        }
        merged_models: List[Dict[str, Any]] = []
        seen: set[str] = set()

        for m in ollama_cat.get("models", []):
            name = m.get("name")
            if not name:
                continue
            seen.add(name)
            em = embed_by_name.get(name)
            if not m.get("is_installed") and em and em.get("is_installed"):
                m = {
                    **m,
                    "is_installed": True,
                    "size_gb": em.get("size_gb"),
                    "is_resident": bool(em.get("is_resident")),
                    "is_loaded": bool(em.get("is_loaded")),
                    "ownership": em.get("ownership"),
                    "provider": "embedded",
                }
            elif em and em.get("is_resident"):
                m = {
                    **m,
                    "is_resident": True,
                    "is_loaded": True,
                    "ownership": em.get("ownership"),
                    "provider": "embedded",
                }
            merged_models.append(m)

        for name, em in embed_by_name.items():
            if name not in seen and em.get("is_installed"):
                seen.add(name)
                merged_models.append(em)

        selected = self._preferred_selected_model or ollama_cat.get("selected_model") or embed_cat.get("selected_model")
        for m in merged_models:
            m["is_selected"] = (m.get("name") == selected)

        return {
            **ollama_cat,
            "embedded_available": True,
            "selected_model": selected,
            "nexus_managed_model": embed_cat.get("nexus_managed_model") or ollama_cat.get("nexus_managed_model"),
            "models": merged_models,
        }

    async def load_model(self, model_name: str, is_explicit_confirmation: bool = False) -> Dict[str, Any]:
        target_prov = await self._resolve_provider_for_model(model_name)
        await self._enforce_single_residence_before(target_prov)
        res = await target_prov.load_model(model_name, is_explicit_confirmation)
        if res.get("success"):
            self._preferred_selected_model = res.get("loaded_model") or model_name
        return res

    async def unload_model(self, model_name: str) -> bool:
        active = await self._factory.get_active_provider()
        if active.provider_id == "mock":
            return await self._factory.mock_provider.unload_model(model_name)
        if active.provider_id == "embedded":
            unloaded = await self._factory.embedded_provider.unload_model(model_name)
            if not unloaded and self._factory.mock_provider.loaded_model == model_name:
                return await self._factory.mock_provider.unload_model(model_name)
            return unloaded
        unloaded = await self._factory.ollama_provider.unload_model(model_name)
        if not unloaded and self._factory.embedded_provider.loaded_model == model_name:
            return await self._factory.embedded_provider.unload_model(model_name)
        if not unloaded and self._factory.mock_provider.loaded_model == model_name:
            return await self._factory.mock_provider.unload_model(model_name)
        return unloaded

    async def switch_model(self, model_name: str, is_explicit_confirmation: bool = False) -> Dict[str, Any]:
        target_prov = await self._resolve_provider_for_model(model_name)
        await self._enforce_single_residence_before(target_prov)
        res = await target_prov.switch_model(model_name, is_explicit_confirmation)
        if res.get("success"):
            self._preferred_selected_model = res.get("selected_model") or model_name
        return res

    async def generate_response(
        self,
        messages: List[Dict[str, str]],
        model_name: Optional[str] = None,
        temperature: float = 0.7,
        max_tokens: int = 256,
        is_explicit_confirmation: bool = False
    ) -> Dict[str, Any]:
        target_prov = await self._resolve_provider_for_model(model_name)
        await self._enforce_single_residence_before(target_prov)
        return await target_prov.generate_response(
            messages,
            model_name,
            temperature,
            max_tokens,
            is_explicit_confirmation=is_explicit_confirmation,
        )

    async def stream_response(
        self,
        messages: List[Dict[str, str]],
        model_name: Optional[str] = None,
        is_explicit_confirmation: bool = False
    ) -> AsyncGenerator[Dict[str, Any], None]:
        target_prov = await self._resolve_provider_for_model(model_name)
        await self._enforce_single_residence_before(target_prov)
        async with aclosing(
            target_prov.stream_response(
                messages,
                model_name,
                is_explicit_confirmation=is_explicit_confirmation,
            )
        ) as stream:
            async for chunk in stream:
                yield chunk


provider = DynamicAIProviderProxy(factory)


@router.get("/status")
async def get_provider_status():
    """Returns current active provider, live Ollama availability, and fallback transparency."""
    return await factory.get_status()


@router.get("/hardware")
async def get_hardware_info():
    """Returns detected hardware profile."""
    return await provider.detect_hardware()


@router.get("/models")
async def list_models():
    """Returns discovered installed models from live Ollama or visible mock fallback."""
    return await provider.list_models()


@router.get("/catalog")
async def get_model_catalog():
    """
    Returns full model role catalog distinguishing installed models,
    currently resident models, ownership, confirmation gates, and active generation lock.
    """
    return await provider.get_catalog_status()


@router.post("/route-decision")
async def get_route_decision(req: RouteDecisionRequest):
    """Deterministically select and explain which local model fits the current prompt."""
    catalog = await provider.get_catalog_status()
    return recommend_model_route(
        prompt=req.prompt,
        catalog_models=catalog.get("models", []),
        current_model=req.current_model,
        auto_routing=req.auto_routing,
        active_tab=req.active_tab,
        has_code_context=req.has_code_context,
        resource_mgr=resource_mgr,
    )


@router.get("/benchmarks")
async def get_benchmarks():
    """Return saved per-PC model benchmark results alongside installed catalog models."""
    catalog = await provider.get_catalog_status()
    return {
        "benchmarks": load_saved_benchmarks(),
        "models": catalog.get("models", []),
        "task_definitions": TASK_DEFINITIONS,
    }


@router.post("/benchmarks/run")
async def trigger_benchmarks(req: BenchmarkRunRequest):
    """Run timed on-demand local benchmarks ONLY when explicitly triggered from Settings."""
    if factory.coordinator.is_locked:
        raise HTTPException(
            status_code=409,
            detail="Cannot run benchmarks while AI generation or model switching is active.",
        )
    try:
        return await run_local_model_benchmarks(provider, resource_mgr, model_names=req.model_names)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/task-assignments")
async def get_task_assignments():
    """Return saved manual/auto task-to-model assignments and deterministic criteria recommendations."""
    catalog = await provider.get_catalog_status()
    saved = load_task_assignments()
    recommended_auto = compute_auto_task_assignments(
        catalog.get("models", []),
        benchmarks_map=load_saved_benchmarks(),
        resource_mgr=resource_mgr,
    )
    return {
        "saved": saved,
        "recommended_auto": recommended_auto,
        "task_definitions": TASK_DEFINITIONS,
        "models": catalog.get("models", []),
    }


@router.post("/task-assignments")
async def update_task_assignments(req: TaskAssignmentsRequest):
    """Save manual task-to-model rules or compute & persist Auto criteria+benchmark ranking."""
    catalog = await provider.get_catalog_status()
    if req.mode == "auto":
        auto_plan = compute_auto_task_assignments(
            catalog.get("models", []),
            benchmarks_map=load_saved_benchmarks(),
            resource_mgr=resource_mgr,
        )
        saved = save_task_assignments({
            "mode": "auto",
            "assignments": auto_plan["assignments"],
            "reasons": auto_plan["reasons"],
        })
        return {"saved": saved, "recommended_auto": auto_plan, "task_definitions": TASK_DEFINITIONS}

    if req.mode != "manual":
        raise HTTPException(status_code=400, detail="Mode must be 'auto' or 'manual'.")

    clean_map: Dict[str, str] = {}
    reasons: Dict[str, str] = {}
    for task_key, model_tag in (req.assignments or {}).items():
        try:
            spec = await _validate_request_model(model_tag, is_explicit_confirmation=True)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        clean_map[task_key] = spec.tag
        reasons[task_key] = f"User assigned {spec.display_name} manually."

    saved = save_task_assignments({"mode": "manual", "assignments": clean_map, "reasons": reasons})
    auto_plan = compute_auto_task_assignments(
        catalog.get("models", []),
        benchmarks_map=load_saved_benchmarks(),
        resource_mgr=resource_mgr,
    )
    return {"saved": saved, "recommended_auto": auto_plan, "task_definitions": TASK_DEFINITIONS}


@router.get("/setup/status")
async def get_setup_status():
    """Return live host hardware profile, shipped model catalog with licenses, and fit recommendations."""
    return await get_hardware_setup_status(provider, resource_mgr=resource_mgr)


@router.post("/setup/dismiss")
def dismiss_setup(req: SetupDismissRequest):
    """Persist whether the first-run hardware setup banner has been dismissed."""
    return {"setup_dismissed": set_setup_dismissed(bool(req.dismissed))}


@router.post("/setup/pull")
async def setup_pull_model(req: SetupPullRequest):
    """
    Pull a model from the shipped catalog via local Ollama ONLY after license confirmation
    and explicit UI user action, then run an on-demand local benchmark if requested.
    """
    try:
        return await pull_and_benchmark_catalog_model(
            model_tag=req.model_tag,
            confirm_license=req.confirm_license,
            input_source=req.input_source,
            run_benchmark=req.run_benchmark,
            provider=provider,
            factory=factory,
            resource_mgr=resource_mgr,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ConnectionError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail=str(exc))


@router.get("/running-unowned")
async def list_running_unowned():
    """Inspects running models in Ollama /api/ps without claiming ownership or unloading."""
    try:
        return await factory.ollama_provider.inspect_running_models()
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/mode")
def set_provider_mode(req: ProviderModeRequest):
    """Switch active provider mode between 'auto', 'embedded', 'ollama', and 'mock'."""
    try:
        factory.set_mode(req.mode)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return {"status": "updated", "mode": factory.mode}


@router.post("/switch")
async def switch_model(req: SwitchModelRequest):
    """
    Validate and safely switch the selected active chat model.
    Enforces allowlist, explicit confirmation for Phi-4, resource admission,
    and active generation lock.
    """
    try:
        spec = await _validate_request_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except ConfirmationRequiredError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    admitted, reason = resource_mgr.check_inference_admission(min_ram_override_gb=spec.min_ram_gb)
    if not admitted:
        raise HTTPException(status_code=429, detail=reason)

    try:
        return await provider.switch_model(spec.tag, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ConnectionError as e:
        raise HTTPException(status_code=503, detail=str(e))


def _sanitize_chat_history_for_llm(messages: List[Dict[str, str]]) -> List[Dict[str, str]]:
    """
    Exclude synthetic NEXUS notice/error turns from prior assistant context so small local
    models never parrot old '[Notice: ...]' or '[Inference error: ...]' messages on new turns.
    """
    filtered: List[Dict[str, str]] = []
    for m in messages:
        role = (m.get("role") or "").strip().lower()
        content = (m.get("content") or "").strip()
        if role == "assistant" and (
            content.startswith("[Notice:")
            or content.startswith("[Inference error:")
            or content == "[Stopped]"
        ):
            continue
        filtered.append(m)
    return filtered or messages[-1:]


@router.post("/chat")
async def chat_inference(req: ChatRequest):
    """
    Synchronous non-streaming inference.
    Enforces backend model validation, Phi-4 confirmation, resource admission, and concurrency lock.
    """
    try:
        spec = await _validate_request_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except ConfirmationRequiredError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Resource Admission Gate (uses 4.0 GB floor for Phi-4, >= 2.0 GB otherwise)
    admitted, reason = resource_mgr.check_inference_admission(min_ram_override_gb=spec.min_ram_gb)
    if not admitted:
        raise HTTPException(status_code=429, detail=reason)

    msgs = _sanitize_chat_history_for_llm([{"role": m.role, "content": m.content} for m in req.messages])
    try:
        return await provider.generate_response(
            msgs,
            spec.tag,
            req.temperature,
            req.max_tokens or 256,
            is_explicit_confirmation=bool(req.is_explicit_confirmation),
        )
    except ConfirmationRequiredError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except RuntimeError as e:
        # Active generation conflict or ownership conflict
        raise HTTPException(status_code=409, detail=str(e))
    except (ConnectionError, TimeoutError) as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/stream")
async def stream_chat(req: ChatRequest, request: Request):
    """
    Progressive Server-Sent Events (SSE) streaming endpoint.
    Enforces backend model validation, Phi-4 confirmation, resource admission,
    concurrency locking, and guaranteed upstream socket cleanup on disconnect.
    """
    # 1. Backend Model Validation (never trusts frontend alone)
    try:
        spec = await _validate_request_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except ConfirmationRequiredError as e:
        err_msg = str(e)
        async def _confirm_err():
            yield f"data: {json.dumps({'error': err_msg, 'done': True, 'confirmation_required': True})}\n\n"
        return StreamingResponse(_confirm_err(), media_type="text/event-stream")
    except ValueError as e:
        err_msg = str(e)
        async def _val_err():
            yield f"data: {json.dumps({'error': err_msg, 'done': True, 'validation_error': True})}\n\n"
        return StreamingResponse(_val_err(), media_type="text/event-stream")

    # 2. Resource Admission Gate (4.0 GB minimum for Phi-4, >= 2.0 GB otherwise)
    admitted, reason = resource_mgr.check_inference_admission(min_ram_override_gb=spec.min_ram_gb)
    if not admitted:
        async def _error_stream():
            yield f"data: {json.dumps({'error': reason, 'done': True, 'admission_rejected': True})}\n\n"
        return StreamingResponse(_error_stream(), media_type="text/event-stream")

    msgs = _sanitize_chat_history_for_llm([{"role": m.role, "content": m.content} for m in req.messages])

    async def event_generator():
        try:
            async with aclosing(
                provider.stream_response(
                    msgs,
                    spec.tag,
                    is_explicit_confirmation=bool(req.is_explicit_confirmation),
                )
            ) as stream:
                async for chunk in stream:
                    if await request.is_disconnected():
                        break
                    yield f"data: {json.dumps(chunk)}\n\n"
        except asyncio.CancelledError:
            # Clean task cancellation triggered by client abort; aclosing closes stream
            pass
        except ConfirmationRequiredError as e:
            yield f"data: {json.dumps({'error': str(e), 'done': True, 'confirmation_required': True})}\n\n"
        except ValueError as e:
            yield f"data: {json.dumps({'error': str(e), 'done': True, 'validation_error': True})}\n\n"
        except FileNotFoundError as e:
            yield f"data: {json.dumps({'error': str(e), 'done': True, 'model_missing': True})}\n\n"
        except RuntimeError as e:
            yield f"data: {json.dumps({'error': str(e), 'done': True, 'concurrency_or_ownership_error': True})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': f'Inference error: {str(e)}', 'done': True})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )


@router.post("/load")
async def load_model(req: LoadModelRequest):
    """
    Legacy model load route guarded by Phase 2.4 allowlist, Phi-4 confirmation,
    resource admission, and active generation lock. Never reports success unless loaded.
    """
    try:
        spec = await _validate_request_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except ConfirmationRequiredError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    admitted, reason = resource_mgr.check_inference_admission(min_ram_override_gb=spec.min_ram_gb)
    if not admitted:
        raise HTTPException(status_code=429, detail=reason)

    try:
        res = await provider.load_model(spec.tag, bool(req.is_explicit_confirmation))
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e))

    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error", "Model load failed."))
    return res


@router.post("/unload")
async def unload_model(req: LoadModelRequest):
    """
    Safely unload a NEXUS-managed model when no generation is active.
    Rejects with HTTP 409 Conflict if SharedGenerationCoordinator reports an active operation.
    External models are never unloaded.
    """
    active = await factory.get_active_provider()
    try:
        await factory.coordinator.acquire(active.provider_id, req.model_name, operation="unload")
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e))

    try:
        success = await provider.unload_model(req.model_name)
        return {"status": "unloaded" if success else "failed", "model": req.model_name}
    finally:
        factory.coordinator.release()


@router.post("/unload-idle")
async def unload_idle_models(req: IdleUnloadRequest):
    """
    Safely unload any NEXUS-managed resident model after idle timeout (e.g. in Mini Mode).
    Never interrupts active generation and never touches external unowned models.
    """
    if factory.coordinator.is_locked:
        return {"unloaded": False, "skipped_reason": "generation_active"}

    unloaded_model: Optional[str] = None
    ollama = factory.ollama_provider
    embedded = factory.embedded_provider

    if getattr(ollama, "_nexus_managed_model", None):
        target = str(ollama._nexus_managed_model)
        if await ollama.unload_model(target):
            unloaded_model = target
    elif embedded.loaded_model is not None:
        target = str(embedded.loaded_model)
        await embedded.shutdown()
        unloaded_model = target

    if not unloaded_model:
        return {"unloaded": False, "skipped_reason": "no_nexus_managed_model"}

    record_timeline_event(
        event_type="model_lifecycle",
        action="idle_unload",
        target=unloaded_model,
        result=f"Unloaded after {max(0, int(req.idle_seconds))}s idle ({req.reason[:40]})",
        undoable=False,
    )
    return {
        "unloaded": True,
        "model": unloaded_model,
        "reason": req.reason,
        "idle_seconds": max(0, int(req.idle_seconds)),
    }
