import { Check, GraduationCap, MessageSquare, UserPlus } from 'lucide-react';
import type { Student } from '../../types';
import { AvailabilityIndicator, StatusBadge, SubjectBadge } from './Badge';

export interface StudentCardProps {
  student: Student;
  isConnected: boolean;
  onViewProfile: (student: Student) => void;
  onConnect: (studentId: string) => void;
  onMessage?: (studentId: string) => void;
}

export function StudentCard({
  student,
  isConnected,
  onViewProfile,
  onConnect,
  onMessage,
}: StudentCardProps) {
  const visibleSubjects = student.subjects.slice(0, 3);
  const extraSubjects = student.subjects.length - visibleSubjects.length;

  return (
    <article className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]">
      <div>
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,rgba(154,208,255,0.45),rgba(199,210,254,0.55))] text-sm font-bold text-[var(--color-text-primary)] ring-1 ring-[var(--color-primary)]/40">
              {student.avatarInitials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                  {student.name}
                </h3>
                {student.isTutor && (
                  <span
                    title="Peer tutor"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-tertiary-container)]"
                  >
                    <GraduationCap className="h-3 w-3" aria-hidden="true" />
                    Tutor
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-[var(--color-text-muted)]">
                {student.branch} ·{' '}
                <span className="tabular-nums">Semester {student.semester}</span>
                {student.gpa ? (
                  <span className="tabular-nums"> · GPA {student.gpa}</span>
                ) : (
                  ''
                )}
              </p>
            </div>
          </div>

          <StatusBadge status={student.studyMode} />
        </div>

        {/* Bio */}
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-[var(--color-text-secondary)]">
          {student.bio}
        </p>

        {/* Subjects */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          {visibleSubjects.map((subject) => (
            <SubjectBadge key={subject} label={subject} size="sm" />
          ))}
          {extraSubjects > 0 && (
            <span className="tabular-nums text-xs font-medium text-[var(--color-text-muted)]">
              +{extraSubjects} more
            </span>
          )}
        </div>

        {/* Availability */}
        <div className="mt-3.5 border-t border-[var(--color-border)] pt-3">
          <AvailabilityIndicator
            slots={student.availabilitySlots}
            maxVisible={2}
            compact
          />
        </div>
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
        <button
          type="button"
          onClick={() => onViewProfile(student)}
          className="flex-1 rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          View profile
        </button>

        {isConnected ? (
          onMessage ? (
            <button
              type="button"
              onClick={() => onMessage(student.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              Message
            </button>
          ) : (
            <span className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--color-on-tertiary-container)]">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Connected
            </span>
          )
        ) : (
          <button
            type="button"
            onClick={() => onConnect(student.id)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Connect
          </button>
        )}

        {!isConnected && onMessage && (
          <button
            type="button"
            onClick={() => onMessage(student.id)}
            aria-label={`Message ${student.name}`}
            title={`Message ${student.name}`}
            className="inline-flex items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2 text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}
