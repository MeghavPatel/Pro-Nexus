import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Gauge, Play, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../../services/api';
import {
  AIModelCatalogItem,
  ModelBenchmarkEntry,
  ResourceMetrics,
  TaskAssignmentDefinition,
} from '../../types';

interface Props {
  metrics: ResourceMetrics;
}

export const AiBenchmarksAndRoutingCard: React.FC<Props> = ({ metrics }) => {
  const [models, setModels] = useState<AIModelCatalogItem[]>([]);
  const [benchmarks, setBenchmarks] = useState<Record<string, ModelBenchmarkEntry>>({});
  const [taskDefs, setTaskDefs] = useState<TaskAssignmentDefinition[]>([]);
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [autoSnapshot, setAutoSnapshot] = useState<{
    assignments: Record<string, string>;
    reasons: Record<string, string>;
    hardware_tier_label?: string;
  }>({ assignments: {}, reasons: {} });
  const [runningModel, setRunningModel] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [savingAssign, setSavingAssign] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const loadData = async () => {
    try {
      const [bData, tData] = await Promise.all([api.ai.getBenchmarks(), api.ai.getTaskAssignments()]);
      setBenchmarks(bData.benchmarks || {});
      const list = (tData.models && tData.models.length > 0 ? tData.models : bData.models) || [];
      setModels(list);
      setTaskDefs(tData.task_definitions || bData.task_definitions || []);
      const savedMode = tData.saved?.mode || 'auto';
      setMode(savedMode);
      setAutoSnapshot(tData.recommended_auto || { assignments: {}, reasons: {} });
      if (savedMode === 'manual' && Object.keys(tData.saved?.assignments || {}).length > 0) {
        setAssignments(tData.saved.assignments);
        setReasons(tData.saved.reasons || {});
      } else {
        setAssignments(tData.recommended_auto?.assignments || tData.saved?.assignments || {});
        setReasons(tData.recommended_auto?.reasons || tData.saved?.reasons || {});
      }
    } catch (_) {}
  };

  useEffect(() => {
    void loadData();
  }, []);

  const installedChatModels = models.filter((m) => m.is_installed && m.is_chat_allowed);

  const handleRunBenchmarks = async (singleModel?: string) => {
    setStatusNotice(null);
    if (singleModel) setRunningModel(singleModel);
    else setRunningAll(true);
    try {
      const res = await api.ai.runBenchmarks(singleModel ? [singleModel] : undefined);
      setBenchmarks(res.saved_benchmarks || {});
      if (res.auto_assignments) {
        setAutoSnapshot(res.auto_assignments);
        if (mode === 'auto') {
          setAssignments(res.auto_assignments.assignments || {});
          setReasons(res.auto_assignments.reasons || {});
        }
      }
      const okCount = (res.results || []).filter((r: ModelBenchmarkEntry) => r.status === 'ok').length;
      setStatusNotice({
        text: singleModel
          ? `Benchmark finished for ${singleModel}.`
          : `Benchmarked ${okCount} installed model${okCount === 1 ? '' : 's'} on your PC.`,
        isError: false,
      });
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Could not complete benchmark.', isError: true });
    } finally {
      setRunningModel(null);
      setRunningAll(false);
    }
  };

  const handleSaveModeOrAssignments = async (targetMode: 'auto' | 'manual') => {
    setSavingAssign(true);
    setStatusNotice(null);
    try {
      const res = await api.ai.saveTaskAssignments(targetMode, targetMode === 'manual' ? assignments : undefined);
      setMode(targetMode);
      setAutoSnapshot(res.recommended_auto || autoSnapshot);
      setAssignments(res.saved?.assignments || res.recommended_auto?.assignments || assignments);
      setReasons(res.saved?.reasons || res.recommended_auto?.reasons || {});
      setStatusNotice({
        text: targetMode === 'auto'
          ? 'Auto mode applied: models ranked by task specialty, PC tier & benchmark speed.'
          : 'Custom task-to-model assignments saved.',
        isError: false,
      });
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Could not save task assignments.', isError: true });
    } finally {
      setSavingAssign(false);
    }
  };

  const tierLabel = metrics.hardware_tier_label || autoSnapshot.hardware_tier_label || 'Adaptive Hardware';

  return (
    <div className="space-y-5">
      {/* PC AI Speed Benchmarks */}
      <div className="vision-pill rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-spatial-ink flex items-center gap-2">
              <Gauge className="w-4 h-4 text-spatial-teal" />
              <span>Local AI Speed Benchmarks (On-Demand)</span>
            </h2>
            <p className="text-[11.5px] text-spatial-muted mt-0.5">
              Test how fast each downloaded model runs on your hardware ({tierLabel}). Runs only when you click.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRunBenchmarks()}
            disabled={runningAll || runningModel !== null || installedChatModels.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-spatial-ink text-spatial-inv hover:opacity-90 text-xs font-semibold disabled:opacity-40 transition-all shadow-sm"
          >
            {runningAll ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>{runningAll ? 'Benchmarking PC...' : 'Run All Benchmarks on My PC'}</span>
          </button>
        </div>

        {statusNotice && (
          <div
            className={`px-3.5 py-2 rounded-2xl border text-xs flex items-center gap-2 ${
              statusNotice.isError
                ? 'bg-red-500/10 border-red-500/25 text-spatial-red'
                : 'bg-emerald-500/10 border-emerald-500/25 text-spatial-green'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{statusNotice.text}</span>
          </div>
        )}

        {installedChatModels.length === 0 ? (
          <div className="p-4 rounded-2xl vision-field text-xs text-spatial-muted">
            No downloaded chat models detected yet. Place `.gguf` files in `backend/models/` or install via Ollama.
          </div>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10 rounded-2xl vision-field overflow-hidden">
            {installedChatModels.map((m) => {
              const bm = benchmarks[m.name];
              const isBusy = runningAll || runningModel === m.name;
              return (
                <div key={m.name} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-spatial-ink">{m.display_name}</span>
                      {m.size_gb != null && (
                        <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-spatial-muted">
                          {m.size_gb} GB
                        </span>
                      )}
                      {(m.capabilities || []).map((cap) => (
                        <span
                          key={cap}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/25 text-spatial-teal font-medium"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-spatial-muted font-mono truncate">{m.name}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {bm ? (
                      bm.status === 'ok' ? (
                        <div className="text-right">
                          <div className="flex items-center gap-1.5 justify-end">
                            <span className="font-mono font-semibold text-spatial-green">
                              {bm.tokens_per_second} tok/s
                            </span>
                            {bm.is_mock && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-spatial-amber">
                                Mock
                              </span>
                            )}
                          </div>
                          <span className="text-[10.5px] text-spatial-muted font-mono">
                            {bm.elapsed_ms} ms · {bm.eval_count} tok
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-spatial-amber max-w-[180px] truncate" title={bm.error}>
                          {bm.error || bm.status}
                        </span>
                      )
                    ) : (
                      <span className="text-[11px] text-spatial-muted">Not tested yet</span>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleRunBenchmarks(m.name)}
                      disabled={isBusy || runningModel !== null || runningAll}
                      className="px-3 py-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.12] dark:hover:bg-white/[0.14] text-[11px] font-medium text-spatial-ink disabled:opacity-40 transition-colors"
                    >
                      {runningModel === m.name ? 'Testing...' : 'Benchmark'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Task-to-Model Assignment (Auto Criteria vs Manual) */}
      <div className="vision-pill rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-spatial-ink flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-spatial-teal" />
              <span>AI Task Assignment</span>
            </h2>
            <p className="text-[11.5px] text-spatial-muted mt-0.5">
              Assign specific models for Coding, Reasoning, Quick Prompts, and General Chat — or let NEXUS choose strictly by specialty criteria &amp; benchmark speed (never random).
            </p>
          </div>

          <div className="flex items-center gap-1 vision-field p-1 rounded-full text-xs">
            <button
              type="button"
              onClick={() => void handleSaveModeOrAssignments('auto')}
              disabled={savingAssign}
              className={`px-3.5 py-1 rounded-full font-medium transition-all ${
                mode === 'auto'
                  ? 'bg-spatial-ink text-spatial-inv shadow-sm'
                  : 'text-spatial-muted hover:text-spatial-ink'
              }`}
            >
              Auto (By Results)
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              disabled={savingAssign}
              className={`px-3.5 py-1 rounded-full font-medium transition-all ${
                mode === 'manual'
                  ? 'bg-spatial-blue text-white shadow-sm'
                  : 'text-spatial-muted hover:text-spatial-ink'
              }`}
            >
              Manual
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {taskDefs.map((tdef) => {
            const currentVal =
              mode === 'auto'
                ? autoSnapshot.assignments[tdef.task] || assignments[tdef.task] || ''
                : assignments[tdef.task] || autoSnapshot.assignments[tdef.task] || '';
            const rowReason =
              mode === 'auto'
                ? autoSnapshot.reasons[tdef.task] || reasons[tdef.task]
                : reasons[tdef.task];

            return (
              <div
                key={tdef.task}
                className="p-3.5 rounded-2xl vision-field flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="text-xs font-semibold text-spatial-ink flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-spatial-teal shrink-0" />
                    <span>{tdef.label}</span>
                  </div>
                  <p className="text-[11px] text-spatial-muted">{tdef.criteria}</p>
                  {rowReason && (
                    <p className="text-[10.5px] text-spatial-green font-mono truncate" title={rowReason}>
                      {rowReason}
                    </p>
                  )}
                </div>

                <select
                  value={currentVal}
                  disabled={mode === 'auto' || savingAssign}
                  onChange={(e) => setAssignments((prev) => ({ ...prev, [tdef.task]: e.target.value }))}
                  className="vision-field rounded-full px-3.5 py-1.5 text-xs text-spatial-ink disabled:opacity-70 min-w-[200px] focus:outline-none"
                >
                  {installedChatModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.display_name} ({m.name})
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        {mode === 'manual' && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveModeOrAssignments('manual')}
              disabled={savingAssign}
              className="px-4 py-2 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 transition-all disabled:opacity-40 shadow-sm"
            >
              {savingAssign ? 'Saving...' : 'Save Task Assignments'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
