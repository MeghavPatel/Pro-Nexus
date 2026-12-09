import React from 'react';
import {
  Activity,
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

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'critical':
        return 'text-red-400 bg-red-400/10 border-red-500/20';
      case 'constrained':
        return 'text-amber-400 bg-amber-400/10 border-amber-500/20';
      default:
        return 'text-emerald-400 bg-emerald-400/10 border-emerald-500/20';
    }
  };

  const engineDisplay =
    providerStatus?.active_provider_id === 'ollama'
      ? 'Ollama Local'
      : providerStatus?.active_provider_id === 'embedded'
      ? 'Embedded GGUF (llama.cpp)'
      : 'Mock Simulation';

  return (
    <aside className="w-72 h-full border-l border-white/[0.07] bg-[#0F1219] flex flex-col justify-between overflow-y-auto p-4 select-none shrink-0">
      <div className="space-y-4">
        {/* Panel Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Layers className="w-3.5 h-3.5 text-slate-300" />
            <span>Workspace Context</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            className="p-1 text-slate-400 hover:text-white hover:bg-white/[0.05] rounded-md transition-colors"
            title="Close Context Drawer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Real-time Resource Usage */}
        <div className="nexus-card rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-slate-400" /> System Resources
            </span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full border ${getStatusColor(metrics.status)} capitalize`}>
              {metrics.status}
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>CPU Usage</span>
              <span className="font-mono text-slate-200">{metrics.cpu_percent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#0B0D12] rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  metrics.cpu_percent > 80 ? 'bg-red-400' : 'bg-violet-400'
                }`}
                style={{ width: `${Math.min(100, metrics.cpu_percent)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>RAM Used</span>
              <span className="font-mono text-slate-200">
                {metrics.ram_used_gb} / {metrics.ram_total_gb} GB
              </span>
            </div>
            <div className="w-full h-1.5 bg-[#0B0D12] rounded-full overflow-hidden">
              <div
                className="h-full bg-cyan-400/80 transition-all duration-300"
                style={{ width: `${metrics.ram_load_percent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Current Project Info */}
        <div className="nexus-card rounded-xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <HardDrive className="w-3.5 h-3.5 text-slate-400" /> Active Project
          </div>
          {activeProject ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-100">{activeProject.name}</p>
              <p className="text-[11px] text-slate-400 line-clamp-2">
                {activeProject.description || 'No description'}
              </p>
              <span className="inline-block text-[10px] px-2 py-0.5 rounded bg-white/[0.06] text-slate-300 border border-white/10 uppercase">
                {activeProject.status}
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">No active project selected</p>
          )}
        </div>

        {/* Active Task Status */}
        <div className="nexus-card rounded-xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <Workflow className="w-3.5 h-3.5 text-slate-400" /> Background Status
          </div>
          {activeTask ? (
            <div className="flex items-center gap-2 text-xs text-cyan-300">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
              <span className="truncate">{activeTask}</span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">Standby (No background task)</p>
          )}
        </div>

        {/* Active AI Architecture */}
        <div className="nexus-card rounded-xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-slate-400" /> Local AI Runtime
          </div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Engine</span>
              <span className="text-slate-200 font-mono truncate">{engineDisplay}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Default Chat</span>
              <span className="text-emerald-400 font-medium">Gemma 3:1B</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Coding</span>
              <span className="text-violet-300 font-medium">Qwen 2.5 Coder 1.5B</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Reasoning</span>
              <span className="text-amber-300 font-medium">Phi-4 Mini</span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06]">
              <span className="text-slate-400">Concurrency</span>
              <span className="text-emerald-400 font-medium">Single Residence</span>
            </div>
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-white/[0.07] mt-4">
        <div className="flex items-center gap-2 text-[10.5px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Local-first &bull; Single-model RAM guard</span>
        </div>
      </div>
    </aside>
  );
};
