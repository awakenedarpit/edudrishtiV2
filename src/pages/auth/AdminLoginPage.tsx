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
  Layers,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCog,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAppContext } from '../../context/AppContext';
import { AccountDeactivatedScreen, UnauthorizedPortalScreen } from './AuthStatusScreens';

interface AdminLoginErrors {
  identifier?: string;
  password?: string;
}

function validateAdminLoginForm(identifier: string, password: string): AdminLoginErrors {
  const errors: AdminLoginErrors = {};
  if (!identifier.trim()) {
    errors.identifier = 'Admin Email or Admin ID is required.';
  }
  if (!password) {
    errors.password = 'Password is required.';
  }
  return errors;
}

export function AdminLoginPage() {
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
  const [errors, setErrors] = useState<AdminLoginErrors>({});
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
      const next = validateAdminLoginForm(value, password);
      setErrors((prev) => ({ ...prev, identifier: next.identifier }));
    }
  };

  const handlePasswordChange = (value: string) => {
    setPassword(value);
    setFormError(null);
    if (touched.password) {
      const next = validateAdminLoginForm(identifier, value);
      setErrors((prev) => ({ ...prev, password: next.password }));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched({ identifier: true, password: true });
    setFormError(null);

    const validationErrors = validateAdminLoginForm(identifier, password);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginWithCredentials(
        'admin',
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
      await startCognitoLogin('admin');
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
      {/* Left Executive Slate & Lavender Portal Administrator Brand Panel */}
      <aside className="lg:w-[44%] xl:w-[42%] bg-[#1E293B] text-[#F8FAFC] px-6 py-10 sm:px-10 lg:px-12 lg:py-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#475569]">
        <div>
          <BrandLogo
            variant="full"
            size="lg"
            darkBackdrop
            subtitle="Portal Admin · Academic Operations & Student Vault Administration"
          />

          <div className="mt-10 lg:mt-14 max-w-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C7D2FE]/15 px-3 py-1 text-xs font-semibold text-[#C7D2FE] border border-[#C7D2FE]/35">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Portal Administrator Portal
            </span>
            <h1 className="mt-4 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F8FAFC]">
              Academic operations with delegated permissions.
            </h1>
            <p className="mt-4 text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
              Dedicated portal for <strong className="text-[#F8FAFC]">ADMIN</strong>{' '}
              operators. Provision student accounts, manage PYQ &amp; study resource vaults,
              and configure branches, semesters, and subjects.
            </p>
          </div>

          <div className="mt-8 lg:mt-12 space-y-3.5 max-w-md">
            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[#334155]/75 border border-[#475569] p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#C7D2FE] text-[#1E293B]">
                <UserCog className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Student Account Provisioning
                </h3>
                <p className="mt-0.5 text-xs text-[#CBD5E1]">
                  Manage student enrollments, account activation status, and Amazon SES onboarding
                  invites.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[#334155]/75 border border-[#475569] p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#9AD0FF] text-[#1E293B]">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  Academic Structure &amp; Private Vault
                </h3>
                <p className="mt-0.5 text-xs text-[#CBD5E1]">
                  Upload presigned S3 PYQs and study resources organized by branch, semester, and
                  subject.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs text-[#94A3B8]">
          EduDrishti Portal Administrator Console · Protected by Amazon Cognito &amp; Role Verification
        </p>
      </aside>

      {/* Right Admin Sign In Panel */}
      <main className="flex-1 flex flex-col px-4 py-6 sm:px-8 lg:px-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/login"
              onClick={clearAuthStatusErrors}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <GraduationCap className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Student Login</span>
            </Link>
            <Link
              to="/super-admin/login"
              onClick={clearAuthStatusErrors}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <Crown className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Super Admin Login</span>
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
            <div className="overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)]">
              {/* Executive Slate/Lavender Card Header Strip */}
              <div className="bg-[#1E293B] px-6 py-4 text-[#F8FAFC] border-b border-[#475569]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserCog className="h-4 w-4 text-[#C7D2FE]" aria-hidden="true" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#C7D2FE]">
                      Portal Administrator Authentication
                    </span>
                  </div>
                  <span className="rounded-full bg-[#C7D2FE]/15 px-2 py-0.5 text-[10px] font-semibold text-[#C7D2FE] border border-[#C7D2FE]/30">
                    ADMIN
                  </span>
                </div>
              </div>

              <div className="p-6 sm:p-8">
                {pendingChallenge?.challengeName === 'NEW_PASSWORD_REQUIRED' ? (
                  <div>
                    <div className="mb-5 flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-input)] bg-[#1E293B] text-[#C7D2FE]">
                        <KeyRound className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h2 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
                          Set Your Permanent Password
                        </h2>
                        <p className="text-xs text-[var(--color-text-muted)]">
                          First-time admin setup for{' '}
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
                          htmlFor="admin-challenge-new-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          New permanent password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="admin-challenge-new-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 8 characters"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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
                          htmlFor="admin-challenge-confirm-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Confirm new password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="admin-challenge-confirm-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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
                          className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-secondary)] px-4 py-2.5 text-sm font-semibold text-[#0F172A] shadow-[var(--shadow-card)] transition duration-[120ms] ease-out hover:bg-[var(--color-secondary-hover)] disabled:opacity-60 cursor-pointer"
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
                        Portal Administrator Login
                      </h2>
                      <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                        Sign in with your Portal Administrator Email or Admin ID.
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
                      {/* Admin Email or Admin ID */}
                      <div>
                        <label
                          htmlFor="admin-identifier"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Admin Email or Admin ID
                        </label>
                        <div className="relative">
                          <UserCog className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="admin-identifier"
                            name="identifier"
                            type="text"
                            autoComplete="username"
                            value={identifier}
                            onChange={(e) => handleIdentifierChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, identifier: true }));
                              setErrors((prev) => ({
                                ...prev,
                                identifier: validateAdminLoginForm(identifier, password)
                                  .identifier,
                              }));
                            }}
                            placeholder="admin@edudrishti.edu or EDADM001"
                            aria-invalid={Boolean(errors.identifier)}
                            aria-describedby={
                              errors.identifier ? 'admin-identifier-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.identifier
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[var(--color-secondary)] focus:ring-[var(--color-primary-ring)]'
                            }`}
                          />
                        </div>
                        {errors.identifier && (
                          <p
                            id="admin-identifier-error"
                            role="alert"
                            className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--color-danger)]"
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{errors.identifier}</span>
                          </p>
                        )}
                      </div>

                      {/* Password */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="admin-password"
                            className="block text-sm font-medium text-[var(--color-text-secondary)]"
                          >
                            Password
                          </label>
                          <Link
                            to="/admin/forgot-password"
                            className="text-xs font-semibold text-[var(--color-info)] hover:underline"
                          >
                            Forgot password?
                          </Link>
                        </div>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="admin-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => handlePasswordChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, password: true }));
                              setErrors((prev) => ({
                                ...prev,
                                password: validateAdminLoginForm(identifier, password)
                                  .password,
                              }));
                            }}
                            placeholder="Enter administrator password"
                            aria-invalid={Boolean(errors.password)}
                            aria-describedby={
                              errors.password ? 'admin-password-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.password
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[var(--color-secondary)] focus:ring-[var(--color-primary-ring)]'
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
                            id="admin-password-error"
                            role="alert"
                            className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--color-danger)]"
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>{errors.password}</span>
                          </p>
                        )}
                      </div>

                      {/* Remember Session */}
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
                        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#1E293B] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] shadow-[var(--shadow-card)] transition duration-[120ms] ease-out hover:bg-[#334155] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                      >
                        <span>{submitting || authLoading ? 'Signing in...' : 'Sign In'}</span>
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
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-secondary-container)] transition duration-[120ms] ease-out hover:bg-[var(--color-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {oidcSubmitting
                          ? 'Redirecting to Cognito...'
                          : 'Sign in with Amazon Cognito (OIDC)'}
                      </span>
                    </button>

                    {/* Institutional Provisioning Notice */}
                    <div className="mt-6 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2.5 text-center text-xs text-[var(--color-text-muted)]">
                      Portal Administrator accounts are provisioned by a Super Administrator.
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--color-text-muted)]">
                      <Link
                        to="/login"
                        onClick={clearAuthStatusErrors}
                        className="font-semibold text-[var(--color-info)] hover:underline"
                      >
                        Student Login
                      </Link>
                      <span>·</span>
                      <Link
                        to="/super-admin/login"
                        onClick={clearAuthStatusErrors}
                        className="font-semibold text-[var(--color-info)] hover:underline"
                      >
                        Super Admin Login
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

export default AdminLoginPage;
