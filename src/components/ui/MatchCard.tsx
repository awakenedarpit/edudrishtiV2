import { Check, MessageSquare, Send, Sparkles, UserCheck, X } from 'lucide-react';
import type { MatchRecommendation, Student } from '../../types';
import { AvailabilityIndicator, StatusBadge, SubjectBadge } from './Badge';

export interface MatchCardProps {
  match: MatchRecommendation;
  student: Student;
  onAccept: (matchId: string) => void;
  onDecline: (matchId: string) => void;
  onRequest?: (matchId: string) => void;
  onPreviewProfile: (student: Student) => void;
  onMessage?: (studentId: string) => void;
}

export function MatchCard({
  match,
  student,
  onAccept,
  onDecline,
  onRequest,
  onPreviewProfile,
  onMessage,
}: MatchCardProps) {
  return (
    <article className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]">
      <div>
        {/* Top Banner: Sample Match Score + Status */}
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-secondary)]/45 bg-[linear-gradient(135deg,rgba(154,208,255,0.22),rgba(199,210,254,0.34))] px-3 py-2">
          <div className="flex items-center gap-2">
            <Sparkles
              className="h-4 w-4 shrink-0 text-[var(--color-text-primary)]"
              aria-hidden="true"
            />
            <span className="text-xs font-semibold text-[var(--color-text-primary)]">
              Sample match score:{' '}
              <span className="tabular-nums font-bold">
                {match.sampleCompatibilityScore}%
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Sample data
            </span>
            <StatusBadge status={match.status} />
          </div>
        </div>

        {/* Peer Header */}
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => onPreviewProfile(student)}
            className="flex min-w-0 items-center gap-3 text-left group focus:outline-none"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,rgba(154,208,255,0.45),rgba(199,210,254,0.55))] text-sm font-bold text-[var(--color-text-primary)] ring-1 ring-[var(--color-primary)]/40">
              {student.avatarInitials}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out group-hover:text-[var(--color-info)]">
                {student.name}
              </h3>
              <p className="text-xs font-medium text-[var(--color-text-muted)]">
                {student.branch} ·{' '}
                <span className="tabular-nums">Semester {student.semester}</span>
              </p>
            </div>
          </button>

          <StatusBadge status={student.studyMode} />
        </div>

        {/* Explanation */}
        <p className="mt-3 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          {match.matchReason}
        </p>

        {/* Overlap Breakdown */}
        <div className="mt-3.5 grid grid-cols-2 gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
          <div>
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
              <span>Subject overlap</span>
              <span className="tabular-nums font-semibold text-[var(--color-text-primary)]">
                {match.subjectOverlapScore}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
              <div
                className="h-full rounded-full bg-[var(--color-primary)]"
                style={{ width: `${Math.min(100, match.subjectOverlapScore)}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
              <span>Availability fit</span>
              <span className="tabular-nums font-semibold text-[var(--color-text-primary)]">
                {match.availabilityOverlapScore}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
              <div
                className="h-full rounded-full bg-[var(--color-accent)]"
                style={{ width: `${Math.min(100, match.availabilityOverlapScore)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Shared Subjects */}
        {match.sharedSubjects.length > 0 && (
          <div className="mt-3.5">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Shared subjects
            </p>
            <div className="flex flex-wrap gap-1.5">
              {match.sharedSubjects.map((subject) => (
                <SubjectBadge key={subject} label={subject} size="sm" />
              ))}
            </div>
          </div>
        )}

        {/* Matching Availability */}
        <div className="mt-3.5 border-t border-[var(--color-border)] pt-3">
          <AvailabilityIndicator
            slots={match.matchingAvailability}
            maxVisible={2}
            compact
          />
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
        <button
          type="button"
          onClick={() => onPreviewProfile(student)}
          className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          Preview profile
        </button>

        {match.status === 'Recommended' && (
          <>
            {onRequest ? (
              <button
                type="button"
                onClick={() => onRequest(match.id)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Request match
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onAccept(match.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Accept
            </button>
            <button
              type="button"
              onClick={() => onDecline(match.id)}
              aria-label={`Decline match with ${student.name}`}
              title="Decline match"
              className="inline-flex items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] p-2 text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-error)]/40 hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-error)]/30"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </>
        )}

        {match.status === 'Pending' && (
          <>
            <button
              type="button"
              onClick={() => onAccept(match.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Accept match
            </button>
            <button
              type="button"
              onClick={() => onDecline(match.id)}
              className="inline-flex items-center justify-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-error)]/40 hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-error)]/30"
            >
              Decline
            </button>
          </>
        )}

        {match.status === 'Connected' && onMessage && (
          <button
            type="button"
            onClick={() => onMessage(student.id)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Message
          </button>
        )}
      </div>
    </article>
  );
}
