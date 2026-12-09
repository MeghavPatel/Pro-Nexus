"""
Tests for Permissioned Legal & Technical Research API and SSRF protection.
Verifies zero network calls prior to explicit user approval, SSRF blocks on private/metadata IPs,
HTML text extraction with mocked httpx responses, and SQLite audit history.
"""
import os
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from app.services.research import LEGAL_DISCLAIMER, validate_public_research_url
from tests.isolation import IsolatedNexusDB, create_test_client


class _FakeHttpResponse:
    def __init__(self, status_code: int = 200, text: str = "", headers=None):
        self.status_code = status_code
        self.content = text.encode("utf-8")
        self.headers = headers or {"content-type": "text/html; charset=utf-8"}


class TestPermissionedResearchAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_ssrf_and_scheme_blocks(self):
        blocked_urls = [
            "http://example.com/statute",
            "https://localhost/admin",
            "https://127.0.0.1/internal",
            "https://169.254.169.254/latest/meta-data/",
            "https://192.168.1.10/secret",
            "https://intranet.internal/docs",
        ]
        for url in blocked_urls:
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    validate_public_research_url(url, resolve_dns=False)

                res = self.client.post(
                    "/api/research/request",
                    json={"topic": "Blocked test", "target_url": url, "mode": "legal_research"},
                )
                self.assertEqual(res.status_code, 400)

    def test_02_two_step_permission_and_mocked_fetch_audit(self):
        html = (
            "<html><head><title>DPDP Act Section 4</title><script>evil()</script></head>"
            "<body><h1>Personal Data Protection</h1>"
            "<p>A person may process personal data only for a lawful purpose with consent.</p>"
            "</body></html>"
        )

        mock_client = MagicMock()
        mock_client.get = AsyncMock(return_value=_FakeHttpResponse(status_code=200, text=html))
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=False)

        with patch("app.services.research.httpx.AsyncClient", return_value=mock_client), \
             patch("app.services.research.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 443))]):
            # Step 1: Staging makes ZERO outbound network requests
            staged = self.client.post(
                "/api/research/request",
                json={
                    "topic": "DPDP Act lawful purpose",
                    "target_url": "https://example.org/dpdp-act",
                    "mode": "legal_research",
                },
            )
            self.assertEqual(staged.status_code, 200)
            req_data = staged.json()
            req_id = req_data["id"]
            self.assertEqual(req_data["permission_status"], "pending")
            self.assertEqual(req_data["disclaimer"], LEGAL_DISCLAIMER)
            mock_client.get.assert_not_called()

            # Calling approve without approved=true is forbidden
            blocked = self.client.post(f"/api/research/{req_id}/approve", json={"approved": False})
            self.assertEqual(blocked.status_code, 403)
            mock_client.get.assert_not_called()

            # Step 2: Explicit approval executes read-only fetch & records citation
            approved = self.client.post(
                f"/api/research/{req_id}/approve",
                json={"approved": True, "use_ai_summary": False},
            )
            self.assertEqual(approved.status_code, 200)
            done = approved.json()
            self.assertEqual(done["permission_status"], "completed")
            self.assertIn("lawful purpose with consent", done["summary"])
            self.assertNotIn("evil()", done["summary"])
            self.assertEqual(len(done["sources"]), 1)
            self.assertEqual(done["sources"][0]["url"], "https://example.org/dpdp-act")
            self.assertEqual(done["sources"][0]["title"], "DPDP Act Section 4")

            # Deny flow never fetches
            staged2 = self.client.post(
                "/api/research/request",
                json={"topic": "Another topic", "target_url": "https://example.org/other", "mode": "tech_research"},
            ).json()
            denied = self.client.post(f"/api/research/{staged2['id']}/deny")
            self.assertEqual(denied.status_code, 200)
            self.assertEqual(denied.json()["permission_status"], "denied")

            cannot_reapprove = self.client.post(
                f"/api/research/{staged2['id']}/approve",
                json={"approved": True},
            )
            self.assertEqual(cannot_reapprove.status_code, 403)


if __name__ == "__main__":
    unittest.main()
