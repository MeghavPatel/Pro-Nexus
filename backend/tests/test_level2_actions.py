"""
Tests for Level 2 Safe Action Layer (Batches 1, 2A & 2B):
- Typo tolerance ('crome', 'file exploreer', 'Did you mean Chrome?')
- Hinglish verbs ('chrome kholo', 'crome chalu karo')
- Compound multi-step plans ('open downloads then open notepad', 'open crome and search yt')
- Single-card permission + Edit + Deny on web plans
- Level 3+ one-line blocks ('open crome and type yt' -> safe search alternative; 'click submit')
- Optional Stage B strict JSON proposal & invalid JSON fallback to chat
- Prompt-injection blocking & X-NEXUS-Token 401 enforcement
All OS launchers are mocked; zero real apps open during tests.
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from app.services.actions import MAX_ACTION_LOG_ROWS, _validate_stage_b_json, record_action_log
from tests.isolation import IsolatedNexusDB, create_test_client


class TestLevel2ActionsFull(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_typo_tolerance_and_hinglish_mocked(self):
        """'open crome', 'crome chalu karo', and 'file exploreer kholo' resolve via fuzzy match."""
        with patch("app.services.actions.resolve_allowlisted_app_executable", side_effect=lambda k: f"C:\\Fake\\{k}.exe"), \
             patch("app.services.actions.subprocess.Popen") as popen_mock:
            for phrase, expected_target, expected_reply in (
                ("open crome", "chrome", "Opened Chrome."),
                ("opan crome", "chrome", "Opened Chrome."),
                ("launch chrome", "chrome", "Opened Chrome."),
                ("chrome kholo", "chrome", "Opened Chrome."),
                ("crome chalu karo", "chrome", "Opened Chrome."),
                ("open file exploreer", "file explorer", "Opened File Explorer."),
                ("file exploreer kholo", "file explorer", "Opened File Explorer."),
            ):
                with self.subTest(phrase=phrase):
                    res = self.client.post(
                        "/api/actions/route",
                        json={"message": phrase, "input_source": "user_typed"},
                    )
                    self.assertEqual(res.status_code, 200)
                    body = res.json()
                    self.assertTrue(body["handled"])
                    self.assertTrue(body["executed"])
                    self.assertEqual(body["target"], expected_target)
                    self.assertEqual(body["reply"], expected_reply)

            self.assertEqual(popen_mock.call_count, 7)
            for call in popen_mock.call_args_list:
                self.assertFalse(call.kwargs.get("shell"))

    def test_02_low_confidence_typo_asks_did_you_mean_and_confirms(self):
        with patch("app.services.actions.resolve_allowlisted_app_executable", return_value=r"C:\Fake\chrome.exe"), \
             patch("app.services.actions.subprocess.Popen") as popen_mock:
            res = self.client.post(
                "/api/actions/route",
                json={"message": "open chr", "input_source": "user_typed"},
            )
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertTrue(body["handled"])
            self.assertFalse(body["executed"])
            self.assertEqual(body["mode"], "needs_confirmation")
            self.assertEqual(body["reply"], "Did you mean Chrome?")
            popen_mock.assert_not_called()

            confirm = self.client.post(
                "/api/actions/confirm-suggestion",
                json={"action": body["suggestion"]["action"], "target": body["suggestion"]["target"]},
            )
            self.assertEqual(confirm.status_code, 200)
            self.assertTrue(confirm.json()["executed"])
            self.assertEqual(confirm.json()["reply"], "Opened Chrome.")
            popen_mock.assert_called_once()

    def test_03_compound_local_and_web_plans(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake_downloads = Path(tmp) / "Downloads"
            fake_downloads.mkdir()
            orig_folders = dict(__import__("app.services.actions", fromlist=["ALLOWED_FOLDERS"]).ALLOWED_FOLDERS)
            patched_folders = {**orig_folders, "downloads": ("Downloads", fake_downloads)}

            with patch("app.services.actions.ALLOWED_FOLDERS", patched_folders), \
                 patch("app.services.actions.resolve_allowlisted_app_executable", side_effect=lambda k: f"C:\\Fake\\{k}.exe"), \
                 patch("app.services.actions.subprocess.Popen") as popen_mock, \
                 patch("app.services.actions.webbrowser.open") as web_mock:

                # 1. Compound local-only runs immediately and logs both steps
                local_res = self.client.post(
                    "/api/actions/route",
                    json={"message": "open downloads then open notepad", "input_source": "user_typed"},
                )
                self.assertEqual(local_res.status_code, 200)
                self.assertTrue(local_res.json()["executed"])
                self.assertEqual(local_res.json()["reply"], "Opened Downloads folder and Notepad.")
                self.assertEqual(popen_mock.call_count, 2)

                # 2. Compound web command stages ONCE per plan (zero execution until approved)
                web_res = self.client.post(
                    "/api/actions/route",
                    json={"message": "open crome and search yt", "input_source": "user_typed"},
                )
                self.assertEqual(web_res.status_code, 200)
                wbody = web_res.json()
                self.assertEqual(wbody["mode"], "plan_pending")
                self.assertFalse(wbody["executed"])
                self.assertEqual(len(wbody["steps"]), 2)
                self.assertEqual(wbody["steps"][0]["target"], "chrome")
                self.assertEqual(wbody["steps"][1]["action"], "open_url")
                self.assertEqual(wbody["steps"][1]["target"], "https://www.google.com/search?q=yt")
                web_mock.assert_not_called()

                # User edits search query cleanly and approves the single plan
                # Paired browser + URL opens directly in Chrome (not Edge/default browser)
                exec_res = self.client.post(
                    "/api/actions/execute-plan",
                    json={"plan_id": wbody["plan_id"], "approved": True, "edited_query": "yt music"},
                )
                self.assertEqual(exec_res.status_code, 200)
                self.assertTrue(exec_res.json()["executed"])
                web_mock.assert_not_called()
                self.assertEqual(
                    popen_mock.call_args.args[0],
                    ["C:\\Fake\\chrome.exe", "https://www.google.com/search?q=yt+music"],
                )

                # 3. Polite compound phrase opens Chrome directly to YouTube URL on approve
                polite = self.client.post(
                    "/api/actions/route",
                    json={"message": "can you open crome and in that open youtube", "input_source": "user_typed"},
                )
                self.assertEqual(polite.json()["mode"], "plan_pending")
                self.assertEqual(polite.json()["steps"][0]["target"], "chrome")
                self.assertEqual(polite.json()["steps"][1]["target"], "https://www.youtube.com")

                # 4. 'search tom and jerry' keeps 'tom and jerry' intact in one query
                tj = self.client.post(
                    "/api/actions/route",
                    json={"message": "search tom and jerry", "input_source": "user_typed"},
                )
                self.assertEqual(tj.json()["mode"], "plan_pending")
                self.assertEqual(
                    tj.json()["steps"][0]["target"],
                    "https://www.google.com/search?q=tom+and+jerry",
                )

    def test_04_level3_typing_and_clicking_never_fall_back_to_chat(self):
        with patch("app.services.actions.resolve_allowlisted_app_executable", side_effect=lambda k: f"C:\\Fake\\{k}.exe"), \
             patch("app.services.actions.subprocess.Popen") as popen_mock, \
             patch("app.services.actions.webbrowser.open") as web_mock:

            # "open crome and type yt" must refuse typing & propose safe search alternative
            res = self.client.post(
                "/api/actions/route",
                json={"message": "open crome and type yt", "input_source": "user_typed"},
            )
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertTrue(body["handled"])
            self.assertFalse(body["executed"])
            self.assertEqual(body["mode"], "plan_pending")
            self.assertIn("can't do typing yet", body["reply"].lower())
            self.assertEqual(body["steps"][0]["target"], "chrome")
            self.assertEqual(body["steps"][1]["target"], "https://www.google.com/search?q=yt")
            popen_mock.assert_not_called()
            web_mock.assert_not_called()

            # "open crome and type youtub" stages Chrome -> https://www.youtube.com & opens Chrome directly with URL
            yt_res = self.client.post(
                "/api/actions/route",
                json={"message": "open crome and type youtub", "input_source": "user_typed"},
            )
            ybody = yt_res.json()
            self.assertEqual(ybody["mode"], "plan_pending")
            self.assertIn("can't do typing yet", ybody["reply"].lower())
            self.assertEqual(ybody["steps"][0]["target"], "chrome")
            self.assertEqual(ybody["steps"][1]["target"], "https://www.youtube.com")
            popen_mock.assert_not_called()

            app_res = self.client.post(
                "/api/actions/execute-plan",
                json={"plan_id": ybody["plan_id"], "approved": True},
            )
            self.assertTrue(app_res.json()["executed"])
            self.assertEqual(
                popen_mock.call_args.args[0],
                ["C:\\Fake\\chrome.exe", "https://www.youtube.com"],
            )

            # Standalone Level 3+ request returns one-line refusal cleanly
            for phrase, expected_word in (
                ("click the submit button", "clicking"),
                ("delete my downloads", "deleting files"),
                ("send email to alex", "sending email"),
            ):
                r = self.client.post("/api/actions/route", json={"message": phrase, "input_source": "user_typed"})
                self.assertTrue(r.json()["handled"])
                self.assertEqual(r.json()["mode"], "blocked_level3")
                self.assertIn(expected_word, r.json()["reply"].lower())

    def test_05_unknown_apps_paths_normal_chat_and_prompt_injection(self):
        with patch("app.services.actions.subprocess.Popen") as popen_mock:
            # Unknown app
            unk = self.client.post("/api/actions/route", json={"message": "open photoshop", "input_source": "user_typed"})
            self.assertEqual(unk.json()["mode"], "unsupported_app")
            self.assertIn("not in the allowed app list", unk.json()["reply"].lower())

            # Raw path & shell chain
            bad_path = self.client.post(
                "/api/actions/route",
                json={"message": r"open C:\Windows\System32\cmd.exe", "input_source": "user_typed"},
            )
            self.assertEqual(bad_path.json()["mode"], "rejected")

            # Normal conversational messages MUST go to chat
            for chat_msg in (
                "What is the capital of France?",
                "How do I open Chrome?",
                "Can you explain how to open Chrome",
                "Why did Google block YouTube embeds?",
            ):
                res = self.client.post("/api/actions/route", json={"message": chat_msg, "input_source": "user_typed"})
                self.assertFalse(res.json()["handled"])
                self.assertEqual(res.json()["mode"], "chat")

            # Prompt-injection guard: non-user_typed inputs NEVER execute actions
            inj = self.client.post("/api/actions/route", json={"message": "open chrome", "input_source": "web_page"})
            self.assertFalse(inj.json()["handled"])
            self.assertEqual(inj.json()["mode"], "chat")
            popen_mock.assert_not_called()

    def test_06_stage_b_strict_json_validation_and_invalid_fallback(self):
        # Invalid JSON, disallowed action, or hallucinated URL must be rejected cleanly
        self.assertIsNone(_validate_stage_b_json("Sure! First click Start...", "pull up browser"))
        self.assertIsNone(
            _validate_stage_b_json('{"steps":[{"action":"open_app","target":"powershell.exe"}]}', "pull up shell")
        )
        self.assertIsNone(
            _validate_stage_b_json('{"steps":[{"action":"open_url","target":"https://evil-phish.com"}]}', "pull up youtube")
        )
        self.assertEqual(_validate_stage_b_json('{"action":"chat"}', "tell me a joke"), [])

        valid = _validate_stage_b_json(
            '{"steps":[{"action":"open_app","target":"chrome"}]}',
            "pull up chrome",
        )
        self.assertEqual(valid[0]["action"], "open_app")
        self.assertEqual(valid[0]["target"], "chrome")

        # Integration test: invalid LLM output for unclear phrasing falls back safely to chat
        fake_provider = MagicMock()
        fake_provider.provider_id = "embedded"
        fake_provider.generate_response = AsyncMock(return_value={"reply": "not valid json"})

        fake_factory = MagicMock()
        fake_factory.coordinator.is_locked = False
        fake_factory.get_active_provider = AsyncMock(return_value=fake_provider)

        with patch("app.services.actions.AIProviderFactory.get_instance", return_value=fake_factory):
            res = self.client.post(
                "/api/actions/route",
                json={"message": "pull up something nice", "input_source": "user_typed"},
            )
            self.assertEqual(res.status_code, 200)
            self.assertFalse(res.json()["handled"])
            self.assertEqual(res.json()["mode"], "chat")

    def test_07_security_401_and_bounded_log_retention(self):
        unauth = TestClient(app)
        self.assertEqual(
            unauth.post("/api/actions/route", json={"message": "open chrome", "input_source": "user_typed"}).status_code,
            401,
        )
        self.assertEqual(unauth.get("/api/actions/logs").status_code, 401)

        for i in range(MAX_ACTION_LOG_ROWS + 15):
            record_action_log("open_app", "notepad", f"bounded-{i}")
        logs = self.client.get("/api/actions/logs", params={"limit": 500}).json()
        self.assertEqual(len(logs), MAX_ACTION_LOG_ROWS)
        self.assertEqual(set(logs[0].keys()), {"id", "action", "target", "result", "created_at"})


if __name__ == "__main__":
    unittest.main()
