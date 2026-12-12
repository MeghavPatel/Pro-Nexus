import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FolderOpen,
  Lock,
  Minus,
  PanelRight,
  PictureInPicture2,
  Plus,
  RefreshCw,
  X,
  Zap
} from 'lucide-react';
import { AIModelCatalogItem, AIProviderStatus } from '../../types';

interface HeaderProps {
  onMinimize: () => void;
  onExit: () => void;
  onEnterMiniMode: () => void;
  isInfoPanelOpen: boolean;
  onToggleInfoPanel: () => void;
  providerStatus: AIProviderStatus | null;
  catalog: AIModelCatalogItem[];
  selectedModel: string;
  activeRoutedModel?: string | null;
  autoRouting: boolean;
  onToggleAutoRouting: () => void;
  isBusy: boolean;
  confirmedRestrictedModels: Record<string, boolean>;
  onSelectModel: (model: AIModelCatalogItem) => void;
  onRefreshModels?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onMinimize,
  onExit,
  onEnterMiniMode,
  isInfoPanelOpen,
  onToggleInfoPanel,
  providerStatus,
  catalog,
  selectedModel,
  activeRoutedModel = null,
  autoRouting,
  onToggleAutoRouting,
  isBusy,
  confirmedRestrictedModels,
  onSelectModel,
  onRefreshModels,
}) => {
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const effectiveHeaderTag = autoRouting && activeRoutedModel ? activeRoutedModel : selectedModel;
  const activeSpec =
    catalog.find((m) => m.name === effectiveHeaderTag) ||
    catalog.find((m) => m.name === selectedModel) ||
    catalog.find((m) => m.is_chat_allowed) || {
      name: effectiveHeaderTag,
      display_name: effectiveHeaderTag || 'Gemma 3:1B',
      role_label: 'General Assistant',
      is_chat_allowed: true,
      requires_confirmation: false,
    };

  const providerLabel =
    providerStatus?.active_provider_id === 'ollama'
      ? 'Ollama Local'
      : providerStatus?.active_provider_id === 'embedded'
      ? 'Embedded Local'
      : providerStatus?.is_mock_fallback
      ? 'Mock Preview'
      : 'Embedded Local';

  const statusDotClass =
    providerStatus?.active_provider_id === 'mock' || providerStatus?.is_mock_fallback
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  const chatSelectableModels = catalog.filter((m) => m.is_chat_allowed);

  return (
    <>
      <header className="h-[52px] border-b border-white/[0.07] bg-[#0B0D12] flex items-center justify-between px-4 select-none shrink-0 z-30">
        {/* Left: Active Model & Runtime Pill + Auto Routing Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (isBusy) return;
                const next = !dropdownOpen;
                setDropdownOpen(next);
                if (next) {
                  onRefreshModels?.();
                }
              }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#131722] hover:bg-[#191E2C] text-[12.5px] text-slate-200 transition-colors ${
                isBusy ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              }`}
              title={isBusy ? 'Model locked during active response' : 'Switch local AI model'}
            >
              <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
              <span className="font-medium">
                {autoRouting && activeRoutedModel && activeRoutedModel !== selectedModel
                  ? `Auto → ${activeSpec.display_name}`
                  : activeSpec.display_name}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">{providerLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 ml-0.5" />
            </button>

            {dropdownOpen && !isBusy && (
              <div className="absolute left-0 mt-2 w-80 rounded-xl bg-[#131722] border border-white/[0.1] shadow-2xl p-1.5 z-50 space-y-1 max-h-96 overflow-y-auto">
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500 font-semibold flex items-center justify-between">
                  <span>Local Models (Single-Residence)</span>
                  <span className="text-[9.5px] text-slate-500">{providerLabel}</span>
                </div>
                {(providerStatus?.active_provider_id === 'mock' || providerStatus?.is_mock_fallback) && (
                  <div className="mx-1.5 mb-1 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[10.5px] text-amber-200 leading-snug">
                    No live Ollama runtime detected. Drop <code className="font-mono">.gguf</code> models into{' '}
                    <code className="font-mono">backend/models</code> or install via Ollama, then click Refresh.
                  </div>
                )}
                {chatSelectableModels.map((m) => {
                  const isActive = m.name === selectedModel;
                  const needsConfirm = m.requires_confirmation && !confirmedRestrictedModels[m.name];
                  const isMock = providerStatus?.active_provider_id === 'mock' || providerStatus?.is_mock_fallback;
                  const canSwitch = isMock || m.is_installed;
                  const badgeText = !canSwitch
                    ? 'Not downloaded'
                    : m.name.startsWith('gguf:')
                    ? `Custom GGUF${m.size_gb ? ` · ${m.size_gb}GB` : ''}`
                    : m.is_installed && !isMock
                    ? `Installed${m.size_gb ? ` · ${m.size_gb}GB` : ''}`
                    : null;
                  return (
                    <button
                      key={m.name}
                      type="button"
                      disabled={!canSwitch}
                      onClick={() => {
                        if (!canSwitch) return;
                        setDropdownOpen(false);
                        onSelectModel(m);
                      }}
                      title={
                        canSwitch
                          ? `Switch to ${m.display_name}`
                          : `Not downloaded locally — pull in Ollama (${m.name}) or place .gguf inside backend/models/`
                      }
                      className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                        !canSwitch
                          ? 'opacity-45 cursor-not-allowed text-slate-500'
                          : isActive
                          ? 'bg-white/[0.09] text-white'
                          : 'text-slate-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-medium truncate">{m.display_name}</span>
                          {needsConfirm && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                          {badgeText && (
                            <span
                              className={`text-[9.5px] px-1.5 py-0.5 rounded shrink-0 ${
                                !canSwitch
                                  ? 'bg-white/[0.05] text-slate-400'
                                  : m.name.startsWith('gguf:')
                                  ? 'bg-cyan-500/15 text-cyan-300'
                                  : 'bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {badgeText}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">{m.role_label}</p>
                      </div>
                      {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}

                <div className="pt-1.5 mt-1 border-t border-white/[0.07] flex items-center gap-1.5 px-1">
                  {window.nexusAPI?.system?.importGgufModel && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.nexusAPI?.system?.importGgufModel?.();
                        if (res && !res.error) {
                          onRefreshModels?.();
                        }
                      }}
                      className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[11px] font-medium text-cyan-200 transition-colors"
                      title="Pick a downloaded .gguf model file to add into NEXUS"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add .gguf</span>
                    </button>
                  )}
                  {window.nexusAPI?.system?.openModelsFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        void window.nexusAPI?.system?.openModelsFolder?.();
                      }}
                      className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-slate-200 transition-colors"
                      title="Open backend/models folder to copy/paste .gguf files"
                    >
                      <FolderOpen className="w-3 h-3 text-cyan-300" />
                      <span>Folder</span>
                    </button>
                  )}
                  {onRefreshModels && (
                    <button
                      type="button"
                      onClick={() => {
                        void onRefreshModels();
                      }}
                      className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-slate-200 transition-colors"
                      title="Re-scan Ollama and backend/models/*.gguf"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleAutoRouting}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium transition-colors ${
              autoRouting
                ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
                : 'border-white/[0.08] bg-[#131722] text-slate-400 hover:text-slate-200'
            }`}
            title="Auto-route between Fast Chat, Coding (Qwen Coder), and Balanced models while respecting RAM/CPU limits"
          >
            <Zap className="w-3 h-3" />
            <span>{autoRouting ? 'Auto' : 'Manual'}</span>
          </button>
        </div>

        {/* Right: Mini Mode + Context Drawer + Window Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onEnterMiniMode}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-[#131722] hover:bg-[#191E2C] text-[12px] font-medium text-slate-200 transition-colors"
            title="Switch to floating Mini Dynamic Island (Alt+Space)"
          >
            <PictureInPicture2 className="w-3.5 h-3.5 text-slate-400" />
            <span>Mini Mode</span>
          </button>

          <button
            type="button"
            onClick={onToggleInfoPanel}
            className={`p-1.5 rounded-lg border transition-colors ${
              isInfoPanelOpen
                ? 'border-white/20 bg-white/[0.09] text-white'
                : 'border-white/[0.08] bg-[#131722] text-slate-400 hover:text-slate-200 hover:bg-[#191E2C]'
            }`}
            title={isInfoPanelOpen ? 'Hide workspace context' : 'Show workspace context'}
          >
            <PanelRight className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-white/[0.08] mx-1" />

          <button
            type="button"
            onClick={onMinimize}
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] rounded-lg transition-colors"
            title="Minimize window"
          >
            <Minus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowExitConfirm(true)}
            className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
            title="Exit NEXUS cleanly"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Explicit Clean Exit Confirmation Modal */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131722] border border-white/[0.1] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="w-5 h-5" />
              <h2 className="text-sm font-semibold text-slate-100">Fully Exit NEXUS?</h2>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              This will cleanly shut down the local AI server, close SQLite connections, and dismiss the background companion.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/[0.06] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  onExit();
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-red-500/20 text-red-300 hover:bg-red-500/30 border border-red-500/30 transition-colors"
              >
                Terminate & Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
