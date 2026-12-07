import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Sparkles,
  Bot,
  User,
  ShieldAlert,
  Square,
  ChevronDown,
  Lock,
  AlertTriangle,
  CheckCircle2,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import { Project, AIModelCatalogItem, AIModelCatalogResponse } from '../../types';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  model?: string;
  isMock?: boolean;
  tps?: number;
  wasCancelled?: boolean;
}

interface ConversationWorkspaceProps {
  onStartDiscovery: () => void;
  onOpenProjects: () => void;
  activeProject: Project | null;
}

const FALLBACK_CHAT_MODELS: AIModelCatalogItem[] = [
  {
    name: 'gemma3:1b',
    display_name: 'Gemma 3:1B',
    role: 'default_assistant',
    role_label: 'General Assistant (Default)',
    is_chat_allowed: true,
    requires_confirmation: false,
    min_ram_gb: 2.0,
    is_experimental: false,
    is_installed: false,
    is_resident: false,
    is_loaded: false,
    ownership: null,
    is_selected: true,
    provider: 'mock',
    is_mock: true
  },
  {
    name: 'qwen2.5-coder:1.5b',
    display_name: 'Qwen 2.5 Coder 1.5B',
    role: 'coding_assistant',
    role_label: 'Coding Assistant',
    is_chat_allowed: true,
    requires_confirmation: false,
    min_ram_gb: 2.0,
    is_experimental: false,
    is_installed: false,
    is_resident: false,
    is_loaded: false,
    ownership: null,
    is_selected: false,
    provider: 'mock',
    is_mock: true
  },
  {
    name: 'phi4-mini:latest',
    display_name: 'Phi-4 Mini',
    role: 'restricted_reasoning',
    role_label: 'Advanced Reasoning (Restricted)',
    is_chat_allowed: true,
    requires_confirmation: true,
    min_ram_gb: 4.0,
    is_experimental: false,
    warning_message:
      'Phi-4 Mini (~4.8 GB RAM peak) is restricted: it may run slower and consume substantial memory. At least 4.0 GB available RAM is required.',
    is_installed: false,
    is_resident: false,
    is_loaded: false,
    ownership: null,
    is_selected: false,
    provider: 'mock',
    is_mock: true
  },
  {
    name: 'qwen3:1.7b',
    display_name: 'Qwen 3:1.7B',
    role: 'optional',
    role_label: 'Experimental',
    is_chat_allowed: true,
    requires_confirmation: false,
    min_ram_gb: 2.0,
    is_experimental: true,
    warning_message: 'Optional experimental model; latency and output quality may vary.',
    is_installed: false,
    is_resident: false,
    is_loaded: false,
    ownership: null,
    is_selected: false,
    provider: 'mock',
    is_mock: true
  }
];

export const ConversationWorkspace: React.FC<ConversationWorkspaceProps> = ({
  onStartDiscovery,
  onOpenProjects: _onOpenProjects,
  activeProject: _activeProject
}) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'init-1',
      role: 'assistant',
      content:
        'Welcome to NEXUS — your local-first personal AI operating system workspace.\n\n' +
        'Phase 2.4 Safe Multi-Model Integration is active. Gemma 3:1B is your default assistant, ' +
        'and Qwen 2.5 Coder 1.5B can be selected on demand for coding workflows with strict hardware protection.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      model: 'gemma3:1b',
      isMock: false
    }
  ]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [catalog, setCatalog] = useState<AIModelCatalogItem[]>(FALLBACK_CHAT_MODELS);
  const [selectedModel, setSelectedModel] = useState<string>('gemma3:1b');
  const [confirmedRestrictedModels, setConfirmedRestrictedModels] = useState<Record<string, boolean>>({});
  const [pendingConfirmModel, setPendingConfirmModel] = useState<AIModelCatalogItem | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const selectorRef = useRef<HTMLDivElement | null>(null);
  const isBusy = isGenerating || isStopping;
  const isBusyRef = useRef(false);
  isBusyRef.current = isBusy;

  const refreshMetadata = async (allowModelSync: boolean = true): Promise<AIModelCatalogResponse | null> => {
    try {
      const [status, cat] = await Promise.all([
        api.ai.getStatus().catch(() => null),
        api.ai.getCatalog().catch(() => null) as Promise<AIModelCatalogResponse | null>
      ]);
      if (status) {
        setProviderStatus(status);
      }
      if (cat && Array.isArray(cat.models) && cat.models.length > 0) {
        setCatalog(cat.models);
        if (allowModelSync && !isBusyRef.current && cat.selected_model) {
          const validMatch = cat.models.find(
            (m) => m.name === cat.selected_model && m.is_chat_allowed
          );
          if (validMatch) {
            setSelectedModel(validMatch.name);
          }
        }
      }
      return cat;
    } catch (_) {
      return null;
    }
  };

  useEffect(() => {
    refreshMetadata(true);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activeSpec = catalog.find((m) => m.name === selectedModel) || FALLBACK_CHAT_MODELS[0];
  const chatSelectableModels = catalog.filter((m) => m.is_chat_allowed);
  const nonChatModels = catalog.filter((m) => !m.is_chat_allowed);

  const executeModelSwitch = async (model: AIModelCatalogItem, explicitConfirm: boolean) => {
    setSwitchError(null);
    try {
      await api.ai.switchModel(model.name, explicitConfirm);
      setSelectedModel(model.name);
      if (explicitConfirm) {
        setConfirmedRestrictedModels((prev) => ({ ...prev, [model.name]: true }));
      }
      setSelectorOpen(false);
      await refreshMetadata(true);
    } catch (err: any) {
      setSwitchError(err.message || `Could not switch to ${model.display_name}`);
    }
  };

  const handleSelectModel = async (model: AIModelCatalogItem) => {
    if (isBusy || !model.is_chat_allowed) return;
    setSwitchError(null);

    if (model.name === selectedModel) {
      setSelectorOpen(false);
      return;
    }

    if (model.requires_confirmation && !confirmedRestrictedModels[model.name]) {
      setPendingConfirmModel(model);
      setSelectorOpen(false);
      return;
    }

    await executeModelSwitch(model, Boolean(confirmedRestrictedModels[model.name]));
  };

  const handleConfirmRestricted = async () => {
    if (!pendingConfirmModel) return;
    const model = pendingConfirmModel;
    setPendingConfirmModel(null);
    await executeModelSwitch(model, true);
  };

  const handleStop = () => {
    if (!isGenerating || isStopping) return;
    setIsStopping(true);
    setSelectorOpen(false);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const handleSend = async () => {
    if (!input.trim() || isBusy) return;
    setSwitchError(null);

    const isConfirmed = Boolean(confirmedRestrictedModels[selectedModel]);
    const userText = input.trim();
    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const assistantMsgId = `ai-${Date.now()}`;
    const isOfflineMock = !(providerStatus?.ollama_available);
    const assistantPlaceholder: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      model: selectedModel,
      isMock: isOfflineMock
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const chatHistory = [...messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content
      }));

      await api.ai.streamChat(
        chatHistory,
        (chunk) => {
          if (chunk.error) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: m.content
                        ? `${m.content}\n\n[Notice: ${chunk.error}]`
                        : `[Notice: ${chunk.error}]`
                    }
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
                      model: chunk.model || selectedModel,
                      isMock: chunk.is_mock ?? chunk.provider === 'mock'
                    }
                  : m
              )
            );
          }

          if (chunk.done && chunk.tokens_per_second) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      tps: chunk.tokens_per_second,
                      model: chunk.model || selectedModel,
                      isMock: chunk.is_mock ?? chunk.provider === 'mock'
                    }
                  : m
              )
            );
          }
        },
        selectedModel,
        controller.signal,
        isConfirmed
      );
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  wasCancelled: true,
                  tps: undefined,
                  content: m.content
                    ? `${m.content}\n\n[Generation stopped by user]`
                    : '[Generation stopped by user]'
                }
              : m
          )
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  tps: undefined,
                  content: m.content
                    ? `${m.content}\n\n[Inference error: ${err.message}]`
                    : `[Inference error: ${err.message}]`
                }
              : m
          )
        );
      }
    } finally {
      // Wait for backend generation lock release before re-enabling model switching
      let cat = await refreshMetadata(false);
      if (cat?.is_generating) {
        await new Promise((r) => setTimeout(r, 120));
        cat = await refreshMetadata(false);
      }
      abortControllerRef.current = null;
      isBusyRef.current = false;
      setIsGenerating(false);
      setIsStopping(false);
      if (cat && Array.isArray(cat.models) && cat.selected_model) {
        const validMatch = cat.models.find(
          (m) => m.name === cat.selected_model && m.is_chat_allowed
        );
        if (validMatch) {
          setSelectedModel(validMatch.name);
        }
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const suggestions = [
    { text: 'What is NEXUS and what capabilities are active?', action: () => setInput('What is NEXUS and what capabilities are active?') },
    { text: 'Check current system resources and RAM headroom', action: () => setInput('What is the current resource status?') },
    { text: 'I want to build an e-commerce platform', action: onStartDiscovery }
  ];

  return (
    <div className="h-full flex flex-col justify-between overflow-hidden relative select-none">
      {/* Provider Status & Active Model Selector Bar */}
      <div className="px-6 pt-3 max-w-4xl mx-auto w-full space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-surface-border bg-surface-elevated/80 text-[11px]">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                providerStatus?.ollama_available ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="font-medium text-nexus-text">
              {providerStatus?.ollama_available
                ? `Ollama Local (127.0.0.1:11434)`
                : 'Ollama Offline — Visible Mock Simulation Active'}
            </span>
          </div>

          {/* Model Selector Dropdown */}
          <div className="relative" ref={selectorRef}>
            <button
              type="button"
              onClick={() => !isBusy && setSelectorOpen((o) => !o)}
              disabled={isBusy}
              title={
                isStopping
                  ? 'Stopping generation and releasing backend lock...'
                  : isGenerating
                  ? 'Model switching is locked while generation is active'
                  : 'Select active chat model'
              }
              className={`flex items-center gap-2 px-2.5 py-1 rounded-lg border text-[11px] transition-all ${
                isBusy
                  ? 'opacity-50 cursor-not-allowed bg-surface-base border-surface-border text-nexus-muted'
                  : 'bg-surface-base hover:bg-surface-hover border-lavender/30 text-nexus-text cursor-pointer'
              }`}
            >
              <span className="font-semibold text-lavender">{activeSpec.display_name}</span>
              <span className="text-[10px] text-nexus-muted">• {activeSpec.role_label}</span>
              {activeSpec.is_resident && (
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {activeSpec.ownership === 'external_unowned' ? 'Resident (External)' : 'Resident'}
                </span>
              )}
              {activeSpec.requires_confirmation && (
                <Lock className="w-3 h-3 text-amber-400" />
              )}
              <ChevronDown className="w-3 h-3 text-nexus-muted" />
            </button>

            {selectorOpen && !isBusy && (
              <div className="absolute right-0 mt-1.5 w-80 rounded-xl bg-obsidian-300 border border-surface-border shadow-2xl z-40 p-1.5 space-y-1">
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-nexus-dim font-semibold">
                  Chat Models (Single-Residence Enforced)
                </div>

                {chatSelectableModels.map((m) => {
                  const isActive = m.name === selectedModel;
                  const needsConfirm = m.requires_confirmation && !confirmedRestrictedModels[m.name];
                  return (
                    <button
                      key={m.name}
                      type="button"
                      onClick={() => handleSelectModel(m)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition-all flex flex-col gap-0.5 border ${
                        isActive
                          ? 'bg-lavender/15 border-lavender/40 text-nexus-text'
                          : 'bg-transparent border-transparent hover:bg-surface-hover text-nexus-text'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold">{m.display_name}</span>
                          {m.requires_confirmation && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" />
                              {needsConfirm ? 'Confirm Required' : 'Confirmed'}
                            </span>
                          )}
                          {m.is_experimental && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                              Experimental
                            </span>
                          )}
                        </div>
                        {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-lavender shrink-0" />}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-nexus-muted">
                        <span>{m.role_label}</span>
                        <span className="font-mono">
                          {m.is_mock
                            ? 'Mock Fallback'
                            : m.is_resident
                            ? m.ownership === 'external_unowned'
                              ? 'Resident (External)'
                              : 'Resident (NEXUS)'
                            : m.is_installed
                            ? 'Installed'
                            : 'Not Installed'}
                        </span>
                      </div>

                      {m.warning_message && (
                        <div className="text-[9px] text-amber-300/90 mt-0.5 flex items-start gap-1">
                          <AlertTriangle className="w-2.5 h-2.5 shrink-0 mt-0.5" />
                          <span>{m.warning_message}</span>
                        </div>
                      )}
                    </button>
                  );
                })}

                {nonChatModels.length > 0 && (
                  <div className="pt-1 border-t border-surface-border mt-1">
                    <div className="px-2.5 py-1 text-[9px] uppercase tracking-wider text-nexus-dim">
                      Non-Chat Models (Blocked from Chat)
                    </div>
                    {nonChatModels.map((m) => (
                      <div
                        key={m.name}
                        className="px-2.5 py-1.5 rounded-lg opacity-50 cursor-not-allowed flex items-center justify-between text-[10px] text-nexus-muted"
                        title={m.warning_message || 'Embeddings model cannot be used for chat'}
                      >
                        <span>{m.display_name}</span>
                        <span>{m.role_label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Restricted / Switch Warnings */}
        {activeSpec.warning_message && (
          <div className="px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[10px] flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{activeSpec.warning_message}</span>
          </div>
        )}

        {switchError && (
          <div className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/30 text-red-200 text-[10px] flex items-center justify-between gap-2">
            <span>{switchError}</span>
            <button onClick={() => setSwitchError(null)} className="text-red-300 hover:text-white">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for Restricted Models (Phi-4 Mini) */}
      {pendingConfirmModel && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-surface-elevated border border-amber-500/40 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-nexus-text">
                  Confirm Restricted Model: {pendingConfirmModel.display_name}
                </h3>
                <p className="text-xs text-nexus-muted leading-relaxed">
                  {pendingConfirmModel.warning_message ||
                    'This model consumes significantly more memory and runs slower on integrated graphics.'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-obsidian-400/70 border border-surface-border p-3 text-[11px] text-nexus-muted space-y-1">
              <div>• Minimum Available RAM Gate: <span className="text-amber-300 font-mono">{pendingConfirmModel.min_ram_gb.toFixed(1)} GB</span></div>
              <div>• CPU Admission Ceiling: <span className="text-nexus-text font-mono">80.0%</span></div>
              <div>• Single-Model Residency: Previous NEXUS-managed model will be unloaded if safe.</div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingConfirmModel(null)}
                className="px-3 py-1.5 rounded-lg border border-surface-border text-xs text-nexus-muted hover:text-nexus-text hover:bg-surface-hover transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestricted}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold transition-all"
              >
                Enable {pendingConfirmModel.display_name}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl mx-auto w-full">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex items-start gap-3.5 ${
              m.role === 'user' ? 'justify-end' : 'justify-start'
            }`}
          >
            {m.role !== 'user' && (
              <div className="w-8 h-8 rounded-xl bg-lavender/15 border border-lavender/30 flex items-center justify-center text-lavender shrink-0 shadow-sm">
                <Bot className="w-4 h-4" />
              </div>
            )}

            <div
              className={`max-w-[80%] rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-1 shadow-md ${
                m.role === 'user'
                  ? 'bg-lavender text-obsidian-400 font-medium'
                  : m.role === 'system'
                  ? 'bg-amber-500/10 border border-amber-500/20 text-amber-300 font-mono'
                  : 'bg-surface-elevated/90 border border-surface-border text-nexus-text'
              }`}
            >
              <div className="whitespace-pre-wrap">
                {m.content || (isGenerating && m.role === 'assistant' ? 'Thinking...' : '')}
              </div>
              <div className="flex items-center justify-between text-[9px] pt-1 gap-3">
                {m.role === 'assistant' && (
                  <span className={`font-mono ${m.isMock ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {m.isMock
                      ? `🟡 mock-simulation (${m.model || selectedModel})`
                      : `🟢 ${m.model || selectedModel} (local)`}
                    {m.tps && !m.wasCancelled ? ` • ${m.tps} t/s` : ''}
                  </span>
                )}
                <span className={m.role === 'user' ? 'text-obsidian-300 ml-auto' : 'text-nexus-dim ml-auto'}>
                  {m.timestamp}
                </span>
              </div>
            </div>

            {m.role === 'user' && (
              <div className="w-8 h-8 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-nexus-muted shrink-0">
                <User className="w-4 h-4" />
              </div>
            )}
          </div>
        ))}

        {isGenerating && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-lavender/15 border border-lavender/30 flex items-center justify-center text-lavender shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-surface-elevated border border-surface-border rounded-2xl px-4 py-2.5 text-xs text-nexus-muted flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-lavender animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-lavender animate-pulse delay-75" />
              <span className="w-1.5 h-1.5 rounded-full bg-lavender animate-pulse delay-150" />
              <span className="text-[11px] text-lavender font-mono">
                {isStopping
                  ? `Stopping generation and releasing ${activeSpec.display_name} lock...`
                  : `Generating tokens with ${activeSpec.display_name}...`}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Suggestion Pills & Input Area */}
      <div className="p-4 max-w-4xl mx-auto w-full space-y-3">
        {messages.length < 3 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {suggestions.map((s, i) => (
              <button
                key={i}
                onClick={s.action}
                className="text-left text-[11px] px-3 py-1.5 rounded-xl bg-surface-elevated hover:bg-surface-hover text-nexus-muted hover:text-nexus-text border border-surface-border transition-all whitespace-nowrap flex items-center gap-1.5"
              >
                <Sparkles className="w-3 h-3 text-lavender" />
                <span>{s.text}</span>
              </button>
            ))}
          </div>
        )}

        {/* Input Bar with Send / Stop Controls */}
        <div className="bg-surface-elevated/95 border border-surface-border focus-within:border-lavender/50 rounded-2xl p-2.5 flex items-end gap-2 shadow-2xl transition-all">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isStopping
                ? `Stopping ${activeSpec.display_name}...`
                : isGenerating
                ? `Generation in progress (${activeSpec.display_name})...`
                : `Instruct NEXUS using ${activeSpec.display_name}...`
            }
            disabled={isBusy}
            className="flex-1 bg-transparent border-none text-xs text-nexus-text placeholder-nexus-dim px-2 py-1.5 focus:outline-none resize-none max-h-32 disabled:opacity-50"
          />

          {isBusy ? (
            <button
              onClick={handleStop}
              disabled={isStopping}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${
                isStopping
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 cursor-not-allowed'
                  : 'bg-red-500/20 text-red-400 hover:bg-red-500/30 border-red-500/30 animate-pulse'
              }`}
              title={isStopping ? 'Cancellation in progress' : 'Stop Generation'}
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{isStopping ? 'Stopping...' : 'Stop'}</span>
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!input.trim()}
              className="p-2 rounded-xl bg-lavender text-obsidian-400 hover:bg-lavender-light disabled:opacity-30 transition-all shrink-0"
              title="Send Message"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
