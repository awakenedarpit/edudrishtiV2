import { useState, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { Info, X } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import type { PortalType } from '../../types';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';

export interface AppLayoutProps {
  portal?: PortalType;
  children?: ReactNode;
}

export function AppLayout({ portal, children }: AppLayoutProps) {
  const { currentUser, isSandboxMode } = useAppContext();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sandboxBannerDismissed, setSandboxBannerDismissed] = useState(false);

  const activePortal: PortalType =
    portal ??
    (currentUser.role === 'ADMIN' || currentUser.role === 'SUPER_ADMIN'
      ? 'admin'
      : 'student');

  return (
    <div className="flex min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      <Sidebar
        portal={activePortal}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopNav
          portal={activePortal}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl space-y-5">
            {isSandboxMode && !sandboxBannerDismissed && (
              <div
                role="status"
                className="flex items-start justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-primary)]/40 bg-[var(--color-primary-container)] px-4 py-3 text-xs sm:text-sm text-[var(--color-on-primary-container)] shadow-[var(--shadow-xs)]"
              >
                <div className="flex items-start gap-2.5">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]"
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">
                    <span className="font-semibold">Local Demo Sandbox</span> — AWS
                    infrastructure (Cognito, API Gateway, DynamoDB, S3, SES) is not yet
                    configured in <code className="font-mono-meta">.env</code>. Changes
                    apply to this browser session only.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSandboxBannerDismissed(true)}
                  aria-label="Dismiss sandbox notice"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-bg-surface)]/70 hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {children ?? <Outlet />}
          </div>
        </main>
      </div>
    </div>
  );
}
