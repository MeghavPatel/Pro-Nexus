"""
Tests for On-Demand PC Model Benchmarking & Deterministic Criteria Task Assignment.
"""
import os
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from app.main import app
from app.services.ai.benchmarks import compute_auto_task_assignments
from tests.isolation import IsolatedNexusDB, create_test_client


class TestBenchmarksAndTaskAssignments(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_benchmarks_require_auth_and_never_run_silently_on_get(self):
        unauth = TestClient(app)
        self.assertEqual(unauth.get("/api/ai/benchmarks").status_code, 401)
        self.assertEqual(unauth.post("/api/ai/benchmarks/run", json={}).status_code, 401)
        self.assertEqual(unauth.get("/api/ai/task-assignments").status_code, 401)

        with patch("app.api.ai_provider.provider.generate_response") as gen_mock:
            res = self.client.get("/api/ai/benchmarks")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["benchmarks"], {})
            gen_mock.assert_not_called()

    def test_02_on_demand_benchmark_persists_results_and_respects_admission(self):
        fake_catalog = {
            "models": [
                {
                    "name": "gemma3:1b",
                    "display_name": "Gemma 3:1B",
                    "is_installed": True,
                    "is_chat_allowed": True,
                    "min_ram_gb": 2.0,
                    "size_gb": 0.8,
                    "capabilities": ["fast_chat", "general_chat", "low_ram"],
                },
                {
                    "name": "qwen2.5-coder:7b",
                    "display_name": "Qwen 2.5 Coder 7B",
                    "is_installed": True,
                    "is_chat_allowed": True,
                    "min_ram_gb": 4.0,
                    "size_gb": 4.4,
                    "capabilities": ["coding", "reasoning", "structured_json", "heavy_ram"],
                },
            ]
        }

        async def fake_gen(messages, model_name=None, temperature=0.1, max_tokens=24, is_explicit_confirmation=False):
            return {
                "reply": "SQLite B-tree indexes accelerate queries.",
                "completion_tokens": 12,
                "tokens_per_second": 27.4,
                "provider": "embedded",
                "is_mock": False,
            }

        def fake_admit(min_ram_override_gb=2.0):
            if float(min_ram_override_gb or 2.0) > 3.5:
                return False, "Available RAM too low (3.1 GB < reserve 4.0 GB)."
            return True, None

        with patch("app.api.ai_provider.provider.get_catalog_status", new=AsyncMock(return_value=fake_catalog)), \
             patch("app.api.ai_provider.provider.generate_response", side_effect=fake_gen), \
             patch("app.api.ai_provider.resource_mgr.check_inference_admission", side_effect=fake_admit), \
             patch("app.api.ai_provider.resource_mgr.sample_metrics", return_value={"ram_used_gb": 10.2, "ram_available_gb": 3.1, "ram_total_gb": 16.0, "cpu_percent": 25.0}):
            run_res = self.client.post("/api/ai/benchmarks/run", json={})

        self.assertEqual(run_res.status_code, 200)
        body = run_res.json()
        by_model = {r["model"]: r for r in body["results"]}
        self.assertEqual(by_model["gemma3:1b"]["status"], "ok")
        self.assertEqual(by_model["gemma3:1b"]["tokens_per_second"], 27.4)
        self.assertEqual(by_model["qwen2.5-coder:7b"]["status"], "skipped_admission")

        # Verify persisted in SQLite on subsequent GET
        saved = self.client.get("/api/ai/benchmarks").json()["benchmarks"]
        self.assertEqual(saved["gemma3:1b"]["tokens_per_second"], 27.4)

    def test_03_auto_criteria_assignment_is_deterministic_never_random(self):
        rm = MagicMock()
        rm.sample_metrics = MagicMock(return_value={"ram_total_gb": 16.0, "ram_available_gb": 6.0, "cpu_percent": 18.0})
        rm.check_inference_admission = MagicMock(return_value=(True, None))

        catalog = [
            {"name": "qwen2.5:0.5b", "display_name": "Qwen 2.5:0.5B", "is_installed": True, "is_chat_allowed": True, "size_gb": 0.4, "capabilities": ["fast_chat", "ultra_light"]},
            {"name": "gemma3:1b", "display_name": "Gemma 3:1B", "is_installed": True, "is_chat_allowed": True, "size_gb": 0.8, "capabilities": ["fast_chat", "general_chat"]},
            {"name": "qwen2.5-coder:1.5b", "display_name": "Qwen 2.5 Coder 1.5B", "is_installed": True, "is_chat_allowed": True, "size_gb": 1.0, "capabilities": ["coding", "long_context"]},
            {"name": "qwen2.5:3b", "display_name": "Qwen 2.5:3B", "is_installed": True, "is_chat_allowed": True, "size_gb": 1.9, "capabilities": ["reasoning", "structured_json"]},
        ]
        bmarks = {
            "qwen2.5:0.5b": {"status": "ok", "tokens_per_second": 42.0, "is_mock": False},
            "gemma3:1b": {"status": "ok", "tokens_per_second": 27.0, "is_mock": False},
            "qwen2.5-coder:1.5b": {"status": "ok", "tokens_per_second": 25.6, "is_mock": False},
            "qwen2.5:3b": {"status": "ok", "tokens_per_second": 12.1, "is_mock": False},
        }
        p1 = compute_auto_task_assignments(catalog, benchmarks_map=bmarks, resource_mgr=rm)
        p2 = compute_auto_task_assignments(catalog, benchmarks_map=bmarks, resource_mgr=rm)
        self.assertEqual(p1["assignments"], p2["assignments"])
        self.assertEqual(p1["assignments"]["coding"], "qwen2.5-coder:1.5b")
        self.assertEqual(p1["assignments"]["reasoning"], "qwen2.5:3b")
        self.assertEqual(p1["assignments"]["quick_chat"], "qwen2.5:0.5b")
        self.assertIn("coding specialty", p1["reasons"]["coding"])

    def test_04_manual_task_assignment_persists_and_routes_chat(self):
        fake_catalog = {
            "models": [
                {"name": "gemma3:1b", "display_name": "Gemma 3:1B", "is_installed": True, "is_chat_allowed": True, "min_ram_gb": 2.0, "size_gb": 0.8},
                {"name": "qwen2.5-coder:1.5b", "display_name": "Qwen 2.5 Coder 1.5B", "is_installed": True, "is_chat_allowed": True, "min_ram_gb": 2.0, "size_gb": 1.0},
                {"name": "qwen2.5:3b", "display_name": "Qwen 2.5:3B", "is_installed": True, "is_chat_allowed": True, "min_ram_gb": 2.5, "size_gb": 1.9},
            ]
        }
        with patch("app.api.ai_provider.provider.get_catalog_status", new=AsyncMock(return_value=fake_catalog)), \
             patch("app.api.ai_provider.resource_mgr.sample_metrics", return_value={"ram_total_gb": 16.0, "ram_available_gb": 6.0, "cpu_percent": 15.0}), \
             patch("app.api.ai_provider.resource_mgr.check_inference_admission", return_value=(True, None)):
            save_res = self.client.post(
                "/api/ai/task-assignments",
                json={
                    "mode": "manual",
                    "assignments": {
                        "general_chat": "gemma3:1b",
                        "quick_chat": "gemma3:1b",
                        "coding": "qwen2.5:3b",
                        "reasoning": "qwen2.5:3b",
                    },
                },
            )
            self.assertEqual(save_res.status_code, 200)
            self.assertEqual(save_res.json()["saved"]["assignments"]["coding"], "qwen2.5:3b")

            routed = self.client.post(
                "/api/ai/route-decision",
                json={"prompt": "Fix this def main() bug in python", "auto_routing": True},
            )
            self.assertEqual(routed.status_code, 200)
            self.assertEqual(routed.json()["selected_model"], "qwen2.5:3b")

            # Reset back cleanly to auto
            reset_res = self.client.post("/api/ai/task-assignments", json={"mode": "auto"})
            self.assertEqual(reset_res.status_code, 200)
            self.assertEqual(reset_res.json()["saved"]["mode"], "auto")
