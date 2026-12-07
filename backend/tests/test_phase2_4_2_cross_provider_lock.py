"""
Tests for NEXUS Phase 2.4.2: Shared Cross-Provider Generation Coordination.

Verifies:
- OllamaAIProvider and MockAIProvider share a single coordinator lock in AIProviderFactory.
- Ollama generation followed sequentially by Mock request succeeds.
- Mock generation followed sequentially by Ollama request succeeds.
- Switching provider mode during active generation is rejected (RuntimeError / HTTP 409).
- Concurrent requests across different providers cannot bypass the lock.
- Cancellation and exceptions always release the shared lock cleanly.
- Subsequent requests on either provider succeed after lock release.
- Mock operations never unload or interfere with Ollama model ownership.
"""
import unittest
import sys
import os
import json
import asyncio
from contextlib import aclosing
from unittest.mock import patch, MagicMock, AsyncMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.isolation import IsolatedNexusDB
from starlette.testclient import TestClient
from app.main import app
from app.services.ai.factory import AIProviderFactory
from app.services.resource_mgr import ResourceManager


class MockStreamContext:
    def __init__(self, response):
        self.response = response
        self.closed = False

    async def __aenter__(self):
        return self.response

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        self.closed = True
        return None


class TestPhase242CrossProviderConcurrency(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def setUp(self):
        self.factory = AIProviderFactory()
        self.ollama = self.factory.ollama_provider
        self.mock = self.factory.mock_provider
        self.global_factory = AIProviderFactory.get_instance()
        self.global_factory.set_mode("auto")
        self.global_factory.coordinator.release()

    def tearDown(self):
        self.factory.coordinator.release()
        self.global_factory.coordinator.release()
        self.global_factory.set_mode("auto")

    def test_shared_coordinator_identity(self):
        """Factory, OllamaAIProvider, and MockAIProvider must share the exact same coordinator and lock."""
        self.assertIs(self.ollama._coordinator, self.mock._coordinator)
        self.assertIs(self.ollama._coordinator, self.factory.coordinator)
        self.assertIs(self.ollama._generation_lock, self.mock._generation_lock)

    def test_ollama_then_mock_sequential_and_ownership_preserved(self):
        """Ollama generation followed sequentially by Mock request succeeds and preserves Ollama ownership."""
        async def _run():
            fake_response = MagicMock()
            fake_response.status_code = 200
            fake_response.json.return_value = {
                "message": {"content": "Ollama hello"},
                "eval_count": 2,
                "eval_duration": 100000000,
                "prompt_eval_count": 3,
            }
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.post = AsyncMock(return_value=fake_response)

            with patch.object(self.ollama, "is_available", return_value=True):
                with patch.object(self.ollama, "inspect_running_models", return_value=[{"name": "gemma3:1b"}]):
                    with patch("httpx.AsyncClient", return_value=mock_client):
                        res_ollama = await self.ollama.generate_response(
                            [{"role": "user", "content": "hi"}],
                            model_name="gemma3:1b",
                        )
                        self.assertEqual(res_ollama["provider"], "ollama")
                        # gemma3:1b was pre-existing in /api/ps -> externally owned
                        self.assertIsNone(self.ollama.loaded_model)
                        self.assertFalse(self.factory.coordinator.is_locked)

            # Subsequent Mock generation succeeds and never triggers Ollama unload
            with patch.object(self.ollama, "unload_model") as mock_unload:
                res_mock = await self.mock.generate_response(
                    [{"role": "user", "content": "hi"}],
                    model_name="qwen2.5-coder:1.5b",
                )
                self.assertEqual(res_mock["provider"], "mock")
                mock_unload.assert_not_called()
                self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())

    def test_mock_then_ollama_sequential(self):
        """Mock generation followed sequentially by Ollama generation succeeds cleanly."""
        async def _run():
            res_mock = await self.mock.generate_response(
                [{"role": "user", "content": "hi"}],
                model_name="gemma3:1b",
            )
            self.assertEqual(res_mock["provider"], "mock")
            self.assertFalse(self.factory.coordinator.is_locked)

            fake_response = MagicMock()
            fake_response.status_code = 200
            fake_response.json.return_value = {
                "message": {"content": "Ollama coding reply"},
                "eval_count": 3,
                "eval_duration": 100000000,
                "prompt_eval_count": 4,
            }
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.post = AsyncMock(return_value=fake_response)

            with patch.object(self.ollama, "is_available", return_value=True):
                with patch.object(self.ollama, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient", return_value=mock_client):
                        res_ollama = await self.ollama.generate_response(
                            [{"role": "user", "content": "code"}],
                            model_name="qwen2.5-coder:1.5b",
                        )
                        self.assertEqual(res_ollama["provider"], "ollama")
                        self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())

    def test_concurrent_cross_provider_requests_blocked_and_mode_switch_rejected(self):
        """
        While Ollama stream holds shared lock:
        - Mock generation is rejected.
        - Provider mode switch is rejected (both factory.set_mode and POST /api/ai/mode).
        - Model switch is rejected.
        While Mock stream holds shared lock:
        - Ollama generation and switch are rejected.
        """
        async def _run():
            # --- Case A: Ollama active blocks Mock + mode switch ---
            started = asyncio.Event()
            release_stream = asyncio.Event()

            async def slow_lines():
                yield json.dumps({"model": "gemma3:1b", "message": {"role": "assistant", "content": "tok"}, "done": False})
                started.set()
                await release_stream.wait()
                yield json.dumps({"model": "gemma3:1b", "message": {"role": "assistant", "content": ""}, "done": True, "eval_count": 1, "eval_duration": 100000000})

            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.aiter_lines = slow_lines
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.stream = MagicMock(return_value=MockStreamContext(mock_resp))

            with patch.object(self.ollama, "is_available", return_value=True):
                with patch.object(self.ollama, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient", return_value=mock_client):
                        async def run_ollama_stream():
                            return [c async for c in self.ollama.stream_response([{"role": "user", "content": "hi"}], "gemma3:1b")]

                        task = asyncio.create_task(run_ollama_stream())
                        await started.wait()

                        self.assertTrue(self.factory.coordinator.is_locked)
                        self.assertEqual(self.factory.coordinator.active_provider_id, "ollama")

                        # Concurrent Mock generation must be rejected
                        with self.assertRaises(RuntimeError) as ctx_mock:
                            await self.mock.generate_response([{"role": "user", "content": "hi"}], "gemma3:1b")
                        self.assertIn("provider 'ollama'", str(ctx_mock.exception))

                        # Provider mode switch during active generation must be rejected
                        with self.assertRaises(RuntimeError) as ctx_mode:
                            self.factory.set_mode("mock")
                        self.assertIn("Cannot switch provider mode", str(ctx_mode.exception))

                        release_stream.set()
                        await task
                        self.assertFalse(self.factory.coordinator.is_locked)

            # --- Case B: Mock active blocks Ollama + mode switch ---
            mock_gen = self.mock.stream_response([{"role": "user", "content": "hello world"}], "gemma3:1b")
            first_chunk = await mock_gen.__anext__()
            self.assertFalse(first_chunk["done"])
            self.assertTrue(self.factory.coordinator.is_locked)
            self.assertEqual(self.factory.coordinator.active_provider_id, "mock")

            with patch.object(self.ollama, "is_available", return_value=True):
                with self.assertRaises(RuntimeError) as ctx_ol:
                    await self.ollama.generate_response([{"role": "user", "content": "hi"}], "qwen2.5-coder:1.5b")
                self.assertIn("provider 'mock'", str(ctx_ol.exception))

            with self.assertRaises(RuntimeError):
                self.factory.set_mode("ollama")

            # Drain rest of mock stream cleanly
            async with aclosing(mock_gen):
                async for _ in mock_gen:
                    pass

            self.assertFalse(self.factory.coordinator.is_locked)
            # Mode switch now succeeds
            self.factory.set_mode("mock")
            self.assertEqual(self.factory.mode, "mock")

        asyncio.run(_run())

    def test_http_mode_switch_rejected_409_during_active_generation(self):
        """POST /api/ai/mode returns 409 Conflict when global generation lock is held."""
        async def _run():
            await self.global_factory.coordinator.acquire("ollama", "gemma3:1b")

        asyncio.run(_run())
        res = self.client.post("/api/ai/mode", json={"mode": "mock"})
        self.assertEqual(res.status_code, 409)
        self.assertIn("Cannot switch provider mode", res.json()["detail"])

        self.global_factory.coordinator.release()
        res_ok = self.client.post("/api/ai/mode", json={"mode": "mock"})
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.json()["mode"], "mock")

    def test_cancellation_releases_shared_lock_and_allows_next_request(self):
        """Cancelling a stream on one provider releases the shared lock for subsequent requests on the other."""
        async def _run():
            async def infinite_lines():
                while True:
                    yield json.dumps({"model": "gemma3:1b", "message": {"role": "assistant", "content": "t"}, "done": False})
                    await asyncio.sleep(0.01)

            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.aiter_lines = infinite_lines
            stream_ctx = MockStreamContext(mock_resp)
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.stream = MagicMock(return_value=stream_ctx)

            with patch.object(self.ollama, "is_available", return_value=True):
                with patch.object(self.ollama, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient", return_value=mock_client):
                        async with aclosing(self.ollama.stream_response([{"role": "user", "content": "hi"}], "gemma3:1b")) as s:
                            chunk = await s.__anext__()
                            self.assertEqual(chunk["token"], "t")
                            self.assertTrue(self.factory.coordinator.is_locked)

            self.assertTrue(stream_ctx.closed)
            self.assertFalse(self.factory.coordinator.is_locked)

            # Subsequent Mock request immediately succeeds
            res = await self.mock.generate_response([{"role": "user", "content": "after cancel"}], "qwen2.5-coder:1.5b")
            self.assertEqual(res["provider"], "mock")
            self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())

    def test_exceptions_release_shared_lock_and_allow_next_request(self):
        """Exceptions in either provider release the shared lock so subsequent requests succeed."""
        async def _run():
            # 1. Ollama fails with connection error -> shared lock must be released
            with patch.object(self.ollama, "is_available", return_value=True):
                with patch.object(self.ollama, "inspect_running_models", side_effect=RuntimeError("boom")):
                    with self.assertRaises(RuntimeError):
                        await self.ollama.generate_response([{"role": "user", "content": "hi"}], "gemma3:1b")

            self.assertFalse(self.factory.coordinator.is_locked)

            # 2. Mock request succeeds afterward
            res_mock = await self.mock.generate_response([{"role": "user", "content": "ok"}], "gemma3:1b")
            self.assertEqual(res_mock["provider"], "mock")
            self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())

    def test_http_unload_rejected_409_during_active_generation(self):
        """POST /api/ai/unload returns 409 Conflict when SharedGenerationCoordinator is active."""
        self.global_factory.ollama_provider._nexus_managed_model = "gemma3:1b"

        async def _lock():
            await self.global_factory.coordinator.acquire("ollama", "gemma3:1b")

        asyncio.run(_lock())
        with patch.object(self.global_factory.ollama_provider, "unload_model", new_callable=AsyncMock) as mock_unload:
            res = self.client.post("/api/ai/unload", json={"model_name": "gemma3:1b"})
            self.assertEqual(res.status_code, 409)
            mock_unload.assert_not_called()

        self.global_factory.coordinator.release()
        self.global_factory.ollama_provider._nexus_managed_model = None

    def test_http_unload_succeeds_for_nexus_managed_and_preserves_external(self):
        """
        POST /api/ai/unload succeeds for a NEXUS-managed model when idle, leaves lock released,
        and refuses unloading externally managed models.
        """
        ollama_p = self.global_factory.ollama_provider
        ollama_p._nexus_managed_model = "gemma3:1b"

        with patch.object(ollama_p, "is_available", return_value=True):
            # 1. External model must not be unloaded
            res_ext = self.client.post("/api/ai/unload", json={"model_name": "phi4-mini:latest"})
            self.assertEqual(res_ext.status_code, 200)
            self.assertEqual(res_ext.json()["status"], "failed")
            self.assertEqual(ollama_p.loaded_model, "gemma3:1b")
            self.assertFalse(self.global_factory.coordinator.is_locked)

            # 2. NEXUS-managed model unloads cleanly when idle
            mock_post_resp = MagicMock()
            mock_post_resp.status_code = 200
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.post = AsyncMock(return_value=mock_post_resp)

            with patch("httpx.AsyncClient", return_value=mock_client):
                res_ok = self.client.post("/api/ai/unload", json={"model_name": "gemma3:1b"})
                self.assertEqual(res_ok.status_code, 200)
                self.assertEqual(res_ok.json()["status"], "unloaded")
                self.assertIsNone(ollama_p.loaded_model)
                self.assertFalse(self.global_factory.coordinator.is_locked)


if __name__ == "__main__":
    unittest.main()
