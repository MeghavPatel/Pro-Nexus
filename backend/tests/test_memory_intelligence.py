"""
Phase 1 Tests: Memory Intelligence (Migration 0008, Pre-Embed Secret Scrubbing,
FTS5 + Semantic Hybrid Retrieval, Non-Silent Suggestions & Read-Only Project Intelligence).
"""
import asyncio
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.core.scrubber import SecretDetectedError
from app.db.database import get_db_cursor
from app.main import app
from app.services.embeddings import index_text_safely, upsert_embedding_record
from app.services.memory import MemoryService
from tests.isolation import IsolatedNexusDB, create_test_client


class TestPhase1MemoryAndProjectIntelligence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)
        cls.mem = MemoryService()

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_secret_scrubbed_before_embedding_ever_runs(self):
        """Secrets must be blocked BEFORE any embedding function is called."""
        embed_spy = AsyncMock(return_value=[0.1, 0.2, 0.3])
        secret_sample = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6"
        with self.assertRaises(SecretDetectedError):
            asyncio.run(
                index_text_safely(
                    source_type="memory",
                    source_id="mem_secret",
                    text=secret_sample,
                    title="bad_token",
                    embed_fn=embed_spy,
                )
            )
        embed_spy.assert_not_called()

    def test_02_hybrid_search_combines_fts5_and_semantic_with_offline_fallback(self):
        """Semantic vectors recover meaning ('Firebase' for 'banking database'), and FTS5 works offline."""
        m1 = self.mem.add_memory("project_decision", "banking_db", "Chose Firebase Firestore for real-time sync")
        m2 = self.mem.add_memory("personal_preference", "editor", "Always use dark obsidian theme with TypeScript")

        upsert_embedding_record(
            source_type="memory",
            source_id=m1["id"],
            text="Chose Firebase Firestore",
            vector=[0.98, 0.05, 0.02],
            title="banking_db",
        )
        upsert_embedding_record(
            source_type="memory",
            source_id=m2["id"],
            text="dark obsidian theme TypeScript",
            vector=[0.05, 0.99, 0.01],
            title="editor",
        )

        # 1. Semantic-only match (keyword "database" does not appear in "Firebase Firestore")
        sem_res = self.mem.hybrid_search(
            query="What database did I use in my banking app?",
            query_vector=[0.97, 0.04, 0.01],
        )
        self.assertTrue(sem_res["semantic_active"])
        self.assertGreaterEqual(len(sem_res["results"]), 1)
        self.assertEqual(sem_res["results"][0]["id"], m1["id"])
        self.assertIn(sem_res["results"][0]["matched_via"], ("semantic", "hybrid"))

        # 2. Offline / no embeddings fallback preserves FTS5 keyword search cleanly
        with patch("app.api.memory.generate_local_embedding", AsyncMock(return_value=None)):
            api_res = self.client.post(
                "/api/memory/search",
                json={"query": "obsidian TypeScript", "use_semantic": True},
            )
        self.assertEqual(api_res.status_code, 200)
        body = api_res.json()
        self.assertFalse(body["semantic_active"])
        self.assertEqual(body["retrieval_mode"], "fts5_keyword_only")
        self.assertEqual(body["results"][0]["id"], m2["id"])
        self.assertEqual(body["results"][0]["matched_via"], "fts5")

        # 3. Deleting memory clears vector row so stale memory cannot match
        self.assertTrue(self.mem.delete_memory(m1["id"]))
        after_del = self.mem.hybrid_search(query="banking", query_vector=[0.97, 0.04, 0.01])
        self.assertNotIn(m1["id"], [r["id"] for r in after_del["results"]])

    def test_03_source_type_isolation_and_non_silent_memory_suggestions(self):
        """Invalid source_type fails CHECK constraint; suggest-extract never writes silently."""
        with self.assertRaises(sqlite3.IntegrityError):
            with get_db_cursor() as cursor:
                cursor.execute(
                    "INSERT INTO memory_embeddings (id, source_type, source_id, model_name, dim, vector_json, content_hash) "
                    "VALUES ('bad_1', 'invalid_source', 's1', 'nomic', 3, '[0.1,0.2,0.3]', 'abc');"
                )

        res = self.client.post(
            "/api/memory/suggest-extract",
            json={"text": "I prefer FastAPI with SQLite WAL mode for local apps."},
        )
        self.assertEqual(res.status_code, 200)
        cands = res.json()["candidates"]
        self.assertEqual(len(cands), 1)
        self.assertIn("FastAPI", cands[0]["content"])

    def test_04_project_intelligence_read_only_and_traversal_blocked(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "README.md").write_text("# Sample App\nLocal AI backend with FastAPI.", encoding="utf-8")
            (root / "package.json").write_text('{"name":"sample"}', encoding="utf-8")
            src = root / "src"
            src.mkdir()
            (src / "router.py").write_text("def handle_auth_token():\n    return 'ok'\n", encoding="utf-8")

            res = self.client.post(
                "/api/workspace/intelligence",
                json={"root_path": str(root), "query": "handle_auth_token"},
            )
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertTrue(data["read_only"])
            self.assertIn("Node.js / JS-TS", data["detected_stack"])
            self.assertIn("Sample App", data["readme_preview"])
            self.assertEqual(data["matches"][0]["path"], "src/router.py")
            self.assertEqual(data["matches"][0]["line"], 1)

            blocked = self.client.post(
                "/api/workspace/intelligence",
                json={"root_path": r"C:\Windows", "query": "sys"},
            )
            self.assertEqual(blocked.status_code, 403)
