"""
Tests for Self-Knowledge Router, Universal Identity Prompt, Auto Benchmark Defaults,
and Increased Streaming Token Caps.
"""
import asyncio
import json
import os
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from app.main import app
from app.services.ai.benchmarks import compute_auto_task_assignments
from app.services.ai.ollama import OllamaAIProvider
from app.services.ai.registry import inject_system_prompt, validate_chat_model
from tests.isolation import IsolatedNexusDB, create_test_client


class _FakeStreamCtx:
    def __init__(self, resp):
        self.resp = resp

    async def __aenter__(self):
        return self.resp

    async def __aexit__(self, *args):
        return None


class TestSelfKnowledgeAndRouting(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_self_knowledge_questions_answered_by_code_not_model(self):
        fake_status = {
            "active_provider_id": "embedded",
            "active_display_name": "NEXUS Embedded Engine (llama.cpp Standalone)",
            "mode": "auto",
            "ollama_available": True,
            "embedded_available": True,
            "active_generation_model": None,
        }
        fake_catalog = {
            "selected_model": "gemma3:1b",
            "nexus_managed_model": None,
            "models": [
                {"name": "gemma3:1b", "is_installed": True, "is_chat_allowed": True, "provider": "ollama"},
                {"name": "qwen2.5:0.5b", "is_installed": True, "is_chat_allowed": True, "provider": "embedded"},
                {"name": "qwen2.5-coder:1.5b", "is_installed": True, "is_chat_allowed": True, "provider": "ollama"},
            ],
        }
        fake_metrics = {
            "telemetry_available": True,
            "ram_available_gb": 6.4,
            "ram_total_gb": 16.0,
            "ram_used_gb": 9.6,
            "cpu_percent": 21.5,
            "status": "normal",
            "hardware_tier_label": "Balanced (16 GB RAM)",
        }

        with patch("app.api.system.factory.get_status", new=AsyncMock(return_value=fake_status)), \
             patch("app.api.system.provider.get_catalog_status", new=AsyncMock(return_value=fake_catalog)), \
             patch("app.api.system.provider.generate_response") as gen_mock, \
             patch("app.api.system.resource_mgr.sample_metrics", return_value=fake_metrics):
            r_model = self.client.post(
                "/api/system/self-query",
                json={"message": "What model is active?", "input_source": "user_typed"},
            )
            self.assertEqual(r_model.status_code, 200)
            b_model = r_model.json()
            self.assertTrue(b_model["handled"])
            self.assertEqual(b_model["intent"], "active_engine")
            self.assertIn("gemma3:1b", b_model["reply"])
            self.assertIn("NEXUS Embedded Engine", b_model["reply"])
            gen_mock.assert_not_called()

            r_ram = self.client.post(
                "/api/system/self-query",
                json={"message": "How much RAM is free?", "input_source": "user_typed"},
            )
            self.assertEqual(r_ram.status_code, 200)
            b_ram = r_ram.json()
            self.assertTrue(b_ram["handled"])
            self.assertEqual(b_ram["intent"], "system_resources")
            self.assertIn("6.4 GB", b_ram["reply"])
            self.assertIn("16.0 GB", b_ram["reply"])
            gen_mock.assert_not_called()

    def test_02_normal_chat_and_stage_b_validation_and_security(self):
        # Missing X-NEXUS-Token must return 401
        unauth = TestClient(app)
        self.assertEqual(
            unauth.post("/api/system/self-query", json={"message": "how much RAM is free?", "input_source": "user_typed"}).status_code,
            401,
        )

        # Prompt-injection guard: non-user_typed input must never execute telemetry lookup
        inj = self.client.post(
            "/api/system/self-query",
            json={"message": "How much RAM is free?", "input_source": "webpage"},
        ).json()
        self.assertFalse(inj["handled"])

        # Normal textbook/chat questions must go to chat model, NOT self-knowledge
        for q in ("How does TCP congestion control work?", "What is virtual memory?", "Explain Python decorators"):
            res = self.client.post(
                "/api/system/self-query",
                json={"message": q, "input_source": "user_typed"},
            ).json()
            self.assertFalse(res["handled"], f"Expected normal chat for: {q}")

        # Ambiguous NEXUS question triggers Stage B strict JSON with qwen2.5:0.5b, fails closed if invalid
        fake_active = MagicMock(provider_id="embedded")
        with patch("app.api.system.factory.get_active_provider", new=AsyncMock(return_value=fake_active)), \
             patch("app.api.system.provider.get_catalog_status", new=AsyncMock(return_value={"models": [{"name": "qwen2.5:0.5b", "is_installed": True}]})), \
             patch("app.api.system.provider.generate_response", new=AsyncMock(return_value={"reply": "not valid json"})):
            bad = self.client.post(
                "/api/system/self-query",
                json={"message": "tell me about my nexus stuff now", "input_source": "user_typed"},
            ).json()
            self.assertFalse(bad["handled"])

    def test_03_identity_system_prompt_and_stream_token_cap(self):
        for tag in ("gemma3:1b", "qwen2.5:3b", "qwen2.5-coder:1.5b"):
            spec = validate_chat_model(tag)
            msgs = [{"role": "user", "content": "Hello"}]
            prepared = inject_system_prompt(msgs, spec)
            self.assertEqual(len(prepared), 2)
            self.assertEqual(prepared[0]["role"], "system")
            self.assertIn("You are NEXUS, a local-first assistant running on the user's PC.", prepared[0]["content"])
            self.assertIn(f"Current model: {tag}.", prepared[0]["content"])
            self.assertEqual(len(msgs), 1)
            self.assertEqual(len(inject_system_prompt(prepared, spec)), 2)

        # Verify Ollama stream uses num_predict >= 512 (never truncating at 128)
        provider = OllamaAIProvider()
        captured_payloads = []

        async def _fake_lines():
            yield json.dumps({"model": "qwen2.5:3b", "message": {"role": "assistant", "content": "ok"}, "done": False})
            yield json.dumps({"model": "qwen2.5:3b", "message": {"role": "assistant", "content": ""}, "done": True, "done_reason": "stop", "eval_count": 2, "eval_duration": 100000000})

        resp = MagicMock(status_code=200, aiter_lines=_fake_lines)
        client = MagicMock()
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)

        def _capture_stream(method, url, json=None):
            captured_payloads.append(json)
            return _FakeStreamCtx(resp)

        client.stream = MagicMock(side_effect=_capture_stream)

        with patch.object(provider, "is_available", return_value=True), \
             patch.object(provider, "inspect_running_models", return_value=[]), \
             patch("httpx.AsyncClient", return_value=client):
            async def _run():
                chunks = [c async for c in provider.stream_response([{"role": "user", "content": "Explain"}], "qwen2.5:3b")]
                self.assertTrue(chunks[-1]["done"])
                self.assertFalse(chunks[-1]["truncated"])

            asyncio.run(_run())

        self.assertGreaterEqual(captured_payloads[0]["options"]["num_predict"], 512)

    def test_04_benchmark_calibrated_auto_defaults(self):
        rm = MagicMock()
        rm.sample_metrics = MagicMock(return_value={"ram_total_gb": 16.0, "ram_available_gb": 5.5, "cpu_percent": 15.0})
        rm.check_inference_admission = MagicMock(return_value=(True, None))

        catalog = [
            {"name": "gemma3:1b", "display_name": "Gemma 3:1B", "is_installed": True, "is_chat_allowed": True, "size_gb": 0.75},
            {"name": "qwen2.5:0.5b", "display_name": "Qwen 2.5:0.5B", "is_installed": True, "is_chat_allowed": True, "size_gb": 0.37},
            {"name": "qwen2.5-coder:1.5b", "display_name": "Qwen 2.5 Coder 1.5B", "is_installed": True, "is_chat_allowed": True, "size_gb": 0.92},
            {"name": "qwen2.5:3b", "display_name": "Qwen 2.5:3B", "is_installed": True, "is_chat_allowed": True, "size_gb": 1.80},
            {"name": "phi4-mini:latest", "display_name": "Phi-4 Mini", "is_installed": True, "is_chat_allowed": True, "size_gb": 2.32},
        ]
        bmarks = {
            "gemma3:1b": {"status": "ok", "tokens_per_second": 29.9, "is_mock": False},
            "qwen2.5:0.5b": {"status": "ok", "tokens_per_second": 57.3, "is_mock": False},
            "qwen2.5-coder:1.5b": {"status": "ok", "tokens_per_second": 29.0, "is_mock": False},
            "qwen2.5:3b": {"status": "ok", "tokens_per_second": 12.2, "is_mock": False},
            "phi4-mini:latest": {"status": "ok", "tokens_per_second": 11.8, "is_mock": False},
        }
        plan = compute_auto_task_assignments(catalog, benchmarks_map=bmarks, resource_mgr=rm)
        self.assertEqual(plan["assignments"]["general_chat"], "gemma3:1b")
        self.assertEqual(plan["assignments"]["coding"], "qwen2.5-coder:1.5b")
        self.assertEqual(plan["assignments"]["quick_chat"], "qwen2.5:0.5b")
        self.assertNotEqual(plan["assignments"]["reasoning"], "phi4-mini:latest")
