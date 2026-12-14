import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckSquare,
  Database,
  Edit2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X
} from 'lucide-react';
import { api } from '../../services/api';
import { MemoryItem, NoteItem } from '../../types';

export const MemoryManager: React.FC = () => {
  const [section, setSection] = useState<'memory' | 'notes'>('memory');

  // Memory ("What I Learned") state
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryItem['category']>('personal_preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [useSemantic, setUseSemantic] = useState(true);
  const [retrievalInfo, setRetrievalInfo] = useState<{ mode: string; reason: string; semantic: boolean } | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'warn' | 'error' } | null>(null);

  // Notes, To-Dos & Visible Reminders state
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [noteFilter, setNoteFilter] = useState<'all' | 'note' | 'todo' | 'reminder'>('all');
  const [noteKind, setNoteKind] = useState<'note' | 'todo' | 'reminder'>('todo');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteRemindAt, setNoteRemindAt] = useState('');

  const categories = [
    { id: 'all', label: 'All Tiers' },
    { id: 'personal_preference', label: 'Preferences' },
    { id: 'project_decision', label: 'Project Decisions' },
    { id: 'confirmed_decision', label: 'Confirmed' },
    { id: 'technical_doc', label: 'Technical Docs' },
    { id: 'conversation_context', label: 'Context' },
  ];

  const loadMemories = async () => {
    const cat = selectedCategory === 'all' ? undefined : selectedCategory;
    try {
      const res = await api.memory.searchHybrid(searchQuery, cat, undefined, useSemantic);
      setMemories(res.results);
      setRetrievalInfo({
        mode: res.retrieval_mode,
        reason: res.decision_reason,
        semantic: res.semantic_active,
      });
    } catch (_) {
      const data = await api.memory.list(cat, undefined, searchQuery);
      setMemories(data);
    }
  };

  const handleIndexSemantic = async () => {
    setIndexing(true);
    try {
      const res = await api.memory.indexActive();
      showTempNotice(
        `Indexed ${res.indexed} of ${res.total} active memories locally${res.skipped > 0 ? ` (${res.skipped} skipped / offline)` : ''}.`,
        'warn'
      );
      await loadMemories();
    } catch (err: any) {
      showTempNotice(err.message || 'Semantic indexing unavailable while Ollama is offline.', 'error');
    } finally {
      setIndexing(false);
    }
  };

  const loadNotes = async () => {
    const kind = noteFilter === 'all' ? undefined : noteFilter;
    const data = await api.notes.list(kind, true);
    setNotes(data);
  };

  useEffect(() => {
    if (section === 'memory') {
      void loadMemories();
    } else {
      void loadNotes();
    }
  }, [section, selectedCategory, searchQuery, useSemantic, noteFilter]);

  const showTempNotice = (text: string, tone: 'warn' | 'error' = 'warn') => {
    setNotice({ text, tone });
    setTimeout(() => setNotice(null), 5000);
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newContent.trim()) return;
    try {
      const res = await api.memory.add({
        category: newCategory,
        key: newKey.trim(),
        content: newContent.trim(),
        source: 'user_explicit',
      });
      if (res.conflict_resolved) {
        showTempNotice(`Archived previous memory for "${newKey.trim()}" to resolve conflict.`, 'warn');
      }
      setNewKey('');
      setNewContent('');
      setShowAddModal(false);
      await loadMemories();
    } catch (err: any) {
      showTempNotice(err.message || 'Could not store memory.', 'error');
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingContent.trim()) return;
    try {
      await api.memory.update(id, editingContent.trim());
      setEditingId(null);
      setEditingContent('');
      await loadMemories();
    } catch (err: any) {
      showTempNotice(err.message || 'Could not update memory.', 'error');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    await api.memory.delete(id);
    await loadMemories();
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    await api.notes.create({
      kind: noteKind,
      title: noteTitle.trim(),
      content: noteBody.trim(),
      remind_at: noteKind === 'reminder' && noteRemindAt ? noteRemindAt : undefined,
    });
    setNoteTitle('');
    setNoteBody('');
    setNoteRemindAt('');
    await loadNotes();
  };

  const handleToggleNote = async (item: NoteItem) => {
    await api.notes.update(item.id, { is_done: item.is_done === 0 });
    await loadNotes();
  };

  const handleDeleteNote = async (id: string) => {
    await api.notes.delete(id);
    await loadNotes();
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 select-none">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Section Header + Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/10 dark:border-white/10">
          <div className="flex items-center gap-1.5 vision-field p-1 rounded-full">
            <button
              type="button"
              onClick={() => setSection('memory')}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
                section === 'memory'
                  ? 'bg-spatial-ink text-spatial-inv shadow-sm'
                  : 'text-spatial-muted hover:text-spatial-ink'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>What I Learned</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('notes')}
              className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
                section === 'notes'
                  ? 'bg-spatial-ink text-spatial-inv shadow-sm'
                  : 'text-spatial-muted hover:text-spatial-ink'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Notes & Reminders</span>
            </button>
          </div>

          {section === 'memory' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleIndexSemantic()}
                disabled={indexing}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-full vision-field hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-medium text-spatial-ink transition-colors"
                title="Generate local Nomic embeddings for active memories"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-spatial-teal ${indexing ? 'animate-spin' : ''}`} />
                <span>{indexing ? 'Indexing...' : 'Sync Vectors'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 transition-all shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Memory</span>
              </button>
            </div>
          )}
        </div>

        {notice && (
          <div
            className={`flex items-center justify-between gap-2 px-4 py-3 rounded-2xl border text-xs ${
              notice.tone === 'error'
                ? 'bg-red-500/10 border-red-500/25 text-spatial-red'
                : 'bg-amber-500/10 border-amber-500/25 text-spatial-amber'
            }`}
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: WHAT I LEARNED (Editable / Deletable Memory) */}
        {section === 'memory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-spatial-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Hybrid search (FTS5 + Nomic meaning)..."
                  className="w-full h-9 pl-9 pr-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setUseSemantic((prev) => !prev)}
                className={`flex items-center gap-1.5 px-3.5 h-9 rounded-full text-[11px] font-semibold border transition-colors ${
                  useSemantic
                    ? 'bg-sky-500/12 border-sky-500/30 text-spatial-teal'
                    : 'vision-field text-spatial-muted'
                }`}
                title="Toggle hybrid semantic vector retrieval"
              >
                <Sparkles className="w-3 h-3" />
                <span>{useSemantic ? 'Hybrid ON' : 'FTS5 Only'}</span>
              </button>

              <div className="flex items-center gap-1.5 flex-wrap">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-spatial-ink text-spatial-inv font-semibold shadow-sm'
                        : 'text-spatial-muted hover:text-spatial-ink vision-field'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {retrievalInfo && searchQuery.trim() && (
              <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-2xl vision-field text-[11px] text-spatial-muted">
                <span>
                  Mode: <strong className="text-spatial-ink">{retrievalInfo.mode}</strong> — {retrievalInfo.reason}
                </span>
              </div>
            )}

            {memories.length === 0 ? (
              <div className="vision-pill rounded-3xl p-10 text-center space-y-2">
                <Database className="w-7 h-7 mx-auto text-spatial-muted opacity-60" />
                <p className="text-xs font-medium text-spatial-ink">No active memories in this view yet.</p>
                <p className="text-[11.5px] text-spatial-muted">
                  Every stored preference or decision stays visible here so you can edit or delete it anytime.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {memories.map((item) => {
                  const isEditing = editingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="vision-pill rounded-3xl p-4.5 flex items-start justify-between gap-4"
                    >
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-spatial-ink">{item.key}</span>
                          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full vision-field text-spatial-muted">
                            {item.category}
                          </span>
                          {item.matched_via && item.matched_via !== 'list' && (
                            <span
                              className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-sky-500/10 text-spatial-teal border border-sky-500/25"
                              title={item.decision_reason || ''}
                            >
                              {item.matched_via}
                              {typeof item.score === 'number' ? ` · ${item.score.toFixed(2)}` : ''}
                            </span>
                          )}
                          <span className="text-[10px] text-spatial-muted">source: {item.source}</span>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2 pt-1">
                            <textarea
                              rows={2}
                              value={editingContent}
                              onChange={(e) => setEditingContent(e.target.value)}
                              className="w-full rounded-2xl vision-field p-2.5 text-xs text-spatial-ink focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(item.id)}
                                className="flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 text-spatial-green border border-emerald-500/25 text-[11px] font-semibold"
                              >
                                <Check className="w-3 h-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-3 py-1 rounded-full text-spatial-muted hover:text-spatial-ink text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-spatial-ink/90 leading-relaxed whitespace-pre-wrap">
                            {item.content}
                          </p>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditingContent(item.content);
                            }}
                            className="p-1.5 text-spatial-muted hover:text-spatial-ink hover:bg-black/[0.06] dark:hover:bg-white/[0.08] rounded-full transition-colors"
                            title="Edit memory"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMemory(item.id)}
                            className="p-1.5 text-spatial-muted hover:text-spatial-red hover:bg-red-500/10 rounded-full transition-colors"
                            title="Delete memory"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: NOTES, TO-DOS & VISIBLE REMINDERS */}
        {section === 'notes' && (
          <div className="space-y-4">
            <form onSubmit={handleCreateNote} className="vision-pill rounded-3xl p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['todo', 'note', 'reminder'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setNoteKind(k)}
                    className={`px-3.5 py-1 rounded-full text-[11px] font-medium capitalize transition-colors ${
                      noteKind === k
                        ? 'bg-spatial-ink text-spatial-inv font-semibold shadow-sm'
                        : 'text-spatial-muted hover:text-spatial-ink vision-field'
                    }`}
                  >
                    {k}
                  </button>
                ))}
                <span className="text-[11px] text-spatial-muted ml-auto">
                  Reminders are always visible & logged (no silent alerts)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder={`New ${noteKind} title...`}
                  className="md:col-span-2 h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />
                {noteKind === 'reminder' ? (
                  <input
                    type="datetime-local"
                    value={noteRemindAt}
                    onChange={(e) => setNoteRemindAt(e.target.value)}
                    className="h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink focus:outline-none"
                  />
                ) : (
                  <button
                    type="submit"
                    disabled={!noteTitle.trim()}
                    className="h-9 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 disabled:opacity-35 transition-all"
                  >
                    Save {noteKind}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Optional details..."
                  className="flex-1 h-9 px-3.5 rounded-full vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />
                {noteKind === 'reminder' && (
                  <button
                    type="submit"
                    disabled={!noteTitle.trim()}
                    className="h-9 px-4 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90 disabled:opacity-35 transition-all"
                  >
                    Save Reminder
                  </button>
                )}
              </div>
            </form>

            {/* Filter strip */}
            <div className="flex items-center gap-1.5">
              {(['all', 'todo', 'note', 'reminder'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setNoteFilter(f)}
                  className={`px-3.5 py-1 rounded-full text-[11px] font-medium capitalize transition-colors ${
                    noteFilter === f
                      ? 'bg-spatial-ink text-spatial-inv font-semibold shadow-sm'
                      : 'text-spatial-muted hover:text-spatial-ink vision-field'
                  }`}
                >
                  {f === 'all' ? 'All Items' : `${f}s`}
                </button>
              ))}
            </div>

            {notes.length === 0 ? (
              <div className="vision-pill rounded-3xl p-10 text-center space-y-2">
                <StickyNote className="w-7 h-7 mx-auto text-spatial-muted opacity-60" />
                <p className="text-xs text-spatial-muted">No notes, to-dos, or reminders saved yet.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {notes.map((item) => (
                  <div
                    key={item.id}
                    className="vision-pill rounded-3xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleNote(item)}
                        className="mt-0.5 text-spatial-muted hover:text-spatial-green transition-colors shrink-0"
                        title={item.is_done ? 'Mark active' : 'Mark done'}
                      >
                        {item.is_done ? (
                          <CheckSquare className="w-4 h-4 text-spatial-green" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-medium ${
                              item.is_done ? 'line-through text-spatial-muted' : 'text-spatial-ink'
                            }`}
                          >
                            {item.title}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full vision-field text-spatial-muted uppercase">
                            {item.kind}
                          </span>
                          {item.remind_at && (
                            <span className="flex items-center gap-1 text-[10px] text-spatial-amber bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 rounded-full">
                              <Bell className="w-2.5 h-2.5" />
                              {item.remind_at.replace('T', ' ')}
                            </span>
                          )}
                        </div>
                        {item.content && (
                          <p className="text-[11.5px] text-spatial-muted mt-1">{item.content}</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDeleteNote(item.id)}
                      className="p-1.5 text-spatial-muted hover:text-spatial-red hover:bg-red-500/10 rounded-full transition-colors shrink-0"
                      title="Delete item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Add Memory Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4">
            <form
              onSubmit={handleAddMemory}
              className="vision-glass rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-spatial-ink">Add Explicit Memory</h3>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-spatial-muted hover:text-spatial-ink">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryItem['category'])}
                  className="w-full h-9 px-3.5 rounded-2xl vision-field text-xs text-spatial-ink focus:outline-none"
                >
                  <option value="personal_preference">Personal Preference</option>
                  <option value="project_decision">Project Decision</option>
                  <option value="confirmed_decision">Confirmed Decision</option>
                  <option value="technical_doc">Technical Doc</option>
                </select>

                <input
                  type="text"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="Key (e.g., preferred_language)"
                  className="w-full h-9 px-3.5 rounded-2xl vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />

                <textarea
                  rows={3}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Value to remember (API tokens/keys are automatically blocked)..."
                  className="w-full p-3.5 rounded-2xl vision-field text-xs text-spatial-ink placeholder:text-spatial-muted focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-1.5 rounded-full text-xs text-spatial-muted hover:text-spatial-ink hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-full bg-spatial-ink text-spatial-inv font-semibold text-xs hover:opacity-90"
                >
                  Save Memory
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
