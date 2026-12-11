"""
Phase 2 Tests: Application Intelligence
- Additional local models (qwen2.5:0.5b, qwen2.5:3b, restricted qwen2.5-coder:7b)
- Hybrid deterministic-first model router + Transparent AI Decision provenance
- Persistent custom app allowlist (action_allowlist) + .exe-only validation + mocked launch
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from app.services.ai.registry import ConfirmationRequiredError, validate_chat_model
from app.services.ai.task_router import recommend_model_route
from tests.isolation import IsolatedNexusDB, create_test_client


class TestPhase2ApplicationIntelligence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_local_installed_models_validate_and_7b_requires_confirmation(self):
        self.assertEqual(validate_chat_model("qwen2.5:0.5b").role, "fast_assistant")
        self.assertEqual(validate_chat_model("qwen2.5:3b").min_ram_gb, 2.5)
        with self.assertRaises(ConfirmationRequiredError):
            validate_chat_model("qwen2.5-coder:7b", is_explicit_confirmation=False)
        spec_7b = validate_chat_model("qwen2.5-coder:7b", is_explicit_confirmation=True)
        self.assertEqual(spec_7b.min_ram_gb, 4.0)

    def test_02_hybrid_model_router_and_admission_stepdown(self):
        fake_rm = MagicMock()
        fake_rm.check_inference_admission = MagicMock(return_value=(True, None))
        catalog = [
            {"name": "gemma3:1b", "is_installed": True},
            {"name": "qwen2.5:0.5b", "is_installed": True},
            {"name": "qwen2.5-coder:1.5b", "is_installed": True},
            {"name": "qwen2.5:3b", "is_installed": True},
        ]

        code_pick = recommend_model_route(
            prompt="Debug this TypeScript function in router.py",
            catalog_models=catalog,
            auto_routing=True,
            resource_mgr=fake_rm,
        )
        self.assertEqual(code_pick["selected_model"], "qwen2.5-coder:1.5b")
        self.assertEqual(code_pick["route_category"], "coding")

        # Manual override respected cleanly
        manual_pick = recommend_model_route(
            prompt="Debug python",
            catalog_models=catalog,
            current_model="qwen2.5:3b",
            auto_routing=False,
            resource_mgr=fake_rm,
        )
        self.assertEqual(manual_pick["selected_model"], "qwen2.5:3b")
        self.assertEqual(manual_pick["route_category"], "manual")

        # Admission rejection on 3B steps down cleanly to Gemma 3:1B (never bypasses)
        rm_tight = MagicMock()
        rm_tight.check_inference_admission = MagicMock(
            side_effect=lambda min_ram_override_gb=2.0: (
                min_ram_override_gb <= 2.0,
                "Low RAM" if min_ram_override_gb > 2.0 else None,
            )
        )
        stepdown = recommend_model_route(
            prompt="Compare architecture tradeoffs step by step in detail",
            catalog_models=catalog,
            auto_routing=True,
            resource_mgr=rm_tight,
        )
        self.assertEqual(stepdown["selected_model"], "gemma3:1b")

        # Endpoint /api/ai/route-decision works under X-NEXUS-Token
        res = self.client.post(
            "/api/ai/route-decision",
            json={"prompt": "Write def hello(): in python", "auto_routing": True},
        )
        self.assertEqual(res.status_code, 200)
        self.assertIn("selected_model", res.json())
        self.assertIn("reason", res.json())

    def test_03_custom_app_allowlist_add_launch_and_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake_exe = Path(tmp) / "CustomDemo.exe"
            fake_exe.write_bytes(b"MZ")
            bad_bat = Path(tmp) / "evil.bat"
            bad_bat.write_text("echo hi", encoding="utf-8")

            # Scripts (.bat) must be rejected cleanly
            bad_res = self.client.post(
                "/api/actions/allowlist/add",
                json={"display_name": "EvilBat", "executable_path": str(bad_bat)},
            )
            self.assertEqual(bad_res.status_code, 400)

            # Valid .exe succeeds and appears in /api/actions/allowlist
            ok_res = self.client.post(
                "/api/actions/allowlist/add",
                json={"display_name": "Custom Demo", "executable_path": str(fake_exe), "aliases": ["demotool"]},
            )
            self.assertEqual(ok_res.status_code, 200)
            app_id = ok_res.json()["id"]

            listed = self.client.get("/api/actions/allowlist").json()
            self.assertTrue(any(c["id"] == app_id for c in listed.get("custom_apps", [])))

            # Launching via Level 2 router works with mocked Popen
            with patch("app.services.actions.subprocess.Popen") as popen_mock:
                launch_res = self.client.post(
                    "/api/actions/route",
                    json={"message": "open demotool", "input_source": "user_typed"},
                )
                self.assertEqual(launch_res.status_code, 200)
                self.assertTrue(launch_res.json()["executed"])
                self.assertEqual(launch_res.json()["reply"], "Opened Custom Demo.")
                self.assertEqual(popen_mock.call_args.args[0], [str(fake_exe.resolve())])

            del_res = self.client.delete(f"/api/actions/allowlist/{app_id}")
            self.assertEqual(del_res.status_code, 200)

    def test_04_custom_dropped_gguf_and_ollama_models_auto_discovered(self):
        import asyncio
        import json as _json
        from app.services.ai.embedded import EmbeddedLlamaProvider
        from app.services.ai.registry import build_custom_model_spec

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            fake_bin = root / "llama-server.exe"
            fake_bin.write_bytes(b"MZ")
            models_dir = root / "models"
            models_dir.mkdir()
            custom_gguf = models_dir / "Llama-3.2-3B-Q4.gguf"
            custom_gguf.write_bytes(b"GGUF\x03\x00\x00\x00weights")

            ollama_dir = root / "ollama"
            man_dir = ollama_dir / "manifests" / "registry.ollama.ai" / "library" / "deepseek-r1"
            blobs_dir = ollama_dir / "blobs"
            man_dir.mkdir(parents=True)
            blobs_dir.mkdir(parents=True)
            digest = "sha256:" + ("c" * 64)
            (blobs_dir / digest.replace(":", "-")).write_bytes(b"GGUF\x03\x00\x00\x00deepseek")
            (man_dir / "1.5b").write_text(
                _json.dumps({"layers": [{"mediaType": "application/vnd.ollama.image.model", "digest": digest}]}),
                encoding="utf-8",
            )

            emb = EmbeddedLlamaProvider(binary_path=fake_bin, models_dir=models_dir, ollama_models_dir=ollama_dir)
            cat = asyncio.run(emb.get_catalog_status())
            names = {m["name"]: m for m in cat["models"]}

            self.assertIn("gguf:Llama-3.2-3B-Q4", names)
            self.assertTrue(names["gguf:Llama-3.2-3B-Q4"]["is_installed"])
            self.assertTrue(names["gguf:Llama-3.2-3B-Q4"]["is_chat_allowed"])
            self.assertIn("deepseek-r1:1.5b", names)
            self.assertTrue(names["deepseek-r1:1.5b"]["is_installed"])

            # Switching to user-dropped GGUF succeeds cleanly
            sw = asyncio.run(emb.switch_model("gguf:Llama-3.2-3B-Q4"))
            self.assertEqual(sw["selected_model"], "gguf:Llama-3.2-3B-Q4")

            # Heavy custom models (>= 2.2 GB) automatically require explicit confirmation
            heavy_spec = build_custom_model_spec("gguf:Mixtral-8x7B", size_gb=4.5)
            self.assertTrue(heavy_spec.requires_confirmation)
            self.assertEqual(heavy_spec.min_ram_gb, 4.0)

            # Un-downloaded model names still fail cleanly
            with self.assertRaises(ValueError):
                asyncio.run(emb.switch_model("nonexistent:99b"))

    def test_05_hardware_adaptive_tiers_and_capabilities(self):
        from app.services.resource_mgr import ResourceManager

        self.assertEqual(ResourceManager.detect_hardware_tier(8.0, 3.0)["hardware_tier"], "compact")
        self.assertEqual(ResourceManager.detect_hardware_tier(16.0, 5.0)["hardware_tier"], "balanced")
        ws = ResourceManager.detect_hardware_tier(32.0, 14.0)
        self.assertEqual(ws["hardware_tier"], "workstation")
        self.assertTrue(ws["allows_heavy_auto"])

        # Workstation PCs automatically unlock 7B coding tier when headroom is plentiful
        ws_rm = MagicMock()
        ws_rm.sample_metrics = MagicMock(return_value={"ram_total_gb": 32.0, "ram_available_gb": 14.0, "cpu_percent": 15.0})
        ws_rm.check_inference_admission = MagicMock(return_value=(True, None))
        catalog = [
            {"name": "gemma3:1b", "is_installed": True},
            {"name": "qwen2.5-coder:1.5b", "is_installed": True},
            {"name": "qwen2.5-coder:7b", "is_installed": True},
        ]
        ws_pick = recommend_model_route(
            prompt="Refactor this TypeScript module cleanly",
            catalog_models=catalog,
            auto_routing=True,
            resource_mgr=ws_rm,
        )
        self.assertEqual(ws_pick["selected_model"], "qwen2.5-coder:7b")
        self.assertEqual(ws_pick["hardware_tier"], "workstation")
        self.assertIn("coding", ws_pick["capabilities"])

        cat = self.client.get("/api/ai/catalog").json()
        self.assertTrue(all("capabilities" in m for m in cat["models"]))

    def test_06_unified_catalog_merges_backend_models_even_when_ollama_online(self):
        """Models pasted in backend/models/*.gguf must stay usable even when Ollama is running."""
        from app.api.ai_provider import factory

        ollama_only = {
            "ollama_available": True,
            "residency_verified": True,
            "residency_error": None,
            "selected_model": "gemma3:1b",
            "nexus_managed_model": None,
            "is_generating": False,
            "active_generation_model": None,
            "models": [
                {
                    "name": "gemma3:1b",
                    "display_name": "Gemma 3:1B",
                    "role": "default_assistant",
                    "role_label": "General Assistant (Default)",
                    "is_chat_allowed": True,
                    "requires_confirmation": False,
                    "min_ram_gb": 2.0,
                    "is_experimental": False,
                    "warning_message": None,
                    "capabilities": ["fast_chat", "general_chat", "low_ram"],
                    "is_installed": True,
                    "size_gb": 0.75,
                    "parameter_size": "1B",
                    "is_resident": False,
                    "is_loaded": False,
                    "ownership": None,
                    "is_selected": True,
                    "provider": "ollama",
                    "is_mock": False,
                },
                {
                    "name": "qwen2.5:3b",
                    "display_name": "Qwen 2.5:3B",
                    "role": "general_reasoning",
                    "role_label": "Balanced 3B Assistant",
                    "is_chat_allowed": True,
                    "requires_confirmation": False,
                    "min_ram_gb": 2.5,
                    "is_experimental": False,
                    "warning_message": None,
                    "capabilities": ["reasoning", "structured_json", "balanced"],
                    "is_installed": False,
                    "size_gb": None,
                    "parameter_size": "",
                    "is_resident": False,
                    "is_loaded": False,
                    "ownership": None,
                    "is_selected": False,
                    "provider": "ollama",
                    "is_mock": False,
                },
            ],
        }
        embed_only = {
            "ollama_available": False,
            "embedded_available": True,
            "residency_verified": True,
            "residency_error": None,
                    "selected_model": "gemma3:1b",
            "nexus_managed_model": None,
            "is_generating": False,
            "active_generation_model": None,
            "models": [
                {
                    "name": "qwen2.5:3b",
                    "display_name": "Qwen 2.5:3B",
                    "role": "general_reasoning",
                    "role_label": "Balanced 3B Assistant",
                    "is_chat_allowed": True,
                    "requires_confirmation": False,
                    "min_ram_gb": 2.5,
                    "is_experimental": False,
                    "warning_message": None,
                    "capabilities": ["reasoning", "structured_json", "balanced"],
                    "is_installed": True,
                    "size_gb": 1.8,
                    "parameter_size": "",
                    "is_resident": False,
                    "is_loaded": False,
                    "ownership": None,
                    "is_selected": False,
                    "provider": "embedded",
                    "is_mock": False,
                },
                {
                    "name": "gguf:CustomDrop",
                    "display_name": "CustomDrop",
                    "role": "custom_local",
                    "role_label": "Custom Local GGUF (1.20 GB)",
                    "is_chat_allowed": True,
                    "requires_confirmation": False,
                    "min_ram_gb": 2.0,
                    "is_experimental": False,
                    "warning_message": None,
                    "capabilities": ["fast_chat", "low_ram"],
                    "is_installed": True,
                    "size_gb": 1.2,
                    "parameter_size": "",
                    "is_resident": False,
                    "is_loaded": False,
                    "ownership": None,
                    "is_selected": False,
                    "provider": "embedded",
                    "is_mock": False,
                },
            ],
        }

        with patch.object(factory.ollama_provider, "is_available", return_value=True), \
             patch.object(factory.embedded_provider, "is_available", return_value=True), \
             patch.object(factory.ollama_provider, "list_models", return_value=[{"name": "gemma3:1b"}]), \
             patch.object(factory.ollama_provider, "get_catalog_status", return_value=ollama_only), \
             patch.object(factory.embedded_provider, "get_catalog_status", return_value=embed_only), \
             patch.object(factory.embedded_provider, "_resolve_model", return_value=Path("fake.gguf")), \
             patch.object(factory.embedded_provider, "switch_model", return_value={"success": True, "selected_model": "qwen2.5:3b", "provider": "embedded"}) as emb_sw:
            cat = self.client.get("/api/ai/catalog").json()
            by_name = {m["name"]: m for m in cat["models"]}
            self.assertTrue(by_name["qwen2.5:3b"]["is_installed"])
            self.assertEqual(by_name["qwen2.5:3b"]["provider"], "embedded")
            self.assertIn("gguf:CustomDrop", by_name)

            sw = self.client.post("/api/ai/switch", json={"model_name": "qwen2.5:3b"})
            self.assertEqual(sw.status_code, 200)
            self.assertEqual(sw.json()["provider"], "embedded")
            emb_sw.assert_called_once()
