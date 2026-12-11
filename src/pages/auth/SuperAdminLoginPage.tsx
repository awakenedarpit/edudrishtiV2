import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Crown,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  UserCog,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAppContext } from '../../context/AppContext';
import { AccountDeactivatedScreen, UnauthorizedPortalScreen } from './AuthStatusScreens';

interface SuperAdminLoginErrors {
  identifier?: string;
  password?: string;
}

function validateSuperAdminLoginForm(
  identifier: string,
  password: string
): SuperAdminLoginErrors {
  const errors: SuperAdminLoginErrors = {};
  if (!identifier.trim()) {
    errors.identifier = 'Super Admin Email or Admin ID is required.';
  }
  if (!password) {
    errors.password = 'Password is required.';
  }
  return errors;
}

export function SuperAdminLoginPage() {
  const navigate = useNavigate();
  const {
    authLoading,
    authError,
    portalUnauthorized,
    accountDeactivatedMessage,
    pendingChallenge,
    startCognitoLogin,
    clearAuthStatusErrors,
    loginWithCredentials,
    completeNewPasswordChallenge,
    cancelPendingChallenge,
    theme,
    toggleTheme,
  } = useAppContext();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberSession, setRememberSession] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<SuperAdminLoginErrors>({});
  const [touched, setTouched] = useState<{ identifier?: boolean; password?: boolean }>({});
  const [submitting, setSubmitting] = useState(false);
  const [oidcSubmitting, setOidcSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);

  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }

  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }

  const handleIdentifierChange = (value: string) => {
    setIdentifier(value);
    setFormError(null);
    if (touched.identifier) {
      const next = validateSuperAdminLoginForm(value, password);
      setErrors((prev) => ({ ...prev, identifier: next.identifier }));
    }
  };

  const handlePasswordChange = (value: string) => {
    setPassword(value);
    setFormError(null);
    if (touched.password) {
      const next = validateSuperAdminLoginForm(identifier, value);
      setErrors((prev) => ({ ...prev, password: next.password }));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched({ identifier: true, password: true });
    setFormError(null);

    const validationErrors = validateSuperAdminLoginForm(identifier, password);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginWithCredentials(
        'super_admin',
        identifier.trim(),
        password,
        rememberSession
      );
      if (result === 'AUTHENTICATED') {
        navigate('/admin/dashboard');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCognitoOidcSignIn = async () => {
    setFormError(null);
    setOidcSubmitting(true);
    try {
      await startCognitoLogin('super_admin');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to start Amazon Cognito sign-in.'
      );
      setOidcSubmitting(false);
    }
  };

  const handleChallengeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChallengeError(null);

    if (newPassword.trim().length < 8) {
      setChallengeError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setChallengeError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await completeNewPasswordChallenge(newPassword);
      const dest =
        pendingChallenge?.portal === 'student' ? '/student/dashboard' : '/admin/dashboard';
      navigate(dest);
    } catch (err) {
      setChallengeError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = formError || authError;
  const isBusy = submitting || oidcSubmitting || authLoading;

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex flex-col lg:flex-row">
      {/* Left Deep Navy & Lavender Super Admin Brand Panel */}
      <aside className="lg:w-[44%] xl:w-[42%] bg-[#0F172A] text-[#F8FAFC] px-6 py-10 sm:px-10 lg:px-12 lg:py-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#334155]">
        <div>
          <BrandLogo
            variant="full"
            size="lg"
            darkBackdrop
            subtitle="Super Admin · Root Governance & Security Authority"
          />

          <div className="mt-10 lg:mt-14 max-w-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C7D2FE]/15 px-3 py-1 text-xs font-semibold text-[#C7D2FE] border border-[#C7D2FE]/40">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Super Admin Portal · Restricted
            </span>
            <h1 className="mt-4 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F8FAFC]">
              Platform root governance &amp; administrator oversight.
            </h1>
            <p className="mt-4 text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
              Exclusively for <strong className="text-[#F8FAFC]">SUPER_ADMIN</strong>{' '}
              identities. Provision Portal Administrators, enforce RBAC boundaries, and govern
              institutional academic vaults.
            </p>
          </div>

          <div className="mt-8 lg:mt-12 space-y-3.5 max-w-md">
            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[#1E293B]/90 border border-[#C7D2FE]/25 p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#C7D2FE] text-[#0F172A]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Exclusive Admin Provisioning
                </h3>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Only Super Admins can create, modify, or deactivate Portal Administrator
                  accounts and assign granular permissions.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[#1E293B]/90 border border-[#C7D2FE]/25 p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#9AD0FF] text-[#0F172A]">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Portal-Isolated Verification
                </h3>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Standard Portal Administrators and Students are automatically blocked from this
                  root authentication gateway.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs text-[#94A3B8]">
          EduDrishti Root Console · Amazon Cognito OIDC &amp; Backend Role Verification
        </p>
      </aside>

      {/* Right Super Admin Sign In Panel */}
      <main className="flex-1 flex flex-col px-4 py-6 sm:px-8 lg:px-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/login"
              onClick={clearAuthStatusErrors}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <UserCog className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Portal Admin Login</span>
            </Link>
            <Link
              to="/login"
              onClick={clearAuthStatusErrors}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <GraduationCap className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Student Login</span>
            </Link>
          </div>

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

        <div className="flex-1 flex items-center justify-center py-6">
          <div className="w-full max-w-md">
            <div className="overflow-hidden rounded-[var(--radius-card-lg)] border border-[#334155]/45 bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
              <div className="bg-[#0F172A] px-6 py-4 text-[#F8FAFC] border-b border-[#334155]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Crown className="h-4 w-4 text-[#C7D2FE]" aria-hidden="true" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#C7D2FE]">
                      Super Admin Authentication
                    </span>
                  </div>
                  <span className="rounded-full bg-[#C7D2FE] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0F172A]">
                    ROOT
                  </span>
                </div>
              </div>

              <div className="p-6 sm:p-8">
                {pendingChallenge?.challengeName === 'NEW_PASSWORD_REQUIRED' ? (
                  <div>
                    <div className="mb-5 flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-input)] bg-[#0F172A] text-[#C7D2FE]">
                        <KeyRound className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h2 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
                          Set Your Permanent Password
                        </h2>
                        <p className="text-xs text-[var(--color-text-muted)]">
                          First-time setup for{' '}
                          <span className="font-mono-meta font-semibold text-[var(--color-text-secondary)]">
                            {pendingChallenge.username}
                          </span>
                        </p>
                      </div>
                    </div>

                    {challengeError && (
                      <div
                        role="alert"
                        className="mb-4 flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-danger)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{challengeError}</span>
                      </div>
                    )}

                    <form onSubmit={handleChallengeSubmit} noValidate className="space-y-4">
                      <div>
                        <label
                          htmlFor="superadmin-challenge-new-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          New permanent password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="superadmin-challenge-new-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 8 characters"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[#C7D2FE] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((prev) => !prev)}
                            aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
                          >
                            {showNewPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="superadmin-challenge-confirm-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Confirm new password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="superadmin-challenge-confirm-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[#C7D2FE] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                          />
                        </div>
                      </div>

                      <div className="flex gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingChallenge();
                            setNewPassword('');
                            setConfirmNewPassword('');
                            setChallengeError(null);
                          }}
                          className="flex-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#C7D2FE] shadow-[var(--shadow-card)] transition duration-[120ms] ease-out hover:bg-[#1E293B] disabled:opacity-60 cursor-pointer"
                        >
                          <span>{submitting ? 'Updating...' : 'Save & Continue'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <>
                    <div className="mb-6">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
                        Super Admin Sign In
                      </h2>
                      <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                        Authenticate with your Super Admin Email or Admin ID.
                      </p>
                    </div>

                    {displayError && (
                      <div
                        role="alert"
                        className="mb-5 flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-danger)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{displayError}</span>
                      </div>
                    )}

                    <form onSubmit={handleSubmit} noValidate className="space-y-4">
                      <div>
                        <label
                          htmlFor="superadmin-identifier"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Super Admin Email or Admin ID
                        </label>
                        <div className="relative">
                          <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="superadmin-identifier"
                            name="identifier"
                            type="text"
                            autoComplete="username"
                            value={identifier}
                            onChange={(e) => handleIdentifierChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, identifier: true }));
                              setErrors((prev) => ({
                                ...prev,
                                identifier: validateSuperAdminLoginForm(identifier, password)
                                  .identifier,
                              }));
                            }}
                            placeholder="superadmin@edudrishti.edu or EDSUPER001"
                            aria-invalid={Boolean(errors.identifier)}
                            aria-describedby={
                              errors.identifier ? 'superadmin-identifier-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.identifier
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[#C7D2FE] focus:ring-[var(--color-primary-ring)]'
                            }`}
                          />
                        </div>
                        {errors.identifier && (
                          <p
                            id="superadmin-identifier-error"
                            role="alert"
                            className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--color-danger)]"
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{errors.identifier}</span>
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="superadmin-password"
                            className="block text-sm font-medium text-[var(--color-text-secondary)]"
                          >
                            Password
                          </label>
                          <Link
                            to="/super-admin/forgot-password"
                            className="text-xs font-semibold text-[var(--color-info)] hover:underline"
                          >
                            Forgot password?
                          </Link>
                        </div>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="superadmin-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => handlePasswordChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, password: true }));
                              setErrors((prev) => ({
                                ...prev,
                                password: validateSuperAdminLoginForm(identifier, password)
                                  .password,
                              }));
                            }}
                            placeholder="Enter Super Admin password"
                            aria-invalid={Boolean(errors.password)}
                            aria-describedby={
                              errors.password ? 'superadmin-password-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.password
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[#C7D2FE] focus:ring-[var(--color-primary-ring)]'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                        {errors.password && (
                          <p
                            id="superadmin-password-error"
                            role="alert"
                            className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--color-danger)]"
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{errors.password}</span>
                          </p>
                        )}
                      </div>

                      <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rememberSession}
                          onChange={(e) => setRememberSession(e.target.checked)}
                          className="h-4 w-4 rounded border-[var(--color-border)] accent-[#4F46E5]"
                        />
                        <span>Remember session on this device</span>
                      </label>

                      <button
                        type="submit"
                        disabled={isBusy}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] shadow-[var(--shadow-card)] transition duration-[120ms] ease-out hover:bg-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                      >
                        <span>
                          {submitting || authLoading ? 'Signing in...' : 'Sign In'}
                        </span>
                        <ArrowRight className="h-4 w-4 text-[#C7D2FE]" aria-hidden="true" />
                      </button>
                    </form>

                    <div className="my-5 flex items-center gap-3">
                      <div className="h-px flex-1 bg-[var(--color-border)]" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                        Amazon Cognito SSO
                      </span>
                      <div className="h-px flex-1 bg-[var(--color-border)]" />
                    </div>

                    <button
                      type="button"
                      onClick={handleCognitoOidcSignIn}
                      disabled={isBusy}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#C7D2FE]/60 bg-[#0F172A]/5 px-4 py-2.5 text-sm font-semibold text-[var(--color-text-primary)] transition duration-[120ms] ease-out hover:bg-[#C7D2FE]/20 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4 text-[#6366F1]" aria-hidden="true" />
                      <span>
                        {oidcSubmitting
                          ? 'Redirecting to Cognito...'
                          : 'Sign in with Amazon Cognito (OIDC)'}
                      </span>
                    </button>

                    <div className="mt-6 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2.5 text-center text-xs text-[var(--color-text-muted)]">
                      Super Admin accounts are provisioned exclusively via internal governance.
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--color-text-muted)]">
                      <Link
                        to="/admin/login"
                        onClick={clearAuthStatusErrors}
                        className="font-semibold text-[var(--color-info)] hover:underline"
                      >
                        Portal Administrator Login
                      </Link>
                      <span>·</span>
                      <Link
                        to="/login"
                        onClick={clearAuthStatusErrors}
                        className="font-semibold text-[var(--color-info)] hover:underline"
                      >
                        Student Login
                      </Link>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default SuperAdminLoginPage;
