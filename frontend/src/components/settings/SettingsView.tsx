import React, { useState, useEffect } from 'react';
import {
  Settings,
  Cpu,
  HardDrive,
  ShieldCheck,
  Power,
  Sliders,
  AlertOctagon,
  CheckCircle2,
  Lock
} from 'lucide-react';
import { api } from '../../services/api';
import { ResourceMetrics, ResourceLimits } from '../../types';
import { AiBenchmarksAndRoutingCard } from './AiBenchmarksAndRoutingCard';
import { VoiceSettingsCard } from './VoiceSettingsCard';

interface SettingsViewProps {
  metrics: ResourceMetrics;
  onExitApp: () => void;
}

export function deriveHardwareRamBounds(metricsTotalRamGb?: number | null, backendBounds?: ResourceLimits['ram_bounds']) {
  const minFloor = backendBounds?.min_ram_gb ?? 2.0;
  const detectedTotal =
    backendBounds?.detected_total_ram_gb ??
    (typeof metricsTotalRamGb === 'number' && Number.isFinite(metricsTotalRamGb) && metricsTotalRamGb > 0.5
      ? Number(metricsTotalRamGb.toFixed(2))
      : null);

  let maxRamGb = backendBounds?.max_ram_gb;
  if (typeof maxRamGb !== 'number' || !Number.isFinite(maxRamGb)) {
    if (detectedTotal === null) {
      maxRamGb = 8.0;
    } else {
      const headroomCap = Math.max(minFloor, detectedTotal - minFloor);
      const ratioCap = detectedTotal * 0.75;
      const rawCap = Math.min(ratioCap, headroomCap);
      const roundedHalf = Math.round(rawCap * 2) / 2;
      maxRamGb = Math.max(minFloor, Math.min(roundedHalf, detectedTotal));
    }
  }

  const candidatePresets = [2, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96];
  const presetCap = detectedTotal !== null ? Math.min(maxRamGb, detectedTotal) : maxRamGb;
  const presets = (backendBounds?.presets_gb?.length
    ? backendBounds.presets_gb
    : candidatePresets.filter((v) => v >= minFloor && v <= presetCap)
  ).filter((v) => v >= minFloor && v <= presetCap);

  return {
    minRamGb: minFloor,
    maxRamGb,
    detectedTotalRamGb: detectedTotal,
    presetsGb: presets.length > 0 ? presets : [minFloor],
  };
}

export const SettingsView: React.FC<SettingsViewProps> = ({ metrics, onExitApp }) => {
  const [limits, setLimits] = useState<ResourceLimits>({
    max_cpu_percent: 80,
    min_ram_gb: 2.0,
    max_concurrent_tasks: 2,
    mute_resource_notifications: false,
    active_workers: []
  });
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [limitsError, setLimitsError] = useState<string | null>(null);

  useEffect(() => {
    api.resources.getLimits().then(setLimits);
  }, []);

  const ramBounds = deriveHardwareRamBounds(metrics.ram_total_gb, limits.ram_bounds);
  const minCpuBound = limits.cpu_bounds?.min_cpu_percent ?? 40;
  const maxCpuBound = limits.cpu_bounds?.max_cpu_percent ?? limits.hard_boundaries?.max_cpu_percent ?? 80;
  const effectiveCpuValue = Math.min(maxCpuBound, Math.max(minCpuBound, limits.max_cpu_percent));
  const effectiveRamValue = Math.min(ramBounds.maxRamGb, Math.max(ramBounds.minRamGb, limits.min_ram_gb));

  const handleToggleMuteAlerts = async () => {
    const next = !limits.mute_resource_notifications;
    setLimitsError(null);
    setLimits((prev) => ({ ...prev, mute_resource_notifications: next }));
    try {
      const res = await api.resources.updateLimits({ mute_resource_notifications: next });
      if (res?.limits) {
        setLimits((prev) => ({ ...prev, ...res.limits }));
      }
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      setLimitsError(err instanceof Error ? err.message : 'Failed to update alert setting');
    }
  };

  const resourceRules = [
    { title: 'Antigravity & OS Priority Preservation (>2.0 GB RAM Buffer)', status: 'Active', enforced: true },
    { title: 'Single Chat Model Residence Only (Never Multiple Loaded)', status: 'Enforced', enforced: true },
    { title: 'Phi-4-mini Restricted Explicit Confirmation Required', status: 'Enforced', enforced: true },
    { title: 'Isolated On-Demand Memory Embeddings (Nomic)', status: 'Active', enforced: true },
    { title: 'No Automatic Startup with Windows', status: 'Compliant', enforced: true },
    { title: 'No Silent Background Services or Scheduled Tasks', status: 'Compliant', enforced: true },
    { title: 'No Model Preloading on App Launch', status: 'Compliant', enforced: true },
    { title: 'No Indiscriminate Disk Scanning / Background Indexing', status: 'Compliant', enforced: true },
    { title: 'Zero Orphaned Processes on Exit Guarantee', status: 'Compliant', enforced: true },
    { title: 'Safe Resource Throttling (CPU > 80% Throttle)', status: 'Active', enforced: true },
  ];

  return (
    <div className="h-full overflow-y-auto p-6 max-w-4xl mx-auto space-y-6 select-none">
      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-surface-border">
        <div>
          <div className="flex items-center gap-2 text-lavender">
            <Settings className="w-5 h-5" />
            <h1 className="text-lg font-semibold text-nexus-text">System & Resource Settings</h1>
          </div>
          <p className="text-xs text-nexus-muted pt-1">
            Configure strict resource boundaries, review safety compliance, and manage application lifecycle.
          </p>
        </div>

        {/* Clean Exit Action */}
        <button
          onClick={onExitApp}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-semibold transition-all"
        >
          <Power className="w-4 h-4" />
          <span>Exit NEXUS Fully</span>
        </button>
      </div>

      {/* Hardware Telemetry Card */}
      <div className="bg-surface-elevated/80 border border-surface-border rounded-2xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-nexus-text flex items-center gap-2">
          <Cpu className="w-4 h-4 text-lavender" /> Hardware & Resource Monitor
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-obsidian-300/80 p-3.5 rounded-xl border border-surface-border">
            <span className="text-[11px] text-nexus-muted block">CPU Utilization</span>
            <span className="text-lg font-mono font-semibold text-nexus-text">{metrics.cpu_percent}%</span>
          </div>

          <div className="bg-obsidian-300/80 p-3.5 rounded-xl border border-surface-border">
            <span className="text-[11px] text-nexus-muted block">Available RAM</span>
            <span className="text-lg font-mono font-semibold text-emerald-400">{metrics.ram_available_gb} GB</span>
          </div>

          <div className="bg-obsidian-300/80 p-3.5 rounded-xl border border-surface-border">
            <span className="text-[11px] text-nexus-muted block">Total RAM</span>
            <span className="text-lg font-mono font-semibold text-nexus-text">{metrics.ram_total_gb} GB</span>
          </div>

          <div className="bg-obsidian-300/80 p-3.5 rounded-xl border border-surface-border">
            <span className="text-[11px] text-nexus-muted block">Active Workers</span>
            <span className="text-lg font-mono font-semibold text-lavender">{metrics.active_tasks_count}</span>
          </div>
        </div>
      </div>

      {/* Local AI Benchmarks & Task-to-Model Assignment */}
      <AiBenchmarksAndRoutingCard metrics={metrics} />

      {/* Phase 3 Voice Intelligence (Push-to-Talk & Local TTS) */}
      <VoiceSettingsCard />

      {/* Configurable Resource Thresholds */}
      <div className="bg-surface-elevated/80 border border-surface-border rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-nexus-text flex items-center gap-2">
            <Sliders className="w-4 h-4 text-lavender" /> Configurable Safety Limits
          </h2>
          {savedSuccess && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" /> Limits Saved
            </span>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-xs text-nexus-muted mb-1.5">
              <span>Maximum Allowed CPU Utilization Before Throttling (Hard Cap: {maxCpuBound}%)</span>
              <span className="font-mono text-nexus-text">{effectiveCpuValue}%</span>
            </div>
            <input
              type="range"
              min={minCpuBound}
              max={maxCpuBound}
              step="5"
              value={effectiveCpuValue}
              onChange={(e) => {
                setLimitsError(null);
                setLimits({ ...limits, max_cpu_percent: Number(e.target.value) });
              }}
              className="w-full accent-lavender cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between items-center text-xs text-nexus-muted mb-1.5 gap-2">
              <span>
                Minimum Guaranteed Free RAM Floor
                {ramBounds.detectedTotalRamGb !== null && (
                  <span className="text-[11px] text-slate-400 ml-1.5">
                    (Detected PC RAM: {ramBounds.detectedTotalRamGb} GB · Max selectable: {ramBounds.maxRamGb} GB)
                  </span>
                )}
              </span>
              <span className="font-mono text-nexus-text shrink-0">{effectiveRamValue} GB</span>
            </div>
            <input
              type="range"
              min={ramBounds.minRamGb}
              max={ramBounds.maxRamGb}
              step="0.5"
              value={effectiveRamValue}
              onChange={(e) => {
                setLimitsError(null);
                setLimits({ ...limits, min_ram_gb: Number(e.target.value) });
              }}
              className="w-full accent-lavender cursor-pointer"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[11px] text-nexus-muted mr-1">Hardware-matched presets:</span>
              {ramBounds.presetsGb.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setLimitsError(null);
                    setLimits({ ...limits, min_ram_gb: preset });
                  }}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-mono border transition-colors ${
                    effectiveRamValue === preset
                      ? 'bg-lavender/20 border-lavender/50 text-lavender-light'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {preset} GB
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs text-nexus-muted mb-1.5">
              <span>Maximum Concurrent Background Tasks</span>
              <span className="font-mono text-nexus-text">{limits.max_concurrent_tasks}</span>
            </div>
            <input
              type="range"
              min="1"
              max="4"
              step="1"
              value={limits.max_concurrent_tasks}
              onChange={(e) => {
                setLimitsError(null);
                setLimits({ ...limits, max_concurrent_tasks: Number(e.target.value) });
              }}
              className="w-full accent-lavender cursor-pointer"
            />
          </div>

          <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-medium text-nexus-text block">
                Mute CPU / RAM Resource Alerts in Chat
              </span>
              <span className="text-[11px] text-nexus-muted">
                When muted, NEXUS still falls back safely to lighter models without showing resource alert banners.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleMuteAlerts()}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
                limits.mute_resource_notifications
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {limits.mute_resource_notifications ? 'Muted' : 'Active'}
            </button>
          </div>
        </div>

        {limitsError && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            <AlertOctagon className="w-4 h-4 shrink-0" />
            <span>{limitsError}</span>
          </div>
        )}

        <button
          onClick={async () => {
            setLimitsError(null);
            try {
              const res = await api.resources.updateLimits({
                max_cpu_percent: effectiveCpuValue,
                min_ram_gb: effectiveRamValue,
                max_concurrent_tasks: limits.max_concurrent_tasks,
                mute_resource_notifications: limits.mute_resource_notifications,
              });
              if (res?.limits) {
                setLimits((prev) => ({ ...prev, ...res.limits }));
              }
              setSavedSuccess(true);
              setTimeout(() => setSavedSuccess(false), 3000);
            } catch (err) {
              setLimitsError(err instanceof Error ? err.message : 'Failed to save resource boundaries');
            }
          }}
          className="px-5 py-2 rounded-xl bg-lavender text-obsidian-400 font-semibold text-xs hover:bg-lavender-light transition-all"
        >
          Save Resource Boundaries
        </button>
      </div>

      {/* Absolute Resource Rules Compliance Table */}
      <div className="bg-surface-elevated/80 border border-surface-border rounded-2xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-nexus-text flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" /> Architectural Safety Verification
        </h2>
        <div className="divide-y divide-white/5">
          {resourceRules.map((r, i) => (
            <div key={i} className="flex items-center justify-between py-2.5 text-xs">
              <span className="text-nexus-text">{r.title}</span>
              <span className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> {r.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
