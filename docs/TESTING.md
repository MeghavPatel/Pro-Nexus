# Verification & Testing Strategy

NEXUS enforces a multi-layered verification strategy combining automated unit tests, mocked integration/safety suites, and controlled live hardware profiling.

---

## 1. Test Suite Summary

Latest execution status: **90 / 90 passed (100%)** — executed inside isolated temporary SQLite databases via `NEXUS_DB_PATH` / `IsolatedNexusDB` (preserving production `backend/data/nexus.db`).

| Test Module | Coverage Scope | Test Count | Status |
| :--- | :--- | :---: | :---: |
| `backend/tests/test_core.py` | SQLite DB init, migrations, memory storage, project CRUD | 5 | Passing |
| `backend/tests/test_concurrency_rules.py` | Single-model residence, Phi-4 gate, reserve constants | 4 | Passing |
| `backend/tests/test_api_endpoints.py` | FastAPI REST endpoints, discovery lifecycle, resource APIs | 6 | Passing |
| `backend/tests/test_phase1_6_fixes.py` | Window close lifecycle simulator, settings DB persistence, type annotations | 5 | Passing |
| `backend/tests/test_phase1_7_consistency.py` | Process ownership isolation, hard safety boundary clamping | 7 | Passing |
| `backend/tests/test_phase2_2_discovery.py` | Local Ollama version parsing, model tag discovery, role mapping, mock fallback | 9 | Passing |
| `backend/tests/test_phase2_3_streaming.py` | SSE progressive streaming, cancellation on disconnect, resource admission gate | 6 | Passing |
| `backend/tests/test_phase2_4_multimodel.py` | Multi-model allowlist, Qwen Coder coding prompt, Phi-4 confirmation + 4 GB gate, stream cancellation | 14 | Passing |
| `backend/tests/test_phase2_4_1_safety_fixes.py` | Fail-closed Win32 telemetry, fail-closed `/api/ps` inspection, `/api/ai/load` hardening, proxy state | 10 | Passing |
| `backend/tests/test_phase2_4_2_cross_provider_lock.py` | Shared cross-provider coordinator lock, mode-switch/unload 409 guards, lock release on cancel/error | 9 | Passing |
| `backend/tests/test_resource_cpu_cache.py` | Timestamped CPU sample cache (sub-15.6 ms zero delta, 1.0 s expiry, API fail-closed, thread safety) | 10 | Passing |
| `backend/tests/test_db_isolation.py` | Dynamic `NEXUS_DB_PATH`, singleton rebind/restore, shutdown mock boundary, WAL cleanup & `nexus.db` preservation | 5 | Passing |

---

## 2. Running Automated Tests

To execute the complete backend automated test suite:

```bash
# From repository root
python -m unittest discover -s backend/tests -p "test_*.py"
```

To run frontend and Electron production builds:

```bash
# Verify React TypeScript compilation and Vite packaging
npm --prefix frontend run build

# Verify Electron TypeScript compilation
npm --prefix desktop run build
```

---

## 3. Testing Levels & Limitations

| Level | Verification Scope | Current Evidence |
| :--- | :--- | :--- |
| **Unit & Regression Tests** | Allowlist rules, boundaries, lock coordination, fail-closed telemetry, isolated temp DBs, contracts | **90 passing tests** |
| **Mocked Integration** | HTTP mock streams, `/api/ps` failure injection, cross-provider concurrency | Verified via `unittest.mock` |
| **Live Local AI (Phase 2.3)** | Real Ollama daemon on localhost (`gemma3:1b` baseline) | Verified: $32.5\text{ tok/s}$ on `gemma3:1b` |
| **Live Multi-Model (Phase 2.4, `abe03dc`)** | Live `gemma3:1b` ($28.3\text{–}32.5\text{ tok/s}$) $\leftrightarrow$ `qwen2.5-coder:1.5b` ($25.0\text{–}26.5\text{ tok/s}$), `/api/ps` protection, cancel, unload (`+0.83 GB` freed), `409`/`429` lock guards | Verified live against Ollama `v0.40.3` *(pre-telemetry-fix)* |
| **Live Windows Telemetry Fix (Post-`abe03dc`)** | Rapid sub-15.6 ms `GetSystemTimes` calls (`10` calls in `0.32 ms`), stale `>1.0 s` fail-closed expiry, auto-recovery | Verified live on Windows *(zero AI models loaded)* |
| **Live Phi-4-mini** | Live `phi4-mini:latest` inference & benchmarks | *Pending live verification* |
| **Production Build** | Frontend Vite bundle + Electron TypeScript build | Verified: 0 compiler errors |
| **Real-World Deployment** | Packaging into NSIS / MSI installer on clean machines | *Pending future packaging phase* |

> **Admission vs. Runtime Peaks:** NEXUS CPU limits (`70.0%` persisted / `80.0%` hard) operate as **pre-inference admission gates**, not active CPU throttles. During Phase 2.4 live verification, pre-inference admission held cleanly while transient runtime bursts peaked at `93.0%` (`gemma3:1b` cold) and `96.1%` (`qwen2.5-coder:1.5b` cold).
