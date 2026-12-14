import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Clipboard, Copy, Globe, Mic, MicOff, Minus, Play, Square, Send, Volume2, VolumeX, X } from 'lucide-react';
import { GrokBlob } from './GrokBlob';
import { BackgroundTaskState, CompanionEyeState, Level2RouteResponse } from '../../types';
import { api } from '../../services/api';
import { usePushToTalk } from '../../hooks/usePushToTalk';
import { useThemeMode } from '../../hooks/useThemeMode';

interface DynamicIslandProps {
  onOpenMain?: () => void;
  activeTask?: string | null;
  cpuPercent?: number;
}

/**
 * Floating Mini Dynamic Island Blob (`#companion` window).
 * Supports quick Q&A (auto-expands cleanly to display full answers),
 * clipboard / HTTPS page summarization, and inline Level 2 action approval.
 */
export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  onOpenMain,
  activeTask = null,
}) => {
  useThemeMode();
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
  const [copiedReply, setCopiedReply] = useState(false);
  const [pendingRoute, setPendingRoute] = useState<Level2RouteResponse | null>(null);
  const [pendingPageUrl, setPendingPageUrl] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceSubmitRef = useRef<(prompt: string) => void>(() => {});

  const maybeSpeakReply = useCallback(
    async (text: string, origin: 'user_typed' | 'voice_user') => {
      if (!ttsEnabled || origin !== 'voice_user' || !text.trim()) return;
      try {
        setIsSpeaking(true);
        const res = await api.voice.speak(text, 'voice');
        if (!res.started) {
          setIsSpeaking(false);
        } else {
          if (speakTimerRef.current) clearTimeout(speakTimerRef.current);
          speakTimerRef.current = setTimeout(() => setIsSpeaking(false), 12000);
        }
      } catch (_) {
        setIsSpeaking(false);
      }
    },
    [ttsEnabled]
  );

  const ptt = usePushToTalk({
    onTranscript: (text) => {
      setIsExpanded(true);
      voiceSubmitRef.current(text);
    },
    onError: (msg) => {
      setIsExpanded(true);
      setQuickReply(msg);
    },
  });

  useEffect(() => {
    void api.voice.status().then((st) => {
      if (typeof st?.settings?.tts_enabled === 'boolean') {
        setTtsEnabled(st.settings.tts_enabled);
      }
    });
  }, []);

  useEffect(() => {
    const off = window.nexusAPI?.companion?.onStateChange?.((payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'voice_ptt_trigger') {
        setIsExpanded(true);
        ptt.toggleRecording();
        return;
      }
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
      if (speakTimerRef.current) clearTimeout(speakTimerRef.current);
      abortRef.current?.abort();
    };
  }, [ptt.toggleRecording]);

  const hasAnswerOrCard = Boolean(quickReply || isStreaming || ptt.isRecording || ptt.isTranscribing || pendingRoute || pendingPageUrl);

  useEffect(() => {
    if (window.location.hash === '#companion') {
      window.nexusAPI?.companion?.setExpanded?.({
        expanded: isExpanded,
        width: isExpanded ? (hasAnswerOrCard ? 432 : 380) : 272,
        height: isExpanded ? (hasAnswerOrCard ? 348 : 176) : 60,
      });
    }
  }, [isExpanded, hasAnswerOrCard]);

  const effectiveRunning = Boolean(bgTask.active || activeTask || isStreaming || ptt.isRecording || ptt.isTranscribing || isSpeaking);
  const eyeState: CompanionEyeState = ptt.isRecording
    ? 'listening'
    : ptt.isTranscribing || isStreaming
    ? 'processing'
    : isSpeaking
    ? 'speaking'
    : effectiveRunning
    ? 'listening'
    : 'idle';

  const statusHeadline = ptt.isRecording
    ? 'Listening (Push-to-Talk)...'
    : ptt.isTranscribing
    ? 'Transcribing locally...'
    : isSpeaking
    ? 'Speaking reply...'
    : isStreaming
    ? 'Thinking locally...'
    : bgTask.active && bgTask.title
    ? bgTask.title
    : activeTask || 'NEXUS Background';

  const statusSubtitle =
    bgTask.active && bgTask.detail
      ? bgTask.detail
      : 'Ask anything, summarize clipboard/page, or run actions';

  const handleOpenMain = () => {
    setIsExpanded(false);
    if (window.nexusAPI?.system?.enterMainMode) {
      window.nexusAPI.system.enterMainMode();
    } else if (onOpenMain) {
      onOpenMain();
    }
  };

  const handleStop = () => {
    if (ptt.isRecording) {
      void ptt.stopAndTranscribe();
    }
    void api.voice.stop().catch(() => {});
    setIsSpeaking(false);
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

  const submitQuickPromptText = async (rawPrompt: string, origin: 'user_typed' | 'voice_user' = 'user_typed') => {
    const prompt = rawPrompt.trim();
    if (!prompt || isStreaming) return;

    void api.voice.stop().catch(() => {});
    setIsSpeaking(false);
    setQuickPrompt('');
    setQuickReply('');
    setPendingRoute(null);
    setPendingPageUrl(null);
    setIsExpanded(true);

    // Check explicit "summarize https://..." request -> stage safe permissioned page fetch
    const sumUrlMatch = prompt.match(/^(?:summarize|explain|read)\s+(https:\/\/[^\s]+)$/i);
    if (sumUrlMatch) {
      setPendingPageUrl(sumUrlMatch[1]);
      const msg = `Ready to fetch & summarize ${sumUrlMatch[1]} cleanly. Approve below.`;
      setQuickReply(msg);
      void maybeSpeakReply(msg, origin);
      return;
    }

    setIsStreaming(true);

    // Route through Level 2 Actions BEFORE LLM chat (voice transcripts remain guarded via user_typed gate only when approved or safe allowlisted)
    try {
      const routeRes = await api.actions.route(prompt, 'user_typed');
      if (routeRes.handled) {
        const replyMsg = routeRes.reply || 'Done.';
        setQuickReply(replyMsg);
        if (routeRes.mode === 'plan_pending' || routeRes.mode === 'needs_confirmation') {
          setPendingRoute(routeRes);
        }
        setIsStreaming(false);
        void maybeSpeakReply(replyMsg, origin);
        return;
      }
    } catch (_) {}

    // Route through Self-Knowledge Router BEFORE LLM chat
    try {
      const selfRes = await api.system.selfQuery(prompt, 'user_typed');
      if (selfRes.handled && selfRes.reply) {
        setQuickReply(selfRes.reply);
        setIsStreaming(false);
        void maybeSpeakReply(selfRes.reply, origin);
        return;
      }
    } catch (_) {}

    const controller = new AbortController();
    abortRef.current = controller;

    let miniModel = 'gemma3:1b';
    let miniConfirmed = false;
    try {
      const decision = await api.ai.routeDecision({
        prompt,
        current_model: 'gemma3:1b',
        auto_routing: true,
        active_tab: 'companion',
      });
      if (decision?.selected_model && (!decision.requires_confirmation || decision.is_task_override)) {
        miniModel = decision.selected_model;
        if (decision.is_task_override) miniConfirmed = true;
      }
      if (decision?.fallback_notification && !decision?.notifications_muted) {
        setQuickReply(`[${decision.fallback_notification}]\n\n`);
      }
    } catch (_) {}

    let streamedText = '';
    try {
      await api.ai.streamChat(
        [{ role: 'user', content: prompt }],
        (chunk) => {
          if (chunk.token) {
            streamedText += chunk.token;
            setQuickReply((prev) => prev + chunk.token);
          } else if (chunk.error) {
            streamedText = chunk.error;
            setQuickReply(chunk.error);
          }
        },
        miniModel,
        controller.signal,
        miniConfirmed
      );
      if (streamedText.trim()) {
        void maybeSpeakReply(streamedText, origin);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setQuickReply(err?.message || 'Could not reach local AI engine.');
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  voiceSubmitRef.current = (text: string) => {
    void submitQuickPromptText(text, 'voice_user');
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuickPromptText(quickPrompt, 'user_typed');
  };

  const handleSummarizePageFetch = async (urlToFetch: string) => {
    setPendingPageUrl(null);
    setIsStreaming(true);
    setQuickReply(`Fetching & summarizing ${urlToFetch}...`);
    try {
      const staged = await api.research.stageRequest('Dynamic Island Page Summary', urlToFetch, 'tech_research');
      const res = await api.research.approve(staged.id, true);
      setQuickReply(res.summary || 'Summary completed.');
    } catch (err: any) {
      setQuickReply(err?.message || 'Could not summarize page.');
    } finally {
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
      setQuickReply('Clipboard is empty. Copy any text or HTTPS page URL first.');
      return;
    }

    const trimmed = clip.trim();
    if (/^https:\/\/[^\s]+$/i.test(trimmed)) {
      setQuickPrompt('');
      setPendingRoute(null);
      setPendingPageUrl(trimmed);
      setQuickReply(`Copied page detected: ${trimmed}. Click Approve below to fetch & summarize it.`);
      return;
    }

    const clipped = trimmed.slice(0, 4000);
    setQuickPrompt('');
    setQuickReply('');
    setPendingRoute(null);
    setPendingPageUrl(null);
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

  const handleCloseIsland = () => {
    setIsExpanded(false);
    setPendingRoute(null);
    setPendingPageUrl(null);
    window.nexusAPI?.companion?.close?.();
  };

  if (!isExpanded) {
    return (
      <div
        onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
        onMouseLeave={() => setMousePos(null)}
        onClick={handlePillClick}
        title="Click to expand • Double-click to return to NEXUS"
        className="w-[258px] h-[46px] rounded-full island-pill px-2.5 flex items-center justify-between gap-2.5 cursor-pointer select-none transition-all duration-200"
      >
        <GrokBlob state={eyeState} lookTarget={mousePos} size="sm" />

        <span className="flex-1 text-[12px] font-medium text-spatial-ink truncate tracking-tight">
          {statusHeadline}
        </span>

        {/* Reactive cyan-teal spatial waveform */}
        <div className="flex items-center gap-[2px] pr-1.5 h-4 shrink-0">
          {[0, 120, 240, 90].map((delay, idx) => (
            <span
              key={idx}
              className={`w-[2px] rounded-full transition-all ${
                effectiveRunning
                  ? 'h-3.5 bg-spatial-teal animate-grok-wave'
                  : 'h-1.5 bg-spatial-muted/45'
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
      className={`${
        hasAnswerOrCard ? 'w-[418px] h-[334px]' : 'w-[366px] h-[162px]'
      } rounded-3xl island-pill p-3.5 flex flex-col justify-between gap-2.5 select-none transition-all duration-200`}
    >
      {/* Top Row: Spatial Mini Blob + Status + Voice Mute / Collapse / Close */}
      <div className="flex items-start gap-3 shrink-0">
        <GrokBlob state={eyeState} lookTarget={mousePos} size="md" />

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-spatial-ink truncate">
              {statusHeadline}
            </h4>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !ttsEnabled;
                  setTtsEnabled(next);
                  if (!next) {
                    void api.voice.stop().catch(() => {});
                    setIsSpeaking(false);
                  }
                  void api.voice.updateSettings({ tts_enabled: next }).catch(() => {});
                }}
                className={`p-1 rounded-full transition-colors ${
                  ttsEnabled ? 'text-spatial-teal hover:bg-[var(--spatial-soft)]' : 'text-spatial-muted hover:text-spatial-ink'
                }`}
                title={ttsEnabled ? 'Voice replies ON (click to mute)' : 'Voice replies muted'}
              >
                {ttsEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                className="p-1 text-spatial-muted hover:text-spatial-ink rounded-full hover:bg-[var(--spatial-soft)] transition-colors"
                title="Collapse pill"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCloseIsland}
                className="p-1 text-spatial-muted hover:text-spatial-red rounded-full hover:bg-[var(--spatial-soft)] transition-colors"
                title="Close Mini Island"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <p className="text-[11px] text-spatial-muted line-clamp-1 mt-0.5">
            {statusSubtitle}
          </p>
        </div>
      </div>

      {/* Scrollable Expanded Answer Box */}
      {(quickReply || isStreaming) && (
        <div className="flex-1 min-h-0 rounded-2xl vision-field p-2.5 flex flex-col justify-between gap-1.5">
          <div className="flex-1 overflow-y-auto text-[12px] leading-relaxed text-spatial-ink whitespace-pre-wrap select-text pr-1">
            {quickReply || 'Generating response...'}
          </div>
          {quickReply && !isStreaming && (
            <div className="flex items-center justify-end gap-2.5 pt-1 border-t border-[var(--spatial-border)] shrink-0">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(quickReply).catch(() => {});
                  setCopiedReply(true);
                  setTimeout(() => setCopiedReply(false), 1400);
                }}
                className="flex items-center gap-1 text-[10.5px] text-spatial-muted hover:text-spatial-ink"
              >
                {copiedReply ? <Check className="w-3 h-3 text-spatial-green" /> : <Copy className="w-3 h-3" />}
                <span>{copiedReply ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickReply('')}
                className="text-[10.5px] text-spatial-muted hover:text-spatial-ink"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* Pending Action Plan OR Permissioned Page Summary Approval */}
      {pendingPageUrl && (
        <div className="flex items-center justify-between gap-2 vision-field rounded-xl px-2.5 py-1.5 shrink-0">
          <span className="flex items-center gap-1.5 text-[11px] text-spatial-teal truncate flex-1 font-mono">
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{pendingPageUrl}</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setPendingPageUrl(null);
                setQuickReply('Cancelled page fetch.');
              }}
              className="px-2.5 py-0.5 rounded-full vision-field text-[10.5px] text-spatial-red"
            >
              Deny
            </button>
            <button
              type="button"
              onClick={() => void handleSummarizePageFetch(pendingPageUrl)}
              className="px-3 py-0.5 rounded-full bg-spatial-ink text-spatial-inv text-[10.5px] font-semibold"
            >
              Summarize
            </button>
          </div>
        </div>
      )}

      {pendingRoute && (
        <div className="flex items-center justify-between gap-2 vision-field rounded-xl px-2.5 py-1.5 shrink-0">
          <span className="text-[11px] text-spatial-ink truncate flex-1">
            {pendingRoute.reply}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (pendingRoute.plan_id) {
                  void api.actions.executePlan(pendingRoute.plan_id, false).catch(() => {});
                }
                setPendingRoute(null);
                setQuickReply('Cancelled.');
              }}
              className="px-2.5 py-0.5 rounded-full vision-field text-[10.5px] text-spatial-red"
            >
              Deny
            </button>
            <button
              type="button"
              onClick={async () => {
                const cur = pendingRoute;
                setPendingRoute(null);
                try {
                  if (cur.mode === 'plan_pending' && cur.plan_id) {
                    const r = await api.actions.executePlan(cur.plan_id, true);
                    setQuickReply(r.reply || 'Done.');
                  } else if (cur.mode === 'needs_confirmation' && cur.suggestion) {
                    const r = await api.actions.confirmSuggestion(cur.suggestion.action, cur.suggestion.target);
                    setQuickReply(r.reply || 'Done.');
                  }
                } catch (err: any) {
                  setQuickReply(err?.message || 'Failed');
                }
              }}
              className="flex items-center gap-1 px-3 py-0.5 rounded-full bg-spatial-ink text-spatial-inv text-[10.5px] font-semibold"
            >
              <Play className="w-2.5 h-2.5" />
              <span>Approve</span>
            </button>
            {pendingRoute.mode === 'plan_pending' && pendingRoute.plan_id && (
              <button
                type="button"
                onClick={async () => {
                  const cur = pendingRoute;
                  setPendingRoute(null);
                  try {
                    const r = await api.actions.executePlan(cur.plan_id!, true, undefined, 'always');
                    setQuickReply(r.reply || 'Approved & trusted.');
                  } catch (err: any) {
                    setQuickReply(err?.message || 'Failed');
                  }
                }}
                className="px-2.5 py-0.5 rounded-full vision-field text-[10.5px] text-spatial-teal font-medium"
                title="Always allow this site"
              >
                Always
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick Prompt Smoked Composer Bar */}
      {!pendingRoute && !pendingPageUrl && !bgTask.active && (
        <form onSubmit={handleQuickSubmit} className="vision-composer rounded-full px-3 py-1.5 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleExplainClipboard()}
            disabled={isStreaming || ptt.isRecording}
            className="text-code-muted hover:text-code-ink disabled:opacity-35 transition-colors"
            title="Summarize copied text or HTTPS page URL"
          >
            <Clipboard className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={ptt.toggleRecording}
            disabled={isStreaming || ptt.isTranscribing}
            className={`transition-colors ${
              ptt.isRecording
                ? 'text-spatial-red animate-pulse'
                : ptt.isTranscribing
                ? 'text-spatial-amber'
                : 'text-code-accent hover:text-white'
            } disabled:opacity-35`}
            title={ptt.isRecording ? 'Stop Push-to-Talk recording (Alt+Shift+V)' : 'Push-to-Talk voice input (Alt+Shift+V)'}
          >
            {ptt.isRecording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <input
            type="text"
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            placeholder={
              ptt.isRecording
                ? 'Listening... click Mic to transcribe'
                : 'Ask a question, summarize https://..., or run command...'
            }
            className="flex-1 bg-transparent text-[11.5px] text-code-ink placeholder:text-code-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickPrompt.trim() || isStreaming}
            className="w-6 h-6 rounded-full bg-white text-[#1D1D1F] flex items-center justify-center hover:opacity-90 disabled:opacity-30 transition-opacity"
            title="Send quick prompt"
          >
            <Send className="w-3 h-3" />
          </button>
        </form>
      )}

      {bgTask.active && (
        <div className="w-full h-1.5 rounded-full bg-[var(--spatial-soft)] overflow-hidden my-1 shrink-0">
          <div
            className="h-full rounded-full bg-spatial-teal transition-all duration-300"
            style={{ width: `${Math.max(18, bgTask.progress || 65)}%` }}
          />
        </div>
      )}

      {/* Bottom Controls */}
      <div className="flex items-center justify-end gap-2 shrink-0">
        <button
          type="button"
          onClick={handleStop}
          disabled={!effectiveRunning}
          className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium vision-field text-spatial-red disabled:opacity-40 transition-opacity"
        >
          <Square className="w-3 h-3" />
          <span>Stop</span>
        </button>

        <button
          type="button"
          onClick={handleOpenMain}
          className="flex items-center gap-1.5 px-3.5 py-1 rounded-full text-[11px] font-semibold bg-spatial-ink text-spatial-inv hover:opacity-90 shadow-sm transition-opacity"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
          <span>Open App</span>
        </button>
      </div>
    </div>
  );
};
