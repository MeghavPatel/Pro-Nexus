import React, { useEffect, useState } from 'react';
import { Database, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { MemoryItem } from '../../types';

export const MemoryManager: React.FC = () => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryItem['category']>('personal_preference');

  const categories = [
    { id: 'all', label: 'All Tiers' },
    { id: 'personal_preference', label: 'Personal Preferences' },
    { id: 'project_decision', label: 'Project Decisions' },
    { id: 'confirmed_decision', label: 'Confirmed Decisions' },
    { id: 'technical_doc', label: 'Technical Docs' },
    { id: 'task_history', label: 'Task History' },
  ];

  const loadMemories = async () => {
    const cat = selectedCategory === 'all' ? undefined : selectedCategory;
    const data = await api.memory.list(cat, undefined, searchQuery);
    setMemories(data);
  };

  useEffect(() => {
    loadMemories();
  }, [selectedCategory, searchQuery]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newContent.trim()) return;

    try {
      await api.memory.add({
        category: newCategory,
        key: newKey.trim(),
        content: newContent.trim(),
        source: 'user_explicit',
      });
      await loadMemories();
    } catch {
      setMemories((prev) => [
        {
          id: `mem-${Date.now()}`,
          category: newCategory,
          key: newKey.trim(),
          content: newContent.trim(),
          source: 'user_explicit',
          confidence: 1,
          is_active: 1,
        },
        ...prev,
      ]);
    }
    setNewKey('');
    setNewContent('');
    setShowAddModal(false);
  };

  const handleDelete = async (id: string) => {
    try {
      await api.memory.delete(id);
      await loadMemories();
    } catch {
      setMemories((prev) => prev.filter((m) => m.id !== id));
    }
  };

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-4">
      <div className="glass-card rounded-[24px] p-6 space-y-5">
        <div
          style={{ '--stagger-i': 0 } as React.CSSProperties}
          className="content-cascade flex items-center justify-between flex-wrap gap-3"
        >
          <div>
            <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
              <Database className="w-5 h-5" />
              Memory &amp; Personal Preferences
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Editable personal care rules, preferences, and confirmed project memory.
            </p>
          </div>
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Memory
          </button>
        </div>

        <div
          style={{ '--stagger-i': 1 } as React.CSSProperties}
          className="content-cascade flex flex-wrap items-center gap-2"
        >
          <div className="flex items-center gap-2 bg-white/85 border border-white rounded-full px-3.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-ink-subtle" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search memory..."
              className="bg-transparent text-xs text-ink focus:outline-none w-44"
            />
          </div>

          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedCategory(c.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                selectedCategory === c.id
                  ? 'bg-obsidian text-white'
                  : 'bg-white/75 text-ink-muted hover:text-ink border border-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          {memories.length === 0 ? (
            <div className="text-center py-10 rounded-2xl border border-dashed border-black/15 text-xs text-ink-muted bg-white/45">
              No saved memories match this filter yet.
            </div>
          ) : (
            memories.map((m, idx) => (
              <div
                key={m.id}
                style={{ '--stagger-i': idx + 2 } as React.CSSProperties}
                className="content-cascade glint-card rounded-2xl bg-white/80 border border-white p-4 flex items-start justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-ink">{m.key}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-black/5 text-ink-muted">
                      {m.category}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted leading-relaxed">{m.content}</p>
                </div>
                <button
                  onClick={() => handleDelete(m.id)}
                  className="p-1.5 rounded-full hover:bg-red-500/10 text-ink-subtle hover:text-red-600"
                  title="Delete memory"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAdd}
            className="glass-card rounded-[24px] p-6 w-full max-w-md space-y-4 bg-white/95"
          >
            <h3 className="text-base font-semibold text-ink">Add Explicit Memory</h3>
            <div className="space-y-3">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryItem['category'])}
                className="w-full rounded-xl bg-white border border-black/15 px-3 py-2 text-xs text-ink"
              >
                <option value="personal_preference">Personal Preference</option>
                <option value="project_decision">Project Decision</option>
                <option value="confirmed_decision">Confirmed Decision</option>
                <option value="technical_doc">Technical Doc</option>
              </select>
              <input
                type="text"
                required
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Key (e.g., Late-night tone)"
                className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink"
              />
              <textarea
                rows={3}
                required
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Remember this preference or rule..."
                className="w-full rounded-xl bg-white border border-black/15 px-3.5 py-2 text-xs text-ink resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-full bg-black/5 text-xs font-medium text-ink-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold"
              >
                Save Memory
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
