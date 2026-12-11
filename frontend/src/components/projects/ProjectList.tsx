import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Code2,
  FileCode2,
  FolderGit2,
  FolderOpen,
  Plus,
  Search,
  Send,
  Sparkles,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import {
  Project,
  WorkspaceFileEntry,
  WorkspaceFileReadResponse,
  WorkspaceIntelligenceResponse
} from '../../types';

interface ProjectListProps {
  onSelectProject: (p: Project) => void;
  onStartDiscovery: () => void;
  onAskCodeQuestion?: (prompt: string) => void;
}

export const ProjectList: React.FC<ProjectListProps> = ({
  onSelectProject,
  onStartDiscovery,
  onAskCodeQuestion,
}) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');

  // Read-only local project folder helper
  const [folderPath, setFolderPath] = useState('');
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [intelligence, setIntelligence] = useState<WorkspaceIntelligenceResponse | null>(null);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [selectedFile, setSelectedFile] = useState<WorkspaceFileReadResponse | null>(null);
  const [codeQuestion, setCodeQuestion] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [loadingFolder, setLoadingFolder] = useState(false);

  const loadProjects = async () => {
    const list = await api.projects.list();
    setProjects(list);
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;
    await api.projects.create(projectName.trim(), projectDesc.trim());
    setProjectName('');
    setProjectDesc('');
    setShowCreateModal(false);
    await loadProjects();
  };

  const inspectFolder = async (pathToOpen: string) => {
    if (!pathToOpen.trim()) return;
    setFolderError(null);
    setLoadingFolder(true);
    setSelectedFile(null);
    try {
      const [tree, intel] = await Promise.all([
        api.workspace.tree(pathToOpen.trim()),
        api.workspace.intelligence(pathToOpen.trim(), symbolQuery),
      ]);
      setFolderPath(tree.root_path);
      setFiles(tree.files);
      setIntelligence(intel);
    } catch (err: any) {
      setFolderError(err.message || 'Could not inspect folder.');
      setFiles([]);
      setIntelligence(null);
    } finally {
      setLoadingFolder(false);
    }
  };

  const handleSymbolSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath) return;
    try {
      const intel = await api.workspace.intelligence(folderPath, symbolQuery);
      setIntelligence(intel);
    } catch (err: any) {
      setFolderError(err.message || 'Code search failed.');
    }
  };

  const handlePickFolder = async () => {
    if (window.nexusAPI?.system?.pickFolder) {
      const picked = await window.nexusAPI.system.pickFolder();
      if (picked) {
        await inspectFolder(picked);
      }
    }
  };

  const handleSelectFile = async (relPath: string) => {
    if (!folderPath) return;
    setFolderError(null);
    try {
      const res = await api.workspace.read(folderPath, relPath);
      setSelectedFile(res);
    } catch (err: any) {
      setFolderError(err.message || 'Could not read file.');
    }
  };

  const handleSendToCodingAI = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !onAskCodeQuestion) return;
    const question =
      codeQuestion.trim() || 'Explain what this file does and highlight any potential improvements or bugs.';
    const fullPrompt =
      `[Read-Only Folder: ${folderPath}]\n` +
      `[File: ${selectedFile.relative_path}]\n\n` +
      `\`\`\`\n${selectedFile.content}\n\`\`\`\n\n${question}`;
    setCodeQuestion('');
    onAskCodeQuestion(fullPrompt);
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0B0D12] select-none">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
          <div>
            <div className="flex items-center gap-2 text-slate-100">
              <FolderGit2 className="w-4 h-4 text-slate-400" />
              <h1 className="text-base font-semibold">Projects & Read-Only Code Helper</h1>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage workspace specs or inspect a chosen code folder read-only.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStartDiscovery}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131722] hover:bg-[#191E2C] border border-white/[0.08] text-xs text-slate-200 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-slate-400" />
              <span>Discovery</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-200 hover:bg-white text-slate-950 font-semibold text-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        </div>

        {/* Read-Only Folder Code Helper */}
        <div className="nexus-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-cyan-300" />
              <h2 className="text-xs font-semibold text-slate-100">Read-Only Project Folder Helper</h2>
            </div>

            <div className="flex items-center gap-2 flex-1 max-w-lg">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="Choose or paste a folder path..."
                className="flex-1 h-8 px-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
              />
              {window.nexusAPI?.system?.pickFolder && (
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#191E2C] hover:bg-[#22283A] border border-white/10 text-xs text-slate-200 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Browse</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void inspectFolder(folderPath)}
                disabled={!folderPath.trim() || loadingFolder}
                className="h-8 px-3 rounded-lg bg-slate-200 hover:bg-white disabled:opacity-35 text-slate-950 text-xs font-semibold shrink-0"
              >
                {loadingFolder ? 'Reading...' : 'Open'}
              </button>
            </div>
          </div>

          {folderError && (
            <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg px-3 py-2">
              {folderError}
            </p>
          )}

          {intelligence && (
            <div className="rounded-xl bg-[#0B0D12] border border-white/[0.07] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-slate-200">
                    {intelligence.folder_name} ({intelligence.file_count} files{intelligence.truncated ? '+' : ''})
                  </span>
                  {intelligence.detected_stack.map((s) => (
                    <span key={s} className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-cyan-200">
                      {s}
                    </span>
                  ))}
                </div>

                <form onSubmit={handleSymbolSearch} className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={symbolQuery}
                      onChange={(e) => setSymbolQuery(e.target.value)}
                      placeholder="Search code / symbol..."
                      className="h-7 pl-7 pr-2.5 rounded-lg bg-[#131722] border border-white/[0.08] text-[11px] text-slate-200 focus:outline-none w-48"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-7 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11px] text-slate-200"
                  >
                    Find
                  </button>
                </form>
              </div>

              {intelligence.matches.length > 0 && (
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {intelligence.matches.map((m, idx) => (
                    <button
                      key={`${m.path}-${m.line}-${idx}`}
                      type="button"
                      onClick={() => void handleSelectFile(m.path)}
                      className="w-full text-left px-2.5 py-1 rounded bg-white/[0.03] hover:bg-white/[0.07] text-[11px] font-mono text-slate-300 flex items-center gap-2 truncate"
                    >
                      <span className="text-cyan-300 shrink-0">{m.path}:{m.line}</span>
                      <span className="truncate text-slate-400">{m.snippet}</span>
                    </button>
                  ))}
                </div>
              )}

              {intelligence.readme_preview && !symbolQuery && (
                <details className="text-[11px] text-slate-400">
                  <summary className="cursor-pointer text-slate-300 font-medium">README Overview</summary>
                  <pre className="mt-1.5 whitespace-pre-wrap text-[11px] text-slate-400 bg-black/30 p-2 rounded-lg max-h-28 overflow-y-auto">
                    {intelligence.readme_preview}
                  </pre>
                </details>
              )}
            </div>
          )}

          {files.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="bg-[#0B0D12] border border-white/[0.07] rounded-xl p-2 max-h-64 overflow-y-auto space-y-0.5">
                {files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => void handleSelectFile(f.path)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11.5px] font-mono flex items-center gap-2 truncate transition-colors ${
                      selectedFile?.relative_path === f.path
                        ? 'bg-white/[0.1] text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{f.path}</span>
                  </button>
                ))}
              </div>

              <div className="md:col-span-2 flex flex-col gap-2">
                {selectedFile ? (
                  <>
                    <div className="bg-[#0B0D12] border border-white/[0.07] rounded-xl p-3 max-h-48 overflow-auto font-mono text-[11.5px] text-slate-300 whitespace-pre">
                      {selectedFile.content}
                    </div>
                    <form onSubmit={handleSendToCodingAI} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={codeQuestion}
                        onChange={(e) => setCodeQuestion(e.target.value)}
                        placeholder={`Ask NEXUS about ${selectedFile.relative_path}...`}
                        className="flex-1 h-9 px-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-200 hover:bg-white text-slate-950 font-semibold text-xs shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Ask AI</span>
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="h-48 rounded-xl border border-dashed border-white/[0.08] flex items-center justify-center text-xs text-slate-500">
                    Click any file on the left to inspect read-only and ask NEXUS about it.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Saved Managed Projects */}
        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Managed Projects ({projects.length})
          </h2>

          {projects.length === 0 ? (
            <div className="nexus-card rounded-xl p-8 text-center space-y-2">
              <p className="text-xs text-slate-400">No managed projects yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onSelectProject(p)}
                  className="nexus-card hover:border-white/20 rounded-xl p-4 space-y-2 cursor-pointer transition-colors group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.05] text-slate-400 border border-white/[0.07]">
                      {p.status}
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-white transition-colors" />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{p.name}</h3>
                  <p className="text-xs text-slate-400 line-clamp-2">
                    {p.description || 'No description provided'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <form
              onSubmit={handleCreate}
              className="bg-[#131722] border border-white/[0.1] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Create Project</h3>
                <button type="button" onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Project name"
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-100 focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  placeholder="Brief description..."
                  className="w-full p-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-100 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-white text-slate-950 font-semibold text-xs"
                >
                  Create
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
