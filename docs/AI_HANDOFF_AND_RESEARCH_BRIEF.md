# NEXUS — Master AI Handoff, Benchmark Dossier & Deep-Research Brief

> **Target Audience:** Any AI engineer, deep-research agent, or collaborator onboarding onto **NEXUS** (`e:\blob ai` / [github.com/patelpratum3820-tech/nexus](https://github.com/patelpratum3820-tech/nexus)).  
> **Repository Snapshot:** `main` @ commit `20275c6` (pushed to `origin/main` cleanly; `stash@{0}` preserves the deferred `wip/level3-pc-operator-prototype`).  
> **Verification Baseline:** `131/131` backend automated tests passing (`python -m unittest discover -s backend/tests -p "test_*.py" -v`), `frontend` Vite + TypeScript build passing, `desktop` Electron TypeScript build passing.

---

## 1. Vision & Core Goal

**NEXUS** is an Obsidian-themed, local-first **Personal AI Desktop Operating Workspace** built to run on everyday consumer hardware (no dedicated GPU) while actively protecting system responsiveness for concurrent IDE/developer work.

Core experience pillars:
1. **Desktop Workspace (`NEXUS.exe`)**: Chat with FTS5 searchable history, multi-model task routing, Project Discovery, read-only local Project Helper, Permissioned Web Research, Visible Memory Store (with Secret Scrubber), Notes/Todos/Due Reminders, and an **Actions Audit Log**.
2. **Grok-Style Mini Dynamic Island (`Alt+Space`)**: Lightweight top-center obsidian floating pill featuring an interactive cosmic eye-tracking orb (`GrokBlob`), quick commands/clipboard summarize, inline Approve/Deny pills, Minimize (`-`), and clean Close (`X`).
3. **Plan-and-Approve Safe PC Actions (Not Chatbot Hallucination)**: Commands like `"open crome"`, `"file exploreer kholo"`, `"open crome and type youtub"`, or `"can you open crome and in that open youtube"` are intercepted *before* the chat LLM by a deterministic + fuzzy + strict-JSON router—executing allowlisted local apps immediately, staging one **Approve / Edit / Deny** card for web steps, and refusing unsupported Level 3+ actions cleanly in one line.
4. **Future Evolution ("Personal AI Operating Layer")**: Add low-latency **Text-to-Speech (TTS)** + **Speech-to-Text (STT)** voice interaction in the Mini Blob, **hybrid FTS5 + vector semantic memory**, task-specialized local models across constrained RAM, and carefully gated **Level 3 OS automation** (typing/clicking/file organization/email drafts via OS Accessibility & explicit user confirmation).

---

## 2. Verified Hardware Profile & Hard Constraints

All hardware numbers below were measured directly on the project's primary reference laptop ([`HARDWARE_PROFILE.md`](HARDWARE_PROFILE.md)):

| Component | Verified Specification | Architectural Impact |
| :--- | :--- | :--- |
| **System** | ASUS VivoBook 15 (`X1504ZA` Series) | Ultrabook thermal envelope (`15W` base / `55W` max turbo) |
| **CPU** | Intel Core i3-1215U (12th Gen Alder Lake) | 6 cores (2P + 4E) / 8 threads, `1.20 GHz` base / `4.40 GHz` turbo |
| **RAM** | `16.0 GB` DDR4 (`3200 MT/s`) | Shared with OS + integrated GPU (no dedicated VRAM) |
| **GPU** | Integrated Intel UHD Graphics | Shares system DDR4 memory |
| **Storage** | `512 GB` PCIe 3.0 NVMe SSD | Up to `~2.4 GB/s` sequential read |
| **OS** | Windows 11 Home (x64) | Win32 telemetry via `GetSystemTimes` & `GlobalMemoryStatusEx` |
| **Local Runtime** | Ollama (`v0.40.3` on `127.0.0.1:11434`) + embedded `llama-server` | Loopback-only inference |

### Non-Negotiable Safety & Security Invariants

1. **Hardware Admission Floor ([`resource_mgr.py`](../backend/app/services/resource_mgr.py)):** Never admit inference unless **CPU <= 80.0%** and **Available RAM >= 2.0 GB** (user can set stricter thresholds, never weaker). Fail closed when Win32 telemetry is unavailable.
2. **Single-Model Residence (`SharedGenerationCoordinator`):** Only one model holds generation lock across Ollama, embedded `llama-server`, and Mock fallback on 16 GB shared memory.
3. **Loopback Authentication ([`security.py`](../backend/app/core/security.py)):** FastAPI binds strictly to `127.0.0.1:8765`. Electron generates a 256-bit `SESSION_TOKEN` per launch, enforces `X-NEXUS-Token` on all protected routes, and blocks non-local `Host` headers (`HostValidationMiddleware`).
4. **Prompt-Injection Boundary ([`actions.py`](../backend/app/services/actions.py)):** OS actions run **only** when `input_source == "user_typed"`. Clipboard text, attached files, research pages, memory items, and LLM text cannot trigger actions.
5. **No Shell Execution:** All OS launches use argument lists (`subprocess.Popen(..., shell=False)`) against code-defined `APP_ALLOWLIST`, `ALLOWED_FOLDERS`, `SITE_ALLOWLIST`, and HTTPS-only URLs.
6. **Versioned Database Migrations ([`migrator.py`](../backend/app/db/migrator.py)):** All SQLite schema changes must go through numbered `PRAGMA user_version` migrations with automatic WAL backups (`nexus.db` is currently at **v7**; tests run exclusively against isolated temp DBs).
7. **Zero Silent Activity / Clean Exit:** No background polling daemons or auto-start on Windows boot. Closing the main Electron window exits NEXUS cleanly (destroys `companionWindow` and stops NEXUS-owned PIDs without ever killing external Ollama daemons).

---

## 3. Verified Model & Concurrency Benchmarks

Captured locally in [`MODEL_BENCHMARKS.md`](MODEL_BENCHMARKS.md) (no network download during runs):

### 3.1 Single-Model Baseline

| Model Tag | Disk Size | Active Role | Cold Load | Warm Speed | Peak Sys RAM | RAM Delta | Avg CPU | Notes |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`gemma3:1b`** | `~806 MB` | `default_assistant` | `2.51 s` | **`26.99 tok/s`** | `10.44 GB` | `+0.87 GB` | `53.9%` | Fastest cold load & conversational UX |
| **`qwen2.5-coder:1.5b`** | `~986 MB` | `coding_assistant` | `1.94 s` | **`25.64 tok/s`** | `10.70 GB` | `+1.09 GB` | `53.7%` | 16k context coding model |
| **`qwen3:1.7b`** | `~1.36 GB` | `optional` | `2.70 s` | `20.21 tok/s` | `11.36 GB` | `+1.78 GB` | `57.7%` | Experimental |
| **`phi4-mini:latest`** | `~2.49 GB` | `restricted_reasoning` | `4.72 s` | **`11.12 tok/s`** | `12.18 GB` | `+2.75 GB` | `54.3%` | Requires explicit confirm + `>= 4.0 GB` free RAM |
| **`nomic-embed-text:latest`** | `~274 MB` | `memory_embeddings` | Instant | `0.702 s` batch | `9.77 GB` | `+0.12 GB` | `29.4%` | 768-dim vectors; blocked from chat |

### 3.2 Concurrent Workload (Google Antigravity IDE Active)

| Workload Scenario | Peak Sys RAM | Min Free RAM | Avg CPU | Peak CPU | Speed | Recovery |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Antigravity Baseline | `9.85 GB` | `5.85 GB` | `19.9%` | `28.8%` | — | `0 s` |
| **+ Gemma 3:1B** | `10.69 GB` | `5.01 GB` | `67.9%` | `79.6%` | **`25.86 tok/s`** | `4 s` |
| **+ Qwen 2.5 Coder 1.5B** | `10.95 GB` | `4.75 GB` | `65.7%` | `76.6%` | **`23.88 tok/s`** | `4 s` |
| **+ Phi-4-mini** | `12.60 GB` | `3.10 GB` | `64.5%` | `88.0%` | **`10.12 tok/s`** | `4 s` |
| **+ Nomic Embed Text** | `9.93 GB` | `5.77 GB` | `50.2%` | `50.2%` | `0.208 s/vec` | `3 s` |

---

## 4. What Has Been Built & Verified (Through `20275c6`)

1. **System Architecture & Security (`backend/app/core/`, `desktop/src/`):**
   - Electron 34 dual-window shell (`main.ts`, `preload.ts`, `processManager.ts`) with strict frame verification, `sandbox: true`, mutual Main/Mini visibility, `Alt+Space` toggle, system tray, and clean quit lifecycle (`companionWindow` closes properly on exit & via `companion:close`).
   - FastAPI loopback server (`127.0.0.1:8765`) with `SessionAuthMiddleware`, `HostValidationMiddleware`, and explicit shutdown confirmation gate.
2. **AI Inference & Concurrency (`backend/app/services/ai/`):**
   - Async `httpx` Ollama provider (`ollama.py`) with mid-stream `AbortController` cancellation & lock release.
   - Embedded standalone `llama-server` GGUF provider (`embedded.py`) + offline `MockAIProvider` fallback (`mock.py`).
   - Multi-model selector + restricted `Phi-4-mini` confirmation modal.
3. **Database, Chat History, Memory & Productivity (`backend/app/db/migrations/` `0001`–`0004`, `backend/app/api/`):**
   - WAL SQLite + `PRAGMA user_version` migrations (`0001` initial, `0002` FTS5 conversations/messages, `0003` notes/todos & due reminders, `0004` permissioned research, `0007` Level 2 `action_logs`).
   - Secret Scrubber (`scrubber.py`) blocking common credential shapes on memory writes without false-blocking developer prose.
   - Read-only local Project Folder file reader (`workspace_files.py`), Notes/Reminders banner, and Permission-Gated Web Research (`research.py`).
4. **Level 2 Safe Action Layer (`backend/app/services/actions.py`, `backend/app/api/actions.py`, `ActionLogView.tsx`):**
   - Fuzzy typo + Hinglish matcher (`"open crome"`, `"opan crome"`, `"crome chalu karo"`, `"file exploreer kholo"`, `"Did you mean Chrome?"`), compound command planner (`"can you open crome and in that open youtube"`, `"open downloads then open notepad"`, `"open crome and type youtub"`), direct browser+URL launch (`[chrome_exe, url]`), single **Approve / Edit / Deny** plan card per web flow, optional Stage B strict-JSON classifier, one-line Level 3+ refusals, and bounded `action_logs` (`500` rows).
5. **Obsidian UI & Visual Assets (`frontend/src/`, `assets/`):**
   - Dark Obsidian workspace, `2x3` sidebar nav (`Chat`, `Projects`, `Research`, `Actions`, `Memory`, `Settings`), interactive Grok-style cosmic blob (`GrokBlob.tsx`, `DynamicIsland.tsx`), `NEXUS.exe` custom launcher icon, and GitHub visuals ([`assets/nexus_showcase.jpg`](../assets/nexus_showcase.jpg), [`assets/nexus_architecture.jpg`](../assets/nexus_architecture.jpg)).

---

## 5. What Is Missing / Open Gaps

| Area | Current State | What Is Still Needed |
| :--- | :--- | :--- |
| **Voice I/O (TTS + STT)** | Only visual waveform CSS animation in `DynamicIsland.tsx`; zero microphone or speech synthesis. | Low-RAM offline STT (`Alt+Space` / mic toggle), barge-in cancellation, natural fast TTS playback matching the Mini Blob state (`listening` / `speaking`). |
| **Semantic Vector Memory & RAG** | `nomic-embed-text:latest` is in `MODEL_REGISTRY` and benchmarked (`0.208 s/vec`); `memory.py` still uses `LIKE %q%`. | Store normalized embeddings (e.g. `sqlite-vec` / NumPy cosine + FTS5 BM25 hybrid rerank) for chats, memories, and selected project folders. |
| **Project Helper UX Completion** | Read-only backend `workspace_files.py` exists. | Full folder index/tree browser, symbol/snippet chunking into context, and code-model auto-switch (`Qwen 2.5 Coder 1.5B`) for repo Q&A. |
| **Level 3+ Guarded OS Control** | Stashed in `stash@{0}` (`wip/level3-pc-operator-prototype`) and intentionally blocked in `main`. | Inspect/redesign using Windows UI Automation (`UIA`) / Accessibility APIs instead of brittle blind coordinates, strict per-action/batch Plan-and-Approve cards, undoable file organizer, and email draft confirmation. |
| **Custom App Allowlist Onboarding** | Unknown app returns `"<App> is not in the allowed app list yet. Would you like me to add it?"`. | Safe file-picker onboarding flow where the user picks an `.exe` / Shortcut once, stored allowlist persists in SQLite (`action_allowlist`), never model-invented paths. |
| **Larger Model / Layer-Offload Feasibility** | Currently capped at `<= 2.5 GB` active models (`phi4-mini` restricted). | Evaluate whether **AirLLM** or `llama.cpp` mmap SSD layer offloading works acceptably on 16 GB RAM + PCIe 3.0 NVMe (`2.4 GB/s`), or if quantized `3B–4B` `Q4_K_M`/`IQ4_XS` models are strictly better UX. |
| **Packaging & Test Gaps** | Missing `backend/requirements.txt`, missing `frontend/public/` icon (`index.html` favicon 404), zero Vitest/Playwright/Electron E2E tests. | Add pinned `requirements.txt`, fix `frontend/public/` icon, add automated frontend + Electron lifecycle tests, and bundle `electron-builder` installer/auto-updater. |

---

## 6. How We Plan to Build Next (Recommended Phased Sequence)

1. **Batch A — Packaging & Hygiene:** Add pinned `backend/requirements.txt`, restore `frontend/public/` SVG icon, and add automated frontend unit + Electron smoke tests.
2. **Batch B — Voice Pipeline (STT + TTS for Mini Blob):** Wire `Silero VAD` + lightweight offline STT + fast local TTS synced to `GrokBlob` states (`idle` / `listening` / `thinking` / `speaking`) under `<= 400 MB` extra RAM.
3. **Batch C — Hybrid Semantic Memory & Repo Helper:** Wire `nomic-embed-text` (`0.208 s/vec`) + FTS5 hybrid search for `"What I learned"` memory and read-only Project Folder RAG.
4. **Batch D — Custom App Allowlist UI & Safe Level 3 OS Layer:** Migrate useful parts of `stash@{0}` into a Windows UIA + explicit Plan-and-Approve execution engine (with Undo log for file sorting).
5. **Batch E — Task-Specific Model Routing & Offload Benchmarks:** Benchmark candidate chat, coding, tool-JSON, and offload engines directly on this `i3-1215U` / `16 GB` laptop before switching defaults.

---

## 7. Essential Questions to Ask / Align Before Building Further

Use these questions (e.g. via `/grill-me` or product design review) to lock UX and architecture decisions cleanly:

### UI & Mini Dynamic Island (Grok Blob)
1. **Dynamic Island Trigger & Persistence:** Should the Mini Blob only appear when explicitly toggled (`Mini Mode` / `Alt+Space`), or also when voice-hotkeys / background tasks run? Should it remember custom dragged screen coordinates or stay top-center?
2. **Visual & Motion Polish:** Which reactive states matter most on the Grok Blob (`listening`, `thinking`, `speaking` lip/wave pulse, `executing action`, `error`), and should chat support rich artifacts/code diffs cleanly inside the Obsidian layout?
3. **Action Feedback in Mini Mode:** When an Action Plan card triggers inside the 348px pill, should complex multi-step edits automatically expand the pill cleanly or offer a 1-click *"Open in Full Workspace"* jump?

### Text-to-Speech (TTS) & Speech-to-Text (STT)
4. **Voice Interaction Style:** Do you prefer **Push-to-Talk** (`Alt+Space` / hold mic button) for zero background mic listening, or optional wake-word activation while open?
5. **TTS Playback Rules:** Should NEXUS speak replies **only when triggered from the Mini Blob / mic mode**, or read every chat response aloud unless muted?
6. **Voice Profile & Latency vs Privacy:** Is sub-500ms lightweight CPU voice (`Kokoro-82M` / `Piper`) preferred cleanly 100% offline, or do you want an optional toggle for cloud-free vs OS/Edge voices?

### Models, Task Routing & Low-RAM Offloading (AirLLM & Specialized Models)
7. **Speed vs Reasoning Tradeoff:** On an `i3-1215U` (`16 GB` RAM, no dGPU), `1B–1.5B` runs at `~25 tok/s` interactively while `3.8B` (`Phi-4-mini`) drops to `~10–11 tok/s`. What is the maximum acceptable wait time (`TTFT` / `tok/s`) for a slow background/reasoning mode (or AirLLM layer-by-layer SSD streaming)?
8. **Auto-Routing vs Manual Model Picker:** Should NEXUS auto-route prompts invisibly between: *(a)* fast action/JSON router (`0.5B–1.5B`), *(b)* general chat (`Gemma 3` / `Qwen`), and *(c)* coding (`Qwen Coder`), while still letting you override manually?

### Safe OS Control (Level 2 → Level 3+) & Personal Memory
9. **Level 3 Confirmation Granularity:** When enabling file sorting/organizing, clicking/typing into apps, or sending emails, should file moves use a **Preview + Undo Batch Card** (reversible move to staging/folder) rather than instant filesystem changes?
10. **App Allowlist Self-Service:** When NEXUS replies *"Photoshop is not in the allowed app list yet. Would you like me to add it?"*, should a single **"Select .exe / Shortcut"** button open the native file dialog and persist that verified path locally?
11. **"Learns Me" Memory Boundaries:** Which user preferences should NEXUS suggest saving automatically as editable memory cards vs requiring explicit *"Remember this"* confirmation?

---

## 8. Deep Research Assignment for Receiving AI (GitHub, Benchmarks & IT/AI News)

> **Instructions to the Receiving AI:** Perform deep web/GitHub/benchmark research across current releases, open-source repositories, and practical CPU-only/iGPU benchmarks matching the constraints in **Section 2 (`Intel Core i3-1215U`, `16 GB DDR4`, shared Intel UHD, `512 GB NVMe SSD`, `Windows 11`)**. Do **not** recommend datacenter CUDA-only setups unless clearly separated. Return concrete repo URLs, RAM footprints, measured latency/tok/s on CPU/integrated graphics, license notes, and concrete integration recommendations for NEXUS:

1. **Low-RAM Model Offloading & CPU Inference Advances (Including AirLLM):**
   - Research **`AirLLM`** ([lyogavin/airllm](https://github.com/lyogavin/airllm)): verify exact CPU/SSD latency behavior on non-GPU Windows laptops (`i3-1215U` / PCIe 3.0 `2.4 GB/s` SSD), whether layer-by-layer loading is viable for interactive desktop chat vs strictly offline batch reasoning, and compare against **`llama.cpp` mmap**, **`llamafile`**, **BitNet b1.58 (`microsoft/BitNet`)**, **Intel OpenVINO GenAI / DirectML** on 12th-gen Intel UHD iGPU, and `IQ4_XS`/`Q4_K_M` GGUF advances.
2. **Best Task-Specific Small Local Models (`<= 2.5 GB` RAM, plus `<= 4 GB` Restricted Tier):**
   - Evaluate latest lightweight champions (GitHub / Hugging Face / Ollama tags / GGUF) per specific NEXUS role:
     - **Fast Action / Strict-JSON Function Caller (Stage B Router):** best sub-1.5B deterministic tool/JSON calling model (e.g., `FunctionGemma`, `Qwen 2.5/3 0.5B–1.5B`, `Hammer`).
     - **Daily Assistant Chat & Multilingual/Hinglish Fluency (`1B–3B`)**: compare `Gemma 3`, `Qwen 2.5/3`, `Llama 3.2`, `SmolLM2/3`.
     - **Coding & Repo Helper (`1.5B–3B`)**: compare `Qwen 2.5 Coder 1.5B/3B`, `DeepSeek` small coders, `StableCode`.
     - **Restricted Deep Reasoning (`3B–4B`)**: compare `Phi-4-mini` vs `Qwen 3 4B` vs `DeepSeek-R1-Distill` small variants on CPU throughput.
     - **Lightweight Embeddings (`< 300 MB`)**: compare `nomic-embed-text`, `bge-small-en-v1.5`, `snowflake-arctic-embed-xs`, and `sqlite-vec` integration in Python 3.11+ on Windows.
3. **Offline CPU-Friendly Text-to-Speech (TTS) & Speech-to-Text (STT):**
   - Compare **`Kokoro-82M` (`kokoro-onnx`)**, **`Piper TTS`**, **`MeloTTS`**, **`Supertonic`**, and Windows native voices (`SAPI` / `OneCore`) for naturalness, RAM footprint (`< 350 MB`), and time-to-first-audio (`< 400 ms`) on i3 CPU.
   - Compare **`faster-whisper`** (`CTranslate2` INT8), **`whisper.cpp`** (OpenVINO/AVX2), **`Moonshine`**, and **`Silero VAD`** for fast live dictation + Hindi/Hinglish/English accuracy.
4. **Windows Safe UI Automation & Desktop Agent Security (GitHub & Recent News):**
   - Research current open-source Windows desktop agent frameworks (**Windows UI Automation / `uiautomation`**, **`pywinauto`**, Microsoft **OmniParser**, **MCP Local Tool Servers**, **UFO²**, **Screenpipe**) focusing specifically on:
     - **Fast semantic Accessibility-tree targeting** (instead of heavy vision LLMs),
     - **Prompt-injection isolation & least-privilege execution** for local file organization, browser automation, and multi-step workflows.
5. **Obsidian / Dynamic Island / Desktop AI UX Reference Repos:**
   - Survey standout GitHub open-source Electron/Tauri + React desktop AI shells, WebGL/CSS Grok-style audio-reactive orb shaders, and real-time voice visualization patterns that keep idle CPU `< 2%`.
