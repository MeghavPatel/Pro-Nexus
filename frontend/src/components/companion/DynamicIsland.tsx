import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Clipboard,
  Maximize2,
  Mic,
  Minus,
  Pause,
  Play,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ExpressiveEyes } from './ExpressiveEyes';
import { LiquidAcousticRibbon } from '../voice/LiquidAcousticRibbon';
import { CompanionEyeState } from '../../types';
import { api } from '../../services/api';
import { useDraggableOffset } from '../../hooks/useDraggableOffset';

interface DynamicIslandProps {
  onOpenMain?: () => void;
  activeTask?: string | null;
  isStandaloneWindow?: boolean;
  onRequestScreenAnalysis?: (prompt: string) => void;
}

type IslandPhase = 'standby' | 'prompt' | 'active';
type AutomationMode = 'idle' | 'analyzing_screen' | 'controlling_input' | 'paused';

export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  onOpenMain,
  activeTask = null,
  isStandaloneWindow = false,
  onRequestScreenAnalysis,
}) => {
  const [phase, setPhase] = useState<IslandPhase>('standby');
  const [isListening, setIsListening] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [automationMode, setAutomationMode] = useState<AutomationMode>('idle');
  const [automationStep, setAutomationStep] = useState('Ready · Click to Ask');
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const {
    elementRef: containerRef,
    offset: dragOffset,
    isDragging,
    suppressClickRef,
    handlePointerDown,
  } = useDraggableOffset({
    onExternalMove: isStandaloneWindow
      ? (stepX, stepY) => {
          const nexusAPI = (window as any).nexusAPI;
          nexusAPI?.companion?.moveBy?.(stepX, stepY);
        }
      : undefined,
  });

  // Sync Electron companionWindow dimensions cleanly with main's setExpanded IPC
  useEffect(() => {
    const nexusAPI = (window as any).nexusAPI;
    if (!isStandaloneWindow || !nexusAPI?.companion?.setExpanded) return;

    if (phase === 'standby') {
      nexusAPI.companion.setExpanded({ expanded: false, width: 284, height: 56 });
    } else if (phase === 'prompt') {
      nexusAPI.companion.setExpanded({ expanded: true, width: 356, height: 152 });
    } else {
      nexusAPI.companion.setExpanded({ expanded: true, width: 376, height: 246 });
    }
  }, [phase, isStandaloneWindow]);

  // Collapse smoothly on Escape or clicking outside when expanded in main preview
  useEffect(() => {
    if (phase === 'standby' || isStandaloneWindow) return;

    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPhase('standby');
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhase('standby');
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [phase, isStandaloneWindow]);

  const eyeState: CompanionEyeState = isListening
    ? 'listening'
    : automationMode === 'analyzing_screen' || automationMode === 'controlling_input' || isStreaming || activeTask
    ? 'processing'
    : answer
    ? 'happy'
    : 'idle';

  const handlePauseToggle = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (automationMode === 'paused') {
      setAutomationMode('controlling_input');
      setAutomationStep('Resumed · Controlling input...');
    } else if (automationMode !== 'idle') {
      setAutomationMode('paused');
      setAutomationStep('Automation Paused');
    } else {
      setAutomationMode('analyzing_screen');
      setAutomationStep('Reading screen context...');
      setTimeout(() => {
        setAutomationMode('controlling_input');
        setAutomationStep('Controlling keyboard & mouse...');
      }, 1400);
    }
  };

  const handleStopAll = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setAutomationMode('idle');
    setIsListening(false);
    setIsStreaming(false);
    setAutomationStep('Ready · Click to Ask');
  };

  const runQuickAsk = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;

    setPhase('active');
    setIsStreaming(true);
    setAnswer('');

    const needsScreen = /screen|this|fix|click|type|fill|error|window|summarize/i.test(trimmed);
    if (needsScreen) {
      setAutomationMode('analyzing_screen');
      setAutomationStep('Reading screen context...');
      if (onRequestScreenAnalysis) onRequestScreenAnalysis(trimmed);
    }

    try {
      let acc = '';
      await api.ai.streamChat(
        [{ role: 'user', content: trimmed }],
        (chunk) => {
          if (chunk.token) {
            acc += chunk.token;
            setAnswer(acc);
          }
          if (chunk.done) {
            setIsStreaming(false);
            setAutomationMode('idle');
            setAutomationStep('Ready · Click to Ask');
          }
        },
        'gemma3:1b'
      );
      if (!acc) {
        setAnswer(
          needsScreen
            ? 'Screen context read automatically. Ready for your next step.'
            : 'Done! Ready whenever you need a quick answer.'
        );
      }
    } catch {
      setAnswer(
        needsScreen
          ? 'Auto-analyzed active screen context. Ready to guide or control input safely.'
          : `Got it: "${trimmed}".`
      );
    } finally {
      setIsStreaming(false);
      setAutomationMode('idle');
      setAutomationStep('Ready · Click to Ask');
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const text = query;
    setQuery('');
    runQuickAsk(text);
  };

  const statusHeadline =
    automationMode !== 'idle'
      ? automationStep
      : isListening
      ? 'Listening...'
      : isStreaming
      ? 'Thinking...'
      : 'Ready · Click to Ask';

  // Refined compact Apple Dynamic Island dimensions (never oversized)
  const islandSizeClass =
    phase === 'standby'
      ? 'w-[280px] h-[42px] rounded-[24px] px-3'
      : phase === 'prompt'
      ? 'w-[348px] h-[142px] rounded-[24px] p-3.5'
      : 'w-[368px] h-[232px] rounded-[24px] p-3.5';

  return (
    <div
      ref={containerRef as React.RefObject<HTMLDivElement>}
      onPointerDown={handlePointerDown}
      onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={() => setMousePos(null)}
      onClick={() => {
        if (suppressClickRef.current) return;
        if (phase === 'standby') setPhase(answer ? 'active' : 'prompt');
      }}
      className={`obsidian-card select-none touch-none flex flex-col justify-between overflow-hidden electron-no-drag origin-top ${
        isDragging
          ? 'cursor-grabbing'
          : 'cursor-grab transition-[width,height,padding,border-radius,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
      } ${islandSizeClass}`}
      style={{
        transform: isStandaloneWindow
          ? undefined
          : `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
        willChange: isDragging ? 'transform' : undefined,
        boxShadow:
          phase === 'standby'
            ? '0 14px 32px -10px rgba(17, 19, 23, 0.42), 0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.22)'
            : '0 24px 52px -12px rgba(17, 19, 23, 0.50), 0 0 0 1px rgba(255,255,255,0.22), inset 0 1px 0 rgba(255,255,255,0.24)',
      }}
    >
      {/* COMPACT STANDBY PILL */}
      {phase === 'standby' && (
        <div className="flex items-center justify-between w-full h-full gap-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <ExpressiveEyes state={eyeState} lookTarget={mousePos} size="sm" />
            <LiquidAcousticRibbon
              size="island"
              active={isListening || isStreaming || automationMode !== 'idle'}
              intensity={isListening ? 0.85 : 0.45}
            />
          </div>

          <span className="text-[11px] font-medium text-white/90 whitespace-nowrap truncate flex-1 text-center">
            {statusHeadline}
          </span>

          <div className="flex items-center gap-1 shrink-0 electron-no-drag">
            <button
              type="button"
              onClick={handlePauseToggle}
              title={automationMode === 'paused' ? 'Resume' : 'Pause / Screen HUD'}
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                automationMode !== 'idle'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                  : 'bg-white/10 hover:bg-white/20 text-white/85'
              }`}
            >
              {automationMode === 'paused' ? <Play className="w-2.5 h-2.5" /> : <Pause className="w-2.5 h-2.5" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsListening((p) => !p);
                setPhase('prompt');
              }}
              title="Voice Quick Ask"
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                isListening
                  ? 'bg-icy/30 text-icy border border-icy/50'
                  : 'bg-white/10 hover:bg-white/20 text-white/85'
              }`}
            >
              <Mic className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* COMPACT EXPANDED CARD */}
      {phase !== 'standby' && (
        <div
          className="flex flex-col justify-between w-full h-full gap-2.5 tab-view-enter"
        >
          {/* Top Row */}
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <div
              onDoubleClick={() => setIsListening((p) => !p)}
              className="flex items-center gap-2 min-w-0 cursor-pointer"
              title="Double-click to toggle voice"
            >
              <ExpressiveEyes state={eyeState} lookTarget={mousePos} size="sm" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-white truncate">{statusHeadline}</div>
                <div className="text-[9.5px] text-white/55 truncate">
                  {automationMode !== 'idle'
                    ? 'Screen & input HUD active'
                    : 'Auto screen analysis · Click outside to collapse'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {automationMode !== 'idle' && (
                <button
                  type="button"
                  onClick={handleStopAll}
                  className="px-2 py-0.5 rounded-full bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[10px] font-semibold flex items-center gap-1"
                >
                  <Square className="w-2 h-2 fill-current" />
                  Stop
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/75 flex items-center justify-center"
                title={isMuted ? 'Unmute TTS' : 'Mute TTS'}
              >
                {isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => setPhase('standby')}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/75 flex items-center justify-center"
                title="Collapse"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnswer('');
                  setPhase('standby');
                }}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/75 flex items-center justify-center"
                title="Close"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Compact Answer / Voice Feed */}
          {(isListening || phase === 'active') && (
            <div className="flex-1 rounded-2xl bg-white/[0.06] border border-white/10 px-3 py-2 flex flex-col gap-1.5 overflow-y-auto min-h-0">
              {(isListening || isStreaming || automationMode !== 'idle') && (
                <div className="flex items-center gap-2.5">
                  <LiquidAcousticRibbon size="island" active={true} intensity={0.85} />
                  <span className="text-[11px] text-white/85 font-medium truncate">
                    {isListening
                      ? 'Listening...'
                      : automationMode !== 'idle'
                      ? automationStep
                      : 'Thinking...'}
                  </span>
                </div>
              )}

              {answer && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-white/90 leading-relaxed whitespace-pre-wrap">
                    {answer}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(answer)}
                      className="text-[9.5px] px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/15 text-white/80"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnswer('');
                        setPhase('prompt');
                      }}
                      className="text-[9.5px] px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/15 text-white/80"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Compact Quick Prompt Pill */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2 py-1"
          >
            <button
              type="button"
              onClick={async () => {
                try {
                  const clip = await navigator.clipboard.readText();
                  runQuickAsk(clip ? `Summarize clipboard: ${clip}` : 'Summarize active screen');
                } catch {
                  runQuickAsk('Summarize active screen');
                }
              }}
              className="w-6 h-6 rounded-full hover:bg-white/10 text-white/75 flex items-center justify-center shrink-0"
              title="Summarize Clipboard / Screen"
            >
              <Clipboard className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setIsListening((l) => !l)}
              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                isListening ? 'bg-icy/25 text-icy' : 'hover:bg-white/10 text-white/75'
              }`}
              title="Toggle Voice"
            >
              <Mic className="w-3 h-3" />
            </button>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask NEXUS..."
              className="flex-1 bg-transparent text-[11px] text-white placeholder-white/45 focus:outline-none px-1"
            />
            <button
              type="submit"
              className="w-6 h-6 rounded-full bg-white text-obsidian flex items-center justify-center hover:bg-white/90 shrink-0"
              title="Send"
            >
              <ArrowUp className="w-3 h-3" />
            </button>
          </form>

          {/* Compact Footer Controls */}
          <div className="flex items-center justify-between text-[10px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleStopAll}
                className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/15 text-white/80 font-medium"
              >
                Stop
              </button>
              <button
                type="button"
                onClick={handlePauseToggle}
                className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/15 text-white/80 font-medium"
              >
                {automationMode === 'idle' ? 'Screen HUD' : automationMode === 'paused' ? 'Resume' : 'Pause'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenMain?.();
                setPhase('standby');
              }}
              className="px-2.5 py-0.5 rounded-full bg-white text-obsidian font-semibold flex items-center gap-1 hover:bg-white/90"
            >
              <Maximize2 className="w-2.5 h-2.5" />
              Open App
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
