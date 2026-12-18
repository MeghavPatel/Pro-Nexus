"""
Hardware-Aware First-Run Setup & Model Recommendation Service (Master Plan Batch 4).

Design guarantees:
- Uses shipped local `model_catalog.json` (never queries any remote Ollama library API).
- Inspects live Windows/PC hardware on-demand (total/free RAM, CPU threads, disk free, GPU).
- Shows each model's exact size, role, minimum RAM, and software license before download.
- Pulls strictly through local Ollama loopback (`127.0.0.1:11434/api/pull`) ONLY after
  explicit user confirmation (`input_source == 'user_typed'` + `confirm_license=True`),
  then runs an on-demand local benchmark for the newly pulled chat model.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import platform
import shutil
from typing import Any, Dict, List, Optional

from app.core.config import BASE_DIR
from app.db.database import get_setting, set_setting
from app.services.ai.benchmarks import load_saved_benchmarks, run_local_model_benchmarks
from app.services.resource_mgr import ResourceManager
from app.services.timeline import record_timeline_event

_CATALOG_PATH = Path(__file__).resolve().parent / "model_catalog.json"
SETUP_DISMISSED_KEY = "first_run_setup_dismissed"


def load_shipped_catalog() -> Dict[str, Any]:
    """Load the immutable shipped model catalog JSON from disk."""
    with _CATALOG_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or not isinstance(data.get("models"), list):
        raise ValueError("Invalid shipped model_catalog.json format.")
    return data


def get_shipped_catalog_map() -> Dict[str, Dict[str, Any]]:
    data = load_shipped_catalog()
    return {
        str(item["tag"]): dict(item)
        for item in data.get("models", [])
        if isinstance(item, dict) and item.get("tag")
    }


def _read_windows_cpu_and_gpu() -> Dict[str, str]:
    cpu_name = (platform.processor() or "").strip() or f"{platform.machine()} CPU"
    gpu_name = "Integrated / Standard Display Adapter"
    if os.name == "nt":
        try:
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "ProcessorNameString")
                if val and str(val).strip():
                    cpu_name = " ".join(str(val).strip().split())
        except Exception:
            pass

        try:
            import winreg

            base_gpu_key = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base_gpu_key) as class_key:
                for idx in range(0, 6):
                    try:
                        sub_name = winreg.EnumKey(class_key, idx)
                        if not sub_name.isdigit():
                            continue
                        with winreg.OpenKey(class_key, sub_name) as dev_key:
                            desc, _ = winreg.QueryValueEx(dev_key, "DriverDesc")
                            desc_str = " ".join(str(desc).strip().split())
                            if desc_str and "microsoft basic" not in desc_str.lower():
                                gpu_name = desc_str
                                break
                    except OSError:
                        continue
        except Exception:
            pass

    return {"cpu_name": cpu_name, "gpu_name": gpu_name}


def detect_live_host_hardware(resource_mgr: Optional[ResourceManager] = None) -> Dict[str, Any]:
    """Read live host CPU, RAM, disk, OS, and GPU info on-demand."""
    rm = resource_mgr or ResourceManager.get_instance()
    metrics = rm.sample_metrics()
    hw_names = _read_windows_cpu_and_gpu()

    disk_root = Path(BASE_DIR.anchor or str(BASE_DIR))
    disk_free_gb: Optional[float] = None
    disk_total_gb: Optional[float] = None
    try:
        usage = shutil.disk_usage(str(disk_root))
        disk_free_gb = round(usage.free / (1024 ** 3), 1)
        disk_total_gb = round(usage.total / (1024 ** 3), 1)
    except Exception:
        pass

    ram_total_gb = float(metrics.get("ram_total_gb") or 0.0)
    ram_available_gb = float(metrics.get("ram_available_gb") or 0.0)
    gpu_low = hw_names["gpu_name"].lower()
    has_discrete = any(tok in gpu_low for tok in ("nvidia", "geforce", "rtx", "gtx", "radeon rx", "arc a"))

    tier_info = rm.get_hardware_tier() if hasattr(rm, "get_hardware_tier") else {}
    return {
        "os_version": f"{platform.system()} {platform.release()} (Build {platform.version()})",
        "cpu_arch": platform.machine() or "x86_64",
        "cpu_name": hw_names["cpu_name"],
        "cpu_threads": os.cpu_count() or 1,
        "gpu_name": hw_names["gpu_name"],
        "has_dedicated_gpu": has_discrete,
        "ram_total_gb": ram_total_gb,
        "ram_available_gb": ram_available_gb,
        "disk_drive": str(disk_root),
        "disk_free_gb": disk_free_gb,
        "disk_total_gb": disk_total_gb,
        "hardware_tier": tier_info.get("hardware_tier", metrics.get("hardware_tier", "balanced")),
        "hardware_tier_label": tier_info.get("hardware_tier_label", metrics.get("hardware_tier_label", "Standard Laptop")),
    }


def build_provider_hardware_payload(**extra_fields: Any) -> Dict[str, Any]:
    """Shared hardware diagnostics builder for Ollama, Embedded, and Mock providers."""
    live = detect_live_host_hardware()
    ram_total = float(live.get("ram_total_gb") or 0.0)
    safe_param = "7B" if ram_total >= 24.0 else ("3B" if ram_total >= 12.0 else "1.5B")
    has_gpu = bool(live.get("has_dedicated_gpu"))
    payload: Dict[str, Any] = {
        "has_nvidia_gpu": "nvidia" in str(live.get("gpu_name", "")).lower(),
        "has_dedicated_gpu": has_gpu,
        "gpu_name": live.get("gpu_name", "Integrated / Standard Display Adapter"),
        "vram_gb": 0.0,
        "cpu_arch": live.get("cpu_arch", "x86_64"),
        "cpu_name": live.get("cpu_name", ""),
        "cpu_threads": live.get("cpu_threads", 1),
        "ram_total_gb": ram_total,
        "ram_available_gb": live.get("ram_available_gb", 0.0),
        "disk_free_gb": live.get("disk_free_gb"),
        "recommended_execution_device": "GPU Offload (Auto)" if has_gpu else "CPU (AVX2 / Integrated)",
        "safe_max_model_param_b": safe_param,
        "concurrency_policy": "Single chat model residence only (Never concurrent)",
    }
    payload.update(extra_fields)
    return payload


def classify_model_fit(entry: Dict[str, Any], host: Dict[str, Any]) -> Dict[str, Any]:
    """Deterministically score how well a catalog model fits this host's RAM and disk."""
    ram_total = float(host.get("ram_total_gb") or 0.0)
    disk_free = host.get("disk_free_gb")
    size_gb = float(entry.get("size_gb") or 1.0)
    rec_sys_ram = float(entry.get("recommended_system_ram_gb") or 8.0)
    min_free_ram = float(entry.get("min_ram_gb") or 2.0)
    requires_conf = bool(entry.get("requires_confirmation", False))
    required_disk_gb = round(size_gb * 1.5 + 2.0, 1)

    if disk_free is not None and disk_free < required_disk_gb:
        return {
            "fit_status": "insufficient_resources",
            "fit_label": "Not Enough Disk",
            "fit_reason": f"Needs ~{required_disk_gb} GB free disk ({disk_free} GB free).",
            "fits_hardware": False,
        }

    if ram_total > 0 and ram_total < (rec_sys_ram - 1.0):
        return {
            "fit_status": "insufficient_resources",
            "fit_label": "Too Heavy for RAM",
            "fit_reason": f"Recommended for >= {rec_sys_ram:.0f} GB system RAM (detected {ram_total:.1f} GB).",
            "fits_hardware": False,
        }

    if requires_conf or size_gb >= 2.2:
        return {
            "fit_status": "heavy_restricted",
            "fit_label": "Fits (Restricted)",
            "fit_reason": f"Fits {ram_total:.1f} GB PC, requires >= {min_free_ram:.1f} GB free RAM at runtime.",
            "fits_hardware": True,
        }

    if entry.get("role") in ("default_assistant", "coding_assistant", "fast_assistant", "memory_embeddings"):
        return {
            "fit_status": "recommended",
            "fit_label": "Recommended Fit",
            "fit_reason": f"Well within {ram_total:.1f} GB system RAM ({size_gb:.2f} GB disk).",
            "fits_hardware": True,
        }

    return {
        "fit_status": "optional",
        "fit_label": "Optional Fit",
        "fit_reason": f"Compatible with {ram_total:.1f} GB PC ({size_gb:.2f} GB disk).",
        "fits_hardware": True,
    }


def is_setup_dismissed() -> bool:
    return (get_setting(SETUP_DISMISSED_KEY) or "").strip().lower() in ("1", "true", "yes")


def set_setup_dismissed(dismissed: bool) -> bool:
    set_setting(SETUP_DISMISSED_KEY, "true" if dismissed else "false")
    return dismissed


async def get_hardware_setup_status(
    provider: Any,
    resource_mgr: Optional[ResourceManager] = None,
) -> Dict[str, Any]:
    """Build hardware profile, installed state, license notices, and model fit recommendations."""
    rm = resource_mgr or ResourceManager.get_instance()
    host = detect_live_host_hardware(rm)
    catalog_data = load_shipped_catalog()
    benchmarks = load_saved_benchmarks()

    installed_map: Dict[str, Dict[str, Any]] = {}
    ollama_available = False
    try:
        cat = await provider.get_catalog_status()
        for m in cat.get("models", []):
            if isinstance(m, dict) and m.get("name") and m.get("is_installed"):
                installed_map[m["name"]] = m
        ollama_available = any(
            m.get("provider") == "ollama" and m.get("is_installed") for m in installed_map.values()
        )
        if not ollama_available:
            ollama_available = bool(await provider.is_available())
    except Exception:
        pass

    enriched_models: List[Dict[str, Any]] = []
    installed_chat_count = 0
    for item in catalog_data.get("models", []):
        tag = item["tag"]
        fit = classify_model_fit(item, host)
        inst = installed_map.get(tag)
        is_inst = inst is not None
        if is_inst and item.get("is_chat_allowed"):
            installed_chat_count += 1
        bmark = benchmarks.get(tag)
        measured_tps = (
            bmark.get("tokens_per_second")
            if isinstance(bmark, dict) and bmark.get("status") == "ok" and not bmark.get("is_mock")
            else None
        )
        enriched_models.append({
            **item,
            **fit,
            "is_installed": is_inst,
            "installed_size_gb": inst.get("size_gb") if inst else None,
            "measured_tokens_per_second": measured_tps,
            "benchmarked_at": bmark.get("benchmarked_at") if isinstance(bmark, dict) else None,
        })

    dismissed = is_setup_dismissed()
    needs_first_run_setup = (installed_chat_count == 0) and not dismissed

    return {
        "catalog_version": catalog_data.get("catalog_version", "1.0.0"),
        "catalog_source": catalog_data.get("source", "shipped_local_catalog"),
        "host": host,
        "ollama_available": ollama_available,
        "installed_chat_count": installed_chat_count,
        "setup_dismissed": dismissed,
        "needs_first_run_setup": needs_first_run_setup,
        "models": enriched_models,
    }


async def pull_and_benchmark_catalog_model(
    model_tag: str,
    confirm_license: bool,
    input_source: str,
    run_benchmark: bool,
    provider: Any,
    factory: Any,
    resource_mgr: Optional[ResourceManager] = None,
) -> Dict[str, Any]:
    """
    Validate model against shipped catalog JSON + license confirmation + disk headroom,
    pull locally via Ollama `127.0.0.1:11434/api/pull`, log to Activity Timeline, and
    benchmark the pulled chat model on-demand.
    """
    if input_source != "user_typed":
        raise ValueError("Model download requires explicit user action inside the NEXUS UI.")
    if not confirm_license:
        raise ValueError("Please acknowledge the model's license terms before downloading.")

    catalog_map = get_shipped_catalog_map()
    clean_tag = (model_tag or "").strip()
    entry = catalog_map.get(clean_tag)
    if not entry:
        raise ValueError(
            f"Model '{clean_tag}' is not in the shipped NEXUS model catalog."
        )

    rm = resource_mgr or ResourceManager.get_instance()
    host = detect_live_host_hardware(rm)
    disk_free = host.get("disk_free_gb")
    required_disk_gb = round(float(entry.get("size_gb") or 1.0) * 1.5 + 2.0, 1)
    if disk_free is not None and disk_free < required_disk_gb:
        raise ValueError(
            f"Not enough free disk space on {host.get('disk_drive')}: "
            f"{disk_free} GB free, need at least {required_disk_gb} GB to pull safely."
        )

    if factory.coordinator.is_locked:
        raise RuntimeError("Cannot download a model while AI generation or switching is active.")

    ollama_prov = factory.ollama_provider
    pull_result = await ollama_prov.pull_model(clean_tag)

    record_timeline_event(
        event_type="model_setup",
        action="pull_model",
        target=f"{clean_tag} ({entry.get('license', 'open')})",
        result=f"Pulled locally ({entry.get('size_gb')} GB)",
        undoable=False,
    )

    benchmark_result: Optional[Dict[str, Any]] = None
    if run_benchmark and entry.get("is_chat_allowed"):
        try:
            benchmark_result = await run_local_model_benchmarks(
                provider,
                rm,
                model_names=[clean_tag],
            )
        except Exception as exc:
            benchmark_result = {"error": str(exc)}

    set_setup_dismissed(True)
    return {
        "pulled": True,
        "model": clean_tag,
        "license": entry.get("license"),
        "pull_status": pull_result,
        "benchmark": benchmark_result,
    }
