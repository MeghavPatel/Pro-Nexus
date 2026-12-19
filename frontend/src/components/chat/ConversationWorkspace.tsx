import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  Mic,
  Paperclip,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { api } from '../../services/api';
import { Project } from '../../types';
import { NexusLogo } from '../brand/NexusLogo';
import { LiquidAcousticRibbon } from '../voice/LiquidAcousticRibbon';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isMock?: boolean;
  tps?: number;
  sources?: string[];
}

interface ConversationWorkspaceProps {
  onStartDiscovery: () => void;
  onOpenProjects: () => void;
  activeProject: Project | null;
  pendingPrompt?: string | null;
  onClearPendingPrompt?: () => void;
  privateMode: boolean;
}

export const ConversationWorkspace: React.FC<ConversationWorkspaceProps> = ({
  onStartDiscovery,
  onOpenProjects,
  activeProject,
  pendingPrompt,
  onClearPendingPrompt,
  privateMode,
}) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'init-1',
      role: 'assistant',
      content:
        "I'm right here — want to tackle your top priorities step-by-step, or just talk through what's on your mind?",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      sources: ['Today Schedule', 'Brief'],
    },
  ]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [showPaperclipMenu, setShowPaperclipMenu] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.ai.getStatus().then(setProviderStatus).catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  const sendMessage = async (textToSend: string) => {
    const userText = textToSend.trim();
    if (!userText || isGenerating) return;

    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantMsgId = `ai-${Date.now() + 1}`;
    const assistantPlaceholder: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isMock: providerStatus?.is_mock_fallback ?? false,
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const chatHistory = [...messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      await api.ai.streamChat(
        chatHistory,
        (chunk) => {
          if (chunk.error) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: m.content || `[Notice: ${chunk.error}]` }
                  : m
              )
            );
            return;
          }

          if (chunk.token) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: m.content + chunk.token,
                      isMock: chunk.provider === 'mock',
                    }
                  : m
              )
            );
          }

          if (chunk.done && chunk.tokens_per_second) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, tps: chunk.tokens_per_second } : m
              )
            );
          }
        },
        'gemma3:1b',
        controller.signal
      );
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: m.content ? `${m.content}\n\n[Stopped]` : '[Stopped]' }
              : m
          )
        );
      } else {
        // Clean supportive fallback when backend isn't running locally yet
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  isMock: true,
                  content:
                    `Got it — "${userText}".\n\n` +
                    'Your FastAPI backend is not running on 127.0.0.1:8765 right now, so this preview is in local UI mode. Once Pratham starts the backend, streaming responses from Gemma 3:1B will appear right here.',
                  sources: privateMode ? ['Private Mode (Unsaved)'] : ['Local Preview'],
                }
              : m
          )
        );
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    if (pendingPrompt) {
      sendMessage(pendingPrompt);
      onClearPendingPrompt?.();
    }
  }, [pendingPrompt]);

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  const handleSpeak = (id: string, text: string) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.onend = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="h-full flex flex-col justify-between gap-3 overflow-hidden">
      {/* Status Strip */}
      <div
        style={{ '--stagger-i': 0 } as React.CSSProperties}
        className="content-cascade flex items-center justify-between px-1 shrink-0"
      >
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full glass-pill-light text-[11px] font-medium text-ink flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                providerStatus?.ollama_available ? 'bg-emerald-600' : 'bg-amber-600'
              }`}
            />
            {providerStatus?.ollama_available
              ? `Local AI: ${providerStatus.active_display_name}`
              : 'Local Preview Ready'}
          </span>
          {activeProject && (
            <button
              onClick={onOpenProjects}
              className="px-3 py-1 rounded-full bg-obsidian text-white text-[11px] font-medium"
            >
              Project: {activeProject.name}
            </button>
          )}
          {privateMode && (
            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-semibold">
              Private Mode · Not Saved
            </span>
          )}
        </div>
      </div>

      {/* Conversation Stream */}
      <div className="flex-1 overflow-y-auto px-1 space-y-4 pb-2">
        {messages.map((msg, idx) => (
          <div
            key={msg.id}
            style={{ '--stagger-i': Math.min(idx + 1, 5) } as React.CSSProperties}
            className={`content-cascade flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {msg.role === 'user' ? (
              <div className="max-w-[74%] rounded-full px-5 py-2.5 obsidian-card text-xs text-white leading-relaxed">
                {msg.content}
              </div>
            ) : (
              <div className="max-w-[82%] glass-card glint-card rounded-[24px] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <NexusLogo size={22} variant="crystal" />
                    <span className="text-xs font-semibold text-ink">NEXUS</span>
                    {msg.tps && (
                      <span className="text-[10px] font-mono text-ink-subtle">
                        {msg.tps.toFixed(1)} tok/s
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleSpeak(msg.id, msg.content)}
                      className="px-2.5 py-1 rounded-full bg-white/80 hover:bg-white text-[10px] font-medium text-ink-muted hover:text-ink flex items-center gap-1 border border-white"
                    >
                      <Volume2 className="w-3 h-3" />
                      {speakingId === msg.id ? 'Stop' : 'Speak'}
                    </button>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1600);
                      }}
                      className="px-2.5 py-1 rounded-full bg-white/80 hover:bg-white text-[10px] font-medium text-ink-muted hover:text-ink flex items-center gap-1 border border-white"
                    >
                      {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <p className="text-[13px] text-ink leading-relaxed whitespace-pre-wrap">
                  {msg.content || (isGenerating ? 'Thinking...' : '')}
                </p>

                {msg.sources && msg.sources.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.sources.map((src) => (
                      <span
                        key={src}
                        className="px-2.5 py-0.5 rounded-full bg-white/85 border border-black/10 text-[10px] text-ink-muted"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Bottom Centered Smoked Composer with Liquid Glass Acoustic Ribbon */}
      <div
        style={{ '--stagger-i': 2 } as React.CSSProperties}
        className="content-cascade flex justify-center pt-1 pb-0.5 shrink-0 relative"
      >
        {showPaperclipMenu && (
          <div className="absolute bottom-full mb-2.5 w-64 glass-card rounded-2xl p-2 z-40 space-y-1">
              {[
                {
                  label: 'Start Project Discovery',
                  action: () => {
                    setShowPaperclipMenu(false);
                    onStartDiscovery();
                  },
                },
                {
                  label: 'Explain Clipboard',
                  action: async () => {
                    setShowPaperclipMenu(false);
                    try {
                      const clip = await navigator.clipboard.readText();
                      setInput(clip ? `Explain this: ${clip}` : 'Explain my clipboard');
                    } catch {
                      setInput('Explain my current screen context');
                    }
                  },
                },
              ].map((opt) => (
                <button
                  key={opt.label}
                  onClick={opt.action}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/90 text-xs font-medium text-ink flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-ink-muted" />
                  {opt.label}
                </button>
              ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="smoked-composer w-full max-w-2xl rounded-full px-3.5 py-2 flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={() => setShowPaperclipMenu((p) => !p)}
            className="w-7 h-7 rounded-full hover:bg-white/10 text-white/75 hover:text-white flex items-center justify-center shrink-0"
            title="Helpers"
          >
            <Paperclip className="w-3.5 h-3.5" />
          </button>

          {isVoiceActive && (
            <LiquidAcousticRibbon size="composer" active={true} intensity={0.85} />
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isVoiceActive ? 'Listening... speak or type' : 'Ask NEXUS anything...'}
            className="flex-1 bg-transparent text-xs text-white placeholder-white/50 focus:outline-none px-1"
          />

          <button
            type="button"
            onClick={() => setIsVoiceActive((p) => !p)}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              isVoiceActive ? 'bg-icy/25 text-icy' : 'hover:bg-white/10 text-white/75'
            }`}
            title="Toggle Acoustic Ribbon Voice"
          >
            <Mic className="w-3.5 h-3.5" />
          </button>

          {isGenerating ? (
            <button
              type="button"
              onClick={handleStop}
              className="w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 shrink-0"
              title="Stop Generation"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              className="w-8 h-8 rounded-full bg-white text-obsidian flex items-center justify-center hover:bg-white/90 shrink-0"
              title="Send"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
