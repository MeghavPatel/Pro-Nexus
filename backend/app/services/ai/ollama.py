"""
Ollama AI Provider for NEXUS.
Phase 2.4: Safe Multi-Model Integration, Concurrency Lock, Ownership Isolation & Streaming.

Strict constraints:
- Localhost only (http://127.0.0.1:11434).
- Chat allowlist enforced on backend via MODEL_REGISTRY (never trusts frontend alone).
- Phi-4-mini restricted: requires explicit confirmation and >= 4.0 GB available RAM.
- Nomic embeddings blocked from chat inference.
- Single active NEXUS-managed chat model at a time; model switching blocked during active generation.
- Model ownership: track pre-existing models in /api/ps before inference; never unload externally owned models.
- Never launch, stop, restart, or terminate Ollama or its child processes.
- Never log prompt or response contents to console, telemetry, or disk.
- Clean upstream cancellation via socket closure on client disconnect.
"""
import json
import asyncio
import time
from typing import Dict, List, Any, Optional, AsyncGenerator, Set
import httpx
from app.services.ai.base import BaseAIProvider
from app.services.ai.coordinator import SharedGenerationCoordinator
from app.services.ai.registry import (
    DEFAULT_CHAT_MODEL,
    MODEL_REGISTRY,
    ConfirmationRequiredError,
    ModelSpec,
    build_custom_model_spec,
    validate_chat_model,
    inject_system_prompt,
)

OLLAMA_HOST = "127.0.0.1"
OLLAMA_PORT = 11434
OLLAMA_BASE_URL = f"http://{OLLAMA_HOST}:{OLLAMA_PORT}"

# Preserved Phase 2.3 constant for backward compatibility
PHASE_2_3_ALLOWED_MODEL = DEFAULT_CHAT_MODEL

# Synchronized architecture role map
TAG_TO_ROLE_MAP = {tag: spec.role for tag, spec in MODEL_REGISTRY.items()}


class OwnershipInspectionError(RuntimeError):
    """Raised when Ollama /api/ps residency inspection fails and model ownership cannot be verified."""
    pass


class OllamaAIProvider(BaseAIProvider):
    def __init__(
        self,
        base_url: str = OLLAMA_BASE_URL,
        timeout_sec: float = 2.0,
        coordinator: Optional[SharedGenerationCoordinator] = None,
    ):
        # Strict security constraint: must always be localhost
        if "127.0.0.1" not in base_url and "localhost" not in base_url:
            raise ValueError(f"Security violation: Ollama endpoint must be localhost (127.0.0.1), got {base_url}")
        self.base_url = base_url
        self.timeout_sec = timeout_sec
        self._cached_version: Optional[str] = None
        self._last_available: Optional[bool] = None

        # Ownership & selection tracking
        self._ownership_initialized: bool = False
        self._pre_existing_models: Set[str] = set()
        self._nexus_managed_model: Optional[str] = None
        self._selected_model: str = DEFAULT_CHAT_MODEL

        # Shared cross-provider generation/model-management coordinator
        self._coordinator = coordinator or SharedGenerationCoordinator()
        self._generation_lock = self._coordinator.lock

    @property
    def provider_id(self) -> str:
        return "ollama"

    @property
    def display_name(self) -> str:
        ver = self._cached_version or "local"
        return f"Ollama Local Engine (v{ver})"

    @property
    def loaded_model(self) -> Optional[str]:
        return self._nexus_managed_model

    @property
    def selected_model(self) -> str:
        return self._selected_model

    @property
    def is_nexus_managed(self) -> bool:
        return self._nexus_managed_model is not None

    @property
    def _is_generating(self) -> bool:
        return self._coordinator.is_locked

    @_is_generating.setter
    def _is_generating(self, value: bool) -> None:
        self._coordinator._is_active = bool(value)
        if value and not self._coordinator._active_provider_id:
            self._coordinator._active_provider_id = self.provider_id

    @property
    def _active_generation_model(self) -> Optional[str]:
        return self._coordinator.active_model

    @_active_generation_model.setter
    def _active_generation_model(self, value: Optional[str]) -> None:
        self._coordinator._active_model = value

    @property
    def is_generating(self) -> bool:
        return self._coordinator.is_locked

    @property
    def active_generation_model(self) -> Optional[str]:
        return self._coordinator.active_model

    async def _acquire_generation_lock(self, target_model: str) -> None:
        """Acquire the shared cross-provider generation lock."""
        await self._coordinator.acquire(self.provider_id, target_model)

    def _release_generation_lock(self) -> None:
        """Safely release the shared cross-provider generation lock."""
        self._coordinator.release()

    async def _get_local_response(self, path: str) -> httpx.Response:
        """Issue an async non-proxied GET request against local Ollama loopback."""
        async with httpx.AsyncClient(
            timeout=self.timeout_sec,
            trust_env=False,
            headers={"User-Agent": "NEXUS-Core/1.0"},
        ) as client:
            return await client.get(f"{self.base_url}{path}")

    async def is_available(self) -> bool:
        """
        Safely inspects if the local Ollama daemon is reachable on 127.0.0.1:11434.
        Never starts, restarts, or terminates Ollama.
        """
        try:
            response = await self._get_local_response("/api/version")
            if response.status_code == 200:
                data = response.json()
                self._cached_version = data.get("version", "unknown")
                self._last_available = True
                return True
            self._last_available = False
            self._cached_version = None
        except (httpx.HTTPError, json.JSONDecodeError, ValueError, OSError):
            self._last_available = False
            self._cached_version = None
        except Exception:
            self._last_available = False
            self._cached_version = None
        return False

    async def get_version(self) -> Optional[str]:
        if not self._cached_version:
            await self.is_available()
        return self._cached_version

    async def detect_hardware(self) -> Dict[str, Any]:
        """Detect live local hardware profile and Ollama integration status."""
        from app.services.ai.setup import build_provider_hardware_payload

        avail = await self.is_available()
        return build_provider_hardware_payload(
            ollama_available=avail,
            ollama_version=self._cached_version,
            ollama_endpoint=self.base_url,
            provider_type="ollama",
            phase="2.4-multimodel",
        )

    async def list_models(self) -> List[Dict[str, Any]]:
        """
        Discovers installed models from Ollama /api/tags and maps them to NEXUS roles.
        Uses exact discovered tags. Does not assume a model exists if absent from /api/tags.
        """
        if not await self.is_available():
            return []

        try:
            response = await self._get_local_response("/api/tags")
            if response.status_code != 200:
                return []
            payload = response.json()
        except Exception:
            return []

        raw_models = payload.get("models", [])
        discovered: List[Dict[str, Any]] = []

        for m in raw_models:
            tag = m.get("name", "")
            size_bytes = m.get("size", 0)
            size_gb = round(size_bytes / (1024 ** 3), 2)
            modified_at = m.get("modified_at", "")
            digest = m.get("digest", "")
            details = m.get("details", {})

            spec = MODEL_REGISTRY.get(tag)
            custom_spec = build_custom_model_spec(tag, size_gb=size_gb) if spec is None else None
            eff_spec = spec or custom_spec
            role = spec.role if spec else TAG_TO_ROLE_MAP.get(tag, "unassigned")

            family = details.get("family", "")
            if not family:
                if "gemma" in tag:
                    family = "gemma"
                elif "qwen" in tag:
                    family = "qwen"
                elif "phi" in tag:
                    family = "phi"
                elif "nomic" in tag:
                    family = "nomic"
                else:
                    family = "unknown"

            discovered.append({
                "name": tag,
                "display_name": eff_spec.display_name,
                "role": role,
                "role_label": eff_spec.role_label,
                "size_gb": size_gb,
                "size_bytes": size_bytes,
                "family": family,
                "parameter_size": details.get("parameter_size", ""),
                "quantization_level": details.get("quantization_level", ""),
                "modified_at": modified_at,
                "digest": digest,
                "is_installed": True,
                "is_loaded": (tag == self._nexus_managed_model),
                "is_chat_allowed": eff_spec.is_chat_allowed,
                "requires_confirmation": eff_spec.requires_confirmation,
                "min_ram_gb": eff_spec.min_ram_gb,
                "is_experimental": eff_spec.is_experimental,
                "warning_message": eff_spec.warning_message,
                "is_mock": False,
                "provider": "ollama",
                "status": "ready_local"
            })

        return discovered

    async def inspect_running_models(self) -> List[Dict[str, Any]]:
        """
        Inspects running models in /api/ps.
        Reports ownership safely: 'nexus_managed' vs 'external_unowned'.
        Fails closed by raising OwnershipInspectionError on reachability, HTTP, timeout,
        or JSON payload errors so failures are never mistaken for empty residency.
        """
        if not await self.is_available():
            raise OwnershipInspectionError(
                f"Cannot verify Ollama model residency: daemon unreachable at {self.base_url}."
            )
        try:
            response = await self._get_local_response("/api/ps")
            if response.status_code != 200:
                raise OwnershipInspectionError(
                    f"Ollama /api/ps returned HTTP {response.status_code}; model ownership cannot be established."
                )
            payload = response.json()
        except OwnershipInspectionError:
            raise
        except (httpx.TimeoutException, httpx.HTTPError, OSError) as exc:
            raise OwnershipInspectionError(
                f"Failed to query Ollama /api/ps ({exc}); model ownership cannot be established."
            ) from exc
        except (json.JSONDecodeError, ValueError) as exc:
            raise OwnershipInspectionError(
                f"Malformed JSON from Ollama /api/ps ({exc}); model ownership cannot be established."
            ) from exc
        except Exception as exc:
            raise OwnershipInspectionError(
                f"Unexpected error inspecting Ollama /api/ps ({exc}); model ownership cannot be established."
            ) from exc

        if not isinstance(payload, dict) or not isinstance(payload.get("models"), list):
            raise OwnershipInspectionError(
                "Malformed /api/ps payload structure from Ollama; expected JSON object with 'models' list."
            )

        models = payload["models"]
        return [
            {
                "name": m.get("name", ""),
                "size_vram_gb": round(m.get("size_vram", 0) / (1024 ** 3), 2),
                "expires_at": m.get("expires_at", ""),
                "ownership": (
                    "nexus_managed"
                    if m.get("name") == self._nexus_managed_model
                    else "external_unowned"
                )
            }
            for m in models
            if isinstance(m, dict)
        ]

    async def get_catalog_status(self) -> Dict[str, Any]:
        """
        Build a complete, accurate model catalog distinguishing installed models,
        currently resident models, ownership, and chat eligibility.
        """
        ollama_avail = await self.is_available()
        installed_models = await self.list_models() if ollama_avail else []
        residency_verified = False
        residency_error: Optional[str] = None
        running_models: List[Dict[str, Any]] = []

        if ollama_avail:
            try:
                running_models = await self.inspect_running_models()
                residency_verified = True
            except OwnershipInspectionError as exc:
                residency_error = str(exc)

        installed_map = {m["name"]: m for m in installed_models}
        running_map = {m["name"]: m for m in running_models}

        catalog: List[Dict[str, Any]] = []
        seen: set[str] = set()
        for tag, spec in MODEL_REGISTRY.items():
            seen.add(tag)
            inst = installed_map.get(tag)
            run = running_map.get(tag)
            is_resident = run is not None
            ownership = run.get("ownership") if run else (
                "nexus_managed" if tag == self._nexus_managed_model else None
            )

            catalog.append({
                "name": spec.tag,
                "display_name": spec.display_name,
                "role": spec.role,
                "role_label": spec.role_label,
                "is_chat_allowed": spec.is_chat_allowed,
                "requires_confirmation": spec.requires_confirmation,
                "min_ram_gb": spec.min_ram_gb,
                "is_experimental": spec.is_experimental,
                "warning_message": spec.warning_message,
                "capabilities": list(spec.capabilities),
                "is_installed": inst is not None,
                "size_gb": inst["size_gb"] if inst else None,
                "parameter_size": inst.get("parameter_size", "") if inst else "",
                "is_resident": is_resident,
                "is_loaded": (tag == self._nexus_managed_model),
                "ownership": ownership,
                "is_selected": (tag == self._selected_model),
                "provider": "ollama",
                "is_mock": False,
            })

        for tag, inst in installed_map.items():
            if tag in seen:
                continue
            run = running_map.get(tag)
            is_resident = run is not None
            ownership = run.get("ownership") if run else (
                "nexus_managed" if tag == self._nexus_managed_model else None
            )
            catalog.append({
                "name": tag,
                "display_name": inst["display_name"],
                "role": inst["role"],
                "role_label": inst["role_label"],
                "is_chat_allowed": inst["is_chat_allowed"],
                "requires_confirmation": inst["requires_confirmation"],
                "min_ram_gb": inst["min_ram_gb"],
                "is_experimental": inst.get("is_experimental", False),
                "warning_message": inst.get("warning_message"),
                "capabilities": list(build_custom_model_spec(tag, size_gb=inst.get("size_gb")).capabilities),
                "is_installed": True,
                "size_gb": inst.get("size_gb"),
                "parameter_size": inst.get("parameter_size", ""),
                "is_resident": is_resident,
                "is_loaded": (tag == self._nexus_managed_model),
                "ownership": ownership,
                "is_selected": (tag == self._selected_model),
                "provider": "ollama",
                "is_mock": False,
            })

        return {
            "ollama_available": ollama_avail,
            "residency_verified": residency_verified,
            "residency_error": residency_error,
            "selected_model": self._selected_model,
            "nexus_managed_model": self._nexus_managed_model,
            "is_generating": self._is_generating,
            "active_generation_model": self._active_generation_model,
            "models": catalog,
        }

    async def _ensure_ownership_checked(self, target_model: str) -> None:
        """
        Inspects /api/ps before loading/inference:
        - Determines externally owned vs NEXUS-managed resident models.
        - Never unloads externally owned models.
        - If NEXUS owns a different model, safely unloads it before switching.
        - Aborts switch if unloading fails.
        """
        running = await self.inspect_running_models()
        running_names = {m["name"] for m in running}

        if not self._ownership_initialized:
            self._pre_existing_models = running_names
            self._ownership_initialized = True

        # Any model running in Ollama that is NOT currently tracked as NEXUS-managed is external
        other_external = [
            name for name in running_names
            if name != target_model and name != self._nexus_managed_model
        ]
        if other_external:
            raise RuntimeError(
                f"External model '{other_external[0]}' is already resident in Ollama. "
                "NEXUS does not unload externally owned models to preserve user workflow. "
                f"Please unload it externally before starting '{target_model}'."
            )

        # If NEXUS manages a different model, unload it first to guarantee single-model residency
        if self._nexus_managed_model and self._nexus_managed_model != target_model:
            prev_model = self._nexus_managed_model
            unloaded = await self.unload_model(prev_model)
            if not unloaded:
                raise RuntimeError(
                    f"Failed to safely unload NEXUS-managed model '{prev_model}'. "
                    f"Aborting model switch to '{target_model}'."
                )

        if target_model in running_names and target_model != self._nexus_managed_model:
            # Target model was already resident externally; preserve external ownership
            self._nexus_managed_model = None
        else:
            # NEXUS manages this target model
            self._nexus_managed_model = target_model

    async def load_model(self, model_name: str, is_explicit_confirmation: bool = False) -> Dict[str, Any]:
        """
        Explicit model preloading is disabled in Phase 2.2 / Phase 2.3.
        Models are loaded safely on-demand via inference requests to /api/chat.
        """
        return {
            "success": False,
            "error": "Explicit model preloading is disabled in Phase 2.2 / Phase 2.3. Models are loaded on-demand via inference.",
            "loaded_model": self._nexus_managed_model
        }

    async def unload_model(self, model_name: str) -> bool:
        """
        Safely unloads model only if NEXUS explicitly manages it.
        Never unloads externally owned models. Returns False if unload fails.
        """
        if self._nexus_managed_model != model_name:
            return False

        try:
            async with httpx.AsyncClient(timeout=5.0, trust_env=False) as client:
                res = await client.post(
                    f"{self.base_url}/api/generate",
                    json={"model": model_name, "keep_alive": 0}
                )
                if res.status_code == 200:
                    self._nexus_managed_model = None
                    return True
                return False
        except Exception:
            return False

    async def pull_model(self, model_tag: str) -> Dict[str, Any]:
        """
        Explicitly pull a shipped catalog model through local Ollama (`127.0.0.1:11434/api/pull`).
        Never queries remote Ollama library APIs and rejects tags outside `model_catalog.json`.
        """
        from app.services.ai.setup import get_shipped_catalog_map

        clean_tag = (model_tag or "").strip()
        if clean_tag not in get_shipped_catalog_map():
            raise ValueError(f"Model '{clean_tag}' is not in the shipped NEXUS model catalog.")

        if not await self.is_available():
            raise ConnectionError(f"Local Ollama daemon is unreachable at {self.base_url}.")

        await self._coordinator.acquire(self.provider_id, clean_tag, operation="pull")
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=10.0, read=600.0, write=10.0, pool=10.0),
                trust_env=False,
                headers={"User-Agent": "NEXUS-Core/1.0"},
            ) as client:
                res = await client.post(
                    f"{self.base_url}/api/pull",
                    json={"model": clean_tag, "stream": False},
                )
            if res.status_code != 200:
                detail = res.text[:240] if hasattr(res, "text") else f"HTTP {res.status_code}"
                raise RuntimeError(f"Ollama pull failed ({res.status_code}): {detail}")
            payload = res.json() if res.content else {"status": "success"}
            if isinstance(payload, dict) and payload.get("error"):
                raise RuntimeError(str(payload["error"]))
            return {
                "model": clean_tag,
                "status": payload.get("status", "success") if isinstance(payload, dict) else "success",
            }
        except httpx.ConnectError as exc:
            raise ConnectionError(f"Failed to connect to local Ollama on {self.base_url}") from exc
        except httpx.TimeoutException as exc:
            raise TimeoutError("Local Ollama pull timed out.") from exc
        finally:
            self._coordinator.release()

    async def _validate_with_installed(
        self,
        model_name: Optional[str],
        is_explicit_confirmation: bool = False,
        installed_models: Optional[List[Dict[str, Any]]] = None,
    ) -> ModelSpec:
        target = (model_name or "").strip() or DEFAULT_CHAT_MODEL
        if target in MODEL_REGISTRY:
            return validate_chat_model(target, is_explicit_confirmation=is_explicit_confirmation)
        mods = installed_models if installed_models is not None else await self.list_models()
        discovered = {
            m["name"]: build_custom_model_spec(m["name"], size_gb=m.get("size_gb"))
            for m in mods
            if isinstance(m, dict) and m.get("name")
        }
        return validate_chat_model(
            target,
            is_explicit_confirmation=is_explicit_confirmation,
            discovered_specs=discovered,
        )

    async def switch_model(
        self,
        model_name: str,
        is_explicit_confirmation: bool = False
    ) -> Dict[str, Any]:
        """
        Safely switch the selected chat model:
        1. Validates model against allowlist (or verified installed Ollama models) and confirmation gate.
        2. Rejects switching if generation is currently active.
        3. Verifies model is installed locally (if Ollama is available; never auto-downloads).
        4. Unloads prior NEXUS-managed model if needed (never unloads external models).
        """
        avail = await self.is_available()
        installed = await self.list_models() if avail else []
        spec = await self._validate_with_installed(
            model_name,
            is_explicit_confirmation=is_explicit_confirmation,
            installed_models=installed,
        )
        await self._acquire_generation_lock(spec.tag)
        try:
            if not avail:
                raise ConnectionError(f"Local Ollama daemon is unreachable at {self.base_url}")

            installed_names = {m["name"] for m in installed}
            if spec.tag not in installed_names:
                raise FileNotFoundError(
                    f"Model '{spec.tag}' is not installed in local Ollama. "
                    "Automatic downloading is disabled."
                )

            # Inspect residency & safely unload prior NEXUS-managed model if switching away
            running = await self.inspect_running_models()
            running_names = {m["name"] for m in running}
            other_external = [
                name for name in running_names
                if name != spec.tag and name != self._nexus_managed_model
            ]
            if other_external:
                raise RuntimeError(
                    f"External model '{other_external[0]}' is already resident in Ollama. "
                    "NEXUS will not unload externally owned models."
                )

            if self._nexus_managed_model and self._nexus_managed_model != spec.tag:
                prev = self._nexus_managed_model
                unloaded = await self.unload_model(prev)
                if not unloaded:
                    raise RuntimeError(
                        f"Failed to safely unload NEXUS-managed model '{prev}'. Switch aborted."
                    )

            self._selected_model = spec.tag
            return {
                "success": True,
                "selected_model": spec.tag,
                "display_name": spec.display_name,
                "role": spec.role,
                "role_label": spec.role_label,
                "is_resident": spec.tag in running_names,
                "is_mock": False,
            }
        finally:
            self._release_generation_lock()

    def _validate_phase_2_3_model(self, model_name: Optional[str]) -> str:
        """Legacy Phase 2.3 validation helper preserved for backward-compatible regression tests."""
        target = model_name or PHASE_2_3_ALLOWED_MODEL
        if target != PHASE_2_3_ALLOWED_MODEL:
            raise ValueError(
                f"Phase 2.3 model restriction: Only '{PHASE_2_3_ALLOWED_MODEL}' is permitted for inference. "
                f"Received request for '{target}'."
            )
        return target

    def _validate_phase_2_4_model(
        self,
        model_name: Optional[str],
        is_explicit_confirmation: bool = False
    ):
        """Phase 2.4 allowlist validation returning the validated ModelSpec."""
        return validate_chat_model(model_name, is_explicit_confirmation=is_explicit_confirmation)

    async def generate_response(
        self,
        messages: List[Dict[str, str]],
        model_name: Optional[str] = None,
        temperature: float = 0.7,
        max_tokens: int = 256,
        is_explicit_confirmation: bool = False
    ) -> Dict[str, Any]:
        """
        Synchronous non-streaming generation via Ollama /api/chat.
        Enforces allowlist validation, concurrency lock, ownership tracking, and zero prompt logging.
        """
        spec = await self._validate_with_installed(model_name, is_explicit_confirmation=is_explicit_confirmation)
        target_model = spec.tag

        await self._acquire_generation_lock(target_model)
        was_already_managed = (self._nexus_managed_model == target_model)

        try:
            if not await self.is_available():
                return {
                    "provider": self.provider_id,
                    "model": target_model,
                    "reply": "NEXUS Phase 2.2 Local AI Discovery: Local Ollama engine is offline or unreachable.",
                    "is_mock_response": False,
                    "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
                }

            await self._ensure_ownership_checked(target_model)
            prepared_messages = inject_system_prompt(messages, spec)

            payload = {
                "model": target_model,
                "messages": prepared_messages,
                "stream": False,
                "options": {
                    "temperature": temperature,
                    "num_predict": max_tokens
                }
            }

            start_time = time.time()
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=5.0, read=60.0, write=5.0, pool=5.0),
                trust_env=False,
            ) as client:
                try:
                    response = await client.post(f"{self.base_url}/api/chat", json=payload)
                except httpx.ConnectError:
                    if not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise ConnectionError(f"Failed to connect to local Ollama on {self.base_url}")
                except httpx.TimeoutException:
                    if not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise TimeoutError("Ollama inference timed out")

                if response.status_code == 404:
                    if not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise FileNotFoundError(
                        f"Model '{target_model}' not found in Ollama. Automatic downloading is disabled."
                    )

                if response.status_code != 200:
                    if not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise RuntimeError(f"Ollama returned HTTP {response.status_code}: {response.text}")

                data = response.json()

            self._selected_model = target_model
            reply = data.get("message", {}).get("content", "")
            eval_count = data.get("eval_count", 0)
            eval_duration = data.get("eval_duration", 1)
            tokens_per_sec = round(eval_count / (eval_duration / 1e9), 1) if eval_duration > 0 else 0.0

            return {
                "provider": self.provider_id,
                "model": target_model,
                "role": spec.role,
                "reply": reply,
                "is_mock_response": False,
                "usage": {
                    "prompt_tokens": data.get("prompt_eval_count", 0),
                    "completion_tokens": eval_count,
                    "total_tokens": data.get("prompt_eval_count", 0) + eval_count,
                    "tokens_per_second": tokens_per_sec,
                    "duration_seconds": round(time.time() - start_time, 2)
                }
            }
        finally:
            self._release_generation_lock()

    async def stream_response(
        self,
        messages: List[Dict[str, str]],
        model_name: Optional[str] = None,
        is_explicit_confirmation: bool = False
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Progressive asynchronous streaming from Ollama /api/chat.
        Enforces allowlist validation, concurrency lock, ownership isolation, and clean upstream closure.
        """
        spec = await self._validate_with_installed(model_name, is_explicit_confirmation=is_explicit_confirmation)
        target_model = spec.tag

        await self._acquire_generation_lock(target_model)
        was_already_managed = (self._nexus_managed_model == target_model)

        try:
            if not await self.is_available():
                raise ConnectionError(f"Ollama stream service is not reachable on {self.base_url}")

            await self._ensure_ownership_checked(target_model)
            prepared_messages = inject_system_prompt(messages, spec)

            stream_num_predict = (
                768
                if spec.role in ("coding_assistant", "restricted_coding", "restricted_reasoning")
                else 512
            )
            payload = {
                "model": target_model,
                "messages": prepared_messages,
                "stream": True,
                "options": {
                    "temperature": 0.7,
                    "num_predict": stream_num_predict
                }
            }

            stream_started = False
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=5.0, read=60.0, write=5.0, pool=5.0),
                trust_env=False,
            ) as client:
                try:
                    async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                        if response.status_code == 404:
                            if not was_already_managed and self._nexus_managed_model == target_model:
                                self._nexus_managed_model = None
                            raise FileNotFoundError(
                                f"Model '{target_model}' not found in Ollama. Automatic downloading is disabled."
                            )
                        if response.status_code != 200:
                            if not was_already_managed and self._nexus_managed_model == target_model:
                                self._nexus_managed_model = None
                            raise RuntimeError(f"Ollama stream error HTTP {response.status_code}")

                        stream_started = True
                        self._selected_model = target_model

                        async for line in response.aiter_lines():
                            if not line or not line.strip():
                                continue

                            try:
                                chunk = json.loads(line)
                            except json.JSONDecodeError:
                                continue

                            delta = chunk.get("message", {}).get("content", "")
                            is_done = chunk.get("done", False)

                            if not is_done:
                                if delta:
                                    yield {
                                        "token": delta,
                                        "done": False,
                                        "model": target_model,
                                        "role": spec.role,
                                        "provider": self.provider_id,
                                        "is_mock": False
                                    }
                            else:
                                eval_count = chunk.get("eval_count", 0)
                                eval_duration = chunk.get("eval_duration", 1)
                                tps = round(eval_count / (eval_duration / 1e9), 1) if eval_duration > 0 else 0.0

                                yield {
                                    "token": delta,
                                    "done": True,
                                    "model": target_model,
                                    "role": spec.role,
                                    "provider": self.provider_id,
                                    "is_mock": False,
                                    "eval_count": eval_count,
                                    "eval_duration_ms": round(eval_duration / 1e6, 1),
                                    "tokens_per_second": tps,
                                    "truncated": chunk.get("done_reason") == "length"
                                }
                                break
                except httpx.ConnectError as exc:
                    if not stream_started and not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise ConnectionError(f"Failed to connect to local Ollama on {self.base_url}") from exc
                except httpx.TimeoutException as exc:
                    if not stream_started and not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise TimeoutError("Ollama stream inference timed out") from exc
                except asyncio.CancelledError:
                    if not stream_started and not was_already_managed and self._nexus_managed_model == target_model:
                        self._nexus_managed_model = None
                    raise
        finally:
            self._release_generation_lock()
