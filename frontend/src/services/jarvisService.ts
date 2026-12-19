import {
  ActionLogEntry,
  ImportantTask,
  MeetingReminder,
  MessageSummaryItem,
  RoutineItem,
  ScheduleBlock,
} from '../types';

/**
 * Clean frontend adapter layer for Personal JARVIS modules that do not yet have
 * dedicated FastAPI routes. Replace individual methods here with fetch() calls
 * to http://127.0.0.1:8765/api/... once Pratham adds those endpoints.
 */
export const jarvisService = {
  getTimeGreeting(): {
    heading: string;
    briefingTitle: string;
    briefingBody: string;
    period: 'morning' | 'afternoon' | 'evening';
  } {
    const hour = new Date().getHours();
    if (hour < 12) {
      return {
        heading: 'Good morning',
        briefingTitle: 'Morning Briefing',
        briefingBody:
          "Good morning — built today's schedule from 14 mails & 8 messages. 3 meetings ahead.",
        period: 'morning',
      };
    }
    if (hour < 17) {
      return {
        heading: 'Good afternoon',
        briefingTitle: 'Afternoon Check-in',
        briefingBody:
          "You're making steady progress — 2 focus blocks left and 1 upcoming review. Take things one step at a time.",
        period: 'afternoon',
      };
    }
    return {
      heading: 'Good evening',
      briefingTitle: 'Evening Briefing',
      briefingBody:
        'Good evening — summarized 14 mails & 8 messages today. Ready to wrap up your final priority or wind down.',
      period: 'evening',
    };
  },

  getInitialSchedule(): ScheduleBlock[] {
    return [
      {
        id: 'sch-1',
        time: '09:30',
        title: 'Design Sync',
        source: 'calendar',
        duration: '30m',
        status: 'done',
      },
      {
        id: 'sch-2',
        time: '11:00',
        title: 'Reply: API Schema Mail',
        source: 'email',
        duration: '45m',
        status: 'current',
      },
      {
        id: 'sch-3',
        time: '14:00',
        title: 'Deep Work Block',
        source: 'focus',
        duration: '90m',
        status: 'upcoming',
      },
      {
        id: 'sch-4',
        time: '16:30',
        title: 'Client Review',
        source: 'message',
        duration: '45m',
        status: 'upcoming',
      },
    ];
  },

  getInitialMeetings(): MeetingReminder[] {
    return [
      {
        id: 'mtg-1',
        time: '10:00 AM',
        title: 'Design Review',
        startsIn: 'in 25m',
        participants: 'Elena, Marcus',
        isUrgent: true,
      },
      {
        id: 'mtg-2',
        time: '02:00 PM',
        title: 'Architecture Sync',
        startsIn: 'in 4h',
        participants: 'Pratham, Core Team',
      },
    ];
  },

  getInitialTasks(): ImportantTask[] {
    return [
      {
        id: 'tsk-1',
        title: 'Finalize API schema',
        completed: false,
        priority: 'high',
        dueLabel: 'Today',
      },
      {
        id: 'tsk-2',
        title: 'Review Q3 design deck',
        completed: false,
        priority: 'high',
        dueLabel: '3:00 PM',
      },
      {
        id: 'tsk-3',
        title: 'Send sprint summary',
        completed: false,
        priority: 'normal',
        dueLabel: '5:30 PM',
      },
    ];
  },

  getInitialMessagesSummary(): MessageSummaryItem[] {
    return [
      {
        id: 'msg-1',
        sender: 'Elena · API Schema',
        channel: 'Email',
        topic: 'Updated v2 endpoints ready for review',
        summary:
          'Elena attached the finalized FastAPI SSE response schema and asked for confirmation before the 11:00 AM block.',
        unreadCount: 2,
        timeLabel: '18m ago',
        urgency: 'high',
      },
      {
        id: 'msg-2',
        sender: 'Marcus · Design Team',
        channel: 'Slack',
        topic: 'Shared final Figma prototype link',
        summary:
          'Posted updated translucent glass tokens and confirmed the spacing specs for the companion pill.',
        unreadCount: 1,
        timeLabel: '42m ago',
        urgency: 'normal',
      },
      {
        id: 'msg-3',
        sender: 'Client Support',
        channel: 'Email',
        topic: 'Quarterly review time confirmed for 16:30',
        summary:
          'Confirmed the 16:30 walkthrough slot and requested a quick two-bullet progress recap.',
        unreadCount: 0,
        timeLabel: '1h ago',
        urgency: 'normal',
      },
    ];
  },

  getInitialActions(): ActionLogEntry[] {
    return [
      {
        id: 'act-1',
        time: '09:05 AM',
        action: 'Built Daily Schedule',
        target: '14 Mails · 8 Messages',
        result: '4 timeline blocks staged',
        status: 'undoable',
      },
      {
        id: 'act-2',
        time: '09:12 AM',
        action: 'Summarized Inbox',
        target: 'Elena · API Schema',
        result: 'Extracted 2 action items',
        status: 'locked',
      },
      {
        id: 'act-3',
        time: '09:28 AM',
        action: 'Staged Reminder',
        target: 'Design Review (10:00 AM)',
        result: 'Alert queued 25m prior',
        status: 'undoable',
      },
    ];
  },

  getInitialRoutines(): RoutineItem[] {
    return [
      {
        id: 'rtn-1',
        title: 'Morning Mail-to-Schedule Sync',
        trigger: 'On First Wake · Daily',
        stepsSummary: 'Read unread mails & messages -> Summarize -> Build Today timeline',
        approved: true,
      },
      {
        id: 'rtn-2',
        title: 'Evening Win & Wind-Down Check',
        trigger: '6:30 PM · Weekdays',
        stepsSummary: 'Highlight completed tasks -> Prepare tomorrow top 2 priorities',
        approved: false,
      },
    ];
  },
};
