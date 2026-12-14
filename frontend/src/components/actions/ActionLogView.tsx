import React, { useEffect, useState } from 'react';
import { Eye, FolderOpen, Globe, Monitor, Plus, RefreshCw, RotateCcw, ShieldCheck, Terminal, Trash2, Zap } from 'lucide-react';
import { api } from '../../services/api';
import { CustomAllowlistApp, DesktopInspectResponse, DesktopWindowInfo, FileUndoBatch, Level2ActionLog } from '../../types';

export const ActionLogView: React.FC = () => {
  const [logs, setLogs] = useState<Level2ActionLog[]>([]);
  const [undoBatches, setUndoBatches] = useState<FileUndoBatch[]>([]);
  const [desktopWindows, setDesktopWindows] = useState<DesktopWindowInfo[]>([]);
  const [inspectedWindow, setInspectedWindow] = useState<DesktopInspectResponse | null>(null);
  const [allowlist, setAllowlist] = useState<{
    apps: { id: string; display: string }[];
    custom_apps?: CustomAllowlistApp[];
    folders: string[];
    trusted_hosts?: { session: string[]; always: string[] };
  }>({
    apps: [],
    custom_apps: [],
    folders: [],
    trusted_hosts: { session: [], always: [] },
  });
  const [loading, setLoading] = useState(false);
  const [customNotice, setCustomNotice] = useState<string | null>(null);

  const refreshAll = async () => {
    setLoading(true);
    try {
      const [l, a, u, w] = await Promise.all([
        api.actions.logs(100),
        api.actions.allowlist(),
        api.actions.undoBatches(20),
        api.actions.desktopWindows(25),
      ]);
      setLogs(l);
      setAllowlist(a);
      setUndoBatches(u);
      setDesktopWindows(w);
    } finally {
      setLoading(false);
    }
  };

  const handleInspectDesktopWindow = async (hwnd: number) => {
    setCustomNotice(null);
    try {
      const res = await api.actions.desktopInspect(hwnd);
      setInspectedWindow(res);
    } catch (err: any) {
      setCustomNotice(err?.message || 'Could not inspect desktop window.');
    }
  };

  const handleUndoBatch = async (batchId: string) => {
    setCustomNotice(null);
    try {
      const res = await api.actions.undoBatch(batchId);
      setCustomNotice(res.reply);
      await refreshAll();
    } catch (err: any) {
      setCustomNotice(err?.message || 'Could not undo batch.');
    }
  };

  const handleAddCustomApp = async () => {
    setCustomNotice(null);
    if (!window.nexusAPI?.system?.pickExecutable) {
      setCustomNotice('Native .exe picker requires NEXUS desktop shell.');
      return;
    }
    const picked = await window.nexusAPI.system.pickExecutable();
    if (!picked) return;
    if (picked.error || !picked.executablePath) {
      setCustomNotice(picked.error || 'Could not select executable.');
      return;
    }
    try {
      const saved = await api.actions.addCustomApp(picked.displayName || 'Custom App', picked.executablePath);
      setCustomNotice(`Added "${saved.display_name}" to allowlist.`);
      await refreshAll();
    } catch (err: any) {
      setCustomNotice(err.message || 'Could not add custom application.');
    }
  };

  const handleDeleteCustomApp = async (id: string) => {
    try {
      await api.actions.removeCustomApp(id);
      await refreshAll();
    } catch (_) {}
  };

  const handleRevokeHost = async (host: string) => {
    try {
      await api.actions.revokeTrustedHost(host);
      await refreshAll();
    } catch (_) {}
  };

  useEffect(() => {
    void refreshAll();
  }, []);

  return (
    <div className="h-full overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 select-none">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="pb-4 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 text-spatial-ink">
              <div className="w-8 h-8 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center text-spatial-teal">
                <Zap className="w-4 h-4" />
              </div>
              <h1 className="text-[19px] font-semibold tracking-tight">Level 2 Action Log & Allowlist</h1>
            </div>
            <p className="text-[12.5px] text-spatial-muted mt-1">
              Visible audit trail of allowlisted apps, folders, and web actions triggered directly from your messages.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-medium text-spatial-ink transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Code-defined Allowlist Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="vision-pill rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-spatial-ink">
                <Terminal className="w-4 h-4 text-spatial-green" />
                <span>Allowed Apps (Built-in & Custom)</span>
              </div>
              <button
                type="button"
                onClick={() => void handleAddCustomApp()}
                className="flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-[11px] font-semibold text-spatial-green transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>Add .exe</span>
              </button>
            </div>
            {customNotice && <p className="text-[11px] text-spatial-teal font-medium">{customNotice}</p>}
            <div className="flex flex-wrap gap-1.5">
              {allowlist.apps.map((app) => (
                <span
                  key={app.id}
                  className="text-[11px] px-2.5 py-1 rounded-full vision-field text-spatial-ink font-medium"
                >
                  {app.display}
                </span>
              ))}
              {(allowlist.custom_apps || []).map((capp) => (
                <span
                  key={capp.id}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-500/25 text-spatial-teal font-medium"
                  title={capp.executable_path}
                >
                  <span>{capp.display_name}</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCustomApp(capp.id)}
                    className="opacity-70 hover:text-spatial-red"
                    title="Remove custom app"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="vision-pill rounded-3xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-spatial-ink">
              <FolderOpen className="w-4 h-4 text-spatial-teal" />
              <span>Allowed Folders & Web Rule</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allowlist.folders.map((folder) => (
                <span
                  key={folder}
                  className="text-[11px] px-2.5 py-1 rounded-full vision-field text-spatial-ink font-medium"
                >
                  {folder}
                </span>
              ))}
              <span className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-spatial-green font-medium">
                <Globe className="w-3 h-3" /> HTTPS Approval Plans
              </span>
              {(allowlist.trusted_hosts?.session || []).map((host) => (
                <span
                  key={`sess_${host}`}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-500/25 text-spatial-teal font-medium"
                  title="Trusted for current session"
                >
                  <span>{host} (session)</span>
                  <button
                    type="button"
                    onClick={() => void handleRevokeHost(host)}
                    className="opacity-70 hover:text-spatial-red"
                    title="Revoke trusted host"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {(allowlist.trusted_hosts?.always || []).map((host) => (
                <span
                  key={`always_${host}`}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-spatial-blue/10 border border-spatial-blue/25 text-spatial-blue font-medium"
                  title="Always trusted HTTPS host"
                >
                  <span>{host} (always)</span>
                  <button
                    type="button"
                    onClick={() => void handleRevokeHost(host)}
                    className="opacity-70 hover:text-spatial-red"
                    title="Revoke trusted host"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Safe Windows UI Automation (Phase 4B) */}
        <div className="vision-pill rounded-3xl overflow-hidden">
          <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-spatial-muted">
            <span className="font-semibold text-spatial-ink flex items-center gap-1.5">
              <Monitor className="w-4 h-4 text-spatial-teal" />
              Scoped Desktop Windows (IUIAutomation · Bound HWND+PID)
            </span>
            <span className="text-[11px] font-medium text-spatial-green">Allowlisted Non-System Apps Only</span>
          </div>

          {desktopWindows.length === 0 ? (
            <div className="p-6 text-center text-xs text-spatial-muted">
              No visible allowlisted desktop windows detected (e.g. Notepad, Chrome, VS Code, Explorer).
            </div>
          ) : (
            <div className="divide-y divide-black/10 dark:divide-white/10 max-h-48 overflow-y-auto">
              {desktopWindows.map((win) => (
                <div key={win.hwnd} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="text-spatial-ink font-medium truncate">{win.title}</div>
                    <div className="text-[11px] text-spatial-muted font-mono">
                      {win.exe_name} · HWND {win.hwnd} · PID {win.pid}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleInspectDesktopWindow(win.hwnd)}
                    className="flex items-center gap-1 px-3 py-1 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-spatial-teal text-[11px] font-medium shrink-0"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Inspect UI</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {inspectedWindow && (
            <div className="border-t border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between text-[11px] gap-2">
                <span className="text-spatial-ink font-semibold">
                  {inspectedWindow.window.exe_name} Controls ({inspectedWindow.controls_count})
                </span>
                <span className="font-mono text-spatial-amber">
                  input_source=&quot;{inspectedWindow.input_source}&quot; (quarantined data)
                </span>
              </div>
              <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                {inspectedWindow.controls.map((c, idx) => (
                  <span
                    key={idx}
                    className="text-[10.5px] px-2.5 py-0.5 rounded-full vision-field text-spatial-ink font-mono"
                  >
                    {c.control_type}: {c.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* File Organization 24h Undo History */}
        <div className="vision-pill rounded-3xl overflow-hidden">
          <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-spatial-muted">
            <span className="font-semibold text-spatial-ink flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4 text-spatial-teal" />
              File Organization Batches (24h Verified Undo)
            </span>
            <span className="text-[11px] text-spatial-muted">Try &ldquo;organize downloads&rdquo; or &ldquo;sort game files in downloads&rdquo; in Chat</span>
          </div>

          {undoBatches.length === 0 ? (
            <div className="p-6 text-center text-xs text-spatial-muted">
              No file organization batches executed yet. Every approved move is reversible here for 24 hours.
            </div>
          ) : (
            <div className="divide-y divide-black/10 dark:divide-white/10 max-h-56 overflow-y-auto">
              {undoBatches.map((b) => (
                <div key={b.batch_id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <div className="text-spatial-ink font-medium truncate">{b.batch_label}</div>
                    <div className="text-[11px] text-spatial-muted font-mono">
                      {b.folder_key} · {b.active_files}/{b.total_files} active · expires {b.expires_at}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {b.can_undo ? (
                      <button
                        type="button"
                        onClick={() => void handleUndoBatch(b.batch_id)}
                        className="flex items-center gap-1 px-3 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-spatial-amber text-[11px] font-semibold"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Undo</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-spatial-muted font-mono">
                        {b.undone_files > 0 ? 'Undone' : 'Expired'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bounded Action Audit Table */}
        <div className="vision-pill rounded-3xl overflow-hidden">
          <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between text-xs text-spatial-muted">
            <span className="font-semibold text-spatial-ink">Recent Action Events ({logs.length})</span>
            <span className="flex items-center gap-1 text-[11px] font-medium text-spatial-green">
              <ShieldCheck className="w-3.5 h-3.5" /> Prompt-Injection Guarded
            </span>
          </div>

          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-spatial-muted">
              No Level 2 actions recorded yet. Try typing &ldquo;open chrome&rdquo; or &ldquo;open downloads folder&rdquo; in Chat.
            </div>
          ) : (
            <div className="divide-y divide-black/10 dark:divide-white/10 max-h-96 overflow-y-auto">
              {logs.map((row) => (
                <div key={row.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border shrink-0 font-semibold ${
                        row.action === 'rejected'
                          ? 'bg-red-500/10 text-spatial-red border-red-500/25'
                          : 'bg-sky-500/10 text-spatial-teal border-sky-500/25'
                      }`}
                    >
                      {row.action}
                    </span>
                    <span className="font-mono text-spatial-ink truncate">{row.target}</span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-[11px]">
                    <span
                      className={
                        row.result === 'success'
                          ? 'text-spatial-green font-medium'
                          : row.action === 'rejected'
                          ? 'text-spatial-amber font-medium'
                          : 'text-spatial-red font-medium'
                      }
                    >
                      {row.result}
                    </span>
                    <span className="font-mono text-spatial-muted">{row.created_at}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
