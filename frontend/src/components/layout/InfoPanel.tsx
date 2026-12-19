import React from 'react';
import { FolderGit2, ShieldCheck } from 'lucide-react';
import { Project, ResourceMetrics } from '../../types';

interface InfoPanelProps {
  metrics: ResourceMetrics;
  activeProject: Project | null;
  activeTask: string | null;
}

export const InfoPanel: React.FC<InfoPanelProps> = ({
  metrics,
  activeProject,
  activeTask,
}) => {
  return (
    <aside className="w-72 h-full glass-card rounded-[24px] p-4 flex flex-col gap-3.5 shrink-0 select-none">
      <div className="text-xs font-semibold text-ink uppercase tracking-wider">Workspace Context</div>

      <div className="rounded-2xl bg-white/75 border border-white p-3.5 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-ink-muted">RAM Used</span>
          <span className="font-mono font-semibold text-ink">
            {metrics.ram_used_gb} / {metrics.ram_total_gb} GB
          </span>
        </div>
        <div className="w-full h-1.5 bg-black/10 rounded-full overflow-hidden">
          <div
            className="h-full bg-obsidian rounded-full transition-all duration-500"
            style={{ width: `${Math.min(100, metrics.ram_load_percent)}%` }}
          />
        </div>
      </div>

      <div className="rounded-2xl bg-white/75 border border-white p-3.5 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <FolderGit2 className="w-3.5 h-3.5" />
          <span>Active Project</span>
        </div>
        <p className="text-xs text-ink-muted">
          {activeProject ? activeProject.name : 'Personal Daily Workspace'}
        </p>
      </div>

      <div className="rounded-2xl bg-white/75 border border-white p-3.5 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
          <span>Local AI Runtime</span>
        </div>
        <p className="text-[11px] text-ink-muted">
          {activeTask || 'Single-residence Ollama ready on 127.0.0.1:11434'}
        </p>
      </div>
    </aside>
  );
};
