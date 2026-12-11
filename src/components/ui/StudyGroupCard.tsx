import { Calendar, MapPin, Users } from 'lucide-react';
import type { StudyGroup } from '../../types';
import { StatusBadge, SubjectBadge } from './Badge';

export interface StudyGroupCardProps {
  group: StudyGroup;
  isJoined: boolean;
  onJoin: (groupId: string) => void;
  onLeave: (groupId: string) => void;
  onViewDetails: (groupId: string) => void;
}

export function StudyGroupCard({
  group,
  isJoined,
  onJoin,
  onLeave,
  onViewDetails,
}: StudyGroupCardProps) {
  const memberCount = group.memberIds.length;
  const isFull = memberCount >= group.maxMembers;
  const fillPercent = Math.min(
    100,
    Math.round((memberCount / Math.max(1, group.maxMembers)) * 100)
  );

  return (
    <article className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]">
      <div>
        {/* Top Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SubjectBadge label={group.subject} size="sm" />
          <StatusBadge status={group.studyMode} />
        </div>

        {/* Title & Description */}
        <h3 className="mt-3 text-base font-bold text-[var(--color-text-primary)]">
          {group.name}
        </h3>
        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          {group.description}
        </p>

        {/* Meta Info */}
        <div className="mt-4 space-y-1.5 text-xs text-[var(--color-text-muted)]">
          <div className="flex items-center gap-2">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
            <span className="truncate font-medium text-[var(--color-text-secondary)]">
              {group.nextSession || group.schedule}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
            <span className="truncate">{group.locationOrLink}</span>
          </div>
        </div>

        {/* Tags */}
        {group.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {group.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Capacity Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-text-secondary)]">
              <Users className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
              <span className="tabular-nums">
                {memberCount} / {group.maxMembers}
              </span>{' '}
              members
            </span>
            {isFull && !isJoined ? (
              <span className="font-semibold text-[var(--color-warning)]">Full</span>
            ) : isJoined ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-text-primary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />
                Joined
              </span>
            ) : (
              <span className="tabular-nums text-[var(--color-text-muted)]">
                {group.maxMembers - memberCount} spots left
              </span>
            )}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
            <div
              className={`h-full rounded-full transition-all ${
                isFull
                  ? 'bg-[var(--color-warning)]'
                  : isJoined
                    ? 'bg-[var(--color-accent)]'
                    : 'bg-[var(--color-primary)]'
              }`}
              style={{ width: `${fillPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
        <button
          type="button"
          onClick={() => onViewDetails(group.id)}
          className="flex-1 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          View details
        </button>

        {isJoined ? (
          <button
            type="button"
            onClick={() => onLeave(group.id)}
            className="flex-1 rounded-full border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-error-container)] transition-colors duration-[120ms] ease-out hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-error)]/30"
          >
            Leave group
          </button>
        ) : (
          <button
            type="button"
            disabled={isFull}
            onClick={() => onJoin(group.id)}
            className="flex-1 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--color-surface-container)] disabled:text-[var(--color-text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
          >
            {isFull ? 'Group full' : 'Join group'}
          </button>
        )}
      </div>
    </article>
  );
}
