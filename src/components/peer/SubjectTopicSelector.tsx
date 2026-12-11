import { useEffect, useState, type KeyboardEvent } from 'react';
import { Loader2, Plus, Sparkles, X } from 'lucide-react';
import type { SubjectTopicItem } from '../../types';
import { addUniqueTokens, parseTopicTokens } from './peerUtils';

export interface SubjectTopicSelectorProps {
  inputId?: string;
  label?: string;
  required?: boolean;
  subjectId?: string | null;
  availableCatalogTopics: SubjectTopicItem[];
  loadingCatalogTopics?: boolean;
  selectedTopicIds: string[];
  selectedTopics: string[];
  onChange: (nextTopicIds: string[], nextTopics: string[]) => void;
  placeholder?: string;
  compact?: boolean;
}

/**
 * Reusable topic selector combining Neon `subject_topics` catalog chips
 * with custom comma/Enter topic entry.
 */
export function SubjectTopicSelector({
  inputId,
  label,
  required = false,
  subjectId,
  availableCatalogTopics,
  loadingCatalogTopics = false,
  selectedTopicIds,
  selectedTopics,
  onChange,
  placeholder = 'Type a custom topic (e.g. Binary Trees, Normalization) and press Enter',
  compact = false,
}: SubjectTopicSelectorProps) {
  const [draft, setDraft] = useState('');

  const handleToggleCatalogTopic = (topicItem: SubjectTopicItem) => {
    const isIdSelected = selectedTopicIds.includes(topicItem.id);
    const isNameSelected = selectedTopics.some(
      (t) => t.toLowerCase() === topicItem.name.toLowerCase()
    );

    if (isIdSelected || isNameSelected) {
      onChange(
        selectedTopicIds.filter((id) => id !== topicItem.id),
        selectedTopics.filter(
          (t) => t.toLowerCase() !== topicItem.name.toLowerCase()
        )
      );
    } else {
      onChange(
        Array.from(new Set([...selectedTopicIds, topicItem.id])),
        addUniqueTokens(selectedTopics, [topicItem.name])
      );
    }
  };

  const commitDraft = () => {
    const tokens = parseTopicTokens(draft);
    if (tokens.length === 0) return;

    let nextIds = [...selectedTopicIds];
    for (const token of tokens) {
      const matched = availableCatalogTopics.find(
        (item) =>
          item.name.toLowerCase() === token.toLowerCase() ||
          item.aliases.some((a) => a.toLowerCase() === token.toLowerCase())
      );
      if (matched && !nextIds.includes(matched.id)) {
        nextIds = [...nextIds, matched.id];
      }
    }

    const nextTopics = addUniqueTokens(selectedTopics, tokens);
    setDraft('');
    onChange(nextIds, nextTopics);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commitDraft();
    }
  };

  const handleRemoveSelectedTopic = (topicName: string) => {
    const matched = availableCatalogTopics.find(
      (item) => item.name.toLowerCase() === topicName.toLowerCase()
    );
    onChange(
      matched
        ? selectedTopicIds.filter((id) => id !== matched.id)
        : selectedTopicIds,
      selectedTopics.filter((t) => t.toLowerCase() !== topicName.toLowerCase())
    );
  };

  // Clear draft automatically when subject changes? Keep draft harmlessly.
  useEffect(() => {
    // No-op: ensures subjectId prop stays acknowledged without resetting user typing.
  }, [subjectId]);

  return (
    <div className="space-y-2.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-semibold text-[var(--color-text-primary)]"
        >
          {label} {required && <span className="text-[var(--color-error)]">*</span>}
        </label>
      )}

      {/* Catalog Topic Chips */}
      {subjectId && (
        <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)]/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text-muted)]">
              <Sparkles className="h-3 w-3 text-[var(--color-info)]" aria-hidden="true" />
              <span>Catalog Topics (click to select)</span>
            </span>
            {loadingCatalogTopics && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                Loading...
              </span>
            )}
          </div>

          {availableCatalogTopics.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {availableCatalogTopics.map((topicItem) => {
                const active =
                  selectedTopicIds.includes(topicItem.id) ||
                  selectedTopics.some(
                    (t) => t.toLowerCase() === topicItem.name.toLowerCase()
                  );
                return (
                  <button
                    key={topicItem.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleCatalogTopic(topicItem)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
                    }`}
                  >
                    {topicItem.name}
                  </button>
                );
              })}
            </div>
          ) : (
            !loadingCatalogTopics && (
              <p className="text-[11px] text-[var(--color-text-muted)]">
                No pre-seeded catalog topics for this subject yet — add custom topics below.
              </p>
            )
          )}
        </div>
      )}

      {/* Custom Topic Input */}
      <div className="flex gap-2">
        <input
          id={inputId}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={commitDraft}
          placeholder={placeholder}
          className={`flex-1 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
            compact ? 'py-1.5 text-xs' : 'py-2 text-sm'
          }`}
        />
        <button
          type="button"
          onClick={commitDraft}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      {/* Selected Topic Chips */}
      {selectedTopics.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedTopics.map((topic) => (
            <span
              key={topic}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3 py-1 text-xs font-medium text-[var(--color-on-primary-container)]"
            >
              <span>{topic}</span>
              <button
                type="button"
                aria-label={`Remove ${topic}`}
                onClick={() => handleRemoveSelectedTopic(topic)}
                className="rounded-full p-0.5 hover:bg-[var(--color-bg-surface)]/70 cursor-pointer"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
