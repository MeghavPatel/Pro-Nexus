import React, { useCallback, useEffect, useState } from 'react';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { InfoPanel } from './components/layout/InfoPanel';
import { ConversationWorkspace } from './components/chat/ConversationWorkspace';
import { ProjectDiscovery } from './components/discovery/ProjectDiscovery';
import { ProjectList } from './components/projects/ProjectList';
import { MemoryManager } from './components/memory/MemoryManager';
import { ResearchView } from './components/research/ResearchView';
import { ActionLogView } from './components/actions/ActionLogView';
import { SettingsView } from './components/settings/SettingsView';
import { DynamicIsland } from './components/companion/DynamicIsland';
import { AlertTriangle, Bell, ShieldAlert, X } from 'lucide-react';
import {
  AIModelCatalogItem,
  AIModelCatalogResponse,
  AIProviderStatus,
  ConversationSummary,
  NavigationTab,
  NoteItem,
  Project,
  ResourceMetrics
} from './types';
import { api } from './services/api';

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
    provider: 'embedded',
    is_mock: false,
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
    provider: 'embedded',
    is_mock: false,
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
      'Phi-4 Mini (~4.8 GB RAM peak) is restricted and requires at least 4.0 GB available RAM.',
    is_installed: false,
    is_resident: false,
    is_loaded: false,
    ownership: null,
    is_selected: false,
    provider: 'embedded',
    is_mock: false,
  },
];

export const App: React.FC = () => {
  const isCompanionMode = window.location.hash === '#companion';

  const [activeTab, setActiveTab] = useState<NavigationTab>('chat');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isInfoPanelOpen, setIsInfoPanelOpen] = useState(false);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [activeTask, setActiveTask] = useState<string | null>(null);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const [providerStatus, setProviderStatus] = useState<AIProviderStatus | null>(null);
  const [catalog, setCatalog] = useState<AIModelCatalogItem[]>(FALLBACK_CHAT_MODELS);
  const [selectedModel, setSelectedModel] = useState<string>('gemma3:1b');
  const [activeRoutedModel, setActiveRoutedModel] = useState<string | null>(null);
  const [autoRouting, setAutoRouting] = useState<boolean>(true);
  const [confirmedRestrictedModels, setConfirmedRestrictedModels] = useState<Record<string, boolean>>({});
  const [pendingConfirmModel, setPendingConfirmModel] = useState<AIModelCatalogItem | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [pendingExternalPrompt, setPendingExternalPrompt] = useState<string | null>(null);
  const [dueReminders, setDueReminders] = useState<NoteItem[]>([]);

  const [metrics, setMetrics] = useState<ResourceMetrics>({
    cpu_percent: 12.0,
    ram_used_gb: 5.6,
    ram_total_gb: 15.7,
    ram_available_gb: 10.1,
    ram_load_percent: 36,
    status: 'normal',
    active_tasks_count: 0,
    can_start_heavy_task: true,
    timestamp: Date.now() / 1000,
  });

  const refreshConversations = useCallback(async () => {
    try {
      const list = await api.conversations.list(50);
      setConversations(list);
    } catch (_) {}
  }, []);

  const refreshMetadata = useCallback(
    async (allowModelSync: boolean = true): Promise<AIModelCatalogResponse | null> => {
      try {
        const [status, cat] = await Promise.all([
          api.ai.getStatus().catch(() => null),
          api.ai.getCatalog().catch(() => null) as Promise<AIModelCatalogResponse | null>,
        ]);
        if (status) {
          setProviderStatus(status);
        }
        if (cat && Array.isArray(cat.models) && cat.models.length > 0) {
          setCatalog(cat.models);
          if (allowModelSync && !isBusy && cat.selected_model) {
            const validMatch = cat.models.find((m) => m.name === cat.selected_model && m.is_chat_allowed);
            if (validMatch) {
              setSelectedModel(validMatch.name);
            }
          }
        }
        return cat;
      } catch (_) {
        return null;
      }
    },
    [isBusy]
  );

  useEffect(() => {
    let isMounted = true;
    const fetchMetrics = async () => {
      try {
        const m = await api.resources.getMetrics();
        if (isMounted) setMetrics(m);
      } catch (_) {}
    };
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 5000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!isCompanionMode) {
      void refreshConversations();
      void refreshMetadata(true);
    }
  }, [isCompanionMode, refreshConversations, refreshMetadata]);

  // Visible reminder checker (never silent — surfaces active due reminders in workspace banner)
  useEffect(() => {
    if (isCompanionMode) return;
    let mounted = true;
    const checkDue = async () => {
      try {
        const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
        const due = await api.notes.getDue(nowLocal);
        if (mounted) setDueReminders(due);
      } catch (_) {}
    };
    void checkDue();
    const timer = setInterval(checkDue, 30000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [isCompanionMode]);

  const handleMarkReminderDone = async (id: string) => {
    try {
      await api.notes.update(id, { is_done: true });
      setDueReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (_) {}
  };

  const executeModelSwitch = async (model: AIModelCatalogItem, explicitConfirm: boolean) => {
    setSwitchError(null);
    try {
      await api.ai.switchModel(model.name, explicitConfirm);
      setSelectedModel(model.name);
      if (explicitConfirm) {
        setConfirmedRestrictedModels((prev) => ({ ...prev, [model.name]: true }));
      }
      await refreshMetadata(true);
    } catch (err: any) {
      setSwitchError(err.message || `Could not switch to ${model.display_name}`);
    }
  };

  const handleSelectModel = async (model: AIModelCatalogItem) => {
    if (isBusy || !model.is_chat_allowed) return;
    setSwitchError(null);

    if (model.name === selectedModel) return;

    if (model.requires_confirmation && !confirmedRestrictedModels[model.name]) {
      setPendingConfirmModel(model);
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

  const handleExit = async () => {
    if (window.nexusAPI?.system?.exitApp) {
      window.nexusAPI.system.exitApp();
    } else {
      await api.system.shutdown();
      window.close();
    }
  };

  const handleMinimize = () => {
    window.nexusAPI?.system?.minimizeApp?.();
  };

  const handleEnterMiniMode = () => {
    if (window.nexusAPI?.system?.enterMiniMode) {
      window.nexusAPI.system.enterMiniMode();
    } else {
      window.nexusAPI?.system?.toggleCompanion?.();
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await api.conversations.delete(id);
      if (activeConversationId === id) {
        setActiveConversationId(null);
      }
      await refreshConversations();
    } catch (_) {}
  };

  // Standalone Mini Dynamic Island window (shown ONLY in Mini Mode / background task)
  if (isCompanionMode) {
    return (
      <div className="w-full h-screen flex items-start justify-center pt-1 bg-transparent">
        <DynamicIsland
          onOpenMain={() => {
            if (window.nexusAPI?.system?.enterMainMode) {
              window.nexusAPI.system.enterMainMode();
            } else {
              window.nexusAPI?.system?.toggleCompanion?.();
            }
          }}
          cpuPercent={metrics.cpu_percent}
          activeTask={activeTask}
        />
      </div>
    );
  }

  return (
    <div className="w-screen h-screen flex nexus-surface text-slate-100 overflow-hidden">
      {/* Left Navigation + FTS5 History Sidebar */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
        onNewChat={() => {
          setActiveConversationId(null);
          setActiveTab('chat');
        }}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setActiveTab('chat');
        }}
        onDeleteConversation={(id) => void handleDeleteConversation(id)}
      />

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Header
          onMinimize={handleMinimize}
          onExit={handleExit}
          onEnterMiniMode={handleEnterMiniMode}
          isInfoPanelOpen={isInfoPanelOpen}
          onToggleInfoPanel={() => setIsInfoPanelOpen((prev) => !prev)}
          providerStatus={providerStatus}
          catalog={catalog}
          selectedModel={selectedModel}
          activeRoutedModel={activeRoutedModel}
          autoRouting={autoRouting}
          onToggleAutoRouting={() => setAutoRouting((prev) => !prev)}
          isBusy={isBusy}
          confirmedRestrictedModels={confirmedRestrictedModels}
          onSelectModel={(m) => {
            setAutoRouting(false);
            void handleSelectModel(m);
          }}
          onRefreshModels={() => void refreshMetadata(true)}
        />

        {switchError && (
          <div className="px-4 py-2 bg-red-500/15 border-b border-red-500/30 flex items-center justify-between gap-2 text-xs text-red-200 shrink-0">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
              {switchError}
            </span>
            <button type="button" onClick={() => setSwitchError(null)} className="text-red-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {dueReminders.length > 0 && (
          <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 flex items-center justify-between gap-3 text-xs text-amber-200 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="font-medium truncate">
                Reminder due: {dueReminders[0].title}
                {dueReminders.length > 1 ? ` (+${dueReminders.length - 1} more)` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleMarkReminderDone(dueReminders[0].id)}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-[11px] font-medium"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('memory')}
                className="px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.1] text-[11px]"
              >
                View All
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 h-full overflow-hidden">
            {activeTab === 'chat' && (
              <ConversationWorkspace
                onStartDiscovery={() => setActiveTab('discovery')}
                activeProject={activeProject}
                activeConversationId={activeConversationId}
                onConversationCreated={(id) => setActiveConversationId(id)}
                onConversationUpdated={() => void refreshConversations()}
                providerStatus={providerStatus}
                catalog={catalog}
                selectedModel={selectedModel}
                autoRouting={autoRouting}
                confirmedRestrictedModels={confirmedRestrictedModels}
                pendingConfirmModel={null}
                switchError={null}
                onDismissSwitchError={() => setSwitchError(null)}
                onCancelConfirmModel={() => setPendingConfirmModel(null)}
                onConfirmRestrictedModel={() => void handleConfirmRestricted()}
                isBusy={isBusy}
                onBusyChange={setIsBusy}
                onRefreshMetadata={refreshMetadata}
                onUpdateModelSync={(m) => setSelectedModel(m)}
                onActiveRoutedModelChange={setActiveRoutedModel}
                externalPrompt={pendingExternalPrompt}
                onClearExternalPrompt={() => setPendingExternalPrompt(null)}
              />
            )}

            {activeTab === 'discovery' && <ProjectDiscovery />}

            {activeTab === 'projects' && (
              <ProjectList
                onSelectProject={(p) => {
                  setActiveProject(p);
                  setActiveTab('chat');
                }}
                onStartDiscovery={() => setActiveTab('discovery')}
                onAskCodeQuestion={(prompt) => {
                  setPendingExternalPrompt(prompt);
                  setActiveTab('chat');
                }}
              />
            )}

            {activeTab === 'research' && <ResearchView />}

            {activeTab === 'actions' && <ActionLogView />}

            {activeTab === 'memory' && <MemoryManager />}

            {activeTab === 'settings' && (
              <SettingsView metrics={metrics} onExitApp={handleExit} />
            )}
          </main>

          <InfoPanel
            isOpen={isInfoPanelOpen}
            onToggle={() => setIsInfoPanelOpen((prev) => !prev)}
            activeProject={activeProject}
            metrics={metrics}
            activeTask={activeTask}
            providerStatus={providerStatus}
          />
        </div>
      </div>

      {/* Global Restricted Model Confirmation Modal (works from ANY tab) */}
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
                onClick={() => setPendingConfirmModel(null)}
                className="px-3.5 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestricted()}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold"
              >
                Enable {pendingConfirmModel.display_name}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
