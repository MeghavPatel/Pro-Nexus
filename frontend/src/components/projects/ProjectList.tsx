import React, { useEffect, useState } from 'react';
import { ArrowRight, FolderGit2, Plus, Sparkles } from 'lucide-react';
import { api } from '../../services/api';
import { Project } from '../../types';

interface ProjectListProps {
  onSelectProject: (p: Project) => void;
  onStartDiscovery: () => void;
}

export const ProjectList: React.FC<ProjectListProps> = ({
  onSelectProject,
  onStartDiscovery,
}) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');

  const loadProjects = async () => {
    const list = await api.projects.list();
    setProjects(list);
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;
    try {
      await api.projects.create(projectName.trim(), projectDesc.trim());
      await loadProjects();
    } catch {
      setProjects((prev) => [
        {
          id: `local-${Date.now()}`,
          name: projectName.trim(),
          description: projectDesc.trim(),
          status: 'active',
        },
        ...prev,
      ]);
    }
    setProjectName('');
    setProjectDesc('');
    setShowCreateModal(false);
  };

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-4">
      <div className="glass-card rounded-[24px] p-6 space-y-5">
        <div
          style={{ '--stagger-i': 0 } as React.CSSProperties}
          className="content-cascade flex items-center justify-between flex-wrap gap-3"
        >
          <div>
            <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
              <FolderGit2 className="w-5 h-5" />
              Projects &amp; Guided Discovery
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Local projects, architectural specs, and adaptive discovery wizard.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onStartDiscovery}
              className="px-4 py-2 rounded-full bg-white/85 hover:bg-white border border-black/10 text-xs font-medium text-ink flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Guided Wizard
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              New Project
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {projects.length === 0 ? (
            <div className="col-span-2 text-center py-12 border border-dashed border-black/15 rounded-[22px] space-y-3 bg-white/40">
              <FolderGit2 className="w-8 h-8 mx-auto text-ink-subtle" />
              <p className="text-xs text-ink-muted">No managed projects yet.</p>
              <button
                onClick={onStartDiscovery}
                className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold"
              >
                Start Adaptive Discovery
              </button>
            </div>
          ) : (
            projects.map((p, idx) => (
              <div
                key={p.id}
                style={{ '--stagger-i': idx + 1 } as React.CSSProperties}
                onClick={() => onSelectProject(p)}
                className="content-cascade glint-card rounded-[20px] bg-white/80 hover:bg-white border border-white p-5 space-y-2.5 cursor-pointer group transition-all shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-obsidian text-white">
                    {p.status}
                  </span>
                  <ArrowRight className="w-4 h-4 text-ink-subtle group-hover:text-ink group-hover:translate-x-1 transition-all" />
                </div>
                <h3 className="text-sm font-semibold text-ink">{p.name}</h3>
                <p className="text-xs text-ink-muted line-clamp-2">{p.description}</p>
              </div>
            ))
          )}
        </div>
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="glass-card rounded-[24px] p-6 w-full max-w-md space-y-4 bg-white/95"
          >
            <h3 className="text-base font-semibold text-ink">Create New Project</h3>
            <div className="space-y-3">
              <input
                type="text"
                required
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project name..."
                className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink focus:outline-none focus:border-obsidian"
              />
              <textarea
                rows={3}
                value={projectDesc}
                onChange={(e) => setProjectDesc(e.target.value)}
                placeholder="Goal or brief description..."
                className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink focus:outline-none focus:border-obsidian resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-full bg-black/5 text-xs font-medium text-ink-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
