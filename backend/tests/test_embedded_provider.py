"""
Offline Unit & Integration Tests for EmbeddedLlamaProvider (`llama-server.exe`).
Verifies GGUF resolution, passive availability checks, single-child PID lifecycle,
OpenAI SSE streaming translation, coordinator locking + abort cleanup, and factory routing
without launching real inference binaries or downloading models.
"""
import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.ai.coordinator import SharedGenerationCoordinator
from app.services.ai.embedded import EmbeddedLlamaProvider, resolve_local_gguf_path
from app.services.ai.factory import AIProviderFactory
from app.services.ai.registry import ConfirmationRequiredError


class _FakePopen:
    def __init__(self, pid: int = 4242):
        self.pid = pid
        self.returncode = None
        self.terminated = False
        self.killed = False

    def poll(self):
        return self.returncode

    def terminate(self):
        self.terminated = True
        self.returncode = 0

    def kill(self):
        self.killed = True
        self.returncode = -9

    def wait(self, timeout=None):
        if self.returncode is None:
            self.returncode = 0
        return self.returncode


class _FakeAsyncResponse:
    def __init__(self, status_code: int = 200, json_data=None, lines=None, text: str = ""):
        self.status_code = status_code
        self._json_data = json_data or {}
        self._lines = lines or []
        self.text = text

    def json(self):
        return self._json_data

    async def aiter_lines(self):
        for line in self._lines:
            yield line

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


class TestGGUFResolver(unittest.TestCase):
    def test_resolves_explicit_models_dir_gguf_and_rejects_bad_magic(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            models_dir = root / "models"
            ollama_dir = root / "ollama"
            models_dir.mkdir()

            bad_file = models_dir / "gemma3-1b.gguf"
            bad_file.write_bytes(b"NOT_GGUF_DATA")
            self.assertIsNone(
                resolve_local_gguf_path("gemma3:1b", models_dir=models_dir, ollama_models_dir=ollama_dir)
            )

            bad_file.write_bytes(b"GGUF\x03\x00\x00\x00testweights")
            resolved = resolve_local_gguf_path("gemma3:1b", models_dir=models_dir, ollama_models_dir=ollama_dir)
            self.assertEqual(resolved, bad_file)

    def test_resolves_ollama_manifest_and_verifies_gguf_header(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            models_dir = root / "models"
            ollama_dir = root / "ollama"
            manifest_dir = ollama_dir / "manifests" / "registry.ollama.ai" / "library" / "gemma3"
            blobs_dir = ollama_dir / "blobs"
            manifest_dir.mkdir(parents=True)
            blobs_dir.mkdir(parents=True)

            digest = "sha256:" + ("a" * 64)
            manifest_path = manifest_dir / "1b"
            manifest_path.write_text(
                json.dumps({
                    "layers": [
                        {
                            "mediaType": "application/vnd.ollama.image.model",
                            "digest": digest,
                            "size": 128,
                        }
                    ]
                }),
                encoding="utf-8",
            )

            blob_path = blobs_dir / ("sha256-" + ("a" * 64))
            blob_path.write_bytes(b"INVALID")
            self.assertIsNone(
                resolve_local_gguf_path("gemma3:1b", models_dir=models_dir, ollama_models_dir=ollama_dir)
            )

            blob_path.write_bytes(b"GGUF\x03\x00\x00\x00payload")
            resolved = resolve_local_gguf_path("gemma3:1b", models_dir=models_dir, ollama_models_dir=ollama_dir)
            self.assertEqual(resolved, blob_path)


class TestEmbeddedProviderLifecycle(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.models_dir = self.root / "models"
        self.ollama_dir = self.root / "ollama"
        self.models_dir.mkdir()
        self.ollama_dir.mkdir()

        self.bin_path = self.root / "bin" / "llama-server.exe"
        self.bin_path.parent.mkdir()
        self.bin_path.write_bytes(b"MZ_FAKE_BINARY")

        (self.models_dir / "gemma3-1b.gguf").write_bytes(b"GGUF\x03\x00\x00\x00gemma")
        (self.models_dir / "qwen2.5-coder-1.5b.gguf").write_bytes(b"GGUF\x03\x00\x00\x00qwen")

        self.coordinator = SharedGenerationCoordinator()
        self.provider = EmbeddedLlamaProvider(
            base_url="http://127.0.0.1:11435",
            binary_path=self.bin_path,
            models_dir=self.models_dir,
            ollama_models_dir=self.ollama_dir,
            coordinator=self.coordinator,
            startup_timeout_sec=2.0,
        )

    async def asyncTearDown(self):
        await self.provider.shutdown()
        self._tmp.cleanup()

    def test_rejects_non_loopback_endpoint(self):
        with self.assertRaises(ValueError):
            EmbeddedLlamaProvider(base_url="http://0.0.0.0:11435")

    async def test_is_available_is_passive_and_never_spawns(self):
        with patch("app.services.ai.embedded.subprocess.Popen") as popen_mock:
            self.assertTrue(await self.provider.is_available())
            popen_mock.assert_not_called()

        missing_bin_provider = EmbeddedLlamaProvider(
            binary_path=self.root / "missing.exe",
            models_dir=self.models_dir,
            ollama_models_dir=self.ollama_dir,
        )
        self.assertFalse(await missing_bin_provider.is_available())

    async def test_load_swap_unload_and_shutdown_lifecycle(self):
        spawned_cmds = []
        procs = []

        def fake_popen(cmd, **kwargs):
            spawned_cmds.append(cmd)
            proc = _FakePopen(pid=5000 + len(procs))
            procs.append(proc)
            return proc

        mock_client = MagicMock()
        mock_client.get = AsyncMock(return_value=_FakeAsyncResponse(status_code=200))
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=False)

        with patch("app.services.ai.embedded.subprocess.Popen", side_effect=fake_popen), \
             patch("app.services.ai.embedded.httpx.AsyncClient", return_value=mock_client):
            res1 = await self.provider.load_model("gemma3:1b")
            self.assertTrue(res1["success"])
            self.assertEqual(res1["loaded_model"], "gemma3:1b")
            self.assertEqual(self.provider.loaded_model, "gemma3:1b")
            self.assertEqual(len(procs), 1)
            self.assertIn("--no-webui", spawned_cmds[0])
            self.assertIn("127.0.0.1", spawned_cmds[0])
            self.assertIn("11435", spawned_cmds[0])

            # Swapping to another model must terminate first child before spawning second
            res2 = await self.provider.load_model("qwen2.5-coder:1.5b")
            self.assertTrue(res2["success"])
            self.assertEqual(self.provider.loaded_model, "qwen2.5-coder:1.5b")
            self.assertEqual(len(procs), 2)
            self.assertTrue(procs[0].terminated)
            self.assertFalse(procs[1].terminated)

            # Unloading wrong model leaves active child untouched
            self.assertFalse(await self.provider.unload_model("gemma3:1b"))
            self.assertFalse(procs[1].terminated)

            # Unloading active model terminates child cleanly
            self.assertTrue(await self.provider.unload_model("qwen2.5-coder:1.5b"))
            self.assertTrue(procs[1].terminated)
            self.assertIsNone(self.provider.loaded_model)

    async def test_switch_model_requires_phi4_confirmation(self):
        with self.assertRaises(ConfirmationRequiredError):
            await self.provider.switch_model("phi4-mini:latest", is_explicit_confirmation=False)


class TestEmbeddedInferenceAndLocks(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.models_dir = self.root / "models"
        self.ollama_dir = self.root / "ollama"
        self.models_dir.mkdir()
        self.ollama_dir.mkdir()

        self.bin_path = self.root / "llama-server.exe"
        self.bin_path.write_bytes(b"MZ_FAKE")
        (self.models_dir / "gemma3-1b.gguf").write_bytes(b"GGUF\x03\x00\x00\x00gemma")

        self.coordinator = SharedGenerationCoordinator()
        self.provider = EmbeddedLlamaProvider(
            base_url="http://127.0.0.1:11435",
            binary_path=self.bin_path,
            models_dir=self.models_dir,
            ollama_models_dir=self.ollama_dir,
            coordinator=self.coordinator,
            startup_timeout_sec=2.0,
        )

    async def asyncTearDown(self):
        await self.provider.shutdown()
        self._tmp.cleanup()

    async def test_generate_and_concurrent_lock(self):
        proc = _FakePopen(pid=6001)
        mock_client = MagicMock()
        mock_client.get = AsyncMock(return_value=_FakeAsyncResponse(status_code=200))
        mock_client.post = AsyncMock(
            return_value=_FakeAsyncResponse(
                status_code=200,
                json_data={
                    "choices": [{"message": {"content": "Hello from embedded GGUF."}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                    "timings": {"predicted_per_second": 24.5},
                },
            )
        )
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=False)

        with patch("app.services.ai.embedded.subprocess.Popen", return_value=proc), \
             patch("app.services.ai.embedded.httpx.AsyncClient", return_value=mock_client):
            result = await self.provider.generate_response(
                [{"role": "user", "content": "Hi"}],
                model_name="gemma3:1b",
            )
            self.assertEqual(result["provider"], "embedded")
            self.assertFalse(result["is_mock_response"])
            self.assertEqual(result["reply"], "Hello from embedded GGUF.")
            self.assertEqual(result["usage"]["tokens_per_second"], 24.5)
            self.assertFalse(self.coordinator.is_locked)

            # While coordinator is locked by another provider, embedded must refuse
            await self.coordinator.acquire("ollama", "gemma3:1b")
            try:
                with self.assertRaises(RuntimeError):
                    await self.provider.generate_response(
                        [{"role": "user", "content": "Blocked"}],
                        model_name="gemma3:1b",
                    )
            finally:
                self.coordinator.release()

    async def test_stream_response_translation_and_abort_releases_lock(self):
        proc = _FakePopen(pid=6002)
        sse_lines = [
            'data: {"choices": [{"delta": {"content": "Hello"}}]}',
            'data: {"choices": [{"delta": {"content": " world"}}]}',
            'data: [DONE]',
        ]

        mock_client = MagicMock()
        mock_client.get = AsyncMock(return_value=_FakeAsyncResponse(status_code=200))
        mock_client.stream = MagicMock(return_value=_FakeAsyncResponse(status_code=200, lines=sse_lines))
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=False)

        with patch("app.services.ai.embedded.subprocess.Popen", return_value=proc), \
             patch("app.services.ai.embedded.httpx.AsyncClient", return_value=mock_client):
            chunks = []
            async for item in self.provider.stream_response(
                [{"role": "user", "content": "Stream"}],
                model_name="gemma3:1b",
            ):
                chunks.append(item)

            self.assertEqual([c["token"] for c in chunks], ["Hello", " world", ""])
            self.assertTrue(chunks[-1]["done"])
            self.assertEqual(chunks[-1]["provider"], "embedded")
            self.assertFalse(self.coordinator.is_locked)

            # Mid-stream abort via aclose() must release coordinator lock
            gen = self.provider.stream_response(
                [{"role": "user", "content": "Abort"}],
                model_name="gemma3:1b",
            )
            first = await anext(gen)
            self.assertEqual(first["token"], "Hello")
            self.assertTrue(self.coordinator.is_locked)
            await gen.aclose()
            self.assertFalse(self.coordinator.is_locked)


class TestFactoryEmbeddedMode(unittest.IsolatedAsyncioTestCase):
    async def test_factory_auto_prefers_ollama_then_embedded_then_mock(self):
        factory = AIProviderFactory(default_mode="auto")

        # 1. Explicit embedded mode
        factory.set_mode("embedded")
        self.assertIs(await factory.get_active_provider(), factory.embedded_provider)

        # 2. Auto routing: Ollama off + Embedded on -> Embedded
        factory.set_mode("auto")
        with patch.object(factory.ollama_provider, "is_available", AsyncMock(return_value=False)), \
             patch.object(factory.ollama_provider, "get_version", AsyncMock(return_value=None)), \
             patch.object(factory.embedded_provider, "is_available", AsyncMock(return_value=True)):
            active = await factory.get_active_provider()
            self.assertEqual(active.provider_id, "embedded")
            status = await factory.get_status()
            self.assertTrue(status["embedded_available"])
            self.assertFalse(status["is_mock_fallback"])

        # 3. Auto routing: Ollama off + Embedded off -> Mock fallback
        with patch.object(factory.ollama_provider, "is_available", AsyncMock(return_value=False)), \
             patch.object(factory.ollama_provider, "get_version", AsyncMock(return_value=None)), \
             patch.object(factory.embedded_provider, "is_available", AsyncMock(return_value=False)):
            active = await factory.get_active_provider()
            self.assertEqual(active.provider_id, "mock")
            status = await factory.get_status()
            self.assertFalse(status["embedded_available"])
            self.assertTrue(status["is_mock_fallback"])

        # 4. Auto routing: Ollama on -> Ollama wins over Embedded
        with patch.object(factory.ollama_provider, "is_available", AsyncMock(return_value=True)), \
             patch.object(factory.ollama_provider, "get_version", AsyncMock(return_value="0.6.0")), \
             patch.object(factory.embedded_provider, "is_available", AsyncMock(return_value=True)):
            active = await factory.get_active_provider()
            self.assertEqual(active.provider_id, "ollama")


if __name__ == "__main__":
    unittest.main()
