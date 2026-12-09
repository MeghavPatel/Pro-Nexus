"""
Tests for Notes/To-Dos/Visible Reminders API and Read-Only Workspace Folder Helper API.
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app
from tests.isolation import IsolatedNexusDB, create_test_client


class TestNotesAndWorkspaceAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._db_isolation = IsolatedNexusDB().enter()
        cls.client = create_test_client(app)

    @classmethod
    def tearDownClass(cls):
        cls._db_isolation.exit()

    def test_01_notes_todos_and_visible_due_reminders(self):
        # Create note, todo, and due reminder
        n = self.client.post(
            "/api/notes",
            json={"kind": "note", "title": "Architecture idea", "content": "Keep local-first boundaries"},
        )
        self.assertEqual(n.status_code, 200)
        note_id = n.json()["id"]

        r = self.client.post(
            "/api/notes",
            json={
                "kind": "reminder",
                "title": "Review legal contract notes",
                "content": "Check clause 4",
                "remind_at": "2026-12-09T09:00",
            },
        )
        self.assertEqual(r.status_code, 200)
        rem_id = r.json()["id"]

        due = self.client.get("/api/notes/due", params={"now_iso": "2026-12-09T10:00"})
        self.assertEqual(due.status_code, 200)
        self.assertEqual([item["id"] for item in due.json()], [rem_id])

        # Completing reminder removes it from due queue
        done = self.client.patch(f"/api/notes/{rem_id}", json={"is_done": True})
        self.assertEqual(done.status_code, 200)
        self.assertEqual(done.json()["is_done"], 1)

        due_after = self.client.get("/api/notes/due", params={"now_iso": "2026-12-09T10:00"})
        self.assertEqual(due_after.json(), [])

        # Delete note
        del_res = self.client.delete(f"/api/notes/{note_id}")
        self.assertEqual(del_res.status_code, 200)

    def test_02_workspace_folder_read_only_and_traversal_blocked(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "sample_project"
            root.mkdir()
            (root / "app.py").write_text("print('hello nexus')\n", encoding="utf-8")
            (root / ".git").mkdir()
            (root / ".git" / "config").write_text("hidden", encoding="utf-8")
            (root / "bin.dat").write_bytes(b"\x00\x01\x02binary")

            outside = Path(tmp) / "secret_outside.txt"
            outside.write_text("DO_NOT_READ", encoding="utf-8")

            tree = self.client.post("/api/workspace/tree", json={"root_path": str(root)})
            self.assertEqual(tree.status_code, 200)
            paths = [f["path"] for f in tree.json()["files"]]
            self.assertIn("app.py", paths)
            self.assertNotIn(".git/config", paths)

            read_ok = self.client.post(
                "/api/workspace/read",
                json={"root_path": str(root), "relative_path": "app.py"},
            )
            self.assertEqual(read_ok.status_code, 200)
            self.assertIn("hello nexus", read_ok.json()["content"])

            # Path traversal outside selected folder must return 403
            traversal = self.client.post(
                "/api/workspace/read",
                json={"root_path": str(root), "relative_path": "../secret_outside.txt"},
            )
            self.assertEqual(traversal.status_code, 403)

            # Binary file rejected cleanly with 415
            binary = self.client.post(
                "/api/workspace/read",
                json={"root_path": str(root), "relative_path": "bin.dat"},
            )
            self.assertEqual(binary.status_code, 415)


if __name__ == "__main__":
    unittest.main()
