"""
System lifecycle endpoints.
Provides health check, application state reporting, and graceful shutdown.
"""
from fastapi import APIRouter
import os
import signal
import asyncio
from app.api.ai_provider import factory, provider

router = APIRouter(prefix="/api/system", tags=["System"])


@router.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "NEXUS Core Backend",
        "version": "1.0.0-phase1",
    }


@router.get("/lifecycle")
def get_lifecycle_state():
    return {
        "state": "running",
        "auto_startup_enabled": False,
        "background_services_count": 0,
        "active_models_count": 1 if provider.loaded_model else 0,
        "loaded_model": provider.loaded_model,
        "process_id": os.getpid()
    }


def schedule_graceful_shutdown(delay_sec: float = 0.5) -> asyncio.Task:
    """Schedule delayed self-SIGTERM so the HTTP shutdown response flushes cleanly."""
    async def _delayed_kill():
        await asyncio.sleep(delay_sec)
        os.kill(os.getpid(), signal.SIGTERM)

    return asyncio.create_task(_delayed_kill())


@router.post("/shutdown")
async def trigger_graceful_shutdown():
    """
    Clean exit handler:
    1. Unloads any model explicitly loaded by NEXUS.
    2. Leaves any external/independent service (e.g. Ollama) running untouched.
    3. Gracefully terminates the NEXUS backend process.
    """
    # Unload only NEXUS-loaded model and stop any embedded child runtime
    if provider.loaded_model:
        try:
            await provider.unload_model(provider.loaded_model)
        except Exception:
            pass

    try:
        await factory.embedded_provider.shutdown()
    except Exception:
        pass

    schedule_graceful_shutdown(0.5)
    return {
        "status": "shutting_down",
        "message": "NEXUS Core is cleanly shutting down (external services preserved)"
    }
