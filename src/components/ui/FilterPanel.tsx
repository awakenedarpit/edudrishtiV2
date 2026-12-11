import type { ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';

export interface FilterPanelProps {
  title?: string;
  children: ReactNode;
  onReset?: () => void;
  activeCount?: number;
}

export function FilterPanel({
  title = 'Filters',
  children,
  onReset,
  activeCount = 0,
}: FilterPanelProps) {
  return (
    <section
      aria-label={title}
      className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal
            className="h-4 w-4 text-[var(--color-info)]"
            aria-hidden="true"
          />
          <h2 className="font-display text-base font-semibold text-[var(--color-text-primary)]">
            {title}
          </h2>
          {activeCount > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-primary)] px-1.5 tabular-nums text-[11px] font-semibold text-[var(--color-on-primary)]">
              {activeCount}
            </span>
          )}
        </div>

        {onReset && (
          <button
            type="button"
            onClick={onReset}
            disabled={activeCount === 0}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        )}
      </div>

      <div className="space-y-4">{children}</div>
    </section>
  );
}
