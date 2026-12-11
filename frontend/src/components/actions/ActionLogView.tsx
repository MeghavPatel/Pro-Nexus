import React, { useEffect, useState } from 'react';
import { FolderOpen, Globe, Plus, RefreshCw, ShieldCheck, Terminal, Trash2, Zap } from 'lucide-react';
import { api } from '../../services/api';
import { CustomAllowlistApp, Level2ActionLog } from '../../types';

export const ActionLogView: React.FC = () => {
  const [logs, setLogs] = useState<Level2ActionLog[]>([]);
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
      const [l, a] = await Promise.all([api.actions.logs(100), api.actions.allowlist()]);
      setLogs(l);
      setAllowlist(a);
    } finally {
      setLoading(false);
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
    <div className="h-full overflow-y-auto p-6 bg-[#0B0D12] select-none">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="pb-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-slate-100">
              <Zap className="w-4 h-4 text-cyan-300" />
              <h1 className="text-base font-semibold">Level 2 Action Log & Allowlist</h1>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Visible audit trail of allowlisted apps, folders, and web actions triggered directly from your messages.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131722] hover:bg-[#191E2C] border border-white/[0.08] text-xs text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Code-defined Allowlist Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="nexus-card rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Terminal className="w-3.5 h-3.5 text-emerald-300" />
                <span>Allowed Apps (Built-in & Custom)</span>
              </div>
              <button
                type="button"
                onClick={() => void handleAddCustomApp()}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10.5px] font-medium text-emerald-200"
              >
                <Plus className="w-3 h-3" />
                <span>Add .exe</span>
              </button>
            </div>
            {customNotice && <p className="text-[11px] text-cyan-200">{customNotice}</p>}
            <div className="flex flex-wrap gap-1.5">
              {allowlist.apps.map((app) => (
                <span
                  key={app.id}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-slate-300"
                >
                  {app.display}
                </span>
              ))}
              {(allowlist.custom_apps || []).map((capp) => (
                <span
                  key={capp.id}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-200"
                  title={capp.executable_path}
                >
                  <span>{capp.display_name}</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCustomApp(capp.id)}
                    className="text-cyan-300/70 hover:text-red-300"
                    title="Remove custom app"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="nexus-card rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <FolderOpen className="w-3.5 h-3.5 text-cyan-300" />
              <span>Allowed Folders & Web Rule</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allowlist.folders.map((folder) => (
                <span
                  key={folder}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-slate-300"
                >
                  {folder}
                </span>
              ))}
              <span className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                <Globe className="w-3 h-3" /> HTTPS Approval Plans
              </span>
              {(allowlist.trusted_hosts?.session || []).map((host) => (
                <span
                  key={`sess_${host}`}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-200"
                  title="Trusted for current session"
                >
                  <span>{host} (session)</span>
                  <button
                    type="button"
                    onClick={() => void handleRevokeHost(host)}
                    className="text-cyan-300/70 hover:text-red-300"
                    title="Revoke trusted host"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {(allowlist.trusted_hosts?.always || []).map((host) => (
                <span
                  key={`always_${host}`}
                  className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-violet-500/10 border border-violet-500/25 text-violet-200"
                  title="Always trusted HTTPS host"
                >
                  <span>{host} (always)</span>
                  <button
                    type="button"
                    onClick={() => void handleRevokeHost(host)}
                    className="text-violet-300/70 hover:text-red-300"
                    title="Revoke trusted host"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Bounded Action Audit Table */}
        <div className="nexus-card rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-white/[0.07] flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold text-slate-200">Recent Action Events ({logs.length})</span>
            <span className="flex items-center gap-1 text-[11px] text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" /> Prompt-Injection Guarded
            </span>
          </div>

          {logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No Level 2 actions recorded yet. Try typing &ldquo;open chrome&rdquo; or &ldquo;open downloads folder&rdquo; in Chat.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
              {logs.map((row) => (
                <div key={row.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border shrink-0 ${
                        row.action === 'rejected'
                          ? 'bg-red-500/10 text-red-300 border-red-500/25'
                          : 'bg-white/[0.06] text-cyan-200 border-white/10'
                      }`}
                    >
                      {row.action}
                    </span>
                    <span className="font-mono text-slate-200 truncate">{row.target}</span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-[11px]">
                    <span
                      className={
                        row.result === 'success'
                          ? 'text-emerald-300'
                          : row.action === 'rejected'
                          ? 'text-amber-300'
                          : 'text-red-300'
                      }
                    >
                      {row.result}
                    </span>
                    <span className="font-mono text-slate-500">{row.created_at}</span>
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
