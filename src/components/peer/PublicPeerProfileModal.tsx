import { AlertCircle, Clock } from 'lucide-react';
import type { PublicPeerProfile } from '../../types';
import { EmptyState, LoadingState, Modal, StatusBadge, SubjectBadge } from '../ui';
import { formatSlotLabel } from './peerUtils';

export interface PublicPeerProfileModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  profile: PublicPeerProfile | null;
  onClose: () => void;
}

/**
 * Privacy-safe modal displaying another student's public peer profile.
 */
export function PublicPeerProfileModal({
  isOpen,
  loading,
  error,
  profile,
  onClose,
}: PublicPeerProfileModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={profile?.displayName ?? 'Peer Profile'}
      subtitle={
        profile
          ? [
              profile.branch,
              profile.semester ? `Semester ${profile.semester}` : null,
              profile.currentKnowledgeLevel
                ? `Level: ${profile.currentKnowledgeLevel}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
      maxWidth="lg"
    >
      {loading ? (
        <LoadingState count={1} variant="detail" />
      ) : error ? (
        <EmptyState
          icon={<AlertCircle className="h-6 w-6" />}
          title="Unable to load peer profile"
          description={error}
        />
      ) : profile ? (
        <div className="space-y-4">
          {(profile.learningIntro || profile.bio) && (
            <p className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3.5 text-sm leading-relaxed text-[var(--color-text-secondary)]">
              {profile.learningIntro || profile.bio}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Formats &amp; Languages
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {profile.preferredFormats.map((fmt) => (
                  <StatusBadge key={fmt} status={fmt} />
                ))}
                {profile.languages.map((lang) => (
                  <SubjectBadge key={lang} label={lang} size="sm" active={false} />
                ))}
              </div>
            </div>

            <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Preferred Learning Methods
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {profile.preferredLearningMethods.length > 0 ? (
                  profile.preferredLearningMethods.map((m) => (
                    <SubjectBadge key={m} label={m} size="sm" />
                  ))
                ) : (
                  <span className="text-xs text-[var(--color-text-muted)]">
                    Not specified
                  </span>
                )}
              </div>
            </div>
          </div>

          {profile.teachTopics.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Subjects &amp; Topics Offered
              </p>
              <div className="space-y-2">
                {profile.teachTopics.map((entry, idx) => (
                  <div
                    key={`${entry.subjectName}-${idx}`}
                    className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                        {entry.subjectCode ? `${entry.subjectCode} · ` : ''}
                        {entry.subjectName}
                      </span>
                      {entry.maxTeachLevel && (
                        <SubjectBadge
                          label={`Up to ${entry.maxTeachLevel}`}
                          size="sm"
                        />
                      )}
                    </div>
                    {entry.topics.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {entry.topics.map((topic) => (
                          <SubjectBadge
                            key={topic}
                            label={topic}
                            size="sm"
                            active={false}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {profile.learnTopics && profile.learnTopics.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Topics Interested in Learning
              </p>
              <div className="flex flex-wrap gap-1.5">
                {profile.learnTopics.map((topic) => (
                  <SubjectBadge key={topic} label={topic} size="sm" active={false} />
                ))}
              </div>
            </div>
          )}

          {profile.availabilitySlots.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Weekly Availability
              </p>
              <div className="flex flex-wrap gap-1.5">
                {profile.availabilitySlots.map((slot, idx) => (
                  <span
                    key={`${slot.dayOfWeek}-${slot.startMinute}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs tabular-nums text-[var(--color-text-secondary)]"
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {formatSlotLabel(slot)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
