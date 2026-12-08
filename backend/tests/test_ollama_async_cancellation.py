"""
Batch 5A Tests: Async httpx Non-Blocking Behavior, Mid-Stream Abort & Lock Release.

Verifies:
1. Slow Ollama discovery / residency HTTP calls do NOT block FastAPI's asyncio event loop.
2. Mid-stream abort/disconnect closes upstream httpx stream cleanly and releases
   SharedGenerationCoordinator lock immediately so subsequent generation works.
3. Early stream connection/timeout errors before tokens roll back unowned _nexus_managed_model
   and still release the coordinator lock.
"""
import asyncio
import json
import os
import sys
import time
import unittest
from contextlib import aclosing
from unittest.mock import AsyncMock, MagicMock, patch
import httpx

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.isolation import IsolatedNexusDB, create_test_client
from app.main import app
from app.services.ai.factory import AIProviderFactory
from app.services.ai.ollama import OllamaAIProvider
import app.api.ai_provider as api_ai_provider


class _MockAsyncStreamCtx:
    def __init__(self, response):
        self.response = response
        self.closed = False

    async def __aenter__(self):
        return self.response

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        self.closed = True
        return None


class TestOllamaAsyncAndCancellation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)
        cls.factory = AIProviderFactory.get_instance()

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def setUp(self):
        self.factory.set_mode("auto")
        self.factory.coordinator.release()
        self.factory.ollama_provider._ownership_initialized = False
        self.factory.ollama_provider._pre_existing_models = set()
        self.factory.ollama_provider._nexus_managed_model = None
        self.factory.mock_provider._loaded_model = None

    def test_01_ollama_discovery_does_not_block_event_loop(self):
        """A slow Ollama HTTP call must yield the asyncio loop so concurrent tasks complete promptly."""
        provider = OllamaAIProvider()

        async def _slow_get(*args, **kwargs):
            await asyncio.sleep(0.25)
            return httpx.Response(200, json={"models": []})

        async def _run():
            fast_elapsed = None

            async def _fast_ping():
                nonlocal fast_elapsed
                t0 = time.monotonic()
                await asyncio.sleep(0.01)
                fast_elapsed = time.monotonic() - t0

            with patch.object(provider, "is_available", return_value=True):
                with patch("httpx.AsyncClient.get", side_effect=_slow_get):
                    running, _ = await asyncio.gather(
                        provider.inspect_running_models(),
                        _fast_ping(),
                    )
                    self.assertEqual(running, [])
                    self.assertIsNotNone(fast_elapsed)
                    # If event loop had blocked on 0.25s sync I/O, fast_elapsed would exceed 0.20s
                    self.assertLess(fast_elapsed, 0.15)

        asyncio.run(_run())

    def test_02_midstream_abort_closes_upstream_and_releases_lock(self):
        """Closing the SSE generator mid-stream must close upstream httpx stream and release coordinator."""
        ollama_p = self.factory.ollama_provider

        mock_resp = MagicMock()
        mock_resp.status_code = 200

        async def _slow_lines():
            yield json.dumps({"message": {"content": "First"}, "done": False})
            await asyncio.sleep(0.05)
            yield json.dumps({"message": {"content": "Second"}, "done": False})
            await asyncio.sleep(5.0)
            yield json.dumps({"message": {"content": ""}, "done": True})

        mock_resp.aiter_lines = _slow_lines
        stream_ctx = _MockAsyncStreamCtx(mock_resp)

        async def _run():
            with patch.object(ollama_p, "is_available", return_value=True):
                with patch.object(ollama_p, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient.stream", return_value=stream_ctx):
                        tokens = []
                        async with aclosing(
                            ollama_p.stream_response([{"role": "user", "content": "Hi"}], "gemma3:1b")
                        ) as gen:
                            async for chunk in gen:
                                tokens.append(chunk["token"])
                                if len(tokens) == 1:
                                    # Abort immediately after first token
                                    break

                        self.assertEqual(tokens, ["First"])
                        self.assertTrue(stream_ctx.closed)
                        self.assertFalse(self.factory.coordinator.is_locked)
                        self.assertEqual(ollama_p._nexus_managed_model, "gemma3:1b")

                        # Subsequent request must NOT fail with lock conflict
                        stream_ctx_2 = _MockAsyncStreamCtx(mock_resp)

                        async def _done_lines():
                            yield json.dumps({"message": {"content": "Recovered"}, "done": True, "eval_count": 1, "eval_duration": 10_000_000})

                        mock_resp.aiter_lines = _done_lines
                        with patch("httpx.AsyncClient.stream", return_value=stream_ctx_2):
                            follow = []
                            async with aclosing(
                                ollama_p.stream_response([{"role": "user", "content": "Next"}], "gemma3:1b")
                            ) as gen2:
                                async for chunk in gen2:
                                    follow.append(chunk["token"])
                            self.assertEqual(follow, ["Recovered"])
                            self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())

    def test_03_api_stream_disconnect_releases_lock(self):
        """Client disconnect on POST /api/ai/stream aborts upstream and clears coordinator lock."""
        ollama_p = self.factory.ollama_provider
        mock_resp = MagicMock()
        mock_resp.status_code = 200

        async def _lines():
            yield json.dumps({"message": {"content": "Alpha"}, "done": False})
            yield json.dumps({"message": {"content": "Beta"}, "done": False})
            yield json.dumps({"message": {"content": "Gamma"}, "done": False})

        mock_resp.aiter_lines = _lines
        stream_ctx = _MockAsyncStreamCtx(mock_resp)

        # Simulate client disconnecting right after first chunk is checked
        disconnect_calls = 0

        async def _is_disconnected(self_req):
            nonlocal disconnect_calls
            disconnect_calls += 1
            return disconnect_calls >= 2

        with patch.object(api_ai_provider.resource_mgr, "check_inference_admission", return_value=(True, None)):
            with patch.object(ollama_p, "is_available", return_value=True):
                with patch.object(ollama_p, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient.stream", return_value=stream_ctx):
                        with patch("starlette.requests.Request.is_disconnected", _is_disconnected):
                            res = self.client.post(
                                "/api/ai/stream",
                                json={"messages": [{"role": "user", "content": "Test"}], "model_name": "gemma3:1b"},
                            )

        self.assertEqual(res.status_code, 200)
        self.assertIn("Alpha", res.text)
        self.assertNotIn("Beta", res.text)
        self.assertTrue(stream_ctx.closed)
        self.assertFalse(self.factory.coordinator.is_locked)

    def test_04_early_connect_error_rolls_back_ownership_and_releases_lock(self):
        """ConnectError before streaming starts must roll back _nexus_managed_model and unlock coordinator."""
        ollama_p = self.factory.ollama_provider

        async def _run():
            with patch.object(ollama_p, "is_available", return_value=True):
                with patch.object(ollama_p, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient.stream", side_effect=httpx.ConnectError("refused")):
                        with self.assertRaises(ConnectionError):
                            async with aclosing(
                                ollama_p.stream_response([{"role": "user", "content": "Hi"}], "gemma3:1b")
                            ) as gen:
                                async for _ in gen:
                                    pass

                        self.assertIsNone(ollama_p._nexus_managed_model)
                        self.assertFalse(self.factory.coordinator.is_locked)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
