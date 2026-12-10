import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  FolderGit2,
  Scale,
  Zap,
  Database,
  Settings,
  Plus,
  Search,
  FileText,
  Trash2,
  X,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import {
  ConversationSearchHit,
  ConversationSummary,
  NavigationTab
} from '../../types';
import { api } from '../../services/api';

interface SidebarProps {
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onNewChat: () => void;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
}

function classifyDateBucket(isoOrSqliteDate: string): 'Today' | 'Previous 7 Days' | 'Older' {
  if (!isoOrSqliteDate) return 'Today';
  const normalized = isoOrSqliteDate.includes('T')
    ? isoOrSqliteDate
    : isoOrSqliteDate.replace(' ', 'T') + 'Z';
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return 'Today';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = (startOfToday - parsed.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays <= 0) return 'Today';
  if (diffDays <= 7) return 'Previous 7 Days';
  return 'Older';
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  isCollapsed,
  onToggleCollapse,
  onNewChat,
  conversations,
  activeConversationId,
  onSelectConversation,
  onDeleteConversation,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<ConversationSearchHit[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Ctrl+K global shortcut inside workspace focuses FTS5 search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isCollapsed) onToggleCollapse();
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCollapsed, onToggleCollapse]);

  // Debounced live SQLite FTS5 search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchHits(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const hits = await api.conversations.search(trimmed, 25);
        if (!cancelled) setSearchHits(hits);
      } catch (_) {
        if (!cancelled) setSearchHits([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const groupedConversations = useMemo(() => {
    const buckets: Record<'Today' | 'Previous 7 Days' | 'Older', ConversationSummary[]> = {
      Today: [],
      'Previous 7 Days': [],
      Older: [],
    };
    for (const c of conversations) {
      buckets[classifyDateBucket(c.updated_at)].push(c);
    }
    return buckets;
  }, [conversations]);

  const bottomNav: { id: NavigationTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'projects', label: 'Projects', icon: FolderGit2 },
    { id: 'research', label: 'Research', icon: Scale },
    { id: 'actions', label: 'Actions', icon: Zap },
    { id: 'memory', label: 'Memory', icon: Database },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <aside
      className={`h-full flex flex-col justify-between nexus-sidebar border-r transition-all duration-200 select-none shrink-0 ${
        isCollapsed ? 'w-[64px]' : 'w-[260px]'
      }`}
    >
      {/* Top: Brand + New Chat + FTS5 Search + Thread History */}
      <div className="flex-1 flex flex-col min-h-0">
        {/* Brand Header */}
        <div className="flex items-center justify-between px-4 h-[52px] shrink-0">
          {!isCollapsed && (
            <div className="flex items-center gap-2.5">
              {/* Minimal geometric NEXUS mark */}
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="text-slate-100 shrink-0">
                <path
                  d="M4.5 19V5L19.5 19V5"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M4.5 12L12 5L19.5 12L12 19L4.5 12Z" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
              </svg>
              <span className="font-semibold text-[14px] tracking-[0.14em] text-slate-100">
                NEXUS
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleCollapse}
            className={`p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] rounded-lg transition-colors ${
              isCollapsed ? 'mx-auto' : ''
            }`}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* New Chat + Search */}
        <div className="px-3 space-y-2 pb-3 shrink-0">
          <button
            type="button"
            onClick={onNewChat}
            className={`w-full flex items-center ${
              isCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
            } h-9 rounded-lg border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-slate-100 text-[13px] font-medium transition-colors`}
            title="New Chat"
          >
            <Plus className="w-4 h-4 text-slate-300 shrink-0" />
            {!isCollapsed && <span>New Chat</span>}
          </button>

          {!isCollapsed && (
            <div className="relative flex items-center h-9 rounded-lg border border-white/[0.07] bg-white/[0.02] focus-within:border-white/20 px-2.5">
              <Search className="w-3.5 h-3.5 text-slate-500 shrink-0 mr-2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chats..."
                className="flex-1 bg-transparent text-[12.5px] text-slate-200 placeholder:text-slate-500 focus:outline-none min-w-0"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-500 hover:text-slate-200 ml-1"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="text-[10px] font-mono text-slate-500 border border-white/[0.08] bg-white/[0.03] rounded px-1.5 py-0.5 ml-1">
                  Ctrl+K
                </span>
              )}
            </div>
          )}
        </div>

        {/* Conversation History / FTS5 Search Hits */}
        {!isCollapsed && (
          <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-4">
            {searchHits !== null ? (
              <div className="space-y-1">
                <div className="px-2 py-1 text-[11px] font-medium text-slate-500 flex items-center justify-between">
                  <span>{isSearching ? 'Searching...' : `Search Results (${searchHits.length})`}</span>
                </div>
                {searchHits.length === 0 && !isSearching && (
                  <p className="px-2 py-3 text-[12px] text-slate-500">
                    No saved messages match “{searchQuery}”.
                  </p>
                )}
                {searchHits.map((hit) => {
                  const isActive = activeConversationId === hit.conversation_id && activeTab === 'chat';
                  return (
                    <button
                      key={hit.conversation_id}
                      type="button"
                      onClick={() => {
                        onSelectTab('chat');
                        onSelectConversation(hit.conversation_id);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors ${
                        isActive ? 'bg-white/[0.08] text-white' : 'text-slate-300 hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-[12.5px] font-medium truncate">{hit.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 line-clamp-1 pl-5 mt-0.5">
                        {hit.snippet}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                {(['Today', 'Previous 7 Days', 'Older'] as const).map((bucket) => {
                  const items = groupedConversations[bucket];
                  if (items.length === 0) return null;
                  return (
                    <div key={bucket} className="space-y-0.5">
                      <div className="px-2.5 py-1 text-[11px] font-medium text-slate-500">
                        {bucket}
                      </div>
                      {items.map((conv) => {
                        const isActive = activeConversationId === conv.id && activeTab === 'chat';
                        return (
                          <div
                            key={conv.id}
                            className={`group flex items-center justify-between rounded-lg px-2.5 h-8 transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white/[0.08] text-slate-100'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                            }`}
                            onClick={() => {
                              onSelectTab('chat');
                              onSelectConversation(conv.id);
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-3.5 h-3.5 shrink-0 opacity-70" />
                              <span className="text-[12.5px] truncate">{conv.title}</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteConversation(conv.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-opacity"
                              title="Delete conversation"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}

                {conversations.length === 0 && (
                  <div className="px-3 py-6 text-[12px] text-slate-500 leading-relaxed">
                    Your conversations are saved locally and indexed automatically with SQLite FTS5.
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Bottom Navigation Strip (2 clean rows of 3 to avoid cramping) */}
      <div className="border-t border-white/[0.07] px-2 py-2 shrink-0">
        <div className={`grid ${isCollapsed ? 'grid-cols-1 gap-1' : 'grid-cols-3 gap-1.5'}`}>
          {bottomNav.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id || (item.id === 'projects' && activeTab === 'discovery');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg transition-colors min-w-0 ${
                  isActive
                    ? 'text-slate-100 bg-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isCollapsed && (
                  <span className="text-[10.5px] font-medium truncate max-w-full leading-tight">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
