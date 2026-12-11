import {
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Handshake,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { formatRelativeTime } from '../../services/apiClient';
import type { NotificationItem, NotificationType } from '../../types';

export interface NotificationItemRowProps {
  item: NotificationItem;
  onMarkRead: (id: string) => void;
  onDelete?: (id: string) => void;
  onNavigate?: (path: string) => void;
  deleting?: boolean;
}

interface NotificationMeta {
  Icon: LucideIcon;
  bg: string;
  color: string;
  label: string;
}

const DEFAULT_NOTIFICATION_META: NotificationMeta = {
  Icon: ClipboardCheck,
  bg: 'bg-[var(--color-accent-soft)]',
  color: 'text-[var(--color-on-tertiary-container)]',
  label: 'Update',
};

const NOTIFICATION_META: Record<NotificationType, NotificationMeta> = {
  MATCH_REQUEST_RECEIVED: {
    Icon: UserPlus,
    bg: 'bg-[var(--color-primary-container)]',
    color: 'text-[var(--color-on-primary-container)]',
    label: 'Match Request',
  },
  MATCH_REQUEST_ACCEPTED: {
    Icon: UserCheck,
    bg: 'bg-[var(--color-accent-soft)]',
    color: 'text-[var(--color-success)]',
    label: 'Match Accepted',
  },
  MATCH_REQUEST_DECLINED: {
    Icon: UserX,
    bg: 'bg-[var(--color-error-container)]',
    color: 'text-[var(--color-on-error-container)]',
    label: 'Match Declined',
  },
  MATCH_REQUEST_CANCELLED: {
    Icon: XCircle,
    bg: 'bg-[var(--color-surface-container)]',
    color: 'text-[var(--color-text-secondary)]',
    label: 'Match Cancelled',
  },
  MATCH_REQUEST_EXPIRED: {
    Icon: Clock,
    bg: 'bg-[var(--color-warning-soft)]',
    color: 'text-[var(--color-warning)]',
    label: 'Match Expired',
  },
  COLLABORATION_ACTIVATED: {
    Icon: Handshake,
    bg: 'bg-[var(--color-accent-soft)]',
    color: 'text-[var(--color-on-tertiary-container)]',
    label: 'Collaboration Active',
  },
  SESSION_PROPOSED: {
    Icon: CalendarPlus,
    bg: 'bg-[var(--color-primary-container)]',
    color: 'text-[var(--color-on-primary-container)]',
    label: 'Session Proposed',
  },
  SESSION_CONFIRMED: {
    Icon: CalendarCheck,
    bg: 'bg-[var(--color-accent-soft)]',
    color: 'text-[var(--color-success)]',
    label: 'Session Confirmed',
  },
  SESSION_RESCHEDULED: {
    Icon: CalendarClock,
    bg: 'bg-[var(--color-secondary-container)]',
    color: 'text-[var(--color-on-secondary-container)]',
    label: 'Session Rescheduled',
  },
  SESSION_CANCELLED: {
    Icon: CalendarX,
    bg: 'bg-[var(--color-error-container)]',
    color: 'text-[var(--color-on-error-container)]',
    label: 'Session Cancelled',
  },
  SESSION_COMPLETED: {
    Icon: CheckCircle2,
    bg: 'bg-[var(--color-accent-soft)]',
    color: 'text-[var(--color-success)]',
    label: 'Session Completed',
  },
  FEEDBACK_RECEIVED: {
    Icon: Star,
    bg: 'bg-[var(--color-warning-soft)]',
    color: 'text-[var(--color-warning)]',
    label: 'Feedback Received',
  },
  match: {
    Icon: Sparkles,
    bg: 'bg-[var(--color-primary-container)]',
    color: 'text-[var(--color-on-primary-container)]',
    label: 'Peer Match',
  },
  group_invite: {
    Icon: Users,
    bg: 'bg-[var(--color-secondary-container)]',
    color: 'text-[var(--color-on-secondary-container)]',
    label: 'Study Group',
  },
  tutoring: {
    Icon: GraduationCap,
    bg: 'bg-[var(--color-warning-soft)]',
    color: 'text-[var(--color-warning)]',
    label: 'Peer Tutoring',
  },
  request_update: DEFAULT_NOTIFICATION_META,
};

function getNotificationMeta(type: NotificationType): NotificationMeta {
  return NOTIFICATION_META[type] ?? DEFAULT_NOTIFICATION_META;
}

export function NotificationItemRow({
  item,
  onMarkRead,
  onDelete,
  onNavigate,
  deleting = false,
}: NotificationItemRowProps) {
  const { Icon, bg, color, label } = getNotificationMeta(item.type);
  const isRead = Boolean(item.read ?? item.isRead);
  const bodyText = item.message || item.description;
  const timeLabel = formatRelativeTime(item.createdAt || item.timestamp);

  const handleOpen = () => {
    if (!isRead) {
      onMarkRead(item.id);
    }
    if (item.actionPath && onNavigate) {
      onNavigate(item.actionPath);
    }
  };

  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-[var(--radius-card)] border p-4 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out ${
        isRead
          ? 'border-[var(--color-border)] bg-[var(--color-bg-surface)]'
          : 'border-[var(--color-primary)]/50 bg-[var(--color-primary-container)]/30'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${bg} ${color}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {!isRead && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-accent)]"
                aria-label="Unread notification"
              />
            )}
            <h4 className="text-sm font-semibold text-[var(--color-text-primary)]">
              {item.title}
            </h4>
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-secondary)]">
              {label}
            </span>
            <span
              className="tabular-nums text-xs text-[var(--color-text-muted)]"
              title={item.createdAt || item.timestamp}
            >
              {timeLabel}
            </span>
          </div>

          {bodyText && (
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {bodyText}
            </p>
          )}

          {item.actionPath && onNavigate && (
            <button
              type="button"
              onClick={handleOpen}
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:underline cursor-pointer"
            >
              Open details
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {!isRead && (
          <button
            type="button"
            onClick={() => onMarkRead(item.id)}
            title="Mark as read"
            aria-label={`Mark "${item.title}" as read`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
          >
            <Check className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
            <span className="hidden sm:inline">Mark read</span>
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            disabled={deleting}
            onClick={() => onDelete(item.id)}
            title="Delete notification"
            aria-label={`Delete "${item.title}"`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-error)]/40 hover:bg-[var(--color-error-container)] hover:text-[var(--color-error)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
