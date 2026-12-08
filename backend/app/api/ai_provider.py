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
from app.services.ai.registry import ConfirmationRequiredError, validate_chat_model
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


class DynamicAIProviderProxy(BaseAIProvider):
    """
    Transparent proxy exposing the active AI provider (Ollama, Embedded GGUF, or Mock).
    Delegates ownership state directly to the authoritative underlying provider
    without maintaining stale shadow copies.
    """
    def __init__(self, provider_factory: AIProviderFactory):
        self._factory = provider_factory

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
        active = await self._factory.get_active_provider()
        return await active.list_models()

    async def get_catalog_status(self) -> Dict[str, Any]:
        active = await self._factory.get_active_provider()
        return await active.get_catalog_status()

    async def load_model(self, model_name: str, is_explicit_confirmation: bool = False) -> Dict[str, Any]:
        spec = validate_chat_model(model_name, is_explicit_confirmation=is_explicit_confirmation)
        active = await self._factory.get_active_provider()
        return await active.load_model(spec.tag, is_explicit_confirmation)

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
        active = await self._factory.get_active_provider()
        return await active.switch_model(model_name, is_explicit_confirmation)

    async def generate_response(
        self,
        messages: List[Dict[str, str]],
        model_name: Optional[str] = None,
        temperature: float = 0.7,
        max_tokens: int = 256,
        is_explicit_confirmation: bool = False
    ) -> Dict[str, Any]:
        active = await self._factory.get_active_provider()
        return await active.generate_response(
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
        active = await self._factory.get_active_provider()
        async with aclosing(
            active.stream_response(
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
        spec = validate_chat_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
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


@router.post("/chat")
async def chat_inference(req: ChatRequest):
    """
    Synchronous non-streaming inference.
    Enforces backend model validation, Phi-4 confirmation, resource admission, and concurrency lock.
    """
    try:
        spec = validate_chat_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
    except ConfirmationRequiredError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Resource Admission Gate (uses 4.0 GB floor for Phi-4, >= 2.0 GB otherwise)
    admitted, reason = resource_mgr.check_inference_admission(min_ram_override_gb=spec.min_ram_gb)
    if not admitted:
        raise HTTPException(status_code=429, detail=reason)

    msgs = [{"role": m.role, "content": m.content} for m in req.messages]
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
        spec = validate_chat_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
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

    msgs = [{"role": m.role, "content": m.content} for m in req.messages]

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
        spec = validate_chat_model(req.model_name, is_explicit_confirmation=bool(req.is_explicit_confirmation))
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
