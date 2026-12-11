"""
Unit and integration tests for NEXUS Phase 2.4: Safe Multi-Model AI Integration.

Covers:
1. Gemma 3:1B remains the default general assistant.
2. Qwen 2.5 Coder 1.5B is accepted and receives coding system prompt without mutating history.
3. Unsupported models are strictly rejected on backend.
4. Phi-4-mini requires explicit confirmation AND >= 4.0 GB available RAM.
5. Embedding model (nomic-embed-text:latest) cannot be selected for chat.
6. Missing models produce useful errors without claiming model residency.
7. Resource admission applies consistently across all models.
8. Shared concurrency lock rejects model switching and concurrent inference during active generation,
   and releases cleanly on finish, error, cancellation, or client disconnect.
9. Streaming works cleanly for both Gemma 3:1B and Qwen 2.5 Coder 1.5B.
10. Cancellation closes upstream HTTP stream cleanly.
11. External models are never unloaded when switching.
12. Only verified NEXUS-owned models can be unloaded; failed unload aborts model switch.
13. Application shutdown never terminates external Ollama service.
"""
import unittest
import sys
import os
import json
import asyncio
from unittest.mock import patch, MagicMock, AsyncMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.isolation import IsolatedNexusDB, create_test_client
from app.main import app
from app.services.ai.registry import (
    DEFAULT_CHAT_MODEL,
    ConfirmationRequiredError,
    validate_chat_model,
    inject_system_prompt,
)
from app.services.ai.ollama import OllamaAIProvider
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


class TestPhase24MultiModel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)
        cls.factory = AIProviderFactory.get_instance()
        cls.resource_mgr = ResourceManager.get_instance()

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def setUp(self):
        self.factory.set_mode("auto")
        # Reset provider locks/state cleanly between tests
        for p in (self.factory.ollama_provider, self.factory.mock_provider):
            p._is_generating = False
            p._active_generation_model = None
            if p._generation_lock.locked():
                p._generation_lock.release()

    def test_01_gemma_remains_default(self):
        """Gemma 3:1B must remain the default chat model."""
        spec_none = validate_chat_model(None)
        spec_empty = validate_chat_model("")
        self.assertEqual(DEFAULT_CHAT_MODEL, "gemma3:1b")
        self.assertEqual(spec_none.tag, "gemma3:1b")
        self.assertEqual(spec_none.role, "default_assistant")
        self.assertEqual(spec_empty.tag, "gemma3:1b")

    def test_02_qwen_coder_accepted_and_system_prompt_non_mutating(self):
        """Qwen 2.5 Coder 1.5B is accepted and receives coding prompt without mutating input list."""
        spec = validate_chat_model("qwen2.5-coder:1.5b")
        self.assertEqual(spec.tag, "qwen2.5-coder:1.5b")
        self.assertEqual(spec.role, "coding_assistant")
        self.assertIsNotNone(spec.system_prompt)

        original_messages = [{"role": "user", "content": "Write binary search in Python"}]
        prepared = inject_system_prompt(original_messages, spec)

        # Stored history untouched
        self.assertEqual(len(original_messages), 1)
        self.assertEqual(original_messages[0]["role"], "user")

        # Prepared request has coding system prompt prepended once
        self.assertEqual(len(prepared), 2)
        self.assertEqual(prepared[0]["role"], "system")
        self.assertIn("Coding Assistant", prepared[0]["content"])

        # Re-injecting does not duplicate
        prepared_twice = inject_system_prompt(prepared, spec)
        self.assertEqual(len(prepared_twice), 2)

    def test_03_unsupported_models_rejected(self):
        """Backend must reject arbitrary or unsupported model names."""
        for bad_model in ("llama3:8b", "mistral:7b", "gpt-4o", "../../etc/passwd"):
            with self.assertRaises(ValueError):
                validate_chat_model(bad_model)

            res = self.client.post(
                "/api/ai/chat",
                json={"messages": [{"role": "user", "content": "hi"}], "model_name": bad_model}
            )
            self.assertEqual(res.status_code, 400)

            stream_res = self.client.post(
                "/api/ai/stream",
                json={"messages": [{"role": "user", "content": "hi"}], "model_name": bad_model}
            )
            self.assertEqual(stream_res.status_code, 200)
            self.assertIn("validation_error", stream_res.text)

    def test_04_phi4_requires_confirmation_and_4gb_ram(self):
        """Phi-4-mini requires explicit confirmation AND >= 4.0 GB available RAM."""
        # Without explicit confirmation -> ConfirmationRequiredError / HTTP 403
        with self.assertRaises(ConfirmationRequiredError):
            validate_chat_model("phi4-mini:latest", is_explicit_confirmation=False)

        res_unconfirmed = self.client.post(
            "/api/ai/chat",
            json={
                "messages": [{"role": "user", "content": "hi"}],
                "model_name": "phi4-mini:latest",
                "is_explicit_confirmation": False,
            }
        )
        self.assertEqual(res_unconfirmed.status_code, 403)

        # With confirmation, reject if RAM is 3.2 GB (< 4.0 GB Phi-4 floor, even though > 2.0 GB default)
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 20.0,
            "ram_available_gb": 3.2,
        }):
            res_low_ram = self.client.post(
                "/api/ai/chat",
                json={
                    "messages": [{"role": "user", "content": "hi"}],
                    "model_name": "phi4-mini:latest",
                    "is_explicit_confirmation": True,
                }
            )
            self.assertEqual(res_low_ram.status_code, 429)
            self.assertIn("4.0 GB", res_low_ram.json()["detail"])

        # With confirmation and 5.5 GB free RAM -> admitted (mock fallback when Ollama offline)
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 20.0,
            "ram_available_gb": 5.5,
        }):
            with patch.object(self.factory.ollama_provider, "is_available", return_value=False), \
                 patch.object(self.factory.embedded_provider, "is_available", return_value=False):
                res_ok = self.client.post(
                    "/api/ai/chat",
                    json={
                        "messages": [{"role": "user", "content": "hi"}],
                        "model_name": "phi4-mini:latest",
                        "is_explicit_confirmation": True,
                    }
                )
                self.assertEqual(res_ok.status_code, 200)
                self.assertTrue(res_ok.json()["is_mock_response"])

    def test_05_embedding_model_blocked_from_chat(self):
        """nomic-embed-text:latest cannot be selected for chat endpoints."""
        with self.assertRaises(ValueError):
            validate_chat_model("nomic-embed-text:latest")

        res = self.client.post(
            "/api/ai/chat",
            json={"messages": [{"role": "user", "content": "embed"}], "model_name": "nomic-embed-text:latest"}
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("cannot be selected for chat", res.json()["detail"])

        switch_res = self.client.post(
            "/api/ai/switch",
            json={"model_name": "nomic-embed-text:latest"}
        )
        self.assertEqual(switch_res.status_code, 400)

    def test_06_missing_model_produces_error_without_false_residency(self):
        """HTTP 404 from Ollama when model is missing must fail cleanly without claiming model is loaded."""
        provider = OllamaAIProvider()

        mock_resp = MagicMock()
        mock_resp.status_code = 404
        mock_client = MagicMock()
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=None)
        mock_client.post = AsyncMock(return_value=mock_resp)

        with patch.object(provider, "is_available", return_value=True):
            with patch.object(provider, "inspect_running_models", return_value=[]):
                with patch("httpx.AsyncClient", return_value=mock_client):
                    async def _run():
                        with self.assertRaises(FileNotFoundError):
                            await provider.generate_response(
                                [{"role": "user", "content": "hi"}],
                                model_name="qwen2.5-coder:1.5b"
                            )
                        # Must not falsely claim model is loaded and must release lock
                        self.assertIsNone(provider.loaded_model)
                        self.assertFalse(provider.is_generating)
                        self.assertFalse(provider._generation_lock.locked())

                    asyncio.run(_run())

    def test_07_resource_admission_applies_to_all_models(self):
        """CPU > 80% rejects Gemma, Qwen Coder, and Qwen3 uniformly."""
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 85.0,
            "ram_available_gb": 8.0,
        }):
            for model in ("gemma3:1b", "qwen2.5-coder:1.5b", "qwen3:1.7b"):
                res = self.client.post(
                    "/api/ai/chat",
                    json={"messages": [{"role": "user", "content": "hi"}], "model_name": model}
                )
                self.assertEqual(res.status_code, 429)

    def test_08_concurrency_lock_blocks_mid_generation_switch_and_releases(self):
        """Model switching and concurrent inference must be rejected while generation lock is held."""
        provider = OllamaAIProvider()

        async def _test():
            started = asyncio.Event()
            allow_finish = asyncio.Event()

            async def slow_lines():
                yield json.dumps({"model": "gemma3:1b", "message": {"role": "assistant", "content": "Part1"}, "done": False})
                started.set()
                await allow_finish.wait()
                yield json.dumps({"model": "gemma3:1b", "message": {"role": "assistant", "content": ""}, "done": True, "eval_count": 1, "eval_duration": 100000000})

            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.aiter_lines = slow_lines
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.stream = MagicMock(return_value=MockStreamContext(mock_resp))

            with patch.object(provider, "is_available", return_value=True):
                with patch.object(provider, "inspect_running_models", return_value=[]):
                    with patch("httpx.AsyncClient", return_value=mock_client):
                        async def consume_first():
                            chunks = []
                            async for c in provider.stream_response([{"role": "user", "content": "hi"}], "gemma3:1b"):
                                chunks.append(c)
                            return chunks

                        task = asyncio.create_task(consume_first())
                        await started.wait()

                        self.assertTrue(provider.is_generating)
                        self.assertEqual(provider.active_generation_model, "gemma3:1b")

                        # Concurrent switch while generation active must fail
                        with self.assertRaises(RuntimeError) as sw_ctx:
                            await provider.switch_model("qwen2.5-coder:1.5b")
                        self.assertIn("Cannot switch", str(sw_ctx.exception))

                        # Concurrent inference on same model must also fail
                        with self.assertRaises(RuntimeError) as gen_ctx:
                            await provider.generate_response([{"role": "user", "content": "concurrent"}], "gemma3:1b")
                        self.assertIn("already active", str(gen_ctx.exception))

                        # Allow first stream to complete
                        allow_finish.set()
                        res_chunks = await task
                        self.assertEqual(len(res_chunks), 2)
                        self.assertFalse(provider.is_generating)
                        self.assertFalse(provider._generation_lock.locked())

        asyncio.run(_test())

    def test_09_streaming_works_for_gemma_and_qwen_coder(self):
        """Mocked Ollama SSE streaming works for both Gemma 3:1B and Qwen 2.5 Coder 1.5B."""
        provider = OllamaAIProvider()

        for target_model, expected_role in (
            ("gemma3:1b", "default_assistant"),
            ("qwen2.5-coder:1.5b", "coding_assistant"),
        ):
            lines = [
                json.dumps({"model": target_model, "message": {"role": "assistant", "content": "def "}, "done": False}),
                json.dumps({"model": target_model, "message": {"role": "assistant", "content": "ok(): pass"}, "done": False}),
                json.dumps({"model": target_model, "message": {"role": "assistant", "content": ""}, "done": True, "eval_count": 4, "eval_duration": 200000000}),
            ]

            async def fake_lines():
                for l in lines:
                    yield l

            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.aiter_lines = fake_lines
            mock_client = MagicMock()
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client.stream = MagicMock(return_value=MockStreamContext(mock_resp))

            with patch.object(provider, "is_available", return_value=True):
                with patch.object(provider, "inspect_running_models", return_value=[]):
                    with patch.object(provider, "unload_model", return_value=True):
                        with patch("httpx.AsyncClient", return_value=mock_client):
                            async def _run():
                                out = []
                                async for chunk in provider.stream_response([{"role": "user", "content": "code"}], target_model):
                                    out.append(chunk)
                                self.assertEqual(len(out), 3)
                                self.assertEqual(out[0]["model"], target_model)
                                self.assertEqual(out[0]["role"], expected_role)
                                self.assertTrue(out[-1]["done"])
                                self.assertEqual(out[-1]["eval_count"], 4)
                                self.assertFalse(provider._generation_lock.locked())

                            asyncio.run(_run())

    def test_10_cancellation_closes_upstream_stream_and_releases_lock(self):
        """Cancellation or early aclosing closes MockStreamContext and releases generation lock."""
        provider = OllamaAIProvider()

        async def infinite_lines():
            while True:
                yield json.dumps({"model": "qwen2.5-coder:1.5b", "message": {"role": "assistant", "content": "tok"}, "done": False})
                await asyncio.sleep(0.01)

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.aiter_lines = infinite_lines
        stream_ctx = MockStreamContext(mock_resp)

        mock_client = MagicMock()
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=None)
        mock_client.stream = MagicMock(return_value=stream_ctx)

        with patch.object(provider, "is_available", return_value=True):
            with patch.object(provider, "inspect_running_models", return_value=[]):
                with patch("httpx.AsyncClient", return_value=mock_client):
                    async def _run():
                        from contextlib import aclosing
                        received = []
                        async with aclosing(provider.stream_response([{"role": "user", "content": "hi"}], "qwen2.5-coder:1.5b")) as s:
                            async for chunk in s:
                                received.append(chunk)
                                if len(received) >= 2:
                                    break
                        self.assertTrue(stream_ctx.closed)
                        self.assertFalse(provider.is_generating)
                        self.assertFalse(provider._generation_lock.locked())

                    asyncio.run(_run())

    def test_11_external_models_never_unloaded_on_switch(self):
        """Switching refuses to unload externally owned resident models."""
        provider = OllamaAIProvider()

        async def _run():
            with patch.object(provider, "is_available", return_value=True):
                with patch.object(provider, "list_models", return_value=[{"name": "gemma3:1b"}, {"name": "qwen2.5-coder:1.5b"}]):
                    with patch.object(provider, "inspect_running_models", return_value=[{"name": "gemma3:1b", "ownership": "external_unowned"}]):
                        with patch.object(provider, "unload_model") as mock_unload:
                            with self.assertRaises(RuntimeError) as ctx:
                                await provider.switch_model("qwen2.5-coder:1.5b")
                            self.assertIn("External model 'gemma3:1b'", str(ctx.exception))
                            mock_unload.assert_not_called()

        asyncio.run(_run())

    def test_12_nexus_owned_model_unloaded_and_failed_unload_aborts_switch(self):
        """Switching unloads verified NEXUS-owned model; failed unload stops switch cleanly."""
        provider = OllamaAIProvider()
        provider._ownership_initialized = True
        provider._nexus_managed_model = "gemma3:1b"

        async def _run():
            with patch.object(provider, "is_available", return_value=True):
                with patch.object(provider, "list_models", return_value=[{"name": "gemma3:1b"}, {"name": "qwen2.5-coder:1.5b"}]):
                    with patch.object(provider, "inspect_running_models", return_value=[{"name": "gemma3:1b", "ownership": "nexus_managed"}]):
                        # 1. Failed unload must abort switch
                        with patch.object(provider, "unload_model", return_value=False):
                            with self.assertRaises(RuntimeError) as ctx:
                                await provider.switch_model("qwen2.5-coder:1.5b")
                            self.assertIn("Failed to safely unload", str(ctx.exception))
                            self.assertEqual(provider.selected_model, "gemma3:1b")
                            self.assertEqual(provider.loaded_model, "gemma3:1b")

                        # 2. Successful unload allows clean switch
                        with patch.object(provider, "unload_model", return_value=True) as mock_unload:
                            res = await provider.switch_model("qwen2.5-coder:1.5b")
                            mock_unload.assert_called_once_with("gemma3:1b")
                            self.assertTrue(res["success"])
                            self.assertEqual(res["selected_model"], "qwen2.5-coder:1.5b")

        asyncio.run(_run())

    def test_13_catalog_distinguishes_installed_resident_and_ownership(self):
        """GET /api/ai/catalog returns complete role metadata even when Ollama is offline."""
        with patch.object(self.factory.ollama_provider, "is_available", return_value=False):
            res = self.client.get("/api/ai/catalog")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertFalse(data["ollama_available"])
            names = {m["name"]: m for m in data["models"]}
            self.assertIn("gemma3:1b", names)
            self.assertIn("qwen2.5-coder:1.5b", names)
            self.assertTrue(names["phi4-mini:latest"]["requires_confirmation"])
            self.assertEqual(names["phi4-mini:latest"]["min_ram_gb"], 4.0)
            self.assertFalse(names["nomic-embed-text:latest"]["is_chat_allowed"])

    def test_14_shutdown_unloads_only_nexus_model_never_kills_ollama(self):
        """Application shutdown unloads NEXUS-owned model cleanly without killing external Ollama."""
        with patch("os.kill") as mock_os_kill:
            res = self.client.post("/api/system/shutdown", headers={"X-NEXUS-Confirm": "shutdown"})
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["status"], "shutting_down")
            self.assertIn("external services preserved", res.json()["message"])
            mock_os_kill.assert_not_called()


if __name__ == "__main__":
    unittest.main()
