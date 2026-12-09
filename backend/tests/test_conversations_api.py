"""
Tests for persistent Conversations CRUD and SQLite FTS5 Search endpoints.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from tests.isolation import IsolatedNexusDB, create_test_client


class TestConversationsAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_create_append_auto_title_and_fts5_search(self):
        # Create default conversation
        res = self.client.post("/api/conversations", json={"model_name": "gemma3:1b"})
        self.assertEqual(res.status_code, 200)
        conv = res.json()
        cid = conv["id"]
        self.assertEqual(conv["title"], "New Chat")

        # First user message auto-titles the conversation
        m1 = self.client.post(
            f"/api/conversations/{cid}/messages",
            json={
                "role": "user",
                "content": "Configure SQLite FTS5 indexing for local chat search",
                "model_name": "gemma3:1b",
            },
        )
        self.assertEqual(m1.status_code, 200)
        self.assertIn("SQLite FTS5", m1.json()["conversation_title"])

        # Assistant reply with metrics
        m2 = self.client.post(
            f"/api/conversations/{cid}/messages",
            json={
                "role": "assistant",
                "content": "Use unicode61 tokenization and triggers on messages_fts.",
                "model_name": "gemma3:1b",
                "provider": "embedded",
                "tokens_per_second": 21.4,
                "eval_count": 12,
            },
        )
        self.assertEqual(m2.status_code, 200)

        # Fetch full thread
        loaded = self.client.get(f"/api/conversations/{cid}")
        self.assertEqual(loaded.status_code, 200)
        body = loaded.json()
        self.assertEqual(len(body["messages"]), 2)
        self.assertEqual(body["messages"][1]["provider"], "embedded")

        # Prefix FTS5 search
        search = self.client.get("/api/conversations/search", params={"q": "unicode6"})
        self.assertEqual(search.status_code, 200)
        hits = search.json()
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["conversation_id"], cid)
        self.assertEqual(hits[0]["match_source"], "fts5")

        # Malformed punctuation search does not raise SQLite syntax errors
        weird = self.client.get("/api/conversations/search", params={"q": 'OR "fts5"-test*'})
        self.assertEqual(weird.status_code, 200)

        # Rename & Delete cascades messages and removes FTS hits
        patch = self.client.patch(f"/api/conversations/{cid}", json={"title": "FTS5 Guide"})
        self.assertEqual(patch.status_code, 200)
        self.assertEqual(patch.json()["title"], "FTS5 Guide")

        delete = self.client.delete(f"/api/conversations/{cid}")
        self.assertEqual(delete.status_code, 200)

        after_del = self.client.get("/api/conversations/search", params={"q": "unicode61"})
        self.assertEqual(after_del.status_code, 200)
        self.assertEqual(after_del.json(), [])


if __name__ == "__main__":
    unittest.main()
