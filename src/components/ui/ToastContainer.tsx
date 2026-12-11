import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import type { ToastType } from '../../types';

const TOAST_STYLES: Record<
  ToastType,
  { container: string; iconWrap: string; Icon: typeof Info }
> = {
  success: {
    container: 'border-[var(--color-accent)]/60 bg-[var(--color-bg-surface)]',
    iconWrap: 'bg-[var(--color-accent)] text-[#0F172A]',
    Icon: CheckCircle2,
  },
  info: {
    container: 'border-[var(--color-primary)]/70 bg-[var(--color-bg-surface)]',
    iconWrap: 'bg-[var(--color-primary)] text-[var(--color-on-primary)]',
    Icon: Info,
  },
  warning: {
    container: 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)]',
    iconWrap: 'bg-[var(--color-bg-surface)] text-[var(--color-warning)]',
    Icon: AlertTriangle,
  },
  error: {
    container: 'border-[var(--color-error)]/40 bg-[var(--color-bg-surface)]',
    iconWrap: 'bg-[var(--color-error-container)] text-[var(--color-error)]',
    Icon: AlertCircle,
  },
};

export function ToastContainer() {
  const { toasts, dismissToast } = useAppContext();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2.5 pl-4 sm:bottom-6 sm:right-6 sm:pl-0"
    >
      {toasts.map((toast) => {
        const { container, iconWrap, Icon } = TOAST_STYLES[toast.type];
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-[var(--radius-card)] border p-3.5 shadow-[var(--shadow-elevated)] transition-all ${container}`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${iconWrap}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <p className="flex-1 pt-0.5 text-sm font-medium text-[var(--color-text-primary)]">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
