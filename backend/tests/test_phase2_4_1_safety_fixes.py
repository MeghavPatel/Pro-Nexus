"""
Regression tests for NEXUS Phase 2.4.1 Approved Targeted Safety Fixes:
1. Resource telemetry fail-closed behavior (RAM failure, CPU failure, missing baseline, malformed metrics).
2. Ollama /api/ps ownership inspection fail-closed behavior (timeout, refusal, HTTP error, malformed JSON).
3. Legacy POST /api/ai/load security enforcement.
4. Authoritative proxy ownership state across switching and shutdown.
"""
import unittest
import sys
import os
import json
import math
import socket
import urllib.error
import asyncio
from unittest.mock import patch, MagicMock, AsyncMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.isolation import IsolatedNexusDB, create_test_client
from app.main import app
from app.services.resource_mgr import ResourceManager
from app.services.ai.ollama import OllamaAIProvider, OwnershipInspectionError
from app.services.ai.factory import AIProviderFactory
from app.api.ai_provider import provider as api_proxy


class TestPhase241SafetyFixes(unittest.TestCase):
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
        self.factory.ollama_provider._ownership_initialized = False
        self.factory.ollama_provider._pre_existing_models = set()
        self.factory.ollama_provider._nexus_managed_model = None
        self.factory.mock_provider._loaded_model = None
        for p in (self.factory.ollama_provider, self.factory.mock_provider):
            p._is_generating = False
            p._active_generation_model = None
            if p._generation_lock.locked():
                p._generation_lock.release()

    # -------------------------------------------------------------
    # 1. Fail-Closed Resource Telemetry Tests
    # -------------------------------------------------------------
    def test_ram_telemetry_failure_fails_closed(self):
        """GlobalMemoryStatusEx failure must return None (never fabricated 8.0 GB) and reject admission."""
        mgr = ResourceManager(prime_cpu_baseline=False)
        mgr._last_system_times = (100, 200, 200)

        with patch("ctypes.windll.kernel32.GlobalMemoryStatusEx", return_value=0):
            self.assertIsNone(mgr._get_ram_info())

        with patch.object(mgr, "_get_ram_info", return_value=None):
            with patch.object(mgr, "_get_system_cpu", return_value=15.0):
                metrics = mgr.sample_metrics()
                self.assertFalse(metrics["telemetry_available"])
                self.assertIsNone(metrics["ram_available_gb"])
                admitted, reason = mgr.check_inference_admission()
                self.assertFalse(admitted)
                self.assertIn("unavailable", reason.lower())

    def test_cpu_telemetry_failure_fails_closed(self):
        """GetSystemTimes failure must return None (never fabricated 0.0%) and reject admission."""
        mgr = ResourceManager(prime_cpu_baseline=False)

        with patch("ctypes.windll.kernel32.GetSystemTimes", return_value=0):
            self.assertIsNone(mgr._get_system_cpu())

        with patch.object(mgr, "_get_ram_info", return_value={"total_gb": 16.0, "avail_gb": 8.0, "used_gb": 8.0, "load_percent": 50.0}):
            with patch.object(mgr, "_get_system_cpu", return_value=None):
                metrics = mgr.sample_metrics()
                self.assertFalse(metrics["telemetry_available"])
                self.assertIsNone(metrics["cpu_percent"])
                admitted, reason = mgr.check_inference_admission()
                self.assertFalse(admitted)
                self.assertIn("unavailable", reason.lower())

    def test_missing_first_cpu_sample_fails_closed(self):
        """First CPU sample without baseline must return None and reject inference admission."""
        mgr = ResourceManager(prime_cpu_baseline=False)
        self.assertIsNone(mgr._last_system_times)

        metrics = mgr.sample_metrics()
        self.assertIsNone(metrics["cpu_percent"])
        self.assertFalse(metrics["telemetry_available"])

        # Subsequent call with _last_system_times reset simulates missing baseline
        mgr._last_system_times = None
        admitted, reason = mgr.check_inference_admission()
        self.assertFalse(admitted)
        self.assertIn("unavailable", reason.lower())

    def test_malformed_telemetry_fails_closed(self):
        """NaN, negative, boolean, or structurally malformed metrics must reject admission."""
        bad_payloads = [
            {"cpu_percent": float("nan"), "ram_available_gb": 6.0},
            {"cpu_percent": -1.0, "ram_available_gb": 6.0},
            {"cpu_percent": 20.0, "ram_available_gb": -2.0},
            {"cpu_percent": True, "ram_available_gb": 6.0},
            {"cpu_percent": "bad", "ram_available_gb": 6.0},
            {"cpu_percent": 15.0, "ram_available_gb": 8.0, "telemetry_available": False},
        ]
        for payload in bad_payloads:
            with patch.object(self.resource_mgr, "sample_metrics", return_value=payload):
                admitted, _ = self.resource_mgr.check_inference_admission()
                self.assertFalse(admitted, f"Malformed payload should be rejected: {payload}")

    def test_valid_telemetry_admits_within_limits(self):
        """Normal valid telemetry within CPU/RAM limits admits inference cleanly."""
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 22.0,
            "ram_available_gb": 5.5,
            "telemetry_available": True,
        }):
            admitted_gemma, _ = self.resource_mgr.check_inference_admission()
            self.assertTrue(admitted_gemma)
            admitted_phi4, _ = self.resource_mgr.check_inference_admission(min_ram_override_gb=4.0)
            self.assertTrue(admitted_phi4)

    def test_unavailable_telemetry_blocks_chat_and_does_not_load_model(self):
        """Endpoint rejects request with 429 and never touches provider inference when telemetry fails."""
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": None,
            "ram_available_gb": None,
            "telemetry_available": False,
        }):
            with patch.object(api_proxy, "generate_response") as mock_gen:
                res = self.client.post(
                    "/api/ai/chat",
                    json={"messages": [{"role": "user", "content": "hi"}], "model_name": "gemma3:1b"}
                )
                self.assertEqual(res.status_code, 429)
                mock_gen.assert_not_called()

    # -------------------------------------------------------------
    # 2. Fail-Closed Ollama Ownership Inspection Tests
    # -------------------------------------------------------------
    def test_inspect_running_models_empty_vs_external_and_failures(self):
        """Distinguish empty /api/ps from external models and raise OwnershipInspectionError on errors."""
        provider = OllamaAIProvider()

        async def _run():
            with patch.object(provider, "is_available", return_value=True):
                # 1. Valid empty /api/ps -> []
                with patch("urllib.request.urlopen") as mock_open:
                    resp = MagicMock()
                    resp.status = 200
                    resp.read.return_value = b'{"models": []}'
                    mock_open.return_value.__enter__.return_value = resp
                    self.assertEqual(await provider.inspect_running_models(), [])

                # 2. Valid external resident model -> classified external_unowned
                with patch("urllib.request.urlopen") as mock_open:
                    resp = MagicMock()
                    resp.status = 200
                    resp.read.return_value = json.dumps({"models": [{"name": "phi4-mini:latest", "size_vram": 0}]}).encode()
                    mock_open.return_value.__enter__.return_value = resp
                    running = await provider.inspect_running_models()
                    self.assertEqual(len(running), 1)
                    self.assertEqual(running[0]["ownership"], "external_unowned")

                # 3. Timeout -> OwnershipInspectionError
                with patch("urllib.request.urlopen", side_effect=socket.timeout("timed out")):
                    with self.assertRaises(OwnershipInspectionError):
                        await provider.inspect_running_models()

                # 4. Connection refused -> OwnershipInspectionError
                with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("Connection refused")):
                    with self.assertRaises(OwnershipInspectionError):
                        await provider.inspect_running_models()

                # 5. HTTP error (500) -> OwnershipInspectionError
                with patch("urllib.request.urlopen") as mock_open:
                    resp = MagicMock()
                    resp.status = 500
                    mock_open.return_value.__enter__.return_value = resp
                    with self.assertRaises(OwnershipInspectionError):
                        await provider.inspect_running_models()

                # 6. Malformed JSON or invalid structure -> OwnershipInspectionError
                for bad_bytes in (b"not-json", b'{"unexpected": 1}'):
                    with patch("urllib.request.urlopen") as mock_open:
                        resp = MagicMock()
                        resp.status = 200
                        resp.read.return_value = bad_bytes
                        mock_open.return_value.__enter__.return_value = resp
                        with self.assertRaises(OwnershipInspectionError):
                            await provider.inspect_running_models()

        asyncio.run(_run())

    def test_ownership_inspection_failure_aborts_model_switch(self):
        """If /api/ps inspection fails during switch_model, abort without unloading or switching."""
        provider = OllamaAIProvider()
        provider._nexus_managed_model = "gemma3:1b"
        provider._selected_model = "gemma3:1b"

        async def _run():
            with patch.object(provider, "is_available", return_value=True):
                with patch.object(provider, "list_models", return_value=[{"name": "gemma3:1b"}, {"name": "qwen2.5-coder:1.5b"}]):
                    with patch.object(provider, "inspect_running_models", side_effect=OwnershipInspectionError("ps failed")):
                        with patch.object(provider, "unload_model") as mock_unload:
                            with self.assertRaises(OwnershipInspectionError):
                                await provider.switch_model("qwen2.5-coder:1.5b")
                            mock_unload.assert_not_called()
                            self.assertEqual(provider.selected_model, "gemma3:1b")
                            self.assertEqual(provider.loaded_model, "gemma3:1b")

        asyncio.run(_run())

    # -------------------------------------------------------------
    # 3. Legacy POST /api/ai/load Security Tests
    # -------------------------------------------------------------
    def test_legacy_load_endpoint_enforces_validation_admission_and_lock(self):
        """POST /api/ai/load enforces allowlist, Phi-4 gate, RAM gate, generation lock, and Ollama refusal."""
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 15.0,
            "ram_available_gb": 6.0,
            "telemetry_available": True,
        }):
            # Unknown model -> 400
            r_bad = self.client.post("/api/ai/load", json={"model_name": "evil:latest"})
            self.assertEqual(r_bad.status_code, 400)

            # Embedding model -> 400
            r_emb = self.client.post("/api/ai/load", json={"model_name": "nomic-embed-text:latest"})
            self.assertEqual(r_emb.status_code, 400)

            # Unconfirmed Phi-4 -> 403
            r_phi_unconf = self.client.post("/api/ai/load", json={"model_name": "phi4-mini:latest", "is_explicit_confirmation": False})
            self.assertEqual(r_phi_unconf.status_code, 403)

            # Active generation lock -> 409
            self.factory.mock_provider._is_generating = True
            self.factory.mock_provider._active_generation_model = "gemma3:1b"
            with patch.object(self.factory.ollama_provider, "is_available", return_value=False):
                r_locked = self.client.post("/api/ai/load", json={"model_name": "qwen2.5-coder:1.5b"})
                self.assertEqual(r_locked.status_code, 409)
            self.factory.mock_provider._is_generating = False
            self.factory.mock_provider._active_generation_model = None

            # When Ollama is active, explicit preload is disabled -> never lies with success: True
            with patch.object(self.factory.ollama_provider, "is_available", return_value=True):
                r_ollama = self.client.post("/api/ai/load", json={"model_name": "gemma3:1b"})
                self.assertEqual(r_ollama.status_code, 400)

            # Valid mock load succeeds after passing all gates
            with patch.object(self.factory.ollama_provider, "is_available", return_value=False):
                r_ok = self.client.post("/api/ai/load", json={"model_name": "qwen2.5-coder:1.5b"})
                self.assertEqual(r_ok.status_code, 200)
                self.assertEqual(r_ok.json()["loaded_model"], "qwen2.5-coder:1.5b")

        # Phi-4 with low RAM (< 4.0 GB) -> 429
        with patch.object(self.resource_mgr, "sample_metrics", return_value={
            "cpu_percent": 15.0,
            "ram_available_gb": 3.0,
            "telemetry_available": True,
        }):
            r_phi_ram = self.client.post("/api/ai/load", json={"model_name": "phi4-mini:latest", "is_explicit_confirmation": True})
            self.assertEqual(r_phi_ram.status_code, 429)

    # -------------------------------------------------------------
    # 4. Authoritative Proxy Ownership & Shutdown Tests
    # -------------------------------------------------------------
    def test_proxy_loaded_model_authoritative_gemma_to_qwen_switch_and_shutdown(self):
        """
        Switching Gemma -> Qwen must update authoritative loaded_model without stale proxy state,
        and shutdown must unload Qwen (not stale Gemma, and never external models).
        """
        ollama_p = self.factory.ollama_provider

        async def _run():
            with patch.object(ollama_p, "is_available", return_value=True):
                # 1. Start with NEXUS-managed gemma3:1b
                with patch.object(ollama_p, "inspect_running_models", return_value=[]):
                    await ollama_p._ensure_ownership_checked("gemma3:1b")
                self.assertEqual(api_proxy.loaded_model, "gemma3:1b")

                # 2. Switch to qwen2.5-coder:1.5b via stream_response / _ensure_ownership_checked
                with patch.object(ollama_p, "inspect_running_models", return_value=[{"name": "gemma3:1b", "ownership": "nexus_managed"}]):
                    with patch.object(ollama_p, "unload_model", new_callable=AsyncMock, return_value=True) as mock_unload:
                        await ollama_p._ensure_ownership_checked("qwen2.5-coder:1.5b")
                        mock_unload.assert_called_once_with("gemma3:1b")

                self.assertEqual(api_proxy.loaded_model, "qwen2.5-coder:1.5b")

                # 3. Shutdown must unload qwen2.5-coder:1.5b (the actual active NEXUS model)
                with patch.object(ollama_p, "unload_model", new_callable=AsyncMock, return_value=True) as mock_unload_shutdown:
                    with patch("os.kill"):
                        res = self.client.post("/api/system/shutdown", headers={"X-NEXUS-Confirm": "shutdown"})
                        self.assertEqual(res.status_code, 200)
                        mock_unload_shutdown.assert_called_once_with("qwen2.5-coder:1.5b")

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
