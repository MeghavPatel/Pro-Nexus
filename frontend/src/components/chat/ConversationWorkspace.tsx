import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  Clipboard,
  Copy,
  Edit3,
  FileText,
  Mic,
  MicOff,
  Paperclip,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  User,
  Volume2,
  VolumeX,
  X,
  Zap
} from 'lucide-react';
import { api } from '../../services/api';
import { usePushToTalk } from '../../hooks/usePushToTalk';
import {
  AIModelCatalogItem,
  AIProviderStatus,
  Level2PlanStep,
  Level2Suggestion,
  MemoryCandidateSuggestion,
  Project
} from '../../types';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  model?: string;
  provider?: string;
  isMock?: boolean;
  tps?: number;
  wasCancelled?: boolean;
  planCard?: {
    planId: string;
    steps: Level2PlanStep[];
    status: 'pending' | 'executed' | 'denied' | 'failed';
    editableQuery: string;
    isEditing: boolean;
  };
  suggestionCard?: {
    suggestion: Level2Suggestion;
    status: 'pending' | 'executed' | 'dismissed';
  };
  memoryCandidates?: (MemoryCandidateSuggestion & { saved?: boolean })[];
  decisionReason?: string;
  unsupportedAppName?: string;
  addedCustomApp?: boolean;
}

interface ConversationWorkspaceProps {
  onStartDiscovery: () => void;
  activeProject: Project | null;
  activeConversationId: string | null;
  onConversationCreated: (conversationId: string) => void;
  onConversationUpdated: () => void;
  providerStatus: AIProviderStatus | null;
  catalog: AIModelCatalogItem[];
  selectedModel: string;
  autoRouting?: boolean;
  confirmedRestrictedModels: Record<string, boolean>;
  pendingConfirmModel: AIModelCatalogItem | null;
  switchError: string | null;
  onDismissSwitchError: () => void;
  onCancelConfirmModel: () => void;
  onConfirmRestrictedModel: () => void;
  isBusy: boolean;
  onBusyChange: (busy: boolean) => void;
  onRefreshMetadata: (allowModelSync?: boolean) => Promise<any>;
  onUpdateModelSync: (modelName: string) => void;
  onActiveRoutedModelChange?: (modelName: string | null) => void;
  externalPrompt?: string | null;
  onClearExternalPrompt?: () => void;
}

interface ContentSegment {
  type: 'text' | 'code';
  lang?: string;
  body: string;
}

function splitMarkdownSegments(raw: string): ContentSegment[] {
  const segments: ContentSegment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: 'text', body: raw.slice(lastIdx, match.index) });
    }
    segments.push({
      type: 'code',
      lang: (match[1] || 'CODE').toUpperCase(),
      body: match[2].replace(/\n$/, ''),
    });
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < raw.length) {
    segments.push({ type: 'text', body: raw.slice(lastIdx) });
  }
  return segments;
}

const CodeCard: React.FC<{ lang: string; body: string }> = ({ lang, body }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (_) {}
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-white/[0.08] bg-[#12151E]">
      <pre className="p-4 text-[12.5px] leading-relaxed font-mono text-slate-200 overflow-x-auto">
        <code>{body}</code>
      </pre>
      <div className="flex items-center justify-between px-3.5 py-2 border-t border-white/[0.06] bg-white/[0.02] text-[11px] text-slate-400">
        <span className="font-mono tracking-wide">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors"
          title="Copy code"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
};

export const ConversationWorkspace: React.FC<ConversationWorkspaceProps> = ({
  onStartDiscovery,
  activeProject,
  activeConversationId,
  onConversationCreated,
  onConversationUpdated,
  providerStatus,
  catalog,
  selectedModel,
  autoRouting = false,
  confirmedRestrictedModels,
  pendingConfirmModel,
  switchError,
  onDismissSwitchError,
  onCancelConfirmModel,
  onConfirmRestrictedModel,
  isBusy,
  onBusyChange,
  onRefreshMetadata,
  onUpdateModelSync,
  onActiveRoutedModelChange,
  externalPrompt,
  onClearExternalPrompt,
}) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [helperMenuOpen, setHelperMenuOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [resourceAlert, setResourceAlert] = useState<{ type: string; text: string } | null>(null);

  const ptt = usePushToTalk({
    onTranscript: (text) => {
      nonActionDraftRef.current = false;
      setVoiceNotice(null);
      setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    },
    onError: (msg) => {
      setVoiceNotice(msg);
    },
  });

  useEffect(() => {
    const off = window.nexusAPI?.companion?.onStateChange?.((payload) => {
      if (payload?.type === 'voice_ptt_trigger') {
        ptt.toggleRecording();
      }
    });
    return () => {
      if (off) off();
    };
  }, [ptt.toggleRecording]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const helperMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isSendingRef = useRef(false);
  // Guardrail: attached files, clipboard text, or external prompts never trigger Level 2 actions
  const nonActionDraftRef = useRef(false);

  // Accept prompt handoffs from Read-Only Folder Helper (never treated as typed action command)
  useEffect(() => {
    if (externalPrompt && externalPrompt.trim()) {
      nonActionDraftRef.current = true;
      setInput(externalPrompt);
      onClearExternalPrompt?.();
    }
  }, [externalPrompt, onClearExternalPrompt]);

  useEffect(() => {
    const closeOutside = (e: MouseEvent) => {
      if (helperMenuRef.current && !helperMenuRef.current.contains(e.target as Node)) {
        setHelperMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, []);

  // Load persisted messages whenever user picks a sidebar thread (or clears for New Chat)
  useEffect(() => {
    if (isSendingRef.current) return;

    if (!activeConversationId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    api.conversations
      .get(activeConversationId)
      .then((detail) => {
        if (cancelled) return;
        const mapped: Message[] = (detail.messages || []).map((m) => ({
          id: String(m.id),
          role: m.role,
          content: m.content,
          timestamp: m.created_at
            ? new Date(m.created_at.includes('T') ? m.created_at : m.created_at.replace(' ', 'T') + 'Z').toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '',
          model: m.model_name || undefined,
          provider: m.provider || undefined,
          isMock: m.provider === 'mock',
          tps: m.tokens_per_second || undefined,
        }));
        setMessages(mapped);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      });

    return () => {
      cancelled = true;
    };
  }, [activeConversationId]);

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isGenerating]);

  const activeSpec =
    catalog.find((m) => m.name === selectedModel) ||
    catalog.find((m) => m.is_chat_allowed) || {
      name: selectedModel,
      display_name: 'Gemma 3:1B',
      warning_message: null,
    };

  const handleStop = () => {
    if (!isGenerating || isStopping) return;
    setIsStopping(true);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const handleCopyMessage = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId((cur) => (cur === id ? null : cur)), 1500);
    } catch (_) {}
  };

  const handleToggleReadAloud = async (id: string, content: string) => {
    setVoiceNotice(null);
    if (speakingMsgId === id) {
      await api.voice.stop().catch(() => {});
      setSpeakingMsgId(null);
      return;
    }
    try {
      setSpeakingMsgId(id);
      const res = await api.voice.speak(content, 'main_chat', true);
      if (!res.started) {
        setSpeakingMsgId(null);
      } else {
        setTimeout(() => {
          setSpeakingMsgId((cur) => (cur === id ? null : cur));
        }, 15000);
      }
    } catch (err) {
      setSpeakingMsgId(null);
      setVoiceNotice(err instanceof Error ? err.message : 'TTS playback unavailable');
    }
  };

  const handlePlanDecision = async (
    msgId: string,
    approved: boolean,
    scope: 'once' | 'session' | 'always' = 'once'
  ) => {
    const targetMsg = messages.find((m) => m.id === msgId);
    const card = targetMsg?.planCard;
    if (!card || card.status !== 'pending') return;

    try {
      const res = await api.actions.executePlan(
        card.planId,
        approved,
        approved ? card.editableQuery : undefined,
        approved ? scope : 'once'
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.planCard
            ? {
                ...m,
                content: res.reply || (approved ? 'Done.' : 'Cancelled.'),
                planCard: {
                  ...m.planCard,
                  status: !approved ? 'denied' : res.executed ? 'executed' : 'failed',
                  isEditing: false,
                },
              }
            : m
        )
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.planCard
            ? {
                ...m,
                content: err.message || 'Could not execute plan.',
                planCard: { ...m.planCard, status: 'failed', isEditing: false },
              }
            : m
        )
      );
    }
  };

  const handleConfirmSuggestion = async (msgId: string) => {
    const targetMsg = messages.find((m) => m.id === msgId);
    const sc = targetMsg?.suggestionCard;
    if (!sc || sc.status !== 'pending') return;

    try {
      const res = await api.actions.confirmSuggestion(sc.suggestion.action, sc.suggestion.target);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.suggestionCard
            ? {
                ...m,
                content: res.reply || 'Done.',
                suggestionCard: { ...m.suggestionCard, status: 'executed' },
              }
            : m
        )
      );
    } catch (err: any) {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, content: err.message || 'Action failed.' } : m))
      );
    }
  };

  const handleSend = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? input).trim();
    if (!promptText || isBusy) return;
    onDismissSwitchError();

    const isDirectUserTyped = overridePrompt === undefined && !nonActionDraftRef.current;
    nonActionDraftRef.current = false;

    const isConfirmed = Boolean(confirmedRestrictedModels[selectedModel]);
    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: promptText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantMsgId = `ai-${Date.now()}`;
    const isOfflineMock = Boolean(providerStatus?.is_mock_fallback || providerStatus?.active_provider_id === 'mock');
    const assistantPlaceholder: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      model: selectedModel,
      provider: providerStatus?.active_provider_id,
      isMock: isOfflineMock,
    };

    const priorHistory = messages;
    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    if (!overridePrompt) setInput('');

    isSendingRef.current = true;
    setIsGenerating(true);
    onBusyChange(true);

    let convId = activeConversationId;
    try {
      if (!convId) {
        const created = await api.conversations.create('New Chat', selectedModel, activeProject?.id);
        convId = created.id;
        onConversationCreated(convId);
      }
      await api.conversations.appendMessage(convId, {
        role: 'user',
        content: promptText,
        model_name: selectedModel,
      });
      onConversationUpdated();
    } catch (_) {}

    // Level 2 Action Layer BEFORE chat LLM (strictly only on direct UI-typed messages)
    try {
      const routeRes = await api.actions.route(
        promptText,
        isDirectUserTyped ? 'user_typed' : 'attached_context'
      );
      if (routeRes.handled) {
        const replyText = routeRes.reply || 'Done.';
        const webStep = routeRes.steps?.find((s) => s.action === 'open_url');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: replyText,
                  model: 'level2-actions',
                  provider: 'actions',
                  isMock: false,
                  planCard:
                    routeRes.mode === 'plan_pending' && routeRes.plan_id && routeRes.steps
                      ? {
                          planId: routeRes.plan_id,
                          steps: routeRes.steps,
                          status: 'pending',
                          editableQuery: webStep?.editable_query || webStep?.target || '',
                          isEditing: false,
                        }
                      : undefined,
                  suggestionCard:
                    routeRes.mode === 'needs_confirmation' && routeRes.suggestion
                      ? { suggestion: routeRes.suggestion, status: 'pending' }
                      : undefined,
                  unsupportedAppName:
                    routeRes.mode === 'unsupported_app' ? routeRes.target || '' : undefined,
                }
              : m
          )
        );
        if (convId) {
          try {
            await api.conversations.appendMessage(convId, {
              role: 'assistant',
              content: replyText,
              model_name: 'level2-actions',
              provider: 'actions',
            });
            onConversationUpdated();
          } catch (_) {}
        }
        isSendingRef.current = false;
        setIsGenerating(false);
        onBusyChange(false);
        return;
      }
    } catch (_) {}

    // Self-Knowledge Router BEFORE chat LLM (active engine/models, free RAM/CPU, limits, recent logs)
    try {
      const selfRes = await api.system.selfQuery(
        promptText,
        isDirectUserTyped ? 'user_typed' : 'attached_context'
      );
      if (selfRes.handled && selfRes.reply) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: selfRes.reply || '',
                  model: 'nexus-telemetry',
                  provider: 'system',
                  isMock: false,
                  decisionReason: `Live NEXUS state (${selfRes.stage || 'stage_a'}: ${selfRes.intent})`,
                }
              : m
          )
        );
        if (convId) {
          try {
            await api.conversations.appendMessage(convId, {
              role: 'assistant',
              content: selfRes.reply,
              model_name: 'nexus-telemetry',
              provider: 'system',
            });
            onConversationUpdated();
          } catch (_) {}
        }
        isSendingRef.current = false;
        setIsGenerating(false);
        onBusyChange(false);
        return;
      }
    } catch (_) {}

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let effectiveModel = selectedModel;
    let effectiveConfirmed = isConfirmed;
    let routeReason: string | undefined;
    try {
      const decision = await api.ai.routeDecision({
        prompt: promptText,
        current_model: selectedModel,
        auto_routing: autoRouting,
        active_tab: activeProject ? 'projects' : 'chat',
        has_code_context: !isDirectUserTyped && promptText.includes('[File:'),
      });
      if (decision?.selected_model && (!decision.requires_confirmation || decision.is_task_override)) {
        effectiveModel = decision.selected_model;
        if (decision.is_task_override) {
          effectiveConfirmed = true;
        }
      }
      routeReason = decision?.reason;
      if (decision?.fallback_notification && !decision?.notifications_muted) {
        setResourceAlert({
          type: decision.fallback_reason_type || 'resource',
          text: decision.fallback_notification,
        });
      } else if (!decision?.fallback_notification) {
        setResourceAlert(null);
      }
    } catch (_) {}

    onActiveRoutedModelChange?.(effectiveModel);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === assistantMsgId
          ? {
              ...m,
              model: effectiveModel,
              decisionReason: routeReason,
            }
          : m
      )
    );

    let finalReplyText = '';
    let finalModel = effectiveModel;
    let finalProvider: string | undefined = providerStatus?.active_provider_id;
    let finalTps: number | undefined;
    let finalEvalCount: number | undefined;

    try {
      const chatHistory = [...priorHistory, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      await api.ai.streamChat(
        chatHistory,
        (chunk) => {
          if (chunk.error) {
            finalReplyText = finalReplyText ? `${finalReplyText}\n\n[Notice: ${chunk.error}]` : `[Notice: ${chunk.error}]`;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: finalReplyText } : m))
            );
            return;
          }

          if (chunk.token) {
            finalReplyText += chunk.token;
            finalModel = chunk.model || finalModel;
            finalProvider = chunk.provider || finalProvider;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: finalReplyText,
                      model: finalModel,
                      provider: finalProvider,
                      isMock: chunk.is_mock ?? chunk.provider === 'mock',
                      decisionReason: routeReason,
                    }
                  : m
              )
            );
          }

          if (chunk.done) {
            finalModel = chunk.model || finalModel;
            finalProvider = chunk.provider || finalProvider;
            finalTps = chunk.tokens_per_second || finalTps;
            finalEvalCount = chunk.eval_count || finalEvalCount;
            if (chunk.truncated) {
              finalReplyText = `${finalReplyText}\n\n[Note: Reached max token limit — ask "continue" if you want more.]`;
            }
            if (chunk.tokens_per_second || chunk.truncated) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        content: chunk.truncated ? finalReplyText : m.content,
                        tps: chunk.tokens_per_second || m.tps,
                        model: finalModel,
                        provider: finalProvider,
                        isMock: chunk.is_mock ?? chunk.provider === 'mock',
                        decisionReason: routeReason,
                      }
                    : m
                )
              );
            }
          }
        },
        effectiveModel,
        controller.signal,
        effectiveConfirmed
      );
    } catch (err: any) {
      if (err.name === 'AbortError') {
        finalReplyText = finalReplyText ? `${finalReplyText}\n\n[Stopped]` : '[Stopped]';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, wasCancelled: true, tps: undefined, content: finalReplyText }
              : m
          )
        );
      } else {
        finalReplyText = finalReplyText
          ? `${finalReplyText}\n\n[Inference error: ${err.message}]`
          : `[Inference error: ${err.message}]`;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, tps: undefined, content: finalReplyText }
              : m
          )
        );
      }
    } finally {
      if (convId && finalReplyText.trim()) {
        try {
          await api.conversations.appendMessage(convId, {
            role: 'assistant',
            content: finalReplyText,
            model_name: finalModel,
            provider: finalProvider,
            tokens_per_second: finalTps,
            eval_count: finalEvalCount,
          });
          onConversationUpdated();
        } catch (_) {}
      }

      if (isDirectUserTyped) {
        try {
          const sug = await api.memory.suggestExtract(promptText);
          if (sug.candidates && sug.candidates.length > 0) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, memoryCandidates: sug.candidates } : m
              )
            );
          }
        } catch (_) {}
      }

      let cat = await onRefreshMetadata(false);
      if (cat?.is_generating) {
        await new Promise((r) => setTimeout(r, 120));
        cat = await onRefreshMetadata(false);
      }
      if (cat?.selected_model) {
        onUpdateModelSync(cat.selected_model);
      }

      abortControllerRef.current = null;
      isSendingRef.current = false;
      onActiveRoutedModelChange?.(null);
      setIsGenerating(false);
      setIsStopping(false);
      onBusyChange(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleExplainClipboard = async () => {
    setHelperMenuOpen(false);
    let text = '';
    try {
      if (window.nexusAPI?.system?.readClipboardText) {
        text = await window.nexusAPI.system.readClipboardText();
      } else if (navigator.clipboard?.readText) {
        text = await navigator.clipboard.readText();
      }
    } catch (_) {}

    if (!text.trim()) {
      setInput('Clipboard is empty.');
      return;
    }
    nonActionDraftRef.current = true;
    setInput(`Please summarize and explain this copied text:\n\n${text.trim().slice(0, 6000)}`);
  };

  const handleExplainSelectedFile = async () => {
    setHelperMenuOpen(false);
    if (window.nexusAPI?.system?.pickFileAndRead) {
      const picked = await window.nexusAPI.system.pickFileAndRead();
      if (!picked) return;
      if (picked.error) {
        setInput(`[File skipped: ${picked.error}]`);
        return;
      }
      if (picked.content !== undefined) {
        nonActionDraftRef.current = true;
        setInput(
          `Please summarize and explain the file "${picked.name}":\n\n\`\`\`\n${picked.content.slice(0, 12000)}\n\`\`\``
        );
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    nonActionDraftRef.current = true;
    setInput(`Please summarize and explain the file "${file.name}":\n\n\`\`\`\n${text.slice(0, 12000)}\n\`\`\``);
  };

  const promptPills = [
    { label: 'Explain local setup', action: () => setInput('What AI engine and local models are active right now?') },
    { label: 'Check system headroom', action: () => setInput('Check my CPU and available RAM headroom.') },
    { label: 'Start a project', action: onStartDiscovery },
  ];

  return (
    <div className="h-full flex flex-col justify-between overflow-hidden relative bg-[#0B0D12]">
      {/* Subtle switch error, resource alert, or restricted warning banner */}
      {(activeSpec.warning_message || switchError || resourceAlert) && (
        <div className="px-6 pt-3 max-w-3xl mx-auto w-full space-y-2 shrink-0">
          {activeSpec.warning_message && (
            <div className="px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px] flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{activeSpec.warning_message}</span>
            </div>
          )}
          {resourceAlert && (
            <div className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[11px] flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{resourceAlert.text}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void api.resources.updateLimits({ mute_resource_notifications: true }).catch(() => {});
                    setResourceAlert(null);
                  }}
                  className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-[10px] text-amber-100"
                >
                  Mute Alerts
                </button>
                <button type="button" onClick={() => setResourceAlert(null)} className="text-amber-300 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {switchError && (
            <div className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-200 text-[11px] flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                {switchError}
              </span>
              <button type="button" onClick={onDismissSwitchError} className="text-red-300 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Restricted Model Confirmation Modal */}
      {pendingConfirmModel && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-[#131722] border border-amber-500/40 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  Confirm Restricted Model: {pendingConfirmModel.display_name}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {pendingConfirmModel.warning_message ||
                    'This model consumes substantial RAM and runs slower on integrated graphics.'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0D12] border border-white/[0.08] p-3 text-[11.5px] text-slate-400 space-y-1">
              <div>• Minimum Available RAM: <span className="text-amber-300 font-mono">{pendingConfirmModel.min_ram_gb.toFixed(1)} GB</span></div>
              <div>• Single-Model Residence: Active local model will swap cleanly.</div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCancelConfirmModel}
                className="px-3.5 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmRestrictedModel}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold"
              >
                Enable {pendingConfirmModel.display_name}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Center Message Canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-3xl mx-auto w-full space-y-6">
          {messages.length === 0 ? (
            <div className="pt-20 pb-8 flex flex-col items-center text-center space-y-3 select-none">
              <div className="w-10 h-10 rounded-xl border border-white/[0.09] bg-[#131722] flex items-center justify-center text-slate-200">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M4.5 19V5L19.5 19V5"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-slate-100 tracking-tight">
                What would you like to work on?
              </h2>
              <p className="text-xs text-slate-500 max-w-md">
                Running privately on your machine with {activeSpec.display_name}. Chats save automatically and are searchable via FTS5.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="flex items-start gap-3.5 group">
                {/* Role Emblem */}
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                    m.role === 'user'
                      ? 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                      : 'bg-[#131722] border-white/[0.1] text-slate-200'
                  }`}
                >
                  {m.role === 'user' ? (
                    <User className="w-3.5 h-3.5" />
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M4.5 19V5L19.5 19V5"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </div>

                {/* Body */}
                <div className="flex-1 min-w-0">
                  {m.role === 'user' ? (
                    <p className="text-[13.5px] leading-relaxed text-slate-100 whitespace-pre-wrap pt-0.5">
                      {m.content}
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <div className="text-[13.5px] leading-7 text-slate-200">
                        {m.content ? (
                          splitMarkdownSegments(m.content).map((seg, idx) =>
                            seg.type === 'code' ? (
                              <CodeCard key={idx} lang={seg.lang || 'CODE'} body={seg.body} />
                            ) : (
                              <span key={idx} className="whitespace-pre-wrap">
                                {seg.body}
                              </span>
                            )
                          )
                        ) : (
                          <span className="text-slate-500 text-xs">
                            {isStopping ? 'Stopping generation...' : `Thinking${m.model ? ` with ${m.model}` : ''}...`}
                          </span>
                        )}
                      </div>

                      {m.planCard && (
                        <div className="mt-2.5 rounded-xl border border-white/[0.1] bg-[#131722] p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                              <Zap className="w-3.5 h-3.5 text-cyan-300" />
                              Action Plan
                            </span>
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white/[0.06] text-slate-300">
                              {m.planCard.status}
                            </span>
                          </div>

                          <div className="space-y-1 text-xs text-slate-300">
                            {m.planCard.steps.map((st, idx) => (
                              <div key={idx} className="flex items-center gap-2">
                                <span className="text-[10px] font-mono text-slate-500">{idx + 1}.</span>
                                <span>{st.display}</span>
                              </div>
                            ))}
                          </div>

                          {m.planCard.isEditing && m.planCard.status === 'pending' && (
                            <input
                              type="text"
                              value={m.planCard.editableQuery}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMessages((prev) =>
                                  prev.map((row) =>
                                    row.id === m.id && row.planCard
                                      ? { ...row, planCard: { ...row.planCard, editableQuery: val } }
                                      : row
                                  )
                                );
                              }}
                              placeholder="Edit search query or HTTPS URL..."
                              className="w-full h-8 px-2.5 rounded-lg bg-[#0B0D12] border border-white/15 text-xs text-slate-100 focus:outline-none"
                            />
                          )}

                          {m.planCard.status === 'pending' && (
                            <div className="flex items-center gap-2 flex-wrap pt-0.5">
                              <button
                                type="button"
                                onClick={() => void handlePlanDecision(m.id, true, 'once')}
                                className="flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold"
                              >
                                <Play className="w-3 h-3" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePlanDecision(m.id, true, 'session')}
                                className="px-2.5 py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-xs text-cyan-200"
                                title="Trust this domain for this NEXUS session"
                              >
                                Session
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePlanDecision(m.id, true, 'always')}
                                className="px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-xs text-violet-200"
                                title="Always trust this HTTPS domain (revocable in Actions)"
                              >
                                Always
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setMessages((prev) =>
                                    prev.map((row) =>
                                      row.id === m.id && row.planCard
                                        ? {
                                            ...row,
                                            planCard: {
                                              ...row.planCard,
                                              isEditing: !row.planCard.isEditing,
                                            },
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/[0.06]"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{m.planCard.isEditing ? 'Done Edit' : 'Edit'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePlanDecision(m.id, false)}
                                className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-slate-400 hover:text-white hover:bg-white/[0.06]"
                              >
                                Deny
                              </button>
                            </div>
                          )}

                          {m.planCard.status === 'executed' && (
                            <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Executed & logged</span>
                            </div>
                          )}
                        </div>
                      )}

                      {m.suggestionCard && m.suggestionCard.status === 'pending' && (
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleConfirmSuggestion(m.id)}
                            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold"
                          >
                            <Play className="w-3 h-3" />
                            <span>Yes, open {m.suggestionCard.suggestion.display}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((row) =>
                                  row.id === m.id && row.suggestionCard
                                    ? {
                                        ...row,
                                        suggestionCard: { ...row.suggestionCard, status: 'dismissed' },
                                      }
                                    : row
                                )
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-slate-400 hover:text-white"
                          >
                            No
                          </button>
                        </div>
                      )}

                      {m.unsupportedAppName !== undefined && window.nexusAPI?.system?.pickExecutable && (
                        <div className="mt-2">
                          <button
                            type="button"
                            disabled={Boolean(m.addedCustomApp)}
                            onClick={async () => {
                              const picked = await window.nexusAPI?.system?.pickExecutable?.();
                              if (!picked || picked.error || !picked.executablePath) return;
                              try {
                                const saved = await api.actions.addCustomApp(
                                  picked.displayName || m.unsupportedAppName || 'Custom App',
                                  picked.executablePath,
                                  m.unsupportedAppName ? [m.unsupportedAppName] : []
                                );
                                setMessages((prev) =>
                                  prev.map((row) =>
                                    row.id === m.id
                                      ? {
                                          ...row,
                                          addedCustomApp: true,
                                          content: `${row.content}\nAdded "${saved.display_name}" (${saved.executable_path}) cleanly. Try "open ${saved.display_name.toLowerCase()}".`,
                                        }
                                      : row
                                  )
                                );
                              } catch (_) {}
                            }}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                              m.addedCustomApp
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/35 text-cyan-200'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{m.addedCustomApp ? 'Added to Allowlist' : 'Browse .exe / Shortcut to Allow'}</span>
                          </button>
                        </div>
                      )}

                      {m.memoryCandidates && m.memoryCandidates.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {m.memoryCandidates.map((cand, cIdx) => (
                            <button
                              key={`${cand.key}-${cIdx}`}
                              type="button"
                              disabled={Boolean(cand.saved)}
                              onClick={async () => {
                                try {
                                  await api.memory.add({
                                    category: cand.category,
                                    key: cand.key,
                                    content: cand.content,
                                    source: 'chat_approved',
                                  });
                                  setMessages((prev) =>
                                    prev.map((row) =>
                                      row.id === m.id && row.memoryCandidates
                                        ? {
                                            ...row,
                                            memoryCandidates: row.memoryCandidates.map((x, j) =>
                                              j === cIdx ? { ...x, saved: true } : x
                                            ),
                                          }
                                        : row
                                    )
                                  );
                                } catch (_) {}
                              }}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition-colors ${
                                cand.saved
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                  : 'bg-violet-500/10 hover:bg-violet-500/20 border-violet-400/30 text-violet-200'
                              }`}
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>{cand.saved ? 'Saved to Memory' : `Save to Memory? "${cand.content}"`}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {m.content && (
                        <div className="flex items-center flex-wrap gap-3 pt-1 text-[10.5px] text-slate-500">
                          <span className="font-mono">
                            {m.isMock ? 'Mock' : m.model || selectedModel}
                            {m.tps && !m.wasCancelled ? ` · ${m.tps} tok/s` : ''}
                          </span>
                          {m.decisionReason && (
                            <span className="text-[10px] text-slate-500 truncate max-w-md" title={m.decisionReason}>
                              {m.decisionReason}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleToggleReadAloud(m.id, m.content)}
                            className="opacity-0 group-hover:opacity-100 hover:text-cyan-300 transition-opacity flex items-center gap-1"
                            title={speakingMsgId === m.id ? 'Stop speaking' : 'Read aloud offline'}
                          >
                            {speakingMsgId === m.id ? (
                              <>
                                <VolumeX className="w-3 h-3 text-cyan-300" />
                                <span className="text-cyan-300">Stop</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3 h-3" />
                                <span>Speak</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(m.id, m.content)}
                            className="opacity-0 group-hover:opacity-100 hover:text-slate-200 transition-opacity flex items-center gap-1"
                            title="Copy response"
                          >
                            {copiedMsgId === m.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-400">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={scrollAnchorRef} />
        </div>
      </div>

      {/* Bottom Centered Composer Zone */}
      <div className="px-6 pb-5 pt-2 max-w-3xl mx-auto w-full space-y-2.5 shrink-0">
        {messages.length === 0 && (
          <div className="flex items-center justify-center flex-wrap gap-2">
            {promptPills.map((pill) => (
              <button
                key={pill.label}
                type="button"
                onClick={pill.action}
                className="px-3.5 py-1.5 rounded-full text-[12px] text-slate-300 bg-[#131722] hover:bg-[#191E2C] border border-white/[0.08] transition-colors"
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}

        <div className="glass-composer rounded-full px-3 py-1.5 flex items-center gap-2 transition-colors focus-within:border-white/25 relative">
          {voiceNotice && (
            <div className="absolute left-4 -top-7 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[11px] text-amber-200 flex items-center gap-1.5">
              <span>{voiceNotice}</span>
              <button type="button" onClick={() => setVoiceNotice(null)} className="hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => void handleBrowserFileChange(e)}
          />

          <div className="relative" ref={helperMenuRef}>
            <button
              type="button"
              onClick={() => setHelperMenuOpen((o) => !o)}
              className="p-2 text-slate-400 hover:text-slate-200 rounded-full hover:bg-white/[0.05] transition-colors shrink-0"
              title="File, Clipboard, and Discovery Helpers"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            {helperMenuOpen && (
              <div className="absolute left-0 bottom-12 w-56 rounded-xl bg-[#131722] border border-white/[0.1] shadow-2xl p-1.5 z-40 space-y-0.5">
                <button
                  type="button"
                  onClick={() => void handleExplainSelectedFile()}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <FileText className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Explain Selected File</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExplainClipboard()}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Clipboard className="w-3.5 h-3.5 text-violet-300" />
                  <span>Explain Clipboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHelperMenuOpen(false);
                    onStartDiscovery();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/[0.06] flex items-center gap-2.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Start Project Discovery</span>
                </button>
              </div>
            )}
          </div>

          <textarea
            rows={1}
            value={input}
            onChange={(e) => {
              if (!e.target.value) nonActionDraftRef.current = false;
              setInput(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            disabled={isBusy}
            placeholder={
              isStopping
                ? `Stopping ${activeSpec.display_name}...`
                : isGenerating
                ? `Generating with ${activeSpec.display_name}...`
                : 'Ask NEXUS anything...'
            }
            className="flex-1 bg-transparent border-none text-[13.5px] text-slate-100 placeholder:text-slate-500 py-1.5 focus:outline-none resize-none max-h-28 disabled:opacity-50"
          />

          <button
            type="button"
            onClick={ptt.toggleRecording}
            disabled={isBusy || ptt.isTranscribing}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              ptt.isRecording
                ? 'bg-red-500/25 border border-red-500/50 text-red-300 animate-pulse'
                : ptt.isTranscribing
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:text-cyan-300 hover:bg-white/[0.05]'
            } disabled:opacity-30`}
            title={
              ptt.isRecording
                ? 'Stop recording & transcribe (Alt+Shift+V)'
                : ptt.isTranscribing
                ? 'Transcribing offline...'
                : 'Push-to-Talk voice input (Alt+Shift+V)'
            }
          >
            {ptt.isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {isBusy ? (
            <button
              type="button"
              onClick={handleStop}
              disabled={isStopping}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-red-300 text-xs font-medium shrink-0 transition-colors"
              title="Stop generation"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>{isStopping ? 'Stopping' : 'Stop'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!input.trim()}
              className="w-8 h-8 rounded-full bg-slate-200 text-slate-950 hover:bg-white disabled:opacity-25 flex items-center justify-center shrink-0 transition-all"
              title="Send"
            >
              <ArrowUp className="w-4 h-4 stroke-[2.2]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
