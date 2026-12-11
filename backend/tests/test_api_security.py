"""
Batch 3A Security Tests:
1. Unauthenticated access rejected with 401 on protected routes (missing or wrong X-NEXUS-Token).
2. Ephemeral fail-closed fallback when NEXUS_SESSION_TOKEN is unset.
3. Non-sensitive /api/system/health omits PID and works without token.
4. Shutdown double-gate requires X-NEXUS-Token AND X-NEXUS-Confirm: shutdown.
5. DNS rebinding protection rejects invalid Host headers (403); 'testserver' rejected when NEXUS_TESTING != 1.
6. Strict CORS allows explicit Vite dev origin and packaged 'null' origin, supports OPTIONS preflights
   without X-NEXUS-Token, and blocks foreign origins.
7. Token values are never reflected or leaked in error payloads, and SSE streaming still works unbuffered.
"""
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.isolation import IsolatedNexusDB, create_test_client, get_test_session_token
from app.main import app
import app.api.ai_provider as api_ai_provider


class TestAPISecurity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.anon_client = create_test_client(app, authenticated=False)
        cls.auth_client = create_test_client(app, authenticated=True)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_public_health_succeeds_without_token_and_omits_pid(self):
        """Health check stays available for startup probes without leaking host PID."""
        root = self.anon_client.get("/")
        self.assertEqual(root.status_code, 200)

        health = self.anon_client.get("/api/system/health")
        self.assertEqual(health.status_code, 200)
        data = health.json()
        self.assertEqual(data["status"], "healthy")
        self.assertNotIn("pid", data)

    def test_02_protected_routes_reject_missing_and_invalid_token(self):
        """All sensitive/protected endpoints must reject missing or wrong tokens with HTTP 401."""
        protected_gets = [
            "/api/system/lifecycle",
            "/api/resources/metrics",
            "/api/resources/limits",
            "/api/memory/list",
            "/api/projects/list",
            "/api/ai/status",
            "/api/ai/catalog",
        ]
        for path in protected_gets:
            res_missing = self.anon_client.get(path)
            self.assertEqual(res_missing.status_code, 401, f"Expected 401 on {path} without token")
            self.assertNotIn(get_test_session_token(), res_missing.text)

            bad_token = "wrong-token-abc-123"
            res_wrong = self.anon_client.get(path, headers={"X-NEXUS-Token": bad_token})
            self.assertEqual(res_wrong.status_code, 401, f"Expected 401 on {path} with wrong token")
            self.assertNotIn(bad_token, res_wrong.text)
            self.assertNotIn(get_test_session_token(), res_wrong.text)

        res_post = self.anon_client.post("/api/resources/limits", json={"max_cpu_percent": 75.0})
        self.assertEqual(res_post.status_code, 401)

        res_shutdown = self.anon_client.post(
            "/api/system/shutdown",
            headers={"X-NEXUS-Confirm": "shutdown"},
        )
        self.assertEqual(res_shutdown.status_code, 401)

    def test_03_missing_env_token_fails_closed_ephemerally(self):
        """If NEXUS_SESSION_TOKEN is unset, backend fails closed with ephemeral secret (never open access)."""
        prev = os.environ.pop("NEXUS_SESSION_TOKEN", None)
        try:
            res = self.auth_client.get("/api/resources/limits")
            self.assertEqual(res.status_code, 401)
        finally:
            if prev is not None:
                os.environ["NEXUS_SESSION_TOKEN"] = prev

    def test_04_authenticated_requests_and_sse_streaming_work(self):
        """Valid X-NEXUS-Token grants access across REST and SSE POST /api/ai/stream."""
        res = self.auth_client.get("/api/resources/limits")
        self.assertEqual(res.status_code, 200)

        with patch.object(api_ai_provider.factory.ollama_provider, "is_available", return_value=False):
            with patch.object(api_ai_provider.resource_mgr, "check_inference_admission", return_value=(True, None)):
                stream_res = self.auth_client.post(
                    "/api/ai/stream",
                    json={"messages": [{"role": "user", "content": "Hello"}], "model_name": "gemma3:1b"},
                )
        self.assertEqual(stream_res.status_code, 200)
        self.assertIn("data:", stream_res.text)

    def test_05_shutdown_requires_explicit_confirm_header(self):
        """Shutdown requires BOTH valid X-NEXUS-Token AND X-NEXUS-Confirm: shutdown."""
        res_no_confirm = self.auth_client.post("/api/system/shutdown")
        self.assertEqual(res_no_confirm.status_code, 403)

        res_bad_confirm = self.auth_client.post(
            "/api/system/shutdown",
            headers={"X-NEXUS-Confirm": "yes"},
        )
        self.assertEqual(res_bad_confirm.status_code, 403)

        res_ok = self.auth_client.post(
            "/api/system/shutdown",
            headers={"X-NEXUS-Confirm": "shutdown"},
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.json()["status"], "shutting_down")

    def test_06_host_header_dns_rebinding_protection(self):
        """Reject non-local Host headers even with valid token; disallow testserver outside NEXUS_TESTING=1."""
        res_evil = self.auth_client.get("/api/resources/limits", headers={"Host": "evil.com:8765"})
        self.assertEqual(res_evil.status_code, 403)

        res_local_ip = self.auth_client.get("/api/resources/limits", headers={"Host": "127.0.0.1:8765"})
        self.assertEqual(res_local_ip.status_code, 200)

        res_localhost = self.auth_client.get("/api/resources/limits", headers={"Host": "localhost:8765"})
        self.assertEqual(res_localhost.status_code, 200)

        prev_port = os.environ.get("NEXUS_PORT")
        try:
            os.environ["NEXUS_PORT"] = "51234"
            res_dyn = self.auth_client.get("/api/resources/limits", headers={"Host": "127.0.0.1:51234"})
            self.assertEqual(res_dyn.status_code, 200)
        finally:
            if prev_port is None:
                os.environ.pop("NEXUS_PORT", None)
            else:
                os.environ["NEXUS_PORT"] = prev_port

        prev_testing = os.environ.pop("NEXUS_TESTING", None)
        try:
            res_prod_testserver = self.auth_client.get("/api/resources/limits")
            self.assertEqual(res_prod_testserver.status_code, 403)
        finally:
            if prev_testing is not None:
                os.environ["NEXUS_TESTING"] = prev_testing

    def test_07_cors_preflight_and_origin_enforcement(self):
        """
        Browser OPTIONS preflights must pass without X-NEXUS-Token for allowed local origins
        while rejecting foreign origins; Origin: null never bypasses token auth.
        """
        # Valid Vite dev preflight (no token)
        preflight_ok = self.anon_client.options(
            "/api/ai/stream",
            headers={
                "Host": "127.0.0.1:8765",
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type, x-nexus-token",
            },
        )
        self.assertEqual(preflight_ok.status_code, 200)
        self.assertEqual(preflight_ok.headers.get("access-control-allow-origin"), "http://localhost:5173")

        # Foreign browser preflight must be blocked
        preflight_evil = self.anon_client.options(
            "/api/ai/stream",
            headers={
                "Host": "127.0.0.1:8765",
                "Origin": "https://evil.example",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type, x-nexus-token",
            },
        )
        self.assertNotEqual(preflight_evil.status_code, 200)
        self.assertNotIn("https://evil.example", preflight_evil.headers.get("access-control-allow-origin", ""))

        # Packaged Electron 'null' origin without token still gets 401
        null_anon = self.anon_client.get(
            "/api/resources/limits",
            headers={"Host": "127.0.0.1:8765", "Origin": "null"},
        )
        self.assertEqual(null_anon.status_code, 401)

        # Packaged Electron 'null' origin WITH valid token succeeds
        null_auth = self.auth_client.get(
            "/api/resources/limits",
            headers={"Host": "127.0.0.1:8765", "Origin": "null"},
        )
        self.assertEqual(null_auth.status_code, 200)
        self.assertEqual(null_auth.headers.get("access-control-allow-origin"), "null")


if __name__ == "__main__":
    unittest.main()
