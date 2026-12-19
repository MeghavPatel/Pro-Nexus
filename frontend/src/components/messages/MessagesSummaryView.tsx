import React, { useState } from 'react';
import { CalendarPlus, Mail, Sparkles } from 'lucide-react';
import { MessageSummaryItem } from '../../types';

interface MessagesSummaryViewProps {
  messages: MessageSummaryItem[];
  onSyncToSchedule: () => void;
  onDraftReply: (prompt: string) => void;
}

export const MessagesSummaryView: React.FC<MessagesSummaryViewProps> = ({
  messages,
  onSyncToSchedule,
  onDraftReply,
}) => {
  const [filter, setFilter] = useState<'All' | 'Email' | 'Slack' | 'Urgent'>('All');

  const filtered = messages.filter((m) => {
    if (filter === 'Urgent') return m.urgency === 'high';
    if (filter === 'Email' || filter === 'Slack') return m.channel === filter;
    return true;
  });

  return (
    <div className="h-full overflow-y-auto pr-1 space-y-4">
      <div className="glass-card rounded-[24px] p-6 space-y-5">
        <div
          style={{ '--stagger-i': 0 } as React.CSSProperties}
          className="content-cascade flex items-center justify-between flex-wrap gap-3"
        >
          <div>
            <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
              <Mail className="w-5 h-5" />
              Messages &amp; Mail Summary
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              AI-condensed highlights from your morning emails and messages, automatically feeding your daily schedule.
            </p>
          </div>

          <button
            onClick={onSyncToSchedule}
            className="px-4 py-2 rounded-full bg-obsidian text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-obsidian-soft transition-colors"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Sync to Full-Day Schedule
          </button>
        </div>

        <div
          style={{ '--stagger-i': 1 } as React.CSSProperties}
          className="content-cascade flex items-center gap-2"
        >
          {(['All', 'Email', 'Slack', 'Urgent'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                filter === tab
                  ? 'bg-obsidian text-white'
                  : 'bg-white/75 text-ink-muted hover:text-ink border border-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {filtered.map((item, idx) => (
            <div
              key={item.id}
              style={{ '--stagger-i': idx + 2 } as React.CSSProperties}
              className="content-cascade glint-card rounded-2xl bg-white/80 border border-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-obsidian text-white text-[10px] font-semibold">
                    {item.channel}
                  </span>
                  <span className="text-xs font-semibold text-ink">{item.sender}</span>
                  <span className="text-[11px] text-ink-subtle font-mono">{item.timeLabel}</span>
                  {item.unreadCount > 0 && (
                    <span
                      style={{ '--stagger-i': idx + 2 } as React.CSSProperties}
                      className="content-badge-pop px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold"
                    >
                      {item.unreadCount} unread
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-ink">{item.topic}</div>
                <p className="text-xs text-ink-muted leading-relaxed">{item.summary}</p>
              </div>

              <button
                onClick={() =>
                  onDraftReply(`Help me draft a calm, clear reply to ${item.sender} about "${item.topic}".`)
                }
                className="px-3.5 py-2 rounded-full bg-white hover:bg-obsidian hover:text-white border border-black/10 text-xs font-medium text-ink flex items-center gap-1.5 transition-colors shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Draft Reply
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
