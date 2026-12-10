# NEXUS Feature Roadmap & Implementation Status

This document reflects the verified status of **NEXUS** as of commit `20275c6` and locks the **Phase 0 → Phase 5** completion roadmap.

---

## Status Classification Legend

- **IMPLEMENTED & VERIFIED**: Built, integrated, and passing automated tests / production builds.
- **IN PROGRESS**: Actively executing now.
- **EXPERIMENTAL / UNBENCHMARKED**: Candidate technology requiring local benchmarks on `i3-1215U` / `16 GB` RAM before adoption.
- **PLANNED**: Specified for an upcoming phase; no production implementation yet.
- **REJECTED / OUT OF SCOPE**: Excluded to protect consumer laptop responsiveness and safety.

---

## 1. Completed Core Platform (Verified Baseline)

| Feature | Status | Location |
| :--- | :--- | :--- |
| **Obsidian Desktop Shell + Grok Dynamic Island (`Alt+Space`)** | **IMPLEMENTED & VERIFIED** | `desktop/src/main.ts`, `frontend/src/components/companion/` |
| **FastAPI Loopback Server (`127.0.0.1:8765`) + `X-NEXUS-Token` Auth** | **IMPLEMENTED & VERIFIED** | `backend/app/main.py`, `backend/app/core/security.py` |
| **Win32 Admission Floor (`CPU <= 80%`, `Free RAM >= 2.0 GB`)** | **IMPLEMENTED & VERIFIED** | `backend/app/services/resource_mgr.py` |
| **Multi-Model Router (`Gemma 3:1B`, `Qwen 2.5 Coder 1.5B`, Restricted `Phi-4-mini`)** | **IMPLEMENTED & VERIFIED** | `backend/app/services/ai/` (`Ollama`, `llama-server`, `Mock`) |
| **SQLite WAL + `PRAGMA user_version = 7` Migrations + Backups** | **IMPLEMENTED & VERIFIED** | `backend/app/db/migrator.py`, `backend/app/db/migrations/` |
| **FTS5 Chat History + Visible Memory Store + Secret Scrubber** | **IMPLEMENTED & VERIFIED** | `backend/app/api/conversations.py`, `memory.py`, `scrubber.py` |
| **Notes / Todos / Due Reminders + Permissioned Research** | **IMPLEMENTED & VERIFIED** | `backend/app/api/notes.py`, `research.py` |
| **Level 2 Safe Action Layer (Fuzzy, Hinglish, Single-Card Plans, Logs)** | **IMPLEMENTED & VERIFIED** | `backend/app/services/actions.py`, `ActionLogView.tsx` |
| **Auto-Start on Windows Boot / Uncapped Concurrency / AirLLM** | **REJECTED / OUT OF SCOPE** | Preserves boot/RAM headroom & interactive latency |

---

## 2. Consolidated Phase 0 → Phase 5 Roadmap

### Phase 0 — Engineering Foundation *(Current)*
- [x] Pinned `backend/requirements.txt` matching verified runtime versions (`fastapi`, `uvicorn`, `httpx`, `pydantic`).
- [x] Restored `frontend/public/nexus-icon.svg` to eliminate the favicon 404.
- [x] Added automated frontend (`frontend/tests/ui-and-api.test.mjs`) and Electron desktop (`desktop/tests/lifecycle.test.mjs`) test suites.

### Phase 1 — Memory Intelligence (`Migration 0008`)
- [ ] Separate Semantic Memory (`Phase 1`) cleanly from Application Intelligence (`Phase 2`).
- [ ] Add `nomic-embed-text` (`0.208 s/vec` concurrent baseline) + `sqlite-vec` / NumPy cosine hybrid scoring alongside FTS5 fallback (never break keyword search if an extension is unavailable).
- [ ] Differentiate indexing policies (`conversations`, `memories`, `project_docs`, `project_snippets`) and scrub secrets *before* embedding.
- [ ] User-approved `"Save to Memory?"` chips + expanded read-only **Project Intelligence** (tree, README, symbol/code search, dependency explanation).

### Phase 2 — Application Intelligence
- [ ] Persistent custom `action_allowlist` table + Electron `.exe`/`.lnk` native file picker (`"Would you like me to add it?"`).
- [ ] Hybrid deterministic-first model router (`action router` -> `qwen2.5-coder:1.5b` for code -> `gemma3:1b` for chat), never bypassing hardware admission checks.
- [ ] **Transparent AI Decisions** metadata (selected model, reason, context retrieved, permissions used).

### Phase 3 — Voice Intelligence
- [ ] Explicit **Push-to-Talk (`Alt+Space`)** mic lifecycle (zero passive background mic listening).
- [ ] `Silero VAD` + benchmarked STT (`faster-whisper` `base`/`small` INT8 tested specifically on Hindi/Hinglish vs English) + `Kokoro-82M` / `Piper` fallback TTS.
- [ ] Immediate barge-in speech cancellation synced to `GrokBlob` orb states.

### Phase 4 — Desktop Agent & Task Execution Engine
- [ ] Separated execution service using **Windows UI Automation (`IUIAutomation`)** — never raw coordinate VLM screenshots.
- [ ] Pre-action verification of target **HWND + PID + executable path**, with scraped UI text quarantined as untrusted data.
- [ ] Stateful multi-step **Task Execution Engine & Task Recovery** + transactional file staging (`Preview -> Approve -> Stage -> Verify -> Commit` with destination-checked 24h Undo).
- [ ] Resource-Aware Scheduler (defer heavy work during IDE compilation / stop NEXUS background tasks on close).

### Phase 5 — Performance & Distribution
- [ ] Locally benchmark experimental candidates (`OpenVINO GenAI` on Intel UHD, `BitNet b1.58`, `Qwen3 4B`) against our recorded `i3-1215U` baseline before any default changes.
- [ ] Installer & auto-update packaging (`electron-builder`) + full E2E regression suite.
