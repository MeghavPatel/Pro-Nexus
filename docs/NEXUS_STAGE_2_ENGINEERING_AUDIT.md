# NEXUS — Stage 2 Read-Only Engineering Audit & Hardening Proposals

> **Audit Scope:** Stage 2 Read-Only Inspection (`PART 1–8` authorization). Zero application source code modified; `nexus.db` untouched; Ollama untouched; no dependencies installed; no Git commits or pushes performed.  
> **Audit Date:** 2026-12-07

---

## Executive Summary & Discrepancy Reconciliation (7 Questions Resolved)

Before detailing subsystem findings, here are direct evidence-backed answers to all seven discrepancies flagged for verification:

1. **Stage 1 Status (Modified vs. Committed):** Stage 1 is **implemented and verified on disk, NOT committed**. On top of `HEAD` (`abe03dc`), there are `7` modified files and `2` untracked files (see Section 1 & Section 2).
2. **Does `85 / 85` Include the CPU Telemetry Regression Tests?** **Yes.** Verified via `unittest.TestLoader`: all `11` modules sum to `85` tests (`6 + 4 + 5 + 5 + 7 + 9 + 6 + 10 + 9 + 14 + 10 = 85`), including the `10` tests in `backend/tests/test_resource_cpu_cache.py`, and all `85` passed in `1.940 s`.
3. **Are All Backend Tests Isolated from Real `nexus.db`?** **No — `0 / 11` test files use temporary databases.** Four test modules directly mutate rows in live `backend/data/nexus.db`; five more trigger `TestClient(app)`/`ResourceManager.get_instance()` or `/api/system/shutdown` against live config; two read persisted settings from live `nexus.db` via `ResourceManager.__init__`.
4. **Does the 1-Second CPU Cache Have Stale-Sample & Concurrency Tests?** **Yes.** `backend/tests/test_resource_cpu_cache.py` deterministically verifies stale `> 1.0 s` fail-closed behavior (`test_05`, `test_08`, `test_09`) using `FakeClock` and tests 8-thread concurrent access (`test_10`, 40 parallel calls) under `_cpu_lock`.
5. **Is `companionWindow` Actually Sandboxed?** On committed `abe03dc`: **No**. In the **current uncommitted working tree** (`desktop/src/main.ts:87`): **Yes (`sandbox: true`)**, added alongside the transparent companion fix and compiled into `desktop/dist/main.js`, though not yet runtime-tested specifically for sandboxed companion IPC behavior.
6. **Are `3` Background Workers Used, or the Code Default `2`?** **Neither governs real workloads yet.** `ResourceManager.__init__` sets `self.max_concurrent_tasks = 2` (`resource_mgr.py:51`), then `_load_persisted_settings()` loads `"3"` written into `nexus.db` by `test_phase1_6_fixes.py:44`. However, `register_worker()` / `unregister_worker()` (`resource_mgr.py:403-415`) have **zero production callers**, leaving `active_workers = []` permanently. Real AI concurrency is enforced strictly by the 1-slot `SharedGenerationCoordinator` lock.
7. **Are Model Resource Limits Calculated Dynamically or Statically?** **Static registry floors compared against live runtime measurements.** `MODEL_REGISTRY` defines static admission floors (`min_ram_gb = 2.0` generally; `4.0` for `phi4-mini:latest`), and `check_inference_admission()` compares live Win32 RAM/CPU measurements against those floors before allowing inference.

---

## 1. Current Repository & Git State

- **Branch / Remote:** `main` (`ahead 1` commit relative to `origin/main` at `8a9eee9`).
- **HEAD Commit:** `abe03dc1e87fb639aa2667e4c555215bd0dfca7` — `feat(nexus): Phase 2.4 multi-model integration, fail-closed safety guards, and cross-provider concurrency lock` (`9` commits total).
- **Uncommitted Working Tree Files (`git status --short`):**
  - `M backend/app/services/resource_mgr.py` — Win32 `GetSystemTimes` 1.0 s timestamped cache + `threading.Lock`
  - `?? backend/tests/test_resource_cpu_cache.py` — 10 deterministic unit tests for CPU cache & thread safety
  - `M docs/TESTING.md` & `M ROADMAP.md` — test count & Phase 2.4 verification updates *(still notes inaccurate `psutil` text at `ROADMAP.md:34`)*
  - `M frontend/vite.config.ts` — added `base: './'` so Electron `file://` loads JS/CSS bundles
  - `M frontend/index.html` & `M frontend/src/styles/index.css` — transparent body so companion window shows no opaque dark box; removed global `user-select: none` in `index.html`
  - `M desktop/src/main.ts` — hid default Electron menu bar, added `sandbox: true` and `loadFile(..., { hash: 'companion' })` on `companionWindow`
  - `?? docs/NEXUS_FINAL_COMPLETION_ROADMAP.md` — Part 22 master completion audit

---

## 2. Stage 1 Verification Summary

| Verification Item | Evidence | Status |
| :--- | :--- | :--- |
| CPU telemetry unit tests | `python -m unittest backend/tests/test_resource_cpu_cache.py -v` -> `10/10 OK` (`0.081 s`) | **Verified** |
| Full backend test suite | `python -m unittest discover -s backend/tests -p "test_*.py"` -> `85/85 OK` (`1.940 s`) | **Verified** |
| Live Windows telemetry probe | 10 rapid sub-15.6 ms `check_inference_admission()` calls in `3.16 ms` -> all `True`; persisted `70.0%` CPU / `2.5 GB` RAM intact | **Verified** |
| Frontend & Desktop builds | `npm --prefix frontend run build` (`vite build`) & `npm --prefix desktop run build` (`tsc`) -> `0` errors | **Verified** |
| Patch hygiene | `git diff --check` -> exit code `0` | **Verified** |
| Git commit | Explicitly withheld per user instruction | **Pending User Approval** |

---

## 3. `ResourceManager` Audit Findings (`backend/app/services/resource_mgr.py`)

- **CPU Sampling & Timestamped Cache:** `_get_system_cpu()` (`lines 283-341`) acquires `self._cpu_lock`, calls `GetSystemTimes`, stores initial baseline without fabricating `0.0%`, preserves `_last_system_times` on exact zero counter delta (`idle_delta == kernel_delta == user_delta == 0`), and returns cached `_last_valid_cpu_percent` only if `0.0 <= age <= 1.0 s` (`time.monotonic()`).
- **Fail-Closed Verification:** Returns `None` on Windows API failure (`not success`), negative counters, missing first baseline, expired cache (`> 1.0 s`), `total_sys <= 0` when `idle_delta != 0`, `idle_delta > total_sys`, non-finite floats, or exceptions. `check_inference_admission()` (`lines 130-189`) fails closed (`False`) when `telemetry_available is False` or numeric checks fail.
- **Confirmed Gaps:**
  - **[Medium] Thread Synchronization Beyond `_cpu_lock`:** Sync FastAPI endpoints (`get_metrics`, `get_limits`, `update_limits` in `api/resources.py`) execute in AnyIO worker threads concurrently with the async background loop (`start_background_monitoring`). While `_get_system_cpu` holds `_cpu_lock`, updates to `max_cpu_limit`, `min_ram_limit_gb`, `max_concurrent_tasks`, `active_workers`, and `_last_metrics` have no shared state lock, and `ResourceManager.get_instance()` (`line 237`) lacks double-checked locking.
  - **[Medium] Hardcoded Antigravity Detection:** `sample_metrics()` (`lines 362, 391`) hardcodes `"antigravity_priority_active": True` without checking OS processes.
  - **[Low] Dead Telemetry Storage:** `resource_logs` table (`database.py:100`) exists with `0` rows; nothing writes or prunes resource telemetry history.

---

## 4. `SharedGenerationCoordinator` & AI Provider Audit Findings

- **Locking & Concurrency Safety (`coordinator.py:10-80`):** One `SharedGenerationCoordinator` instance created in `AIProviderFactory` (`factory.py:18`) is shared across `OllamaAIProvider`, `MockAIProvider`, `POST /api/ai/mode`, `POST /api/ai/switch`, `POST /api/ai/chat`, `POST /api/ai/stream`, `POST /api/ai/load`, and `POST /api/ai/unload`. `acquire()` checks `self._lock.locked() or self._is_active` with zero `await` points before `await self._lock.acquire()`, preventing TOCTOU races on asyncio and returning `409 Conflict` when overlapping operations arrive.
- **Cancellation & Ownership Protection (`ollama.py`, `ai_provider.py`):**
  - SSE streaming wraps generation in `async with aclosing(...)` (`ai_provider.py:299`) and checks `await request.is_disconnected()` (`line 307`); `stream_response()` releases the coordinator lock in `finally` (`ollama.py:709`).
  - `inspect_running_models()` (`ollama.py:252-309`) raises `OwnershipInspectionError` on network/HTTP/JSON error (never defaults to empty `[]`). `unload_model()` (`line 428`) refuses (`False`) unless `self._nexus_managed_model == model_name`.
- **Confirmed Subtle Bugs / Risks:**
  - **[Medium] Unsynchronized Shutdown Unload (`api/system.py:45-48`):** `trigger_graceful_shutdown()` calls `await provider.unload_model(provider.loaded_model)` without acquiring `factory.coordinator`, potentially sending `keep_alive: 0` while a stream holds the lock.
  - **[Low] Partial Ownership Rollback Gap in `stream_response()` (`ollama.py:651-707`):** Unlike `generate_response()` (`lines 572-579`), `stream_response()` rolls back `self._nexus_managed_model` on `404` or `!= 200`, but **not** if `ConnectError`, `TimeoutException`, or `CancelledError` occurs before receiving tokens.
  - **[Low] Stale Managed Flag After Ollama Auto-Eviction (`ollama.py:373-415`):** If Ollama unloads `_nexus_managed_model` due to TTL inactivity and an external user reloads that same tag outside NEXUS, `_nexus_managed_model` still holds the old model name.
  - **[Low] `MockAIProvider.unload_model()` Behavior (`mock.py:161-164`):** Returns `True` even if `model_name` was not loaded, inconsistent with `OllamaAIProvider.unload_model()`.

---

## 5. Database Test-Isolation Audit Findings (`backend/data/nexus.db`, `backend/tests/`)

- **Live Database Condition:** `PRAGMA integrity_check = ok`, `journal_mode = WAL`, `user_version = 0`, `PRAGMA foreign_keys` is disabled on raw connections unless `get_db_connection()` is used (`database.py:15`). Live row counts inflated by tests: `projects=23`, `discovery_sessions=48`, `discovery_answers=48`, `memories=73`, `system_settings=4` (including `test_key_phase16` and `max_concurrent_tasks=3`), `resource_logs=0`.
- **Per-File Test Audit (`11` modules = `85` tests):**
  - **Direct Mutators (`4` files, write/update rows in real `nexus.db`):**
    1. `test_core.py` (calls `init_db`, adds Discovery sessions/answers & Memory rows)
    2. `test_api_endpoints.py` (calls `init_db` & `TestClient`, updates limits to `80.0`, writes discovery/memory/project rows)
    3. `test_phase1_6_fixes.py` (calls `init_db` & `TestClient`, writes `test_key_phase16`, sets `max_concurrent_tasks=3`, `75.0`/`3.0`)
    4. `test_phase1_7_consistency.py` (writes `99.0`/`0.5` corruption test, `65.0`/`3.0`, then alphabetically last method `test_issue_b_user_setting_stricter_allowed` resets `70.0`/`2.5`; also calls `POST /api/system/shutdown`!)
  - **Indirect DB / Singleton Users (`5` files):** `test_phase2_2_discovery.py`, `test_phase2_3_streaming.py`, `test_phase2_4_1_safety_fixes.py` *(also hits `/api/system/shutdown` at L295)*, `test_phase2_4_2_cross_provider_lock.py`, `test_phase2_4_multimodel.py` *(also hits `/api/system/shutdown` at L424)*. They use `TestClient(app)` without `with` (so lifespan isn't entered), but importing `app.main` instantiates singletons reading live `nexus.db`.
  - **Settings Readers Only (`2` files):** `test_concurrency_rules.py`, `test_resource_cpu_cache.py`.
- **Test Runner Note:** The repo uses Python's built-in **`unittest`** (neither `pytest` nor `conftest.py` is installed). Shutdown calls in tests schedule `os.kill(os.getpid(), signal.SIGTERM)` (`system.py:51-55`), risking abrupt test runner termination if teardown delays `>= 0.5 s`.

---

## 6. Worker Configuration & Resource Settings Findings

- **Source of Mismatch:** `ResourceManager` defaults `self.max_concurrent_tasks = 2` (`resource_mgr.py:51`), whereas `nexus.db` holds `'max_concurrent_tasks' = '3'` written by `test_phase1_6_fixes.py:44`. Runtime execution respects the persisted DB value (`3`) upon startup.
- **Effective Impact Today:** Zero production tasks call `register_worker()` or `unregister_worker()`, so `active_workers` stays `[]`. Future Phase D/F orchestrator or background scanners must wire `register_worker()` cleanly under thread synchronization and treat `max_concurrent_tasks` strictly for non-LLM tasks (`1–4`, never parallel LLM inference).
- **Recommended Limits Preserved:** `70.0%` CPU and `2.5 GB` RAM reserve remain stored in `nexus.db` and active in `ResourceManager`. *(Do not auto-reset user settings during future DB isolation fixes; warn/preserve user data.)*

---

## 7. Backend Asynchronous & External HTTP Audit Findings

- **[High] Blocking Synchronous Network I/O Inside `async def` Routes (`ollama.py:140, 192, 268`):**
  - `is_available()`, `list_models()`, and `inspect_running_models()` use synchronous `urllib.request.urlopen(..., timeout=2.0)` directly on the Uvicorn asyncio event loop thread.
  - Because `get_status()`, `get_catalog_status()`, `/api/ai/models`, `/api/ai/switch`, `/api/ai/chat`, and `/api/ai/stream` all invoke these methods, any unreachable/slow Ollama socket stalls **every** concurrent HTTP endpoint (health, metrics, SSE cancellation) for up to `2–6 s`.
  - Remediation: Migrate to shared async `httpx.AsyncClient` lifecycle (note `httpx==0.28.1` is already installed).
- **[Medium] Missing Route Input Bounds & Missing `requirements.txt`:** `ChatRequest.temperature` / `max_tokens` lack Pydantic `Field(ge=..., le=...)` bounds (`ai_provider.py:28-33`); `backend/requirements.txt` is missing despite docs referencing it.

---

## 8. Electron Security & Lifecycle Audit Findings (`desktop/src/`)

- **Window Isolation Status (`main.ts`):**
  - `mainWindow` (`lines 27-32`): `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
  - `companionWindow` (`lines 83-88`): Uncommitted fix now sets `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`. (Missing at `HEAD` `abe03dc`.)
  - **Missing Navigation Guards:** Neither window attaches `will-navigate` or `setWindowOpenHandler` to block arbitrary external redirects/popups.
- **IPC & Preload Bugs:**
  - **[High] Unvalidated `companion:action` Handler (`main.ts:157-160`):** Destructures `{ action, payload }` from untyped IPC input (`TypeError` crash on `null`/non-object) and lacks `event.senderFrame` origin check.
  - **[Medium] Broken Event Channel & Listener Leak (`main.ts:159`, `preload.ts:26-28`):** `main.ts` sends `'companion:event'`, whereas `preload.ts` listens on `'companion:state-update'`; `onStateChange` returns no cleanup/unsubscribe callback.
  - **[Medium] Expanded Companion Clipping (`main.ts:74-81`, `DynamicIsland.tsx:66`):** `companionWindow` is fixed `260x60` (`resizable: false`), clipping expanded `DynamicIsland` (`320x112 px`).
  - **[Medium] Unhandled Spawn Failure & Unawaited Exit Kill (`processManager.ts:36-74, 111-114`):** `startBackend` lacks a `ChildProcess.on('error', ...)` handler and resolves `true` unconditionally after `2500 ms`; `stopAll()` fires `taskkill` via async `exec()` without waiting for completion before `app.quit()`.

---

## 9. Frontend Correctness Audit Findings (`frontend/src/`)

- **API Endpoint & Transport Audit (Reconciling SSE/Token Question):** All backend calls pass through `frontend/src/services/api.ts` using **`fetch()` exclusively (`EventSource` is NOT used anywhere)**. Therefore, `POST /api/ai/stream` (`api.ts:177`) CAN send a custom `X-NEXUS-Token` header without putting secrets in query strings!
- **Confirmed Functional Defects:**
  - **[High] Fake Fallback Telemetry (`App.tsx:23-33`, `api.ts:41-58`):** Hardcodes `12.0%/12.4%` CPU, `5.6 GB` RAM used, and fallback limits `85% CPU / 1.5 GB RAM` (weaker than hard safety floor!) when backend is offline.
  - **[High] Silent Save Failure (`SettingsView.tsx:34-38`, `api.ts:59-64`):** `updateLimits()` never checks `res.ok`, and sliders allow `50–95%` CPU / `1.0–4.0 GB` RAM; `"Limits Saved"` appears even on HTTP `400`.
  - **[Medium] Ephemeral Chat & Ignored Context (`App.tsx:106, 111-116`, `ConversationWorkspace.tsx:111-112`):** Tab switches unmount `ConversationWorkspace` wiping history; `New Conversation` only sets `activeTab = 'chat'`; `activeProject` is unused.
  - **[Medium] UI Placeholders & Discovery Bugs:** `InfoPanel.tsx:144-175` hardcodes `"Engine: Phase 1 Mock"`; `SettingsView.tsx:40-51` hardcodes fake green compliance rules; `DynamicIsland.tsx:140-158` `voiceQuery` input does nothing and footer hardcodes `"Local-first (Offline)"`; `ProjectDiscovery.tsx` Skip button submits selected choices (`submitAnswer(false)`); `tasks`/`files` tabs are static placeholders; missing `/nexus-icon.svg` and undefined `bg-surface-base` / `animate-in` CSS classes.

---

## 10. Classified Summary of All Confirmed Bugs & Risks

| Severity | Finding | Primary Affected Files |
| :---: | :--- | :--- |
| **Critical** | Zero API authentication + `allow_origins=["*"]` with `allow_credentials=True` exposes `/api/system/shutdown`, `/api/memory/*`, `/api/ai/*` to any open browser tab | `backend/app/main.py:36-42`, `backend/app/api/*.py` |
| **Critical** | Zero DB isolation across all `11` test files (`4` direct writers pollute live `nexus.db`, inflate counts, inject `test_key_phase16`, alter worker count to `3`, and invoke `os.kill(..., SIGTERM)`) | `backend/tests/test_*.py`, `backend/app/core/config.py:12` |
| **Critical** | Plaintext secret storage risk in `MemoryService` (`add_memory` / `update_memory` lack secret filtering) + `PRAGMA user_version = 0` with no backups/migrations | `backend/app/services/memory.py`, `backend/app/db/database.py` |
| **High** | Blocking synchronous `urllib.request.urlopen()` inside `async def` FastAPI routes stalls event loop on Ollama slowness/timeouts | `backend/app/services/ai/ollama.py:140, 192, 268` |
| **High** | Unvalidated `companion:action` IPC destructuring + missing `will-navigate`/`setWindowOpenHandler` Electron guards | `desktop/src/main.ts:18-160` |
| **High** | Frontend fakes telemetry (`12.4%` CPU, `85%`/`1.5 GB` limits) when offline and displays `"Limits Saved"` on failed API calls | `frontend/src/App.tsx:23-33`, `api.ts:41-64`, `SettingsView.tsx:22-38` |
| **Medium** | `companion:event` vs `companion:state-update` mismatch + listener leak + clipped `260x60` companion window + unawaited `taskkill` + missing spawn error handler | `desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/src/processManager.ts` |
| **Medium** | `ResourceManager` state mutations across AnyIO worker threads lack shared state lock; hardcoded `antigravity_priority_active`; unused `active_workers` / `resource_logs` | `backend/app/services/resource_mgr.py` |
| **Medium** | Chat wiped on tab switch; `activeProject` ignored; `InfoPanel` mock text; `ProjectDiscovery` Skip bug; unrolled `stream_response` early connect errors | `ConversationWorkspace.tsx`, `InfoPanel.tsx`, `ProjectDiscovery.tsx`, `ollama.py` |
| **Low** | Missing `backend/requirements.txt`; stale `psutil`/`port 8000` docs; `MockAIProvider.unload_model` returns `True` when unloaded; missing `/nexus-icon.svg`; dead CSS classes | `README.md`, `ROADMAP.md`, `mock.py`, `frontend/index.html`, `ConversationWorkspace.tsx` |

*Potential Risk (Theoretical / Non-Reproduced Yet):* Host-header DNS rebinding against `127.0.0.1:8765` if browser connects via custom DNS hostname; Chromium offline speech-recognition unavailability in Electron desktop builds (informs later Phase G Voice design).

---

## 11. Assessment of External AI Reviews & Corrections Applied

- **Claude Review (Strongest for Security):** Correctly emphasized per-launch token (`crypto.randomBytes`), constant-time `hmac.compare_digest`, `Host` header allowlist against DNS rebinding, strict CORS for `file://` (`Origin: null`) and Vite dev origin, checking `fetch` vs `EventSource` for SSE headers, and clean small reversible batches.
- **ChatGPT Reviews (Master Structure & Priority):** Correctly preserved existing core architecture, flagged DB pollution and blocking `urllib`, and enforced evidence-first Stage 2 audit. **Corrections needed from repo evidence:** NEXUS uses **`unittest` (not `pytest`)**, must **preserve user data** rather than wiping `nexus.db` blindly, and has **no RTX 5060 Ti** target hardware on this codebase.

---

## 12. Separate Implementation Proposal A — Security & IPC Hardening (Stage 3)

*(Do not implement until approved. Split into small, independently revertible batches.)*

- **Design Choices:**
  1. **Per-Launch Session Token (`X-NEXUS-Token`):** Electron `desktop/src/main.ts` generates 32 random bytes (`crypto.randomBytes(32).toString('hex')`) in memory at launch (never logged, never written to disk) and passes `NEXUS_SESSION_TOKEN` in child `env` when spawning FastAPI. FastAPI middleware validates `hmac.compare_digest` on all `/api/*` routes **except** `GET /api/system/health` *(needed unauthenticated by Electron startup/health probe — returns non-sensitive `{status, service, version, pid}` only; all state/memory/AI/shutdown routes require token + custom `X-NEXUS-Action` confirmation check for `/api/system/shutdown` -> `401`/`403`)*.
  2. **Standalone Dev / Test Mode Compatibility:** When `NEXUS_ENV` is `test` or `development` without Electron spawning it, allow an explicit env var (`NEXUS_SESSION_TOKEN`) with a documented test fixture header injection so all `85+` tests pass without weakening production/fail-closed defaults (if `NEXUS_SESSION_TOKEN` is unset in non-test runs, reject protected routes or require startup config rather than silently disabling auth!).
  3. **Renderer Token Delivery & SSE:** `preload.ts` exposes `nexusAPI.system.getSessionToken()` (or synchronous in-memory `ipcRenderer.sendSync`? Prefer async `ipcRenderer.invoke('system:token')` scoped via `event.senderFrame` validation so main process sends token only to verified main/companion frame). `frontend/src/services/api.ts` attaches `X-NEXUS-Token` to **every `fetch()`**, including `POST /api/ai/stream` SSE (no URL query tokens!).
  4. **Strict CORS + Host Header Protection:** FastAPI validates `Host` header (`127.0.0.1:8765`, `localhost:8765`, plus `testserver` when `TestClient` runs) to block DNS rebinding (`403`). Replace `allow_origins=["*"]` with explicit local dev origin (`http://localhost:5173`, `http://127.0.0.1:5173`) and `null` (when `Origin` header from `file://` renderer accompanies valid token); disable `allow_credentials` unless needed.
  5. **Electron IPC & Window Hardening:** Keep `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` on both windows; block unauthorized navigation (`will-navigate`, `setWindowOpenHandler`); validate `companion:action` against explicit action allowlist; fix `'companion:state-update'` channel & return unsubscribe function in `preload.ts`; dynamically resize `companionWindow` (`320x112` on expand, `260x60` on collapse); await `taskkill` + handle `spawn` `'error'` in `processManager.ts`.
  6. **Memory Secret Scrubber + Logging Guard:** Regex + entropy pattern detector in new `SecretScrubber` helper gating `MemoryService.add_memory()` and `update_memory()` (rejecting API keys, JWTs, `Bearer`, `ghp_`, PEM private keys, password URIs -> HTTP `400`).

- **Recommended Security Batches:**
  - **Batch 3A (Backend Middleware & Secret Scrubber):** `backend/app/core/security.py`, `main.py`, `system.py`, `services/memory.py`, new security unit/adversarial tests.
  - **Batch 3B (Electron Token Injection & Frontend `api.ts`):** `desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/src/processManager.ts`, `frontend/src/services/api.ts`.
  - **Batch 3C (Electron IPC, Listener Leak, Spawn/Exit & Companion Sizing):** `desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/src/processManager.ts`, `frontend/src/components/companion/DynamicIsland.tsx`.

---

## 13. Separate Implementation Proposal B — Database Integrity & Test Isolation (Stage 4)

*(Must preserve existing user records in `nexus.db` — zero silent wipes.)*

- **Design Choices:**
  1. **Unittest DB Isolation (`backend/tests/_test_db.py`):** Provide a lightweight `unittest` mixin/context helper configuring `SQLITE_DB_PATH` (and re-initializing/resetting singleton DB path cleanly) inside `tempfile.TemporaryDirectory()` per test class/case. All `11` test suites stop reading/writing real `backend/data/nexus.db`, and shutdown tests mock `os.kill` cleanly instead of scheduling live `SIGTERM`.
  2. **Preserving User Data:** Keep current user rows in `backend/data/nexus.db` untouched (offer an optional explicit CLI/UI inspection/cleanup tool for test rows later if the user wants it).
  3. **Schema Migration Runner (`PRAGMA user_version` + `schema_migrations`):** Versioned, transactional forward migrations inside `database.py` (with automated pre-migration WAL-safe SQLite backup via `sqlite3.Connection.backup()`!).
  4. **Foreign Keys, Integrity & Resource Logs:** Verify `PRAGMA foreign_keys = ON`, `PRAGMA foreign_key_check`, and `PRAGMA integrity_check` via dedicated service method; implement bounded `resource_logs` inserts (only during active operations/events, automatically pruning rows older than retention cap, e.g., max `2,000` rows).

---

## 14. File-by-File Implementation Plan & Dependency Order (Stages 3–5 Preview)

1. **Pre-Stage 3 (User Decision):** Optional local commit of verified Stage 1 + Electron launch fix + roadmap docs.
2. **Stage 4 First or Co-Scheduled Batch 4A — Test Isolation (`backend/tests/*`, `database.py`, `config.py`):** Isolate all `unittest` suites into temp DBs FIRST so Stages 3 & 4 tests never touch real `nexus.db` again. *(Zero risk to runtime app behavior.)*
3. **Stage 3 (Security Batches 3A -> 3B -> 3C):** Auth token + CORS + Host check + Secret Scrubber -> Electron token bridge -> IPC/processManager/companion sizing.
4. **Stage 4 Remaining (Migrations, Backups, Recovery & Resource Log Retention):** `database.py`, `migrations.py`, `resource_mgr.py` thread lock & real Antigravity check.
5. **Stage 5 (Reliability & Async Ollama):** `ollama.py` `urllib` -> `httpx.AsyncClient` + lock/rollback fixes -> frontend honest telemetry & Settings error handling -> `backend/requirements.txt`.
6. **Stages 6–9 (Approved Future Phases):** UI/UX + Chat Persistence + Voice STT/TTS -> Multi-Agent AI Company -> FTS5/Nomic Memory -> Gmail OAuth + L1-L4 PC Automation -> Benchmarking/llama.cpp evaluation/Packaging.

---

## 15. Test Strategy, Resource Impact & Complexity Estimate

- **Test Strategy per Batch:**
  - *Security Tests:* `401` on missing/wrong `X-NEXUS-Token`, `403` on spoofed `Origin` / `Host` header, `200` with valid token + Vite/`file://` origin, custom shutdown header check, secret-injection rejection tests (`400`), malformed IPC payload resilience.
  - *Database Tests:* Temp-DB fixture isolation check (`nexus.db` mtime/hash unchanged across full suite), transactional migration rollback check on corrupt SQL, `sqlite3.Connection.backup()` + restore recovery verification, `resource_logs` retention cap check.
  - *Concurrency & Async Tests:* Non-blocking FastAPI `/api/system/health` check while mock Ollama `/api/tags` sleeps, shutdown lock guard, `ResourceManager` multi-thread stress test.
- **Hardware & Resource Impact:** Stages 3–5 add `< 1 MB` RAM overhead and zero persistent background threads/models, keeping idle RAM footprint low and preserving `>= 2.5 GB` reserve / `<= 70%` CPU defaults.
- **Estimated Complexity:**
  - *Test DB Isolation (Stage 4A):* Low (`1` focused batch)
  - *Security Hardening (Stage 3 A/B/C):* Medium (`3` small batches)
  - *DB Migrations, Backups & Retention (Stage 4B):* Medium (`1–2` batches)
  - *Async Ollama & Core Reliability (Stage 5):* Medium (`1–2` batches)

---

## 16. Items Requiring External Services, Hardware, or Explicit User Approval

- **Requires Your Explicit Approval:** Committing Stage 1 changes; starting Stage 3/4A implementation batches; installing any future packages (e.g., `keyring`, `httpx` test mocks, `vitest`); touching/cleaning test rows from `nexus.db`; live `phi4-mini:latest` testing; later adding `llama.cpp` or voice/email features.
- **Requires External Credentials / Services (Future Stage 9 only):** Gmail OAuth2 client/consent flow (stored via Windows Credential Manager/`keyring`), CVE/news web feeds while NEXUS is open.
- **Requires Local Hardware / Permissions (Future Stage 9 only):** Microphone + OS permission for offline Voice-to-Text, camera/files for Vision, local Wi-Fi phone for same-Wi-Fi access.
