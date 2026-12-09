import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Clipboard, Square, Send, X } from 'lucide-react';
import { GrokBlob } from './GrokBlob';
import { BackgroundTaskState, CompanionEyeState } from '../../types';
import { api } from '../../services/api';

interface DynamicIslandProps {
  onOpenMain?: () => void;
  activeTask?: string | null;
  cpuPercent?: number;
}

/**
 * Floating Mini Dynamic Island Blob (`#companion` window).
 * Appears ONLY when NEXUS is in Mini Mode or running a background PC task while minimized.
 */
export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  onOpenMain,
  activeTask = null,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const [bgTask, setBgTask] = useState<BackgroundTaskState>({
    active: false,
    title: 'NEXUS Ready',
    detail: 'Background companion standby',
    progress: 0,
    status: 'idle',
  });
  const [quickPrompt, setQuickPrompt] = useState('');
  const [quickReply, setQuickReply] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const off = window.nexusAPI?.companion?.onStateChange?.((payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'background_task') {
        setBgTask({
          active: Boolean(payload.active),
          title: payload.title || 'NEXUS Background',
          detail: payload.detail || '',
          progress: typeof payload.progress === 'number' ? payload.progress : 0,
          status: payload.status || (payload.active ? 'running' : 'idle'),
        });
      }
    });
    return () => {
      if (off) off();
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (window.location.hash === '#companion') {
      window.nexusAPI?.companion?.setExpanded?.(isExpanded);
    }
  }, [isExpanded]);

  const effectiveRunning = Boolean(bgTask.active || activeTask || isStreaming);
  const eyeState: CompanionEyeState = isStreaming
    ? 'processing'
    : effectiveRunning
    ? 'listening'
    : 'idle';

  const statusHeadline = isStreaming
    ? 'Thinking locally...'
    : bgTask.active && bgTask.title
    ? bgTask.title
    : activeTask || 'NEXUS Background';

  const statusSubtitle = quickReply
    ? quickReply
    : bgTask.active && bgTask.detail
    ? bgTask.detail
    : 'Ask quickly or return to workspace';

  const handleOpenMain = () => {
    setIsExpanded(false);
    if (window.nexusAPI?.system?.enterMainMode) {
      window.nexusAPI.system.enterMainMode();
    } else if (onOpenMain) {
      onOpenMain();
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
    }
    if (bgTask.active) {
      window.nexusAPI?.companion?.sendAction?.('stop_task');
      setBgTask((prev) => ({
        ...prev,
        active: false,
        title: 'Task Stopped',
        detail: 'Returned to standby',
        status: 'idle',
      }));
    }
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = quickPrompt.trim();
    if (!prompt || isStreaming) return;

    setQuickPrompt('');
    setQuickReply('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.ai.streamChat(
        [{ role: 'user', content: prompt }],
        (chunk) => {
          if (chunk.token) {
            setQuickReply((prev) => prev + chunk.token);
          } else if (chunk.error) {
            setQuickReply(chunk.error);
          }
        },
        undefined,
        controller.signal,
        false
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setQuickReply(err?.message || 'Could not reach local AI engine.');
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleExplainClipboard = async () => {
    if (isStreaming) return;
    let clip = '';
    try {
      if (window.nexusAPI?.system?.readClipboardText) {
        clip = await window.nexusAPI.system.readClipboardText();
      } else if (navigator.clipboard?.readText) {
        clip = await navigator.clipboard.readText();
      }
    } catch (_) {}

    if (!clip || !clip.trim()) {
      setQuickReply('Clipboard is empty.');
      return;
    }

    const clipped = clip.trim().slice(0, 4000);
    setQuickPrompt('');
    setQuickReply('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.ai.streamChat(
        [
          {
            role: 'user',
            content: `Summarize and explain this copied text concisely:\n\n${clipped}`,
          },
        ],
        (chunk) => {
          if (chunk.token) setQuickReply((prev) => prev + chunk.token);
          else if (chunk.error) setQuickReply(chunk.error);
        },
        undefined,
        controller.signal,
        false
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setQuickReply(err?.message || 'Could not summarize clipboard.');
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handlePillClick = () => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      handleOpenMain();
    } else {
      clickTimerRef.current = setTimeout(() => {
        clickTimerRef.current = null;
        setIsExpanded((prev) => !prev);
      }, 220);
    }
  };

  if (!isExpanded) {
    return (
      <div
        onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
        onMouseLeave={() => setMousePos(null)}
        onClick={handlePillClick}
        title="Click to expand • Double-click to return to NEXUS"
        className="w-[258px] h-[46px] rounded-full island-pill px-2.5 flex items-center justify-between gap-2.5 cursor-pointer select-none transition-all duration-200 hover:border-violet-400/50"
      >
        <GrokBlob state={eyeState} lookTarget={mousePos} size="sm" />

        <span className="flex-1 text-[12px] font-medium text-slate-100 truncate tracking-tight">
          {statusHeadline}
        </span>

        {/* Reactive cyan waveform */}
        <div className="flex items-center gap-[2px] pr-1.5 h-4 shrink-0">
          {[0, 120, 240, 90].map((delay, idx) => (
            <span
              key={idx}
              className={`w-[2px] rounded-full transition-all ${
                effectiveRunning
                  ? 'h-3.5 bg-cyan-300 animate-grok-wave'
                  : 'h-1.5 bg-violet-300/45'
              }`}
              style={effectiveRunning ? { animationDelay: `${delay}ms` } : undefined}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={() => setMousePos(null)}
      className="w-[348px] h-[142px] rounded-2xl island-pill p-3.5 flex flex-col justify-between select-none"
    >
      {/* Top Row: Grok Blob + Live Background Task Title */}
      <div className="flex items-start gap-3">
        <GrokBlob state={eyeState} lookTarget={mousePos} size="md" />

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-white truncate">
              {statusHeadline}
            </h4>
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="p-0.5 text-slate-400 hover:text-white rounded transition-colors"
              title="Collapse pill"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
            {statusSubtitle}
          </p>
        </div>
      </div>

      {/* Middle: Progress Bar (background task) OR Quick Ask Input */}
      {bgTask.active ? (
        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden my-1">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400 transition-all duration-300"
            style={{ width: `${Math.max(18, bgTask.progress || 65)}%` }}
          />
        </div>
      ) : (
        <form onSubmit={handleQuickSubmit} className="flex items-center gap-1.5 bg-white/[0.05] border border-white/10 rounded-lg px-2.5 py-1">
          <button
            type="button"
            onClick={() => void handleExplainClipboard()}
            disabled={isStreaming}
            className="text-slate-400 hover:text-cyan-300 disabled:opacity-35 transition-colors"
            title="Summarize clipboard text"
          >
            <Clipboard className="w-3.5 h-3.5" />
          </button>
          <input
            type="text"
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            placeholder="Quick ask or explain clipboard..."
            className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickPrompt.trim() || isStreaming}
            className="text-violet-300 hover:text-white disabled:opacity-35 transition-colors"
            title="Send quick prompt"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      {/* Bottom Action Row matching reference */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleStop}
          disabled={!effectiveRunning}
          className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-medium border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] disabled:opacity-40 transition-colors"
        >
          <Square className="w-3 h-3" />
          <span>Stop</span>
        </button>

        <button
          type="button"
          onClick={handleOpenMain}
          className="flex items-center gap-1.5 px-3.5 py-1 rounded-lg text-[11px] font-semibold bg-gradient-to-r from-violet-100 to-cyan-100 text-slate-950 hover:opacity-95 shadow-sm transition-opacity"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
          <span>Open App</span>
        </button>
      </div>
    </div>
  );
};
