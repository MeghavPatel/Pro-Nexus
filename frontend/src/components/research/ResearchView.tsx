import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import { FreeApiKeySlotStatus, FreeToolDefinition, ResearchRequestItem, ResearchSource } from '../../types';
import { SourceCardsList } from './SourceCardsList';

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

  // Free APIs Connector state
  const [freeTools, setFreeTools] = useState<FreeToolDefinition[]>([]);
  const [keySlots, setKeySlots] = useState<FreeApiKeySlotStatus[]>([]);
  const [selectedToolId, setSelectedToolId] = useState<string>('wikipedia');
  const [toolQuery, setToolQuery] = useState('');
  const [toolOutput, setToolOutput] = useState<{
    title: string;
    summary: string;
    source_url: string;
    sources?: ResearchSource[];
  } | null>(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});

  const loadHistory = async () => {
    const [list, freeCat] = await Promise.all([api.research.list(), api.freeTools.catalog()]);
    setItems(list);
    setFreeTools(freeCat.tools || []);
    setKeySlots(freeCat.key_slots || []);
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

  const handleRunFreeTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toolQuery.trim() || toolBusy) return;
    setError(null);
    setToolBusy(true);
    try {
      const res = await api.freeTools.query(selectedToolId, toolQuery.trim());
      setToolOutput(res);
    } catch (err: any) {
      setError(err.message || 'Free tool query failed.');
    } finally {
      setToolBusy(false);
    }
  };

  const handleSaveFreeKey = async (slot: string) => {
    setError(null);
    try {
      await api.freeTools.saveKey(slot, keyDrafts[slot] || '');
      setKeyDrafts((prev) => ({ ...prev, [slot]: '' }));
      await loadHistory();
    } catch (err: any) {
      setError(err.message || 'Could not save key.');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 select-none">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Header */}
        <div className="pb-4 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 text-spatial-ink">
              <div className="w-8 h-8 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center text-spatial-teal">
                <Scale className="w-4 h-4" />
              </div>
              <h1 className="text-[19px] font-semibold tracking-tight">Permissioned Legal & Technical Research</h1>
            </div>
            <p className="text-[12.5px] text-spatial-muted mt-1">
              Zero silent network calls. Every HTTPS source must be staged and explicitly approved before fetching.
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-spatial-green bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            SSRF & Permission Gate Active
          </span>
        </div>

        {/* Multiple Free Online APIs Connector */}
        <div className="vision-pill rounded-3xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-spatial-ink">
                <Sparkles className="w-4 h-4 text-spatial-teal" />
                <span>Free Online APIs Hub (Zero-Key + Optional Free Keys)</span>
              </div>
              <p className="text-[11.5px] text-spatial-muted mt-0.5">
                Instant lookups via Wikipedia, DuckDuckGo, Open-Meteo, GitHub &amp; Hacker News, plus optional YouTube / GNews / Gemini / Groq free keys.
              </p>
            </div>
          </div>

          <form onSubmit={handleRunFreeTool} className="flex flex-wrap items-center gap-2">
            <select
              value={selectedToolId}
              onChange={(e) => setSelectedToolId(e.target.value)}
              className="h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink focus:outline-none"
            >
              {(freeTools.length > 0
                ? freeTools
                : [
                    { id: 'wikipedia', name: 'Wikipedia Summary' },
                    { id: 'duckduckgo', name: 'DuckDuckGo Instant' },
                    { id: 'open_meteo', name: 'Open-Meteo Weather' },
                    { id: 'github_repos', name: 'GitHub Repo Search' },
                    { id: 'hackernews', name: 'Hacker News Search' },
                  ]
              ).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-spatial-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={toolQuery}
                onChange={(e) => setToolQuery(e.target.value)}
                placeholder="Query Wikipedia, Weather city, GitHub repos, HN..."
                className="w-full h-9 pl-9 pr-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!toolQuery.trim() || toolBusy}
              className="h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv hover:opacity-90 disabled:opacity-40 text-xs font-semibold transition-all"
            >
              {toolBusy ? 'Running...' : 'Run Free Tool'}
            </button>
          </form>

          {toolOutput && (
            <div className="rounded-2xl vision-field p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-spatial-ink">{toolOutput.title}</strong>
                <span className="text-[10.5px] font-mono text-spatial-teal truncate max-w-xs">{toolOutput.source_url}</span>
              </div>
              <p className="text-spatial-ink/90 whitespace-pre-wrap leading-relaxed">{toolOutput.summary}</p>
              <SourceCardsList
                sources={toolOutput.sources || []}
                copiedUrl={copiedUrl}
                onCopyUrl={(url) => void handleCopyUrl(url)}
              />
            </div>
          )}

          {keySlots.length > 0 && (
            <details className="pt-2 border-t border-black/10 dark:border-white/10">
              <summary className="cursor-pointer text-[11px] font-medium text-spatial-ink flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-spatial-teal" />
                <span>Optional Free API Keys (YouTube Data v3, GNews, Gemini, Groq)</span>
              </summary>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mt-3">
                {keySlots.map((slot) => (
                  <div key={slot.slot} className="rounded-2xl vision-field p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-spatial-ink">{slot.label}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                          slot.configured ? 'bg-emerald-500/15 text-spatial-green' : 'bg-black/[0.06] dark:bg-white/[0.08] text-spatial-muted'
                        }`}
                      >
                        {slot.configured ? slot.masked || 'Saved' : 'Unset'}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-spatial-muted">{slot.hint}</p>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        value={keyDrafts[slot.slot] || ''}
                        onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [slot.slot]: e.target.value }))}
                        placeholder={slot.configured ? 'Enter new key or leave blank to clear' : 'Paste free API key...'}
                        className="flex-1 h-7 px-3 rounded-full vision-field text-[11px] text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveFreeKey(slot.slot)}
                        className="h-7 px-3 rounded-full bg-spatial-ink text-spatial-inv text-[11px] font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        {/* Stage Form */}
        <form onSubmit={handleStage} className="vision-pill rounded-3xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 vision-field p-1 rounded-full">
              <button
                type="button"
                onClick={() => setMode('legal_research')}
                className={`flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium transition-all ${
                  mode === 'legal_research' ? 'bg-spatial-ink text-spatial-inv shadow-sm' : 'text-spatial-muted hover:text-spatial-ink'
                }`}
              >
                <Scale className="w-3.5 h-3.5" /> Legal Research
              </button>
              <button
                type="button"
                onClick={() => setMode('tech_research')}
                className={`flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium transition-all ${
                  mode === 'tech_research' ? 'bg-spatial-ink text-spatial-inv shadow-sm' : 'text-spatial-muted hover:text-spatial-ink'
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
                  className="text-[11px] px-3 py-1 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-spatial-muted hover:text-spatial-ink transition-colors"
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
              className="h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
            />
            <input
              type="url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://official-source.gov.in/..."
              className="h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-spatial-muted">
              Staging only validates URL safety — nothing is fetched until you click Approve.
            </span>
            <button
              type="submit"
              disabled={!topic.trim() || !targetUrl.trim()}
              className="h-8 px-4 rounded-full bg-spatial-ink text-spatial-inv hover:opacity-90 disabled:opacity-35 font-semibold text-xs transition-all"
            >
              Stage Permission Request
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-spatial-red text-xs">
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
            <div className="vision-pill rounded-3xl p-10 text-center space-y-2">
              <Scale className="w-7 h-7 mx-auto text-spatial-muted opacity-60" />
              <p className="text-xs text-spatial-muted">No research requests staged yet.</p>
            </div>
          ) : (
            items.map((item) => {
              const isPending = item.permission_status === 'pending';
              const isFetching = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className={`vision-pill rounded-3xl p-5 space-y-3 ${
                    isPending ? 'ring-1 ring-amber-500/40' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-spatial-ink">{item.topic}</span>
                        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full vision-field text-spatial-muted">
                          {item.target_domain}
                        </span>
                        <span
                          className={`text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full border font-semibold ${
                            item.permission_status === 'completed'
                              ? 'text-spatial-green bg-emerald-500/10 border-emerald-500/25'
                              : item.permission_status === 'pending'
                              ? 'text-spatial-amber bg-amber-500/10 border-amber-500/25'
                              : item.permission_status === 'denied'
                              ? 'text-spatial-muted vision-field'
                              : 'text-spatial-red bg-red-500/10 border-red-500/25'
                          }`}
                        >
                          {item.permission_status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-spatial-muted">
                        <span className="truncate font-mono">{item.target_url}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(item.target_url)}
                          className="text-spatial-muted hover:text-spatial-ink shrink-0"
                          title="Copy citation URL"
                        >
                          {copiedUrl === item.target_url ? (
                            <Check className="w-3 h-3 text-spatial-green" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 text-spatial-muted hover:text-spatial-red hover:bg-red-500/10 rounded-full shrink-0"
                      title="Delete audit record"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isPending && (
                    <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11.5px] text-spatial-amber font-medium">
                        Permission required to make a read-only HTTPS GET request to <span className="font-mono">{item.target_domain}</span>.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDeny(item.id)}
                          disabled={isFetching}
                          className="px-3.5 py-1.5 rounded-full vision-field text-xs text-spatial-ink hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                        >
                          Deny
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApprove(item.id)}
                          disabled={isFetching}
                          className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-spatial-green text-xs font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isFetching ? 'Fetching & Summarizing...' : 'Approve & Fetch'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {item.summary && (
                    <div className="rounded-2xl vision-field p-3.5 text-xs text-spatial-ink/90 leading-relaxed whitespace-pre-wrap">
                      {item.summary}
                    </div>
                  )}

                  {item.sources && item.sources.length > 0 && (
                    <SourceCardsList
                      sources={item.sources}
                      copiedUrl={copiedUrl}
                      onCopyUrl={(url) => void handleCopyUrl(url)}
                    />
                  )}

                  <div className="text-[10.5px] text-spatial-muted flex items-center justify-between gap-2 pt-1.5 border-t border-black/10 dark:border-white/10">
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
