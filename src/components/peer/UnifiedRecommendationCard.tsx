import {
  ArrowLeftRight,
  Ban,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  GraduationCap,
  Send,
  Sparkles,
} from 'lucide-react';
import type { PeerRecommendationItem } from '../../types';
import { SubjectBadge } from '../ui';
import {
  BAND_BADGE_CLASSES,
  MATCH_STATUS_BADGE_CLASSES,
  formatCriterionLabel,
  getInitials,
} from './peerUtils';

export interface UnifiedRecommendationCardProps {
  candidate: PeerRecommendationItem;
  context?: 'learning' | 'teaching';
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onViewProfile: (candidateId: string) => void;
  onRequestMatch: (candidate: PeerRecommendationItem) => void;
  onBlockPeer?: (candidate: PeerRecommendationItem) => void;
  actionLabel?: string;
}

/**
 * Shared explainable recommendation card used across Smart Peer Connect
 * and Peer-to-Teach, supporting both DIRECT and RECIPROCAL matches.
 */
export function UnifiedRecommendationCard({
  candidate,
  context = 'learning',
  isExpanded = false,
  onToggleExpand,
  onViewProfile,
  onRequestMatch,
  onBlockPeer,
  actionLabel = 'Request Match',
}: UnifiedRecommendationCardProps) {
  const isReciprocal = candidate.recommendationType === 'RECIPROCAL';
  const alreadyRequested = Boolean(
    candidate.existingMatchStatus &&
      candidate.existingMatchStatus !== 'Declined' &&
      candidate.existingMatchStatus !== 'Cancelled' &&
      candidate.existingMatchStatus !== 'Expired'
  );

  const canTeachList =
    candidate.candidateCanTeach && candidate.candidateCanTeach.length > 0
      ? candidate.candidateCanTeach
      : context === 'learning'
        ? candidate.matchedTopics
        : [];

  const wantsLearnList =
    candidate.candidateWantsToLearn && candidate.candidateWantsToLearn.length > 0
      ? candidate.candidateWantsToLearn
      : context === 'teaching'
        ? candidate.matchedTopics
        : [];

  return (
    <article
      className={`flex flex-col justify-between rounded-[var(--radius-card)] border bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors hover:border-[var(--color-border-strong)] ${
        isReciprocal
          ? 'border-[var(--color-secondary)]/70'
          : 'border-[var(--color-border)]'
      }`}
    >
      <div>
        {/* Score & Compatibility Band */}
        <div
          className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border px-3 py-2 ${
            isReciprocal
              ? 'border-[var(--color-secondary)]/55 bg-[linear-gradient(135deg,rgba(199,210,254,0.34),rgba(154,208,255,0.28))]'
              : 'border-[var(--color-secondary)]/45 bg-[linear-gradient(135deg,rgba(154,208,255,0.22),rgba(199,210,254,0.34))]'
          }`}
        >
          <div className="flex items-center gap-2">
            {isReciprocal ? (
              <ArrowLeftRight
                className="h-4 w-4 shrink-0 text-[var(--color-on-secondary-container)]"
                aria-hidden="true"
              />
            ) : (
              <Sparkles
                className="h-4 w-4 shrink-0 text-[var(--color-text-primary)]"
                aria-hidden="true"
              />
            )}
            <span className="text-xs font-semibold text-[var(--color-text-primary)]">
              Compatibility:{' '}
              <span className="tabular-nums font-bold">{candidate.score}%</span>
            </span>
          </div>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${BAND_BADGE_CLASSES[candidate.band]}`}
          >
            {candidate.band}
          </span>
        </div>

        {/* Distinct Reciprocal Mutual Learning Badge & Bidirectional Breakdown */}
        {isReciprocal && (
          <div className="mb-3 rounded-[var(--radius-input)] border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)]/45 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-secondary)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--color-on-secondary)]">
                <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                <span>Reciprocal Mutual Learning</span>
              </span>
              {(candidate.forwardScore !== undefined ||
                candidate.reverseScore !== undefined) && (
                <div className="flex items-center gap-2 text-[11px] font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                  {candidate.forwardScore !== undefined && (
                    <span>They teach: {candidate.forwardScore}%</span>
                  )}
                  {candidate.reverseScore !== undefined && (
                    <span>· You teach: {candidate.reverseScore}%</span>
                  )}
                </div>
              )}
            </div>

            {candidate.reciprocalSummary && (
              <div className="mt-2 space-y-1 text-[11px] text-[var(--color-text-secondary)]">
                {candidate.reciprocalSummary.theyTeachYou.length > 0 && (
                  <p>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      They teach you:
                    </span>{' '}
                    {candidate.reciprocalSummary.theyTeachYou.join(', ')}
                  </p>
                )}
                {candidate.reciprocalSummary.youTeachThem.length > 0 && (
                  <p>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      You teach them:
                    </span>{' '}
                    {candidate.reciprocalSummary.youTeachThem.join(', ')}
                  </p>
                )}
              </div>
            )}
            <p className="mt-1.5 text-[10px] text-[var(--color-text-muted)]">
              Requires explicit match request &amp; peer acceptance — no automatic pairing.
            </p>
          </div>
        )}

        {/* Privacy-Safe Identity */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,rgba(154,208,255,0.45),rgba(199,210,254,0.55))] text-sm font-bold text-[var(--color-text-primary)] ring-1 ring-[var(--color-primary)]/40">
              {getInitials(candidate.displayName)}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-[var(--color-text-primary)]">
                {candidate.displayName}
              </h3>
              {(candidate.branch || candidate.semester) && (
                <p className="text-xs font-medium text-[var(--color-text-muted)]">
                  {[
                    candidate.branch,
                    candidate.semester ? `Semester ${candidate.semester}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>

          {candidate.existingMatchStatus && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${MATCH_STATUS_BADGE_CLASSES[candidate.existingMatchStatus]}`}
            >
              {candidate.existingMatchStatus}
            </span>
          )}
        </div>

        {/* Availability Overlap Summary */}
        <div className="mt-3.5 flex items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
          <Clock
            className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]"
            aria-hidden="true"
          />
          <span>{candidate.overlapSummary}</span>
        </div>

        {/* What Peer Can Teach / Wants to Learn */}
        {(canTeachList.length > 0 || wantsLearnList.length > 0) && (
          <div className="mt-3 space-y-2 rounded-[var(--radius-input)] border border-[var(--color-border)]/70 bg-[var(--color-bg-subtle)]/60 p-2.5">
            {canTeachList.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text-muted)]">
                  <GraduationCap className="h-3 w-3" aria-hidden="true" />
                  <span>Peer Can Teach</span>
                </p>
                <div className="flex flex-wrap gap-1">
                  {canTeachList.slice(0, 6).map((topic) => (
                    <SubjectBadge key={`teach-${topic}`} label={topic} size="sm" />
                  ))}
                </div>
              </div>
            )}

            {wantsLearnList.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text-muted)]">
                  <BookOpen className="h-3 w-3" aria-hidden="true" />
                  <span>Peer Wants to Learn</span>
                </p>
                <div className="flex flex-wrap gap-1">
                  {wantsLearnList.slice(0, 6).map((topic) => (
                    <SubjectBadge
                      key={`learn-${topic}`}
                      label={topic}
                      size="sm"
                      active={false}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Matched & Related Topics */}
        {(candidate.matchedTopics.length > 0 ||
          candidate.relatedTopicsMatched.length > 0) && (
          <div className="mt-3.5">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Shared &amp; Related Topics
            </p>
            <div className="flex flex-wrap gap-1.5">
              {candidate.matchedTopics.map((topic) => (
                <SubjectBadge key={`exact-${topic}`} label={topic} size="sm" />
              ))}
              {candidate.relatedTopicsMatched.map((topic) => (
                <SubjectBadge
                  key={`rel-${topic}`}
                  label={`${topic} (related)`}
                  size="sm"
                  active={false}
                />
              ))}
            </div>
          </div>
        )}

        {/* Reasons */}
        {candidate.reasons.length > 0 && (
          <div className="mt-3.5 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Why you match
            </p>
            <ul className="space-y-1">
              {candidate.reasons.slice(0, 3).map((reason) => (
                <li
                  key={reason}
                  className="flex items-start gap-1.5 text-xs text-[var(--color-text-secondary)]"
                >
                  <CheckCircle2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-success)]"
                    aria-hidden="true"
                  />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Limitations */}
        {candidate.limitations.length > 0 && (
          <div className="mt-3 rounded-[var(--radius-input)] border border-[var(--color-warning)]/25 bg-[var(--color-warning-soft)]/60 px-3 py-2">
            <p className="text-[11px] font-semibold text-[var(--color-warning)]">
              Notes / Limitations
            </p>
            <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--color-text-secondary)]">
              {candidate.limitations.map((note) => (
                <li key={note}>• {note}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Score Breakdown Toggle */}
        {onToggleExpand && (
          <div className="mt-3">
            <button
              type="button"
              onClick={onToggleExpand}
              className="text-[11px] font-semibold text-[var(--color-info)] hover:underline cursor-pointer"
            >
              {isExpanded ? 'Hide score breakdown' : 'View score breakdown'}
            </button>

            {isExpanded && (
              <div className="mt-2 grid grid-cols-2 gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2.5 text-[11px]">
                {Object.entries(candidate.criterionScores).map(([key, val]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-1"
                  >
                    <span className="truncate text-[var(--color-text-muted)]">
                      {formatCriterionLabel(key)}
                    </span>
                    <span className="tabular-nums font-semibold text-[var(--color-text-primary)]">
                      {val !== null ? `${val}%` : 'N/A'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3.5">
        <button
          type="button"
          onClick={() => onViewProfile(candidate.candidateId)}
          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>View Profile</span>
        </button>

        <button
          type="button"
          disabled={alreadyRequested}
          onClick={() => onRequestMatch(candidate)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {alreadyRequested ? candidate.existingMatchStatus : actionLabel}
          </span>
        </button>

        {onBlockPeer && (
          <button
            type="button"
            title="Block peer from recommendations"
            aria-label={`Block ${candidate.displayName}`}
            onClick={() => onBlockPeer(candidate)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)] hover:border-[var(--color-error)]/40 hover:bg-[var(--color-error-container)] hover:text-[var(--color-error)] cursor-pointer"
          >
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}
