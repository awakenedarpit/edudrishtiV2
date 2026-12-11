export interface LoadingStateProps {
  count?: number;
  variant?: 'cards' | 'list' | 'detail';
}

export function LoadingState({ count = 3, variant = 'cards' }: LoadingStateProps) {
  const items = Array.from({ length: Math.max(1, count) }, (_, idx) => idx);

  if (variant === 'detail') {
    return (
      <div
        className="space-y-5 animate-pulse"
        role="status"
        aria-label="Loading details"
      >
        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2.5">
              <div className="h-4 w-28 rounded bg-[var(--color-surface-container)]" />
              <div className="h-7 w-64 rounded bg-[var(--color-surface-container)]" />
              <div className="h-4 w-48 rounded bg-[var(--color-surface-container)]" />
            </div>
            <div className="h-10 w-32 rounded-full bg-[var(--color-surface-container)]" />
          </div>
          <div className="mt-6 space-y-2">
            <div className="h-3.5 w-full rounded bg-[var(--color-surface-container)]" />
            <div className="h-3.5 w-5/6 rounded bg-[var(--color-surface-container)]" />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-44 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
            <div className="h-4 w-36 rounded bg-[var(--color-surface-container)]" />
            <div className="mt-4 space-y-2.5">
              <div className="h-3.5 w-full rounded bg-[var(--color-surface-container)]" />
              <div className="h-3.5 w-4/5 rounded bg-[var(--color-surface-container)]" />
              <div className="h-3.5 w-2/3 rounded bg-[var(--color-surface-container)]" />
            </div>
          </div>
          <div className="h-44 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
            <div className="h-4 w-36 rounded bg-[var(--color-surface-container)]" />
            <div className="mt-4 space-y-2.5">
              <div className="h-3.5 w-full rounded bg-[var(--color-surface-container)]" />
              <div className="h-3.5 w-3/4 rounded bg-[var(--color-surface-container)]" />
              <div className="h-3.5 w-1/2 rounded bg-[var(--color-surface-container)]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div className="space-y-3 animate-pulse" role="status" aria-label="Loading items">
        {items.map((idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center gap-3.5 flex-1">
              <div className="h-10 w-10 shrink-0 rounded-full bg-[var(--color-surface-container)]" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 rounded bg-[var(--color-surface-container)]" />
                <div className="h-3 w-3/4 rounded bg-[var(--color-surface-container)]" />
              </div>
            </div>
            <div className="h-8 w-24 rounded-full bg-[var(--color-surface-container)]" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 animate-pulse"
      role="status"
      aria-label="Loading cards"
    >
      {items.map((idx) => (
        <div
          key={idx}
          className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 rounded-full bg-[var(--color-surface-container)]" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-32 rounded bg-[var(--color-surface-container)]" />
              <div className="h-3 w-24 rounded bg-[var(--color-surface-container)]" />
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <div className="h-3 w-full rounded bg-[var(--color-surface-container)]" />
            <div className="h-3 w-4/5 rounded bg-[var(--color-surface-container)]" />
          </div>
          <div className="mt-4 flex gap-2">
            <div className="h-6 w-20 rounded-full bg-[var(--color-surface-container)]" />
            <div className="h-6 w-24 rounded-full bg-[var(--color-surface-container)]" />
          </div>
          <div className="mt-5 flex gap-2 border-t border-[var(--color-border)] pt-3.5">
            <div className="h-9 flex-1 rounded-full bg-[var(--color-surface-container)]" />
            <div className="h-9 flex-1 rounded-full bg-[var(--color-surface-container)]" />
          </div>
        </div>
      ))}
    </div>
  );
}
