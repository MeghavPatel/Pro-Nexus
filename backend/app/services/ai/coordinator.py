"""
Shared Generation Coordinator for NEXUS AI Providers.
Ensures only one generation, model load, or model switch runs globally across
OllamaAIProvider, MockAIProvider, and AIProviderFactory.
"""
import asyncio
from typing import Optional


class SharedGenerationCoordinator:
    """
    Process-wide single-slot lock coordinator shared across all providers managed
    by AIProviderFactory. Prevents concurrent generation, cross-provider races,
    and mid-generation model/mode switching.
    """
    def __init__(self):
        self._lock = asyncio.Lock()
        self._is_active: bool = False
        self._active_provider_id: Optional[str] = None
        self._active_model: Optional[str] = None

    @property
    def lock(self) -> asyncio.Lock:
        return self._lock

    @property
    def is_locked(self) -> bool:
        return self._lock.locked() or self._is_active

    @property
    def active_provider_id(self) -> Optional[str]:
        return self._active_provider_id

    @property
    def active_model(self) -> Optional[str]:
        return self._active_model

    async def acquire(
        self,
        provider_id: str,
        target_model: str,
        operation: str = "generation"
    ) -> None:
        """
        Atomically check global generation lock and acquire it for the given provider/model.
        No awaits occur between the locked check and asyncio.Lock.acquire().
        """
        if self._lock.locked() or self._is_active:
            active_model = self._active_model or "active"
            active_provider = self._active_provider_id or "active_provider"

            if active_provider != provider_id:
                raise RuntimeError(
                    f"Cannot start {operation} on provider '{provider_id}' while provider "
                    f"'{active_provider}' has an active operation on '{active_model}'."
                )

            if active_model != target_model:
                raise RuntimeError(
                    f"Cannot switch to '{target_model}' while generation is active on '{active_model}' "
                    f"(provider '{active_provider}'). Please stop or wait for the current generation to complete."
                )

            raise RuntimeError(
                f"Another generation request is already active on '{active_model}' "
                f"(provider '{active_provider}'). Concurrent inference is disabled to protect system stability."
            )

        await self._lock.acquire()
        self._is_active = True
        self._active_provider_id = provider_id
        self._active_model = target_model

    def release(self) -> None:
        """Safely clear active metadata and release the shared lock."""
        self._is_active = False
        self._active_provider_id = None
        self._active_model = None
        if self._lock.locked():
            self._lock.release()
