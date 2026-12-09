import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Lock,
  Minus,
  PanelRight,
  PictureInPicture2,
  X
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
  isBusy: boolean;
  confirmedRestrictedModels: Record<string, boolean>;
  onSelectModel: (model: AIModelCatalogItem) => void;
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
  isBusy,
  confirmedRestrictedModels,
  onSelectModel,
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

  const activeSpec =
    catalog.find((m) => m.name === selectedModel) ||
    catalog.find((m) => m.is_chat_allowed) || {
      name: selectedModel,
      display_name: 'Gemma 3:1B',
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
        {/* Left: Active Model & Runtime Pill */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => !isBusy && setDropdownOpen((o) => !o)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#131722] hover:bg-[#191E2C] text-[12.5px] text-slate-200 transition-colors ${
              isBusy ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
            }`}
            title={isBusy ? 'Model locked during active response' : 'Switch local AI model'}
          >
            <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
            <span className="font-medium">{activeSpec.display_name}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">{providerLabel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 ml-0.5" />
          </button>

          {dropdownOpen && !isBusy && (
            <div className="absolute left-0 mt-2 w-72 rounded-xl bg-[#131722] border border-white/[0.1] shadow-2xl p-1.5 z-50 space-y-1">
              <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Local Models (Single-Residence)
              </div>
              {chatSelectableModels.map((m) => {
                const isActive = m.name === selectedModel;
                const needsConfirm = m.requires_confirmation && !confirmedRestrictedModels[m.name];
                return (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onSelectModel(m);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                      isActive ? 'bg-white/[0.09] text-white' : 'text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12.5px] font-medium truncate">{m.display_name}</span>
                        {needsConfirm && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{m.role_label}</p>
                    </div>
                    {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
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
