import { useState, type FormEvent } from 'react';
import { Check, Loader2, Star } from 'lucide-react';
import { Modal } from '../ui';
import type { SubmitCollaborationFeedbackPayload } from '../../types';

const HELPFULNESS_TAG_OPTIONS = [
  'Clear explanations',
  'Well prepared',
  'Punctual',
  'Patient & supportive',
  'Practical examples',
  'Great discussion',
  'Helpful resources',
] as const;

export interface FeedbackFormProps {
  peerDisplayName: string;
  isSubmitting: boolean;
  onSubmit: (payload: SubmitCollaborationFeedbackPayload) => Promise<void>;
  formId?: string;
  hideSubmitButton?: boolean;
}

export function FeedbackForm({
  peerDisplayName,
  isSubmitting,
  onSubmit,
  formId = 'collaboration-feedback-form',
  hideSubmitButton = false,
}: FeedbackFormProps) {
  const [rating, setRating] = useState<number>(5);
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);
  const [attended, setAttended] = useState<boolean>(true);
  const [helpfulnessTags, setHelpfulnessTags] = useState<string[]>([]);
  const [comment, setComment] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const toggleTag = (tag: string) => {
    setHelpfulnessTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (rating < 1 || rating > 5) {
      setError('Please select a rating between 1 and 5 stars.');
      return;
    }

    await onSubmit({
      rating,
      attended,
      helpfulnessTags,
      comment: comment.trim() || undefined,
    });
  };

  const activeStar = hoveredRating ?? rating;

  return (
    <form
      id={formId}
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-4"
    >
      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)]/70 px-3 py-2 text-xs font-medium text-[var(--color-on-error-container)]"
        >
          {error}
        </div>
      )}

      <div>
        <p className="mb-2 text-xs font-semibold text-[var(--color-text-primary)]">
          How helpful was collaborating with {peerDisplayName}?
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {[1, 2, 3, 4, 5].map((value) => {
            const filled = value <= activeStar;
            return (
              <button
                key={value}
                type="button"
                aria-label={`Rate ${value} out of 5 stars`}
                aria-pressed={rating === value}
                onMouseEnter={() => setHoveredRating(value)}
                onMouseLeave={() => setHoveredRating(null)}
                onClick={() => setRating(value)}
                className="rounded-full p-1 transition-transform duration-[120ms] hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
              >
                <Star
                  className={`h-6 w-6 transition-colors ${
                    filled
                      ? 'fill-[var(--color-warning)] text-[var(--color-warning)]'
                      : 'text-[var(--color-border-strong)]'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
          <span className="ml-2 text-xs font-semibold tabular-nums text-[var(--color-text-secondary)]">
            {rating} / 5
          </span>
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2.5">
        <input
          type="checkbox"
          checked={attended}
          onChange={(e) => setAttended(e.target.checked)}
          className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-accent)]"
        />
        <span className="text-xs font-medium text-[var(--color-text-primary)]">
          We attended and completed our planned study session(s)
        </span>
      </label>

      <div>
        <p className="mb-2 text-xs font-semibold text-[var(--color-text-primary)]">
          What stood out? (select all that apply)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {HELPFULNESS_TAG_OPTIONS.map((tag) => {
            const selected = helpfulnessTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleTag(tag)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-[120ms] cursor-pointer ${
                  selected
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)]'
                    : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor={`${formId}-comment`}
          className="mb-1.5 block text-xs font-semibold text-[var(--color-text-primary)]"
        >
          Reflection / Feedback Comment (optional)
        </label>
        <textarea
          id={`${formId}-comment`}
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Share constructive feedback about your collaboration experience..."
          className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
        />
      </div>

      {!hideSubmitButton && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-5 py-2 text-xs font-semibold text-[var(--color-on-tertiary)] shadow-[var(--shadow-xs)] hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Submit Feedback</span>
          </button>
        </div>
      )}
    </form>
  );
}

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  peerDisplayName: string;
  isSubmitting: boolean;
  onSubmit: (payload: SubmitCollaborationFeedbackPayload) => Promise<void>;
}

export function FeedbackModal({
  isOpen,
  onClose,
  peerDisplayName,
  isSubmitting,
  onSubmit,
}: FeedbackModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Submit Collaboration Feedback"
      subtitle={`Share your experience collaborating with ${peerDisplayName}`}
      maxWidth="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="modal-collaboration-feedback-form"
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Submit Feedback</span>
          </button>
        </>
      }
    >
      <FeedbackForm
        formId="modal-collaboration-feedback-form"
        peerDisplayName={peerDisplayName}
        isSubmitting={isSubmitting}
        onSubmit={onSubmit}
        hideSubmitButton
      />
    </Modal>
  );
}
