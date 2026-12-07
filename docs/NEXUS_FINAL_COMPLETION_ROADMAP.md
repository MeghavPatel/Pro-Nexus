# NEXUS — Final Project Completion Audit & Implementation Roadmap

> **Document Purpose:** Part 22 Project Completion Audit mapping the actual `e:\blob ai` repository against the Master Completion Vision (*The Personal AI Company*).  
> **Audit Policy:** Read-only code, AST, SQLite `PRAGMA`, build, and test inspection. No application source code modified; no commits created; Ollama not started; no models downloaded.  
> **Audit Date:** 2026-12-07

---

## 1. Complete Repository Inventory

| Directory / Root File | Role | Key Contents Inspected |
| :--- | :--- | :--- |
| **`backend/app/`** | Python 3.14 FastAPI backend (`127.0.0.1:8765`, 18 `.py` files) | `main.py`, `core/config.py`, `db/database.py`, `api/` (`system.py`, `resources.py`, `discovery.py`, `memory.py`, `projects.py`, `ai_provider.py`), `services/` (`resource_mgr.py`, `discovery.py`, `memory.py`), `services/ai/` (`base.py`, `coordinator.py`, `factory.py`, `mock.py`, `ollama.py`, `registry.py`) |
| **`backend/data/`** | Local SQLite storage | `nexus.db` (81,920 bytes; WAL mode enabled; currently contains test-polluted rows from unisolated unit tests) |
| **`backend/tests/`** | `unittest` suite + lifecycle script | 11 `test_*.py` modules (`85` automated tests total) + `verify_lifecycle.py` |
| **`frontend/`** | React 19 + TypeScript + Tailwind + Vite (`localhost:5173`) | `package.json`, `tailwind.config.js`, `vite.config.ts`, `index.html`, `src/` (`App.tsx`, `types/index.ts`, `services/api.ts`, `styles/index.css`, 10 components across `chat/`, `companion/`, `discovery/`, `layout/`, `memory/`, `projects/`, `settings/`), `dist/` |
| **`desktop/`** | Electron 34 desktop shell (`tsc` -> `dist/`) | `package.json`, `tsconfig.json`, `src/main.ts`, `src/preload.ts`, `src/processManager.ts`, `dist/` |
| **`assets/`** | Branding SVGs | `banner.svg`, `favicon.svg`, `logo.svg` |
| **`benchmarks/` & `NEXUS_Benchmark/`** | Hardware & model benchmark scripts/reports | `benchmark.py`, `concurrent_benchmark.py`, `config.json`, 5 prompt fixtures, CSV/JSON results, Markdown reports |
| **`docs/`** | Technical documentation | `API_REFERENCE.md`, `ARCHITECTURE.md`, `DEVELOPMENT_HISTORY.md`, `FUTURE_IMPROVEMENTS.md`, `HARDWARE_PROFILE.md`, `KNOWN_LIMITATIONS.md`, `MODEL_BENCHMARKS.md`, `RESOURCE_MANAGEMENT.md`, `SECURITY_DESIGN.md`, `TESTING.md` |
| **`olama/`** | Gitignored local Ollama binary directory on disk | Not tracked in Git; untouched during audit |
| **Root Config & Docs** | Project metadata & Windows launchers | `package.json`, `.env.example`, `.gitignore`, `CHANGELOG.md`, `CONTRIBUTING.md`, `README.md`, `ROADMAP.md`, `SECURITY.md`, `run_nexus.bat`, `run_nexus_dev.bat` |

**Notable Dependency & Packaging Gaps Found:**
- `backend/requirements.txt` **does not exist**, despite being referenced by `README.md:134` and `CONTRIBUTING.md:31`.
- Backend runtime imports rely on stdlib plus `fastapi==0.128.0`, `uvicorn==0.40.0`, `httpx==0.28.1`, `pydantic==2.12.5`. `psutil` is **not installed** (contrary to `ROADMAP.md:34`).
- `frontend/` includes `clsx` and `tailwind-merge` in `package.json` without using them, and uses `tailwindcss-animate` classes (`animate-in fade-in`) without installing `tailwindcss-animate`.
- `frontend/public/` does not exist, leaving `<link rel="icon" href="/nexus-icon.svg">` in `frontend/index.html:5` broken.
- Zero automated tests or test runners exist in `frontend/` or `desktop/`.

---

## 2. Current Git State

- **Branch:** `main` (ahead of `origin/main` by 1 local commit).
- **HEAD Commit:** `abe03dc1e87fb639aa2667e4c555215bd0dfca7` — `feat(nexus): Phase 2.4 multi-model integration, fail-closed safety guards, and cross-provider concurrency lock` (2026-12-07).
- **Recent History (Last 5):**
  1. `abe03dc` Phase 2.4 multi-model integration, safety guards, coordinator lock
  2. `8a9eee9` Windows launchers + `ELECTRON_RUN_AS_NODE` fix
  3. `28f4d05` Electron start script fix
  4. `b77752b` Documentation, benchmarks, security, branding
  5. `901425b` Phase 2.3 real Gemma 3:1B SSE streaming & cancellation
- **Uncommitted Working Tree Changes (Windows CPU Telemetry Fix — Phase A Part 1):**
  - Modified: `backend/app/services/resource_mgr.py` (`CPU_CACHE_FRESHNESS_SEC = 1.0`, `threading.Lock`, `_get_cached_cpu_if_fresh()` for sub-15.6 ms `GetSystemTimes()` zero-delta preservation).
  - Modified: `docs/TESTING.md`, `ROADMAP.md`.
  - Untracked: `backend/tests/test_resource_cpu_cache.py` (10 unit tests).
  - *Note:* `git diff --check` exits `0`; working tree also emits LF->CRLF autocrlf warnings on modified files.

---

## 3. Existing Architecture Diagram (Verified Implementation)

```mermaid
flowchart TB
    subgraph Shell["Desktop Shell (desktop/src/) - Electron 34.5.8"]
        MainWin["mainWindow (1280x820, sandbox: true)"]
        CompWin["companionWindow (260x60, NO sandbox)"]
        ProcMgr["ProcessManager (ownedPids Set)"]
        Preload["preload.ts -> window.nexusAPI"]
    end

    subgraph UI["Frontend (frontend/src/) - React 19 + Tailwind + Vite"]
        AppTSX["App.tsx (polles /metrics 5s; silent fake fallback)"]
        ChatUI["ConversationWorkspace (724 lines, ephemeral state)"]
        OtherViews["ProjectDiscovery | ProjectList | MemoryManager | SettingsView | Placeholders (tasks/files)"]
        IslandUI["DynamicIsland + ExpressiveEyes"]
        APIClient["api.ts (unauthenticated http://127.0.0.1:8765/api)"]
    end

    subgraph Core["FastAPI Backend (127.0.0.1:8765) - CORSMiddleware(allow_origins=['*'])"]
        Routers["system | resources | discovery | memory | projects | ai_provider"]
        ResMgr["ResourceManager (Win32 GlobalMemoryStatusEx + GetSystemTimes + 1s cache)"]
        Coordinator["SharedGenerationCoordinator (asyncio.Lock)"]
        Registry["MODEL_REGISTRY (gemma3:1b, qwen2.5-coder:1.5b, phi4-mini, qwen3, nomic)"]
        Factory["AIProviderFactory -> OllamaAIProvider | MockAIProvider"]
        Services["DiscoveryService (static 2 flows) | MemoryService (LIKE %q%)"]
        DB["SQLite WAL (nexus.db) - FK pragma per connection, user_version=0"]
    end

    subgraph LocalAI["External Ollama Daemon (127.0.0.1:11434) - Unmanaged PID"]
        Ollama["Ollama REST API (/api/version, /api/tags, /api/ps, /api/chat, /api/generate)"]
    end

    MainWin --> UI
    CompWin --> IslandUI
    ProcMgr -->|"spawns & kills owned PID only"| Routers
    APIClient -->|"HTTP/SSE (No session token)"| Routers
    Routers --> ResMgr
    Routers --> Factory
    Routers --> Services
    Factory --> Coordinator
    Factory --> Registry
    Services --> DB
    Factory -->|"127.0.0.1 only"| Ollama
```

---

## 4. Existing Feature Inventory (Strict Evidence Classification)

Classification Legend: **Verified Complete** | **Implemented (Not Live-Verified)** | **Partially Implemented** | **Missing** | **Broken** | **Deferred (Hardware/Platform)**

| Module / Capability | Status | Evidence & File References |
| :--- | :--- | :--- |
| FastAPI core + SQLite WAL + 6 base tables | **Verified Complete** | `backend/app/main.py`, `backend/app/db/database.py` (`85/85` tests pass; `PRAGMA integrity_check` -> `ok`) |
| Win32 RAM/CPU telemetry + 1.0 s sub-15.6 ms cache + fail-closed gate | **Verified Complete** | `backend/app/services/resource_mgr.py` (`10/10` unit tests + live Windows probe pass) |
| Hard limits clamping (<= 80% CPU, >= 2.0 GB RAM) + SQLite persistence | **Verified Complete** | `backend/app/services/resource_mgr.py:78-115, 191-234`, `test_phase1_7_consistency.py` |
| Shared cross-provider generation lock (`SharedGenerationCoordinator`) | **Verified Complete** | `backend/app/services/ai/coordinator.py`, `test_phase2_4_2_cross_provider_lock.py` (9 tests) |
| Multi-model allowlist, system prompts, `/api/ai/catalog`, `/api/ai/switch`, `/api/ai/unload` | **Verified Complete** | `registry.py`, `ollama.py`, `ai_provider.py`, live Gemma/Qwen verified at `abe03dc` |
| Fail-closed `/api/ps` model ownership isolation | **Verified Complete** | `ollama.py:252-309, 373-416`, `test_phase2_4_1_safety_fixes.py`, live verified at `abe03dc` |
| SSE progressive streaming & AbortController cancellation (`aclosing`) | **Verified Complete** | `ai_provider.py:267-332`, `api.ts:160-219`, live Gemma/Qwen verified at `abe03dc` |
| Strict child-PID ownership tracking (`ownedPids`) in Electron | **Verified Complete** | `desktop/src/processManager.ts:11-27, 77-121` |
| `phi4-mini:latest` explicit confirmation + 4.0 GB RAM gate | **Implemented (Not Live-Verified)** | Logic & modal implemented (`registry.py:59-76`, `ConversationWorkspace.tsx:548-590`); mocked tests pass, live Ollama Phi-4 run pending |
| Floating Companion (`DynamicIsland`) | **Partially Implemented** | Renders eyes & expands visually, but `260x60` `companionWindow` clips expanded `320x112` card, `voiceQuery` input is dead, IPC channel mismatch (`companion:event` vs `companion:state-update`), lacks `sandbox: true` |
| Project Discovery (`DiscoveryService` + `ProjectDiscovery.tsx`) | **Partially Implemented** | Static 2-flow Q&A (`ecommerce`, `general_software`) + DB persistence works; "Not sure/Skip" bug, unrendered text-only questions, optimistic no-error-check approval, ignores `projects/{id}/approve` |
| Memory Engine (`MemoryService` + `MemoryManager.tsx`) | **Partially Implemented** | Category CRUD + conflict deactivation works; `LIKE %query%` only, no FTS5, no embeddings, no secret scrubber, no edit UI despite unused `Edit2` icon |
| Antigravity priority detection & `resource_logs` | **Broken / Stubbed** | `resource_mgr.py:362, 391` hardcodes `"antigravity_priority_active": True`; `resource_logs` table has `0` rows (nothing writes or prunes it) |
| Local API authentication & CORS restriction | **Missing** | Zero session token auth; `main.py:38` sets `allow_origins=["*"]` with `allow_credentials=True` |
| SQLite migrations (`user_version=0`), indexes, backup/restore | **Missing** | Raw `CREATE TABLE IF NOT EXISTS` only; no `schema_migrations`, no backups |
| Chat session persistence, project-scoped chat context, multi-turn history across tabs | **Missing** | No `conversations`/`messages` tables; switching away from `chat` unmounts component & wipes messages; `activeProject` ignored in `ConversationWorkspace.tsx:112` |
| Specialized AI Departments, Orchestrator, Debate Engine, Teacher Agent, Learning Agent | **Missing** | No agents, orchestrator, schema contracts, AST/security deterministic scanners, or debate engine exist (`tasks` & `files` tabs are static placeholders) |
| Automation L1-L4 Permission Framework & Action History | **Missing** | No permission tiers, staging directory, or action logs |
| Security Operations Center (SOC) & Research/News Intelligence | **Missing** | Zero scanners, zero `security_findings` or briefing feeds |
| Voice, Vision, Interview Practice, Same-Wi-Fi Phone Access | **Missing** | Future modules; microphone/camera/LAN server not implemented |
| Windows/Linux OS & Paging Research Experiments | **Deferred (Hardware/Platform)** | Benchmark scripts exist in `NEXUS_Benchmark/`, but cross-OS comparison & safe Windows baseline tuning scripts not yet built |

---

## 5. Final Feature Requirements Matrix (Prompt -> Repo Mapping)

| Master Requirement | Current Coverage | Target Phase | Definition of Done (DoD) |
| :--- | :--- | :--- | :--- |
| Windows CPU telemetry fix & live Phase 2.4 sign-off | Code & unit/live Windows verified (uncommitted); Phi-4 live pending | **Phase A** | Checkpoint commit approved; isolated DB tests pass (`85+`); Phi-4 live test passes or explicitly deferred; docs truthful |
| Per-launch API token + strict CORS + Electron companion sandbox + IPC hardening | Missing (`*` CORS, no token, unsandboxed companion, unvalidated IPC) | **Phase B** | Unauthenticated or untrusted-origin HTTP requests return `401`/`403`; both Electron windows have `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, navigation guards, validated IPC |
| Memory secret scrubber + backup/restore + SQLite migrations (`user_version`) + `resource_logs` pruning + real Antigravity detection | Missing / hardcoded | **Phase B** | Secrets (`Bearer`, `sk-`, `ghp_`, PEM, DB URIs) rejected/redacted before SQLite write; versioned idempotent migrations verified on scratch DBs; `resource_logs` capped; tests run on temp DBs |
| Design system primitives + responsive IDE-like dynamic central workspace + contextual right panel + fixed companion + accessibility + frontend tests | Monolithic `ConversationWorkspace`, fake offline stats, `user-select: none`, dead controls | **Phase C** | Reusable `Button`/`Modal`/`Input`/`Badge`/`Toast` primitives; explicit loading/empty/error/offline states; copyable text; `companionWindow` resizes cleanly; Vitest/RTL UI tests pass |
| Central Orchestrator + `AgentReport` Pydantic schemas + Supervisor + 3-4 Proposal Debate + 6 Eng Depts (deterministic scanners first) + Teacher Agent | Missing (`tasks`/`files` placeholders) | **Phase D** | Sequential queue respects `SharedGenerationCoordinator` & admission gate; AST/PRAGMA/secret scanners supply real file/line evidence; invalid/ungrounded agent JSON rejected; 2-level Teacher output wired in UI |
| SQLite FTS5 + on-demand `nomic-embed-text:latest` vectors + Propose-Only Learning Agent | `LIKE %q%` only; no FTS5, no embeddings, no learning | **Phase E** | FTS5 + cosine vector hybrid search returns ranked project-isolated memory; Nomic runs sequentially via lock & unloads (`keep_alive: 0`); learned patterns require explicit user approval |
| L1-L4 Permission Guard + `scratch/` two-phase staging + Action History + SOC Dashboard + configurable Research/Intel briefings | Missing | **Phase F** | L4 blocked without explicit modal + token; SOC displays real open/fixed/accepted findings without claiming 100% security; intel refresh manual/scheduled in-app only; no background scans when exited |
| Voice (VAD/STT/TTS) + Vision + Interview Practice + Companion quick-actions + Opt-in Same-Wi-Fi Phone Access | Missing | **Phase G** | Explicit mic/cam indicators & cancel; paired LAN devices authenticated via short-lived token & revocable; zero public `0.0.0.0` exposure by default |
| Hardware/OS Linux vs Windows benchmarks, profiling, onboarding, Windows packaging | Unpackaged Node/Python scripts | **Phase H** | Measured cold/warm TTFT, tok/s, RAM/CPU CSV benchmarks across Antigravity load; packaged desktop installer smoke-tested without killing external Ollama |

---

## 6. Verified Completed Work

All items below were verified in source code and runtime tool output:
1. **Shared Cross-Provider Lock (`backend/app/services/ai/coordinator.py`):** Single `asyncio.Lock` prevents overlapping generation, model switching, mode switching, or unloading across `OllamaAIProvider` and `MockAIProvider` (`9/9` tests in `test_phase2_4_2_cross_provider_lock.py`).
2. **Model Allowlist & Confirmation Gate (`backend/app/services/ai/registry.py`):** Non-mutating request-time system prompt injection (`qwen2.5-coder:1.5b`, `phi4-mini:latest`), blocks `nomic-embed-text:latest` and unknown tags from chat, enforces `>= 4.0 GB` RAM + `is_explicit_confirmation` for Phi-4 (`14/14` tests in `test_phase2_4_multimodel.py`).
3. **Fail-Closed Resource & Ownership Checks (`resource_mgr.py`, `ollama.py`):** Rejects inference when Win32 RAM/CPU telemetry or `/api/ps` inspection fails (`10/10` tests in `test_phase2_4_1_safety_fixes.py`); Windows sub-15.6 ms `GetSystemTimes()` cache fix passes `10/10` new tests + live rapid-call verification + full `85/85` backend test suite (`1.847 s`).
4. **Live Multi-Model Switching & Ownership (`abe03dc`):** Previously verified live against Ollama `v0.40.3` with `gemma3:1b` (`28.3-32.5 tok/s`) <-> `qwen2.5-coder:1.5b` (`25.0-26.5 tok/s`), `keep_alive: 0` recovery (`+0.83 GB`), and external `/api/ps` model protection.
5. **TypeScript Production Builds:** `npm --prefix frontend run build` (`vite build` 6.93 s, `0` errors) and `npm --prefix desktop run build` (`tsc`, `0` errors) both pass as of this audit.

---

## 7. Incomplete Work

1. **Uncommitted Phase A Cleanup & `phi4-mini` Live Check:** New CPU cache fix is uncommitted; `phi4-mini:latest` live confirmation/generation/unload test is still pending; `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `ROADMAP.md:34` contain stale docs (`port 8000`, `42/42 tests`, missing `requirements.txt`, non-existent `psutil`).
2. **No Test Database Isolation:** 9 of 11 backend tests mutate `backend/data/nexus.db` directly, inflating `projects` (23), `discovery_sessions` (48), and `memories` (73).
3. **Zero Agent/Orchestration Layer:** `tasks` and `files` tabs are empty stubs; no orchestrator, deterministic scanners, Supervisor, Debate engine, or Teacher/Learning agents exist.
4. **No Chat Persistence or Project Binding:** Refreshing or switching tabs destroys chat messages; `activeProject` is ignored by `ConversationWorkspace`.
5. **No FTS5 or Semantic Embeddings:** `memories` uses plain `LIKE`; `nomic-embed-text:latest` has no runtime service or vector storage.
6. **Zero Automation, SOC, Research, Voice/Vision, or Phone Access Modules.**

---

## 8. Confirmed Bugs & Security Findings

*Note: Findings below are directly observed in source code. Never interpret absence of additional findings as proof of complete security.*

### Critical / High Severity
1. **Unauthenticated Localhost Backend + Wildcard CORS ([`backend/app/main.py:36-42`](file:///e:/blob%20ai/backend/app/main.py#L36-L42))**
   - *Evidence:* `CORSMiddleware(allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])` with no authentication middleware on any router (`/api/system/shutdown`, `/api/memory/*`, `/api/ai/*`, `/api/resources/limits`).
   - *Impact:* Any arbitrary website open in the user's browser can issue cross-origin HTTP requests to `127.0.0.1:8765` to read memories/projects, exhaust CPU/RAM via `/api/ai/stream`, or terminate NEXUS via `/api/system/shutdown`.
   - *Remediation:* Generate a cryptographically random per-launch `X-NEXUS-Token` in Electron (`main.ts` -> backend env + preload/IPC delivery, or scoped dev bootstrap) validated by FastAPI middleware on protected routes; restrict CORS explicitly to allowed local origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `file://`/null custom scheme without wildcard credentials).

2. **Missing Electron Sandbox on `companionWindow` & Missing Navigation Guards ([`desktop/src/main.ts:73-96`](file:///e:/blob%20ai/desktop/src/main.ts#L73-L96))**
   - *Evidence:* `mainWindow` (`main.ts:31`) sets `sandbox: true`, whereas `companionWindow` (`main.ts:83-87`) omits `sandbox: true`. Neither window sets `will-navigate` or `setWindowOpenHandler` handlers.
   - *Impact:* Reduced renderer process isolation on the always-on-top companion window.
   - *Remediation:* Add `sandbox: true` to `companionWindow`, keep `contextIsolation: true` and `nodeIntegration: false`, and deny unexpected navigations/popups via `will-navigate` and `setWindowOpenHandler`.

3. **Unvalidated IPC Payload Crash & Broken Channel Naming ([`desktop/src/main.ts:151-154`](file:///e:/blob%20ai/desktop/src/main.ts#L151-L154), [`desktop/src/preload.ts:26-28`](file:///e:/blob%20ai/desktop/src/preload.ts#L26-L28))**
   - *Evidence:* `ipcMain.on('companion:action', (_event, { action, payload }) => ...)` destructures untyped IPC input without null/schema checks (throws `TypeError` in main process on malformed payload), forwards `'companion:event'` while `preload.ts:27` listens on `'companion:state-update'`, and `onStateChange` leaks `ipcRenderer` listeners without returning an unsubscribe callback. No `event.senderFrame` validation exists.

4. **Plaintext Secret Storage Risk in Memory & DB Integrity Gaps ([`backend/app/services/memory.py:32-75`](file:///e:/blob%20ai/backend/app/services/memory.py#L32-L75), [`backend/app/db/database.py`](file:///e:/blob%20ai/backend/app/db/database.py))**
   - *Evidence:* `MemoryService.add_memory()` writes arbitrary `content` straight into SQLite with zero secret filtering (`Bearer`, `sk-`, `ghp_`, `PRIVATE KEY`, connection strings). `PRAGMA user_version` is `0` with no `schema_migrations` table.
   - *Impact:* Users or future automated extractors could accidentally persist secrets into searchable memory, and future schema changes lack transactional versioned migrations.

### Medium Severity Functional & Safety Bugs
5. **Silent Fake Resource Telemetry When Backend Offline ([`frontend/src/App.tsx:23-33`](file:///e:/blob%20ai/frontend/src/App.tsx#L23-L33), [`frontend/src/services/api.ts:41-58`](file:///e:/blob%20ai/frontend/src/services/api.ts#L41-L58))**
   - *Evidence:* Initial UI state and `safeFetch` fallback fabricate `cpu_percent: 12.0/12.4`, `ram_used_gb: 5.6`, `ram_available_gb: 10.1`, and `getLimits` fallback fabricates `{ max_cpu_percent: 85, min_ram_gb: 1.5 }` (below the hard 2.0 GB floor!). Violations of Evidence-First / "never make a failed request look successful".
6. **Hardcoded `antigravity_priority_active: True` ([`backend/app/services/resource_mgr.py:362, 391`](file:///e:/blob%20ai/backend/app/services/resource_mgr.py#L362-L391))**
   - *Evidence:* Always returns `True` regardless of running processes; `resource_logs` table also remains permanently empty (`0` rows).
7. **Synchronous Blocking Calls Inside Async FastAPI Methods ([`backend/app/services/ai/ollama.py:140, 192, 268`](file:///e:/blob%20ai/backend/app/services/ai/ollama.py#L140-L268))**
   - *Evidence:* `is_available()`, `list_models()`, and `inspect_running_models()` are `async def` functions using synchronous `urllib.request.urlopen(..., timeout=2.0)`, blocking the Uvicorn asyncio event loop during timeouts.
8. **Silent Failure & Data Bugs in Frontend Views:**
   - `SettingsView.tsx:34-38` / `api.ts:59-64`: `updateLimits` does not check `response.ok` -> shows `"Limits Saved"` even on HTTP `400` or network error.
   - `ProjectDiscovery.tsx:195-207`: "Not sure / Skip" triggers `submitAnswer(false)` identically to "Accept as Assumption" (submitting `selectedChoices` instead of skipping), ignores text-only questions without `allow_custom`, and `Approve Specification` ignores `api.projects.approve()` and lacks `try/catch`.
   - `App.tsx:111`: Unmounting `ConversationWorkspace` on tab change destroys live chat messages; `Sidebar` "New Conversation" does nothing beyond selecting `'chat'`.
9. **Electron Backend Shutdown Race & Unhandled Spawn Errors ([`desktop/src/processManager.ts:36-74, 111-114`](file:///e:/blob%20ai/desktop/src/processManager.ts#L36-L114))**
   - *Evidence:* `startBackend()` attaches no `'error'` handler (throws unhandled error if `python` binary is missing) and unconditionally resolves `true` after 2500 ms. `stopAll()` runs `exec('taskkill ...')` without awaiting completion before `app.quit()`.

---

## 9. UI/UX Audit

*Note on Screenshots:* Live browser/Electron screenshots were **not captured** during this audit to avoid launching backend processes or mutating `nexus.db` before code changes. All UI/UX findings below are directly verified from TSX/CSS/Electron files and the passing Vite production build (`dist/`).

### Positive Foundation
- Cohesive dark obsidian (`#0B0C10`) and subtle lavender (`#9D8CFF`) palette defined in `frontend/tailwind.config.js`.
- `ConversationWorkspace.tsx` properly implements SSE streaming display, inline TPS metrics, AbortController stop button + `isStopping` race guard, and the Phi-4 explicit confirmation modal.

### Critical UI/UX Defects to Fix in Phase C
1. **Unusable Text Selection (`frontend/index.html:16`, `App.tsx:87`):** Global `user-select: none` / `select-none` prevents users from highlighting and copying AI responses, code, or error details.
2. **Broken CSS Tokens & Missing Assets:** `bg-surface-base` (`ConversationWorkspace.tsx:427-428`) and `animate-in fade-in` (`ProjectDiscovery.tsx:148, 223`) resolve to nothing; `/nexus-icon.svg` (`index.html:5`) 404s; `Inter`/`JetBrains Mono` have no bundled font fallback assets.
3. **Dead Controls & Static Misleading UI:**
   - `InfoPanel.tsx:144-175`: Hardcoded `"AI Architecture (Phase 1)"` / `"Engine: Phase 1 Mock"`, contradicting live status.
   - `SettingsView.tsx:40-51`: Hardcoded green compliance rules instead of real telemetry/security status.
   - `DynamicIsland.tsx:66, 140-158`: Expanded widget (`320x112 px`) overflows `companionWindow` (`260x60` fixed, `resizable: false`); `voiceQuery` input and Header companion `onOpenMain` are no-ops; footer hardcodes `"Local-first (Offline)"`.
   - `tasks` & `files` tabs in `App.tsx:144-153` render dead placeholders instead of real workspaces.
4. **Missing States & Accessibility:**
   - Zero loading spinners or error banners in `ProjectList`, `MemoryManager`, `SettingsView`, or `ProjectDiscovery`.
   - Clickable `<div>` cards/options lack `role="button"`, `tabIndex`, and `Enter`/`Space` handling; modals lack `role="dialog"`, `aria-modal`, Escape closing, and focus trapping.
   - No shared UI primitive library (`Button`, `Modal`, `Card`, `Badge`, `EmptyState`, `ErrorBanner`).
5. **Central Workspace Does Not Adapt Contextually:** Currently shares one layout with static right-panel info instead of dynamically adapting contextual panels to Chat, Architecture/Engineering Departments, Discovery, Security SOC, Memory, and Automation.

---

## 10. Resource & Hardware Assessment

**Target Machine:** ASUS VivoBook 15 X1504ZA | Intel Core i3-1215U (2P + 4E cores, 8 logical threads, 15W base / 55W max turbo) | 16 GB DDR4 (shared with Intel UHD Graphics) | 512 GB NVMe SSD | Windows 11 Home.

### Measured Telemetry & Benchmark Evidence
*(Distinguishing historical Nov 23 benchmarks, `abe03dc` live Ollama verification, and post-`abe03dc` Windows telemetry check — none are future guarantees.)*

| Workload / State | Measured Speed | Peak RAM | Min Free RAM | CPU Profile | Source |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Antigravity Active Baseline | N/A | `9.85 GB` | `5.85 GB` | `19.9%` avg / `28.8%` peak | `NEXUS_Concurrent_Benchmark_Report.md` |
| + `gemma3:1b` (Nov 23 / `abe03dc`) | `25.86-32.5 tok/s` | `10.69 GB` | `5.01 GB` | `67.9%` avg / `79.6%` peak (`93%` cold burst at `abe03dc`) | Benchmark + `TESTING.md` |
| + `qwen2.5-coder:1.5b` | `23.88-26.5 tok/s` | `10.95 GB` | `4.75 GB` | `65.7%` avg / `76.6%` peak (`96.1%` cold burst at `abe03dc`) | Benchmark + `TESTING.md` |
| + `phi4-mini:latest` (Restricted) | `10.12 tok/s` | `12.60 GB` | `3.10 GB` | `64.5%` avg / **`88.0%` peak** | Concurrent Benchmark |
| + `nomic-embed-text:latest` | `0.208 s/vec` batch | `9.93 GB` | `5.77 GB` | `50.2%` | Concurrent Benchmark |
| Sub-15.6 ms `GetSystemTimes` Fix | 10 calls in `0.32 ms` | Minimal | Unchanged | Stale `>1.0 s` fails closed; recovers at `50 ms` | Post-`abe03dc` live Windows check |

### Architectural Constraints Derived from Hardware
1. **Strict Single-Model Residency:** Loading two models simultaneously pushes RAM past 14.5 GB, forcing OS swap/pagefile major page faults on every token (`<1-2 tok/s` + SSD wear + Antigravity stutter).
2. **Admission Control != Runtime Throttling:** Admission gates reject starting work above `70%`/`80%` CPU or below `2.5`/`2.0` GB RAM (`4.0 GB` for `phi4-mini`), but cannot stop transient CPU bursts (`93-96%`) once `llama-server` runs. Hence sequential scheduling + short bounded prompts (`<= 2,500-4,000` tokens via AST/PRAGMA pre-filtering) + prompt `keep_alive: 0` eviction are mandatory.
3. **Deterministic First, LLM Second:** Static Python scanners run in milliseconds at negligible RAM; small 1B-1.5B models only interpret distilled evidence.

---

## 11. Dependency Graph

```mermaid
flowchart LR
    PhaseA["Phase A: Foundation Completion\n(Test DB Isolation, Live Phi-4, Docs Sync, Checkpoint)"]
    PhaseB["Phase B: Security & Data Integrity\n(Token Auth, CORS, Sandbox, Secret Scrubber, DB Migrations, Backup, Antigravity Telemetry)"]
    PhaseC["Phase C: UI/UX Completion\n(Design System, Dynamic Workspace, Fix Dead Controls, Companion Sizing, Vitest UI Tests)"]
    PhaseD["Phase D: Core Intelligence\n(Deterministic Scanners, Orchestrator Queue, Agent Contracts, Supervisor, Debate, Teacher)"]
    PhaseE["Phase E: Memory & Learning\n(SQLite FTS5, On-Demand Nomic Vectors, Propose-Only Learning Agent)"]
    PhaseF["Phase F: Automation & Intelligence\n(L1-L4 Permission Gate, Staging, Action History, SOC, Research Feeds)"]
    PhaseG["Phase G: Advanced Interaction\n(Voice, Vision, Interview Mode, Same-Wi-Fi Opt-In Pairing)"]
    PhaseH["Phase H: Optimization & Release\n(Win vs Linux Benchmarks, Profiling, Packaging, Full Regression)"]

    PhaseA --> PhaseB
    PhaseB --> PhaseC
    PhaseB --> PhaseD
    PhaseC --> PhaseD
    PhaseD --> PhaseE
    PhaseB --> PhaseE
    PhaseD --> PhaseF
    PhaseE --> PhaseF
    PhaseC --> PhaseG
    PhaseF --> PhaseG
    PhaseF --> PhaseH
    PhaseG --> PhaseH
```

---

## 12. Prioritized Implementation Roadmap & Definition of Done

### Phase A — Foundation Completion (Finish Current Milestone)
- **Objective:** Close remaining Phase 2.4 / Windows telemetry items cleanly and establish a non-polluting test baseline before adding security/company layers.
- **Required Modifications:** Isolate backend unit tests using temporary SQLite paths (`nexus.db` no longer mutated by tests); fix async-blocking `urllib` calls in `ollama.py` (`httpx.AsyncClient` or `asyncio.to_thread`); add `backend/requirements.txt`; align `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `ROADMAP.md`; commit verified baseline (with user approval) and execute controlled live `phi4-mini:latest` check.
- **Risks & Resource Cost:** Minimal runtime impact; fixes event-loop stalls cleanly.
- **Definition of Done:** Zero test writes to production `data/nexus.db`; all `85+` backend tests & Vite/Electron builds pass; `git status` cleanly reviewed and checkpointed upon user approval.

### Phase B — Security & Data Integrity Hardening
- **Objective:** Secure the local loopback perimeter, Electron shell, and SQLite persistence layer.
- **Existing Baseline:** `main.ts` sandboxes only `mainWindow`; `main.py` allows `*` CORS with zero auth; `database.py` lacks migrations/backups; `memory.py` lacks secret scrubbing; `resource_mgr.py` hardcodes `antigravity_priority_active`.
- **Required Modifications:**
  1. Per-launch CSPRNG `X-NEXUS-Token` middleware + strict localhost origin CORS (`main.py` + `desktop/src/main.ts` + `preload.ts` + `api.ts`).
  2. `sandbox: true` on `companionWindow` + `will-navigate`/`setWindowOpenHandler` + strict IPC schema & `senderFrame` validation + proper `error`/`await taskkill` handling in `processManager.ts`.
  3. Transactional `schema_migrations` (`PRAGMA user_version`) + WAL-safe SQLite backup/restore + bounded `resource_logs` writer/pruner (max e.g. 2,000 rows, active-run logging only).
  4. Regex + entropy `SecretScrubber` gating `MemoryService.add_memory()` and `update_memory()`.
  5. Lightweight process check for Antigravity/IDE CPU/RAM impact (cached 5-10s via Win32 `CreateToolhelp32Snapshot`, zero `psutil` bloat unless justified).
- **Risks & Resource Cost:** Token bootstrap mismatch between Vite browser dev mode and Electron must be handled cleanly via documented dev token or Electron-injected preload bridge; `<1%` CPU for 5-10s cached process check.
- **Test Strategy:** Adversarial HTTP auth/CORS rejection tests (`401`/`403`), secret-injection unit tests, scratch-DB migration & rollback tests, Electron IPC validation tests.
- **Definition of Done:** All protected routes reject missing/invalid token; secrets never persist in `memories`; DB backups restore cleanly with `PRAGMA foreign_key_check` & `integrity_check` passing.

### Phase C — UI/UX Completion & Design System
- **Objective:** Turn the frontend into a cohesive, accessible, honest developer workspace with zero dead controls or fake data.
- **Required Modifications:**
  1. Shared component primitives (`Button`, `Card`, `Modal`, `Badge`, `StatusBanner`, `EmptyState`, `ConfirmDialog`) + fix `surface-base`, remove `tailwindcss-animate` dead classes, enable selective text selection (`select-text`) in workspace content, add missing `/nexus-icon.svg`.
  2. Fix `api.ts` to report real `"offline"` / `"unavailable"` telemetry states instead of fake `12.4%` CPU / `85%` limit fallbacks, and enforce `response.ok` in `updateLimits()`.
  3. Persist conversations/messages in SQLite (`conversations`, `messages` tables); preserve chat state across tabs; bind `activeProject` context; fix `New Conversation`, `ProjectDiscovery` Skip/text/approve bugs, `MemoryManager` inline editing + search debounce + delete confirm, and dynamic `InfoPanel` live model/status display.
  4. Replace static `tasks`/`files` placeholders cleanly as prepared entry points for Phase D/F (Orchestrator / SOC) without fake data.
  5. Fix `companionWindow` dynamic sizing (`setBounds`/`setSize` on expand/collapse), fix IPC channel (`companion:state-update` + listener cleanup), remove dead hardcoded `"Offline"` string.
  6. Add Vitest + React Testing Library frontend tests.
- **Risks & Resource Cost:** Zero idle polling increases (keep 5s low-frequency / pause when hidden).
- **Definition of Done:** Every screen handles Loading, Empty, Error, Offline, Disabled, and Success cleanly; zero dead controls or fake metrics; keyboard Tab/Escape accessibility verified; frontend component tests + production builds pass.

### Phase D — Core Multi-Agent Intelligence & Orchestrator
- **Objective:** Implement the Personal AI Company engineering team grounded by deterministic scanners and serialized through `SharedGenerationCoordinator`.
- **Architecture & Dependencies:**
  - `analyzers/`: deterministic Python AST inspector, SQLite `PRAGMA` schema inspector, regex secret scanner, dependency manifest inspector (`requirements.txt` / `package.json`).
  - `agents/`: Pydantic `AgentReport` / `EvidenceItem` / `AgentFinding` strict schema validator; `Orchestrator` sequential task queue honoring `SharedGenerationCoordinator` + `ResourceManager`; `Senior Architect (Supervisor)`; 5 specialized roles (`UI/UX`, `Bug Hunter`, `Data Integrity`, `Security`, `Performance`); `3-4 Proposal Debate` engine for non-trivial architecture decisions; `Teacher Agent` (2-level Simple + Technical explanation).
  - Model batching optimization: group consecutive `qwen2.5-coder:1.5b` steps before switching once to `gemma3:1b` for Teacher synthesis to avoid repeated cold-load penalties.
- **Risks & Resource Cost:** Small 1B-1.5B models hallucinate on large inputs or drop strict JSON -> enforce `<= 2,500`-token distilled evidence slices, schema validation retries, and supervisor rejection of unverified file/line claims.
- **Test Strategy:** Schema validation tests, coordinator queue cancellation mid-pipeline tests, deterministic analyzer ground-truth tests, mocked multi-agent debate tests.
- **Definition of Done:** Running an orchestrator review on a target project produces schema-valid, file/line-grounded findings, optional supervisor debate comparison, and 2-level Teacher explanation with full abort/cancellation support.

### Phase E — Hybrid Memory (FTS5 + Nomic) & Personal Learning
- **Objective:** Upgrade retrieval from `LIKE %query%` to hybrid FTS5 + on-demand semantic search and build approval-gated workflow learning.
- **Required Modifications:** Add `memories_fts` (FTS5 virtual table with sync triggers) + `memory_embeddings` (`768`-dim vectors in SQLite BLOBs computed sequentially on demand by `nomic-embed-text:latest` only when chat is idle and unloaded afterward via `keep_alive: 0`). Add `learning_candidates` propose-only workflow pattern detector (requires explicit user Accept/Edit/Reject).
- **Risks & Resource Cost:** `nomic-embed-text:latest` uses `+0.12 GB` RAM delta (`~0.208 s/vec`); strictly single-model sequential via coordinator.
- **Definition of Done:** Hybrid lexical + semantic retrieval ranks project-isolated memories accurately; secret scrubber blocks credentials; learned preferences never auto-activate without explicit user click.

### Phase F — Permissioned Automation, SOC & Research Intelligence
- **Objective:** Add reversible L1-L4 automation with staging, a truthful Security Operations Center, and manual/in-app technology briefings.
- **Required Modifications:** `PermissionGuard` (`Level 1 Read` -> `Level 2 Prepare/scratch` -> `Level 3 Reversible Execute` -> `Level 4 Sensitive Confirmation Modal`), `action_history` audit table, unified `SOC` dashboard (`security_findings` with `open`/`fixed`/`accepted_risk`/`false_positive`), and `Research/Intel` briefing manager comparing real dependency manifests against user-configured feeds on manual/in-app refresh only.
- **Risks & Resource Cost:** High blast radius if file writes/commands escape project boundary -> enforce canonical path jail (`resolve()` inside authorized workspace) and two-phase staging previews.
- **Definition of Done:** Path traversal & unapproved Level 4 calls fail `403`; SOC never claims 100% security; intel fetches only on explicit user action or in-app schedule.

### Phase G — Advanced Interaction & Same-Wi-Fi Pairing (Modular Opt-In)
- **Objective:** Deliver controlled Voice, Vision, Interview Practice, Companion voice/orchestrator triggers, and opt-in Local Wi-Fi Phone Access.
- **Constraints & Dependencies:** Requires user hardware (mic/camera) and explicit opt-in security design. Phone access must require explicit toggle, time-limited pairing code/device token, device revocation table, LAN-subnet validation, TLS or encrypted tunnel guidance, and **never** expose unauthenticated endpoints to LAN/internet.

### Phase H — Hardware Optimization, OS Benchmarks & Release Readiness
- **Objective:** Conduct scientific Windows 11 vs optional Linux live/dual-boot inference benchmarks, tune context budgets/caches, verify packaging (`electron-builder` / NSIS), complete user onboarding, and run full end-to-end QA on the ASUS VivoBook 15.

---

## 13. Estimated Complexity & Testing Requirements

| Phase | Complexity | Primary Test Layers Required |
| :--- | :---: | :--- |
| **Phase A** | Low (`1` session) | Isolated `unittest` suite (`85+`), async event-loop non-blocking tests, optional live Phi-4 check |
| **Phase B** | Medium (`2-3` sessions) | HTTP auth/CORS adversarial tests, IPC fuzz/null payload tests, secret regex/entropy suite, DB migration + backup restore tests |
| **Phase C** | Medium-High (`3-4` sessions) | Vitest + React Testing Library component/state tests, Playwright/Electron E2E smoke + companion resize/lifecycle tests |
| **Phase D** | High (`4-6` sessions) | AST/PRAGMA analyzer deterministic tests, coordinator queue cancellation tests, Pydantic contract & evidence-grounding tests |
| **Phase E** | Medium (`2-3` sessions) | FTS5 ranking + vector cosine unit tests, sequential Nomic load/unload integration test, approval-gate tests |
| **Phase F** | High (`4-5` sessions) | Path-traversal / L1-L4 security tests, staging rollback tests, SOC lifecycle & offline briefing parser tests |
| **Phase G** | High (`4-6` sessions) | Device pairing/revocation & LAN auth penetration tests, audio/permission state tests, manual hardware QA |
| **Phase H** | Medium (`2-3` sessions) | Automated thermal/TTFT/tok/s/RAM regression benchmark suite (`NEXUS_Benchmark`), clean-install packaging verification |

---

## 14. Antigravity Capability & Hardware Limitations

1. **No Concurrent Heavy Models:** `16 GB` shared RAM + Antigravity IDE (`~2.5 GB`) + Windows (`~4.5 GB`) makes parallel LLM processes unviable (`>= 14.5 GB` -> pagefile thrashing).
2. **1B-1.5B Reasoning Ceiling:** Small local models cannot reliably perform multi-file static analysis alone; deterministic code analyzers must pre-compute exact facts before LLM synthesis.
3. **No OS-Wide CPU Throttling:** Resource Manager gates *admission* only; active `llama-server` threads will still burst near `93-96%` CPU temporarily during inference.
4. **Desktop Screenshots / Live GUI Automation:** Not executed during read-only audits without starting the dev server; requires explicit Phase C verification sessions.
5. **No Background Daemon When Closed:** By architectural safety rule, scheduled automations, intel refreshes, and memory indexing stop completely when NEXUS exits.

---

## 15. Features Requiring External Services, Credentials, Hardware, or Explicit Approval

| Category | Features | Requirement |
| :--- | :--- | :--- |
| **Explicit User Approval Before Running/Starting** | Every Phase A -> H implementation batch; Git commits/pushes; installing any Python/npm dependencies (`vitest`, `playwright`, `sqlite-vec`, etc.); deleting user data or destructive migrations; Level 4 automation actions (`DELETE`, external sends, package installs) | Written user approval per phase/action |
| **Heavy / Restricted Model Execution** | Loading/benchmarking `phi4-mini:latest` (`~2.49 GB` disk, `>= 4.0 GB` free RAM floor) | Explicit confirmation (`is_explicit_confirmation: true`) + live Ollama |
| **External Services & Network Access** | Research & News Intelligence feeds (`Ollama` releases, Python/npm CVE advisories); external email/calendar/GitHub OAuth connectors | Internet access while NEXUS is open + user-provided OAuth tokens stored in Windows DPAPI/`keyring` (never `nexus.db`) |
| **Local Hardware & OS Permissions** | Voice STT/TTS & Interview Practice; Vision image capture/inspection; Windows Defender-safe power tuning & Linux dual-boot benchmark | Physical microphone/webcam + OS mic/cam permission; physical second OS partition/USB for Phase H Linux comparison |
| **Local Network Device & Setup** | Same-Wi-Fi Phone Access | Smartphone on same local Wi-Fi, explicit opt-in toggle, paired device token + TLS/LAN boundary confirmation |
