"""
AI Provider Factory for NEXUS.
Detects live local Ollama or embedded llama-server availability and falls back visibly to MockAIProvider when unavailable.
Coordinates a single process-wide generation lock across all providers.
"""
from typing import Dict, Any, Optional
from app.services.ai.base import BaseAIProvider
from app.services.ai.coordinator import SharedGenerationCoordinator
from app.services.ai.embedded import EmbeddedLlamaProvider
from app.services.ai.mock import MockAIProvider
from app.services.ai.ollama import OllamaAIProvider


class AIProviderFactory:
    _instance: Optional["AIProviderFactory"] = None

    def __init__(self, default_mode: str = "auto"):
        self._mode = default_mode  # "auto", "embedded", "ollama", "mock"
        self._coordinator = SharedGenerationCoordinator()
        self._mock_provider = MockAIProvider(coordinator=self._coordinator)
        self._ollama_provider = OllamaAIProvider(coordinator=self._coordinator)
        self._embedded_provider = EmbeddedLlamaProvider(coordinator=self._coordinator)

    @classmethod
    def get_instance(cls) -> "AIProviderFactory":
        if cls._instance is None:
            cls._instance = AIProviderFactory()
        return cls._instance

    @property
    def coordinator(self) -> SharedGenerationCoordinator:
        return self._coordinator

    def set_mode(self, mode: str) -> None:
        if mode not in ("auto", "embedded", "ollama", "mock"):
            raise ValueError(
                f"Invalid provider mode: {mode}. Must be 'auto', 'embedded', 'ollama', or 'mock'."
            )
        if mode != self._mode and self._coordinator.is_locked:
            raise RuntimeError(
                f"Cannot switch provider mode to '{mode}' while generation is active on "
                f"'{self._coordinator.active_model}' (provider '{self._coordinator.active_provider_id}')."
            )
        self._mode = mode

    @property
    def mode(self) -> str:
        return self._mode

    @property
    def mock_provider(self) -> MockAIProvider:
        return self._mock_provider

    @property
    def ollama_provider(self) -> OllamaAIProvider:
        return self._ollama_provider

    @property
    def embedded_provider(self) -> EmbeddedLlamaProvider:
        return self._embedded_provider

    async def get_active_provider(self) -> BaseAIProvider:
        """
        Resolves the appropriate active provider.
        - If mode is 'mock': returns MockAIProvider.
        - If mode is 'ollama': returns OllamaAIProvider.
        - If mode is 'embedded': returns EmbeddedLlamaProvider.
        - If mode is 'auto': if a generation lock is held, returns the active lock owner;
          otherwise probes Ollama availability, then embedded local GGUF engine,
          and falls back visibly to MockAIProvider.
        """
        if self._mode == "mock":
            return self._mock_provider

        if self._mode == "ollama":
            return self._ollama_provider

        if self._mode == "embedded":
            return self._embedded_provider

        if self._coordinator.is_locked and self._coordinator.active_provider_id:
            if self._coordinator.active_provider_id == "ollama":
                return self._ollama_provider
            if self._coordinator.active_provider_id == "embedded":
                return self._embedded_provider
            if self._coordinator.active_provider_id == "mock":
                return self._mock_provider

        # Auto mode: prefer live Ollama, then embedded GGUF runtime, else visible mock
        if await self._ollama_provider.is_available():
            return self._ollama_provider

        if await self._embedded_provider.is_available():
            return self._embedded_provider

        return self._mock_provider

    async def get_status(self) -> Dict[str, Any]:
        """Provides full transparency into active provider, fallback status, and lock state."""
        ollama_avail = await self._ollama_provider.is_available()
        embedded_avail = await self._embedded_provider.is_available()
        active = await self.get_active_provider()
        is_fallback = (active.provider_id == "mock" and self._mode != "mock")

        return {
            "active_provider_id": active.provider_id,
            "active_display_name": active.display_name,
            "mode": self._mode,
            "ollama_available": ollama_avail,
            "ollama_version": await self._ollama_provider.get_version(),
            "ollama_endpoint": "http://127.0.0.1:11434",
            "embedded_available": embedded_avail,
            "embedded_endpoint": self._embedded_provider.base_url,
            "is_mock_fallback": is_fallback,
            "is_generating": self._coordinator.is_locked,
            "active_generation_provider": self._coordinator.active_provider_id,
            "active_generation_model": self._coordinator.active_model,
            "fallback_notice": (
                "NOTICE: Local AI runtimes (Ollama and Embedded GGUF) are unavailable. Operating in visible MOCK SIMULATION mode."
                if is_fallback else None
            ),
            "phase": "2.4-multimodel"
        }
