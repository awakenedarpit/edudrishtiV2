import { Award, BookOpen, Star } from 'lucide-react';
import type { Student, TutorProfile } from '../../types';
import { AvailabilityIndicator, StatusBadge, SubjectBadge } from './Badge';

export interface TutorCardProps {
  tutor: TutorProfile;
  student: Student;
  isSelf?: boolean;
  onRequestTutoring: (tutor: TutorProfile, student: Student) => void;
  onViewProfile?: (student: Student) => void;
}

export function TutorCard({
  tutor,
  student,
  isSelf = false,
  onRequestTutoring,
  onViewProfile,
}: TutorCardProps) {
  return (
    <article className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]">
      <div>
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,rgba(154,208,255,0.45),rgba(199,210,254,0.55))] text-sm font-bold text-[var(--color-text-primary)] ring-1 ring-[var(--color-secondary)]/50">
              {student.avatarInitials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                  {student.name}
                </h3>
                {isSelf && (
                  <span className="rounded-full bg-[var(--color-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-secondary-container)]">
                    You
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-[var(--color-text-muted)]">
                {student.branch} ·{' '}
                <span className="tabular-nums">Semester {student.semester}</span>
              </p>
            </div>
          </div>

          <StatusBadge status={tutor.isAvailable ? 'Available' : 'Unavailable'} />
        </div>

        {/* Rating & Sessions */}
        <div className="mt-3.5 flex flex-wrap items-center gap-4 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-[var(--color-text-primary)]">
            <Star
              className="h-3.5 w-3.5 fill-[var(--color-warning)] text-[var(--color-warning)]"
              aria-hidden="true"
            />
            {tutor.rating.toFixed(1)}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--color-text-secondary)]">
            <Award className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
            <span className="tabular-nums">{tutor.sessionsCompleted}</span> sessions completed
          </span>
        </div>

        {/* Subjects */}
        <div className="mt-3.5">
          <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            Subjects tutored
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tutor.subjects.map((subject) => (
              <SubjectBadge key={subject} label={subject} size="sm" />
            ))}
          </div>
        </div>

        {/* Expertise */}
        {tutor.expertise.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tutor.expertise.slice(0, 3).map((item) => (
              <span
                key={item}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
              >
                {item}
              </span>
            ))}
          </div>
        )}

        {/* Note */}
        {tutor.hourlyNote && (
          <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[var(--color-text-muted)]">
            {tutor.hourlyNote}
          </p>
        )}

        {/* Availability */}
        <div className="mt-3.5 border-t border-[var(--color-border)] pt-3">
          <AvailabilityIndicator slots={tutor.availability} maxVisible={2} compact />
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
        {onViewProfile && (
          <button
            type="button"
            onClick={() => onViewProfile(student)}
            className="flex-1 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
          >
            View profile
          </button>
        )}

        <button
          type="button"
          disabled={isSelf || !tutor.isAvailable}
          onClick={() => onRequestTutoring(tutor, student)}
          className="flex-1 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--color-surface-container)] disabled:text-[var(--color-text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          {isSelf
            ? 'Your tutor profile'
            : tutor.isAvailable
              ? 'Request tutoring'
              : 'Currently unavailable'}
        </button>
      </div>
    </article>
  );
}
