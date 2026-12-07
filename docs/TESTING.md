# Verification & Testing Strategy

NEXUS enforces a multi-layered verification strategy combining automated unit tests, mocked integration/safety suites, and controlled live hardware profiling.

---

## 1. Test Suite Summary

Latest execution status: **75 / 75 passed (100%)**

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
| **Unit & Regression Tests** | Allowlist rules, boundaries, lock coordination, fail-closed telemetry, contracts | **75 passing tests** |
| **Mocked Integration** | HTTP mock streams, `/api/ps` failure injection, cross-provider concurrency | Verified via `unittest.mock` |
| **Live Local AI (Phase 2.3)** | Real Ollama daemon on localhost (`gemma3:1b` baseline) | Verified: $32.5\text{ tok/s}$ on `gemma3:1b` |
| **Live Multi-Model (Phase 2.4+)** | Real `qwen2.5-coder:1.5b` streaming & live sequential unload | *Pending live Ollama verification* |
| **Production Build** | Frontend Vite bundle + Electron TypeScript build | Verified: 0 compiler errors |
| **Real-World Deployment** | Packaging into NSIS / MSI installer on clean machines | *Pending future packaging phase* |
