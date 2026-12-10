# NEXUS System Architecture

## 1. Architectural Overview

NEXUS is a local-first personal AI desktop operating workspace combining an Electron + React 19 UI, a Grok-inspired Mini Dynamic Island (`Alt+Space`), a FastAPI security & orchestration backend on `127.0.0.1:8765`, and constrained local inference (`Ollama` or embedded `llama-server` GGUF) alongside a deterministic **Level 2 Safe Action Layer**.

<div align="center">
  <img src="../assets/nexus_architecture.jpg" alt="NEXUS Core System Architecture Diagram" width="100%" />
</div>

```mermaid
flowchart TB
    subgraph UI ["Presentation Layer (Renderer Process)"]
        React["React 19 Obsidian Workspace<br/>(Chat, Projects, Research, Actions Log, Memory, Settings)"]
        Island["Mini Dynamic Island (#companion)<br/>(GrokBlob, Waveform, Quick Actions)"]
        APIClient["API Service Layer (fetch + SSE + X-NEXUS-Token)"]
    end

    subgraph Host ["Desktop Lifecycle Layer (Electron Main)"]
        Electron["Electron Shell (main.ts + preload.ts)"]
        ProcMgr["ProcessManager (Owned Backend PID Set)"]
        Lifecycle["Mutual Visibility & Clean Quit<br/>(Main X quits cleanly; companion:close hides pill)"]
    end

    subgraph Security ["Loopback Security Boundary (127.0.0.1:8765)"]
        HostGuard["HostValidationMiddleware"]
        SessionAuth["SessionAuthMiddleware (X-NEXUS-Token)"]
    end

    subgraph Core ["Local Services Layer (FastAPI Backend)"]
        ActionRouter["Level 2 Action Router<br/>(Fuzzy + Hinglish, Plan Cards, Stage B JSON)"]
        ResMgr["ResourceManager (Win32 CPU <=80%, Free RAM >=2GB)"]
        Scrubber["Secret Scrubber + Permissioned Research Guard"]
        DB["SQLite WAL Engine (v7 Migrations)<br/>FTS5 Conversations, Notes, action_logs (cap 500)"]
        Factory["AIProviderFactory + SharedGenerationCoordinator"]
        OllamaProvider["OllamaAIProvider (Async httpx Stream)"]
        EmbeddedProvider["EmbeddedAIProvider (llama-server GGUF)"]
        MockProvider["MockAIProvider (Zero-Resource Offline Fallback)"]
    end

    subgraph OS ["Host OS & Local Runtimes"]
        OllamaDaemon["Ollama Daemon (127.0.0.1:11434)"]
        SafeOS["Windows Allowlisted Apps, Folders & HTTPS URLs<br/>(subprocess shell=False, never raw shell)"]
        Win32["Win32 API (GlobalMemoryStatusEx / GetSystemTimes)"]
    end

    React --> APIClient
    Island --> APIClient
    Electron --> Lifecycle
    Electron --> ProcMgr
    ProcMgr -->|Spawns & shuts down cleanly| HostGuard
    APIClient -->|HTTP / SSE| HostGuard
    HostGuard --> SessionAuth
    SessionAuth --> ActionRouter
    SessionAuth --> ResMgr
    SessionAuth --> Scrubber
    SessionAuth --> Factory
    ActionRouter -->|Direct open_app / open_folder / [browser, url]| SafeOS
    ActionRouter -->|Logs & Plan Storage| DB
    ResMgr --> Win32
    Scrubber --> DB
    Factory --> OllamaProvider
    Factory --> EmbeddedProvider
    Factory --> MockProvider
    OllamaProvider -->|Localhost /api/chat| OllamaDaemon
```

---

## 2. Core Architectural Principles

1. **Pre-Chat Level 2 Safe Action Routing & Prompt-Injection Isolation:**
   Direct UI-typed prompts (`input_source == "user_typed"`) pass through `/api/actions/route` *before* reaching the chat LLM:
   - Deterministic fuzzy + Hinglish matching resolves allowlisted local apps (`chrome`, `edge`, `vscode`, `antigravity`, `notepad`, `calculator`, `file explorer`) and user folders (`downloads`, `desktop`, `documents`, `pictures`, `videos`, `music`) via `subprocess.Popen(..., shell=False)`.
   - Any web step (`https://` URLs or search URLs) stages **one Plan Card** (`Approve / Edit / Deny`) instead of executing silently or simulating keystrokes. Paired browser + URL plans launch the target browser executable directly with the validated URL argument list.
   - Level 3+ requests (typing, clicking, file deletion, sending email) refuse concisely without falling back to hallucinated chat, proposing a safe `open_url` alternative when paired with Chrome/Edge.
   - Non-user inputs (`attached_context`, clipboard summaries, web research text, or memory items) are blocked from triggering actions (`input_source != "user_typed"`).
2. **Strict Loopback Authentication (`X-NEXUS-Token` & Host Guard):**
   Electron generates a cryptographically random 256-bit `SESSION_TOKEN` per launch, injects it into the child FastAPI process, and serves it over context-isolated IPC only to verified renderer frames. Protected endpoints enforce `X-NEXUS-Token` and reject non-local `Host` headers.
3. **Hard Hardware Admission Boundaries:**
   Inference requests fail closed unless Win32 telemetry confirms `CPU <= 80.0%` and `Available RAM >= 2.0 GB` (or stricter user-configured thresholds). `Phi-4-mini` requires both explicit UI confirmation and `>= 4.0 GB` free RAM. `SharedGenerationCoordinator` enforces single-model residence across providers.
4. **Owned-Process Isolation & Clean Exit State Machine:**
   `ProcessManager` tracks only child PIDs spawned by NEXUS; external Ollama daemons are never terminated. Clicking the main window close button exits NEXUS cleanly (destroying `companionWindow`, stopping the backend, and quitting), while Mini Mode remains explicitly reachable via the header **Mini Mode** button, `Alt+Space`, or the system tray (`companion:close` hides the expanded pill cleanly).
5. **Versioned SQLite Persistence (`v7`) & Safety-Net Scrubber:**
   Schema changes flow through sequential `PRAGMA user_version` migrations (`0001`–`0007`) with automatic pre-migration WAL backups. Memory writes run through regex credential scrubbing, FTS5 keeps conversations/messages indexed, and `action_logs` retains the newest `500` records.

---

## 3. Component Breakdown

### 3.1 Presentation Layer (`frontend/`)
- Built with React 19, TypeScript, Vite, and Tailwind CSS in a dark Obsidian theme.
- **`ConversationWorkspace.tsx`:** Primary chat workspace with FTS5 history, pre-chat Level 2 action interception (`PlanCard` Approve/Edit/Deny, typo suggestion chips), inline SSE speed telemetry, AbortController mid-stream cancellation, and explicit read-only clipboard/file summarize helpers.
- **`DynamicIsland.tsx` & `GrokBlob.tsx`:** Top-center `#companion` pill overlay featuring cosmic orb eye tracking, waveform indicators, quick commands with Level 2 approval controls, Minimize (`-`), and Close (`X` -> `companion:close`).
- **`ActionLogView.tsx`, `ResearchView.tsx`, `MemoryManager.tsx`, `ProjectList.tsx`, `SettingsView.tsx`:** Dedicated views reachable via the 2x3 `Sidebar` grid (`Chat`, `Projects`, `Research`, `Actions`, `Memory`, `Settings`).

### 3.2 Desktop Lifecycle Layer (`desktop/`)
- **`main.ts` & `preload.ts`:** Dual-window Electron host enforcing mutual visibility (`Main` vs `#companion`), global `Alt+Space` toggle, system tray controls, clean quit on main window close (`isExplicitQuitting`), and context-isolated IPC handlers (`system:session-token`, `companion:close`, `dialog:pick-file`, `dialog:pick-folder`).
- **`processManager.ts`:** Spawns the Uvicorn FastAPI service on `127.0.0.1:8765`, monitors health, and shuts down only NEXUS-owned child PIDs on exit.

### 3.3 Core Backend Services (`backend/app/`)
- **`core/security.py`:** `HostValidationMiddleware` and `SessionAuthMiddleware` enforcing `X-NEXUS-Token`.
- **`api/actions.py` & `services/actions.py`:** Level 2 action router, fuzzy + Hinglish parser, Stage B strict-JSON classifier, `shell=False` OS dispatcher, and bounded `action_logs` persistence.
- **`api/ai_provider.py` & `services/ai/`:** Async `httpx` Ollama streaming (`ollama.py`), embedded `llama-server` GGUF provider (`embedded.py`), offline `mock.py`, and shared lock coordinator (`factory.py`).
- **`services/resource_mgr.py` & `services/scrubber.py`:** Win32 telemetry admission checks and credential pattern scrubber.
- **`api/conversations.py`, `api/notes.py`, `api/research.py`, `api/workspace.py`:** FTS5 chat persistence, notes/due reminders, permission-gated web research, and read-only folder inspection.
- **`db/database.py` & `db/migrations/`:** SQLite WAL engine with automated backups and numbered migrations (`0001`–`0007`).
