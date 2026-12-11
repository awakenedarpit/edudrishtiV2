import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Ban,
  GraduationCap,
  LogOut,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  UserCog,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAppContext } from '../../context/AppContext';
import type { PortalType, UserRole } from '../../types';

export interface UnauthorizedPortalScreenProps {
  requiredPortal?: PortalType;
  actualRole?: UserRole;
  message?: string;
}

export interface AccountDeactivatedScreenProps {
  message?: string;
}

function getPortalLabel(portal?: PortalType): string {
  switch (portal) {
    case 'super_admin':
      return 'Super Admin Portal';
    case 'admin':
      return 'Portal Administrator Portal';
    case 'student':
      return 'Student Portal';
    default:
      return 'Requested Portal';
  }
}

function getRoleLabel(role?: UserRole): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'ADMIN':
      return 'Portal Administrator';
    case 'STUDENT':
      return 'Student';
    default:
      return 'Unknown Role';
  }
}

function getDashboardPathForRole(role?: UserRole): string {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') {
    return '/admin/dashboard';
  }
  return '/student/dashboard';
}

function getLoginPathForPortal(portal?: PortalType | null): string {
  switch (portal) {
    case 'super_admin':
      return '/super-admin/login';
    case 'admin':
      return '/admin/login';
    case 'student':
    default:
      return '/login';
  }
}

function getAuthorizedLoginPathForRole(role?: UserRole): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return '/super-admin/login';
    case 'ADMIN':
      return '/admin/login';
    case 'STUDENT':
    default:
      return '/login';
  }
}

export function UnauthorizedPortalScreen({
  requiredPortal,
  actualRole,
  message,
}: UnauthorizedPortalScreenProps) {
  const navigate = useNavigate();
  const {
    portalUnauthorized,
    isAuthenticated,
    currentUser,
    clearAuthStatusErrors,
    logout,
    theme,
    toggleTheme,
  } = useAppContext();

  const resolvedPortal = requiredPortal ?? portalUnauthorized?.requiredPortal;
  const resolvedRole =
    actualRole ??
    portalUnauthorized?.actualRole ??
    (isAuthenticated ? currentUser.role : undefined);
  const resolvedMessage =
    message ??
    portalUnauthorized?.message ??
    'Your account role does not have authorization to access this portal.';

  const handleGoToDashboard = () => {
    clearAuthStatusErrors();
    navigate(getDashboardPathForRole(resolvedRole), { replace: true });
  };

  const handleGoToAuthorizedPortal = () => {
    clearAuthStatusErrors();
    navigate(getAuthorizedLoginPathForRole(resolvedRole), { replace: true });
  };

  const handleSignOutAndSwitch = () => {
    const targetPath = getLoginPathForPortal(resolvedPortal);
    clearAuthStatusErrors();
    logout();
    navigate(targetPath, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex flex-col px-4 py-6 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <Link to="/login" className="inline-flex items-center focus:outline-none">
          <BrandLogo variant="full" size="sm" darkBackdrop={theme === 'dark'} />
        </Link>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
        >
          {theme === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dark mode</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Light mode</span>
            </>
          )}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-lg overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
          <div className="bg-[#0F172A] px-6 py-4 text-[#F8FAFC] border-b border-[#334155]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#FBBF24]" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[#C7D2FE]">
                  Portal Access Denied
                </span>
              </div>
              <span className="rounded-full bg-[#EF4444]/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#FCA5A5] border border-[#EF4444]/40">
                403 · Unauthorized
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[var(--color-danger)]/35 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]">
              <ShieldAlert className="h-7 w-7" aria-hidden="true" />
            </div>

            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
              Unauthorized Portal Access
            </h1>
            <p className="mt-2 text-sm text-[var(--color-text-secondary)] leading-relaxed">
              {resolvedMessage}
            </p>

            <div className="mt-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 text-left text-xs space-y-2">
              {resolvedPortal && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--color-text-muted)]">Selected Portal</span>
                  <span className="font-semibold text-[var(--color-text-primary)]">
                    {getPortalLabel(resolvedPortal)}
                  </span>
                </div>
              )}
              {resolvedRole && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--color-text-muted)]">Your Account Role</span>
                  <span className="rounded-full bg-[var(--color-secondary-container)] px-2.5 py-0.5 font-semibold text-[var(--color-on-secondary-container)]">
                    {getRoleLabel(resolvedRole)}
                  </span>
                </div>
              )}
              <p className="pt-1 text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                EduDrishti enforces strict separation between Student, Portal Administrator, and
                Super Admin workspaces.
              </p>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={handleGoToDashboard}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
                >
                  <span>Go to My Authorized Dashboard</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                resolvedRole && (
                  <button
                    type="button"
                    onClick={handleGoToAuthorizedPortal}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
                  >
                    <span>Go to My Authorized Portal ({getRoleLabel(resolvedRole)})</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )
              )}

              <button
                type="button"
                onClick={handleSignOutAndSwitch}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text-primary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out and Switch Portal</span>
              </button>
            </div>

            <div className="mt-6 border-t border-[var(--color-border)] pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Switch Login Portal
              </p>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                <Link
                  to="/login"
                  onClick={clearAuthStatusErrors}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)]"
                >
                  <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Student Login</span>
                </Link>
                <Link
                  to="/admin/login"
                  onClick={clearAuthStatusErrors}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)]"
                >
                  <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Portal Admin Login</span>
                </Link>
                <Link
                  to="/super-admin/login"
                  onClick={clearAuthStatusErrors}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Super Admin Login</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AccountDeactivatedScreen({ message }: AccountDeactivatedScreenProps) {
  const navigate = useNavigate();
  const {
    accountDeactivatedMessage,
    selectedPortal,
    clearAuthStatusErrors,
    logout,
    theme,
    toggleTheme,
  } = useAppContext();

  const resolvedMessage =
    message ??
    accountDeactivatedMessage ??
    'Your account has been deactivated by an administrator.';

  const handleReturnToLogin = () => {
    const targetPath = getLoginPathForPortal(selectedPortal);
    clearAuthStatusErrors();
    logout();
    navigate(targetPath, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex flex-col px-4 py-6 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <Link to="/login" className="inline-flex items-center focus:outline-none">
          <BrandLogo variant="full" size="sm" darkBackdrop={theme === 'dark'} />
        </Link>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
        >
          {theme === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dark mode</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Light mode</span>
            </>
          )}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-lg overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
          <div className="bg-[#0F172A] px-6 py-4 text-[#F8FAFC] border-b border-[#334155]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Ban className="h-4 w-4 text-[#FCA5A5]" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[#FCA5A5]">
                  Account Suspended
                </span>
              </div>
              <span className="rounded-full bg-[#EF4444]/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#FCA5A5] border border-[#EF4444]/40">
                Inactive
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[var(--color-danger)]/35 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]">
              <Ban className="h-7 w-7" aria-hidden="true" />
            </div>

            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
              Account Deactivated
            </h1>
            <p className="mt-2 text-sm text-[var(--color-text-secondary)] leading-relaxed">
              {resolvedMessage}
            </p>

            <div className="mt-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 text-xs text-[var(--color-text-muted)] leading-relaxed">
              Your account access has been revoked by an EduDrishti Administrator. Please contact
              your institution&apos;s administrator if you believe your account should be
              reactivated.
            </div>

            <div className="mt-6">
              <button
                type="button"
                onClick={handleReturnToLogin}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] shadow-[var(--shadow-card)] transition duration-[120ms] ease-out hover:bg-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out / Return to Login</span>
              </button>
            </div>

            <div className="mt-6 border-t border-[var(--color-border)] pt-4 flex flex-wrap items-center justify-center gap-3 text-xs">
              <Link
                to="/login"
                onClick={clearAuthStatusErrors}
                className="font-semibold text-[var(--color-info)] hover:underline"
              >
                Student Login
              </Link>
              <span className="text-[var(--color-border-strong)]">·</span>
              <Link
                to="/admin/login"
                onClick={clearAuthStatusErrors}
                className="font-semibold text-[var(--color-info)] hover:underline"
              >
                Portal Admin Login
              </Link>
              <span className="text-[var(--color-border-strong)]">·</span>
              <Link
                to="/super-admin/login"
                onClick={clearAuthStatusErrors}
                className="font-semibold text-[var(--color-info)] hover:underline"
              >
                Super Admin Login
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default UnauthorizedPortalScreen;
