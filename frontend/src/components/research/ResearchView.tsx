import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import { ResearchRequestItem } from '../../types';

const PRESET_SOURCES: { label: string; url: string; mode: 'legal_research' | 'tech_research' }[] = [
  { label: 'India Code (Statutes)', url: 'https://www.indiacode.nic.in', mode: 'legal_research' },
  { label: 'Legislative Dept India', url: 'https://legislative.gov.in', mode: 'legal_research' },
  { label: 'Python Official Docs', url: 'https://docs.python.org/3/', mode: 'tech_research' },
  { label: 'FastAPI Docs', url: 'https://fastapi.tiangolo.com/', mode: 'tech_research' },
];

export const ResearchView: React.FC = () => {
  const [items, setItems] = useState<ResearchRequestItem[]>([]);
  const [mode, setMode] = useState<'legal_research' | 'tech_research'>('legal_research');
  const [topic, setTopic] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const loadHistory = async () => {
    const list = await api.research.list();
    setItems(list);
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleStage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !targetUrl.trim()) return;
    setError(null);
    try {
      await api.research.stageRequest(topic.trim(), targetUrl.trim(), mode);
      setTopic('');
      setTargetUrl('');
      await loadHistory();
    } catch (err: any) {
      setError(err.message || 'Could not stage permission request.');
    }
  };

  const handleApprove = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await api.research.approve(id, true);
      await loadHistory();
    } catch (err: any) {
      setError(err.message || 'Research fetch failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeny = async (id: string) => {
    await api.research.deny(id);
    await loadHistory();
  };

  const handleDelete = async (id: string) => {
    await api.research.delete(id);
    await loadHistory();
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl((c) => (c === url ? null : c)), 1500);
    } catch (_) {}
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0B0D12] select-none">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="pb-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-slate-100">
              <Scale className="w-4 h-4 text-cyan-300" />
              <h1 className="text-base font-semibold">Permissioned Legal & Technical Research</h1>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero silent network calls. Every HTTPS source must be staged and explicitly approved before fetching.
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            SSRF & Permission Gate Active
          </span>
        </div>

        {/* Stage Form */}
        <form onSubmit={handleStage} className="nexus-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-[#0B0D12] p-1 rounded-xl border border-white/[0.07]">
              <button
                type="button"
                onClick={() => setMode('legal_research')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'legal_research' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Scale className="w-3.5 h-3.5" /> Legal Research
              </button>
              <button
                type="button"
                onClick={() => setMode('tech_research')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'tech_research' ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5" /> Tech Docs Research
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {PRESET_SOURCES.map((p) => (
                <button
                  key={p.url}
                  type="button"
                  onClick={() => {
                    setMode(p.mode);
                    setTargetUrl(p.url);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-[#0B0D12] hover:bg-[#191E2C] border border-white/[0.07] text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Research question / topic..."
              className="h-9 px-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-white/25"
            />
            <input
              type="url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://official-source.gov.in/..."
              className="h-9 px-3 rounded-lg bg-[#0B0D12] border border-white/[0.08] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-white/25"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              Staging only validates URL safety — nothing is fetched until you click Approve.
            </span>
            <button
              type="submit"
              disabled={!topic.trim() || !targetUrl.trim()}
              className="h-8 px-4 rounded-lg bg-slate-200 hover:bg-white disabled:opacity-35 text-slate-950 font-semibold text-xs transition-colors"
            >
              Stage Permission Request
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Research Audit Log */}
        <div className="space-y-3">
          {items.length === 0 ? (
            <div className="nexus-card rounded-xl p-10 text-center space-y-2">
              <Scale className="w-7 h-7 mx-auto text-slate-600" />
              <p className="text-xs text-slate-400">No research requests staged yet.</p>
            </div>
          ) : (
            items.map((item) => {
              const isPending = item.permission_status === 'pending';
              const isFetching = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className={`nexus-card rounded-xl p-4 space-y-3 ${
                    isPending ? 'border-amber-500/40' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-100">{item.topic}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/[0.06] text-slate-300">
                          {item.target_domain}
                        </span>
                        <span
                          className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded border ${
                            item.permission_status === 'completed'
                              ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
                              : item.permission_status === 'pending'
                              ? 'text-amber-300 bg-amber-500/10 border-amber-500/25'
                              : item.permission_status === 'denied'
                              ? 'text-slate-400 bg-white/[0.04] border-white/10'
                              : 'text-red-300 bg-red-500/10 border-red-500/25'
                          }`}
                        >
                          {item.permission_status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="truncate font-mono">{item.target_url}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(item.target_url)}
                          className="text-slate-500 hover:text-white shrink-0"
                          title="Copy citation URL"
                        >
                          {copiedUrl === item.target_url ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg shrink-0"
                      title="Delete audit record"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isPending && (
                    <div className="rounded-xl bg-[#0B0D12] border border-amber-500/25 p-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11.5px] text-amber-200">
                        Permission required to make a read-only HTTPS GET request to <span className="font-mono">{item.target_domain}</span>.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDeny(item.id)}
                          disabled={isFetching}
                          className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/[0.06]"
                        >
                          Deny
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApprove(item.id)}
                          disabled={isFetching}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isFetching ? 'Fetching & Summarizing...' : 'Approve & Fetch'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {item.summary && (
                    <div className="rounded-xl bg-[#0B0D12] border border-white/[0.06] p-3 text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {item.summary}
                    </div>
                  )}

                  <div className="text-[10.5px] text-slate-500 flex items-center justify-between gap-2 pt-1 border-t border-white/[0.05]">
                    <span>{item.disclaimer}</span>
                    {item.approved_at && <span className="font-mono shrink-0">Fetched {item.approved_at}</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
