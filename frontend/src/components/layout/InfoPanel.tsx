import React from 'react';
import {
  Cpu,
  Layers,
  Sparkles,
  ShieldCheck,
  ChevronRight,
  HardDrive,
  Workflow
} from 'lucide-react';
import { AIProviderStatus, Project, ResourceMetrics } from '../../types';

interface InfoPanelProps {
  isOpen: boolean;
  onToggle: () => void;
  activeProject: Project | null;
  metrics: ResourceMetrics;
  activeTask: string | null;
  providerStatus: AIProviderStatus | null;
}

export const InfoPanel: React.FC<InfoPanelProps> = ({
  isOpen,
  onToggle,
  activeProject,
  metrics,
  activeTask,
  providerStatus,
}) => {
  if (!isOpen) {
    return null;
  }

  const badgeTone =
    metrics.status === 'critical'
      ? 'bg-spatial-red-fill text-white'
      : metrics.status === 'constrained'
      ? 'bg-spatial-amber text-white'
      : 'bg-spatial-green text-white';

  const engineDisplay =
    providerStatus?.active_provider_id === 'ollama'
      ? 'Ollama Local'
      : providerStatus?.active_provider_id === 'embedded'
      ? 'Embedded GGUF'
      : 'Mock Simulation';

  return (
    <aside className="w-72 h-full vision-glass rounded-3xl flex flex-col justify-between overflow-y-auto p-4 select-none shrink-0">
      <div className="space-y-3.5">
        <div className="flex items-center justify-between pb-2.5 border-b border-[var(--spatial-border)]">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-spatial-muted">
            <Layers className="w-3.5 h-3.5 text-spatial-teal" />
            <span>Workspace Context</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            className="p-1 text-spatial-muted hover:text-spatial-ink rounded-full hover:bg-[var(--spatial-soft)] transition-colors"
            title="Close Context Drawer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* System Resources */}
        <div className="vision-pill rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-spatial-ink flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-spatial-teal" /> System Resources
            </span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium capitalize ${badgeTone}`}>
              {metrics.status}
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-spatial-muted">
              <span>CPU Usage</span>
              <span className="font-mono text-spatial-ink tabular-nums">{metrics.cpu_percent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[var(--spatial-soft)] rounded-full overflow-hidden">
              <div
                className={`h-full w-full nx-bar-grow-x ${
                  metrics.cpu_percent > 80 ? 'bg-spatial-red-fill' : 'bg-spatial-teal'
                }`}
                style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, metrics.cpu_percent / 100))})` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-spatial-muted">
              <span>RAM Used</span>
              <span className="font-mono text-spatial-ink tabular-nums">
                {metrics.ram_used_gb} / {metrics.ram_total_gb} GB
              </span>
            </div>
            <div className="w-full h-1.5 bg-[var(--spatial-soft)] rounded-full overflow-hidden">
              <div
                className="h-full w-full bg-spatial-green nx-bar-grow-x"
                style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, metrics.ram_load_percent / 100))})` }}
              />
            </div>
          </div>
        </div>

        {/* Active Project */}
        <div className="vision-pill rounded-2xl p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-spatial-ink">
            <HardDrive className="w-3.5 h-3.5 text-spatial-teal" /> Active Project
          </div>
          {activeProject ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-spatial-ink">{activeProject.name}</p>
              <p className="text-[11px] text-spatial-muted line-clamp-2">
                {activeProject.description || 'No description'}
              </p>
              <span className="inline-block text-[10px] px-2 py-0.5 rounded-full vision-field uppercase font-mono">
                {activeProject.status}
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-spatial-muted">No active project selected</p>
          )}
        </div>

        {/* Background Status */}
        <div className="vision-pill rounded-2xl p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-spatial-ink">
            <Workflow className="w-3.5 h-3.5 text-spatial-teal" /> Background Status
          </div>
          {activeTask ? (
            <div className="flex items-center gap-2 text-xs text-spatial-teal font-medium">
              <span className="w-2 h-2 rounded-full bg-spatial-teal" />
              <span className="truncate">{activeTask}</span>
            </div>
          ) : (
            <p className="text-[11px] text-spatial-muted">Standby (No background task)</p>
          )}
        </div>

        {/* AI Runtime */}
        <div className="vision-pill rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-spatial-ink">
            <Sparkles className="w-3.5 h-3.5 text-spatial-teal" /> Local AI Runtime
          </div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-spatial-muted">Engine</span>
              <span className="text-spatial-ink font-mono truncate">{engineDisplay}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-spatial-muted">Default Chat</span>
              <span className="text-spatial-green font-medium font-mono">gemma3:1b</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-spatial-muted">Coding</span>
              <span className="text-spatial-teal font-medium font-mono">qwen2.5-coder:1.5b</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-spatial-muted">Reasoning</span>
              <span className="text-spatial-amber font-medium font-mono">phi4-mini</span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-[var(--spatial-border)]">
              <span className="text-spatial-muted">Concurrency</span>
              <span className="text-spatial-green font-medium">Single Residence</span>
            </div>
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-[var(--spatial-border)] mt-4">
        <div className="flex items-center gap-2 text-[10.5px] text-spatial-muted">
          <ShieldCheck className="w-3.5 h-3.5 text-spatial-green shrink-0" />
          <span>Local-first &bull; Single-model RAM guard</span>
        </div>
      </div>
    </aside>
  );
};
