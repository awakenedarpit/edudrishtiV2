import { Clock } from 'lucide-react';

export interface SubjectBadgeProps {
  label: string;
  size?: 'sm' | 'md';
  active?: boolean;
  onClick?: () => void;
}

export function SubjectBadge({
  label,
  size = 'sm',
  active,
  onClick,
}: SubjectBadgeProps) {
  const sizeClasses =
    size === 'md'
      ? 'px-3 py-1 text-xs font-medium'
      : 'px-2.5 py-0.5 text-[11px] font-medium';

  const stateClasses =
    active === true
      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)]'
      : active === false
        ? 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:border-[var(--color-secondary)] hover:bg-[var(--color-secondary-container)] hover:text-[var(--color-on-secondary-container)]'
        : 'border-[var(--color-primary)]/40 bg-[linear-gradient(135deg,rgba(154,208,255,0.28),rgba(199,210,254,0.36))] text-[var(--color-text-primary)]';

  const baseClasses = `inline-flex items-center rounded-full border transition-colors duration-[120ms] ease-out whitespace-nowrap ${sizeClasses} ${stateClasses}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`${baseClasses} cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]`}
      >
        {label}
      </button>
    );
  }

  return <span className={baseClasses}>{label}</span>;
}

export interface StatusBadgeProps {
  status: string;
}

interface StatusStyle {
  bg: string;
  text: string;
  border: string;
  dot: string;
}

const STATUS_STYLE_MAP: Record<string, StatusStyle> = {
  Active: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Matched: {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-primary)]',
  },
  Completed: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Pending: {
    bg: 'bg-[var(--color-warning-soft)]',
    text: 'text-[var(--color-text-primary)]',
    border: 'border-[var(--color-warning)]/25',
    dot: 'bg-[var(--color-warning)]',
  },
  Accepted: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Declined: {
    bg: 'bg-[var(--color-error-container)]',
    text: 'text-[var(--color-on-error-container)]',
    border: 'border-[var(--color-error)]/25',
    dot: 'bg-[var(--color-error)]',
  },
  Recommended: {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-primary)]',
  },
  Connected: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Online: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  'In-Person': {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-primary)]',
  },
  Hybrid: {
    bg: 'bg-[var(--color-secondary-container)]',
    text: 'text-[var(--color-on-secondary-container)]',
    border: 'border-[var(--color-secondary)]/55',
    dot: 'bg-[var(--color-secondary)]',
  },
  Available: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Unavailable: {
    bg: 'bg-[var(--color-error-container)]',
    text: 'text-[var(--color-on-error-container)]',
    border: 'border-[var(--color-error)]/25',
    dot: 'bg-[var(--color-error)]',
  },
  Inactive: {
    bg: 'bg-[var(--color-error-container)]',
    text: 'text-[var(--color-on-error-container)]',
    border: 'border-[var(--color-error)]/25',
    dot: 'bg-[var(--color-error)]',
  },
  PendingSetup: {
    bg: 'bg-[var(--color-warning-soft)]',
    text: 'text-[var(--color-text-primary)]',
    border: 'border-[var(--color-warning)]/30',
    dot: 'bg-[var(--color-warning)]',
  },
  SUPER_ADMIN: {
    bg: 'bg-[#0F172A]',
    text: 'text-[#C7D2FE]',
    border: 'border-[#C7D2FE]/45',
    dot: 'bg-[#C7D2FE]',
  },
  ADMIN: {
    bg: 'bg-[var(--color-secondary-container)]',
    text: 'text-[var(--color-on-secondary-container)]',
    border: 'border-[var(--color-secondary)]/55',
    dot: 'bg-[#4F46E5]',
  },
  STUDENT: {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-info)]',
  },
  'Mid-Semester': {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-info)]',
  },
  'End-Semester': {
    bg: 'bg-[var(--color-secondary-container)]',
    text: 'text-[var(--color-on-secondary-container)]',
    border: 'border-[var(--color-secondary)]/55',
    dot: 'bg-[#4F46E5]',
  },
  Supplementary: {
    bg: 'bg-[var(--color-warning-soft)]',
    text: 'text-[var(--color-text-primary)]',
    border: 'border-[var(--color-warning)]/30',
    dot: 'bg-[var(--color-warning)]',
  },
  Quiz: {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  Notes: {
    bg: 'bg-[var(--color-primary-container)]',
    text: 'text-[var(--color-on-primary-container)]',
    border: 'border-[var(--color-primary)]/50',
    dot: 'bg-[var(--color-info)]',
  },
  'PDF Guide': {
    bg: 'bg-[var(--color-secondary-container)]',
    text: 'text-[var(--color-on-secondary-container)]',
    border: 'border-[var(--color-secondary)]/55',
    dot: 'bg-[#4F46E5]',
  },
  'Lab Manual': {
    bg: 'bg-[var(--color-accent-soft)]',
    text: 'text-[var(--color-on-tertiary-container)]',
    border: 'border-[var(--color-accent)]/45',
    dot: 'bg-[var(--color-accent)]',
  },
  'Question Bank': {
    bg: 'bg-[var(--color-warning-soft)]',
    text: 'text-[var(--color-text-primary)]',
    border: 'border-[var(--color-warning)]/30',
    dot: 'bg-[var(--color-warning)]',
  },
};

const DEFAULT_STATUS_STYLE: StatusStyle = {
  bg: 'bg-[var(--color-surface-container)]',
  text: 'text-[var(--color-text-secondary)]',
  border: 'border-[var(--color-border)]',
  dot: 'bg-[var(--color-text-secondary)]',
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const style = STATUS_STYLE_MAP[status] ?? DEFAULT_STATUS_STYLE;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${style.bg} ${style.text} ${style.border}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      {status}
    </span>
  );
}

export interface AvailabilityIndicatorProps {
  slots: string[];
  maxVisible?: number;
  compact?: boolean;
}

export function AvailabilityIndicator({
  slots,
  maxVisible = 2,
  compact = false,
}: AvailabilityIndicatorProps) {
  if (!slots || slots.length === 0) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 text-[var(--color-text-muted)] ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Flexible schedule</span>
      </div>
    );
  }

  const visible = slots.slice(0, maxVisible);
  const remaining = slots.length - visible.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Clock
        className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
        aria-hidden="true"
      />
      {visible.map((slot) => (
        <span
          key={slot}
          className={`inline-flex items-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] tabular-nums font-medium text-[var(--color-text-secondary)] whitespace-nowrap ${
            compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
          }`}
        >
          {slot}
        </span>
      ))}
      {remaining > 0 && (
        <span
          className={`inline-flex items-center rounded-full bg-[var(--color-surface-container)] tabular-nums font-medium text-[var(--color-text-muted)] whitespace-nowrap ${
            compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
          }`}
          title={slots.slice(maxVisible).join(', ')}
        >
          +{remaining} more
        </span>
      )}
    </div>
  );
}
