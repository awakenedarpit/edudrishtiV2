import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Crown,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  UserCog,
  Users,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAppContext } from '../../context/AppContext';
import { AccountDeactivatedScreen, UnauthorizedPortalScreen } from './AuthStatusScreens';

interface LoginErrors {
  identifier?: string;
  password?: string;
}

function validateStudentLoginForm(identifier: string, password: string): LoginErrors {
  const errors: LoginErrors = {};
  if (!identifier.trim()) {
    errors.identifier = 'Email or Student ID is required.';
  }
  if (!password) {
    errors.password = 'Password is required.';
  }
  return errors;
}

export function LoginPage() {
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
  const [errors, setErrors] = useState<LoginErrors>({});
  const [touched, setTouched] = useState<{ identifier?: boolean; password?: boolean }>({});
  const [submitting, setSubmitting] = useState(false);
  const [oidcSubmitting, setOidcSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // First-time NEW_PASSWORD_REQUIRED challenge state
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
      const next = validateStudentLoginForm(value, password);
      setErrors((prev) => ({ ...prev, identifier: next.identifier }));
    }
  };

  const handlePasswordChange = (value: string) => {
    setPassword(value);
    setFormError(null);
    if (touched.password) {
      const next = validateStudentLoginForm(identifier, value);
      setErrors((prev) => ({ ...prev, password: next.password }));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched({ identifier: true, password: true });
    setFormError(null);

    const validationErrors = validateStudentLoginForm(identifier, password);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginWithCredentials(
        'student',
        identifier.trim(),
        password,
        rememberSession
      );
      if (result === 'AUTHENTICATED') {
        navigate('/student/dashboard');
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
      await startCognitoLogin('student');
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
        pendingChallenge?.portal === 'admin' || pendingChallenge?.portal === 'super_admin'
          ? '/admin/dashboard'
          : '/student/dashboard';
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
      {/* Left Student Portal Sky Blue & Mint Brand Panel */}
      <aside className="lg:w-[44%] xl:w-[42%] bg-[var(--color-bg-surface)] bg-[linear-gradient(135deg,rgba(154,208,255,0.34),rgba(45,212,191,0.22))] text-[var(--color-text-primary)] px-6 py-10 sm:px-10 lg:px-12 lg:py-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[var(--color-border)]">
        <div>
          <BrandLogo
            variant="full"
            size="lg"
            darkBackdrop={theme === 'dark'}
            subtitle="Student Academic Vault & Collaboration Portal"
          />

          <div className="mt-10 lg:mt-14 max-w-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9AD0FF]/30 px-3 py-1 text-xs font-semibold text-[var(--color-text-primary)] border border-[#2DD4BF]/50 shadow-[var(--shadow-xs)]">
              <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              Student Portal
            </span>
            <h1 className="mt-4 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--color-text-primary)]">
              Connect. Collaborate. Learn together.
            </h1>
            <p className="mt-4 text-sm sm:text-base text-[var(--color-text-secondary)] leading-relaxed">
              Access verified Previous Year Question Papers, curated semester study materials,
              branch-mapped subjects, and peer study circles from one unified workspace.
            </p>
          </div>

          <div className="mt-8 lg:mt-12 space-y-3.5 max-w-md">
            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[var(--color-bg-surface)]/90 border border-[var(--color-border)] shadow-[var(--shadow-card)] p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#9AD0FF] text-[#0F172A]">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                  PYQs Vault &amp; Study Resources
                </h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Filter exam papers and notes by year, branch, semester, and subject code.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[var(--color-bg-surface)]/90 border border-[var(--color-border)] shadow-[var(--shadow-card)] p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[#2DD4BF] text-[#0F172A]">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                  Branch &amp; Semester Subject Discovery
                </h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Automatically mapped to your enrolled branch, semester, and credits.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-[var(--radius-card)] bg-[var(--color-bg-surface)]/90 border border-[var(--color-border)] shadow-[var(--shadow-card)] p-4">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-secondary)] text-[var(--color-on-secondary)]">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                  Study Groups &amp; Peer Tutoring
                </h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Join focused study circles and book targeted 1-on-1 peer doubt sessions.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs text-[var(--color-text-muted)]">
          EduDrishti Student Portal · Institutional access managed via Amazon Cognito
        </p>
      </aside>

      {/* Right Sign In Form Panel */}
      <main className="flex-1 flex flex-col px-4 py-6 sm:px-8 lg:px-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/login"
              onClick={clearAuthStatusErrors}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <UserCog className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Portal Administrator Login</span>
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
              <div className="bg-[linear-gradient(135deg,rgba(154,208,255,0.35),rgba(45,212,191,0.28))] px-6 py-3.5 border-b border-[var(--color-border)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-primary)]">
                      Student Portal Authentication
                    </span>
                  </div>
                  <span className="rounded-full bg-[#2DD4BF]/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-primary)] border border-[#2DD4BF]/50">
                    STUDENT
                  </span>
                </div>
              </div>

              <div className="p-6 sm:p-8">
                {pendingChallenge?.challengeName === 'NEW_PASSWORD_REQUIRED' ? (
                  <div>
                    <div className="mb-5 flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-input)] bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]">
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
                          htmlFor="challenge-new-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          New permanent password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="challenge-new-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 8 characters"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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
                          htmlFor="challenge-confirm-password"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Confirm new password
                        </label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="challenge-confirm-password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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
                          className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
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
                        Student Sign In
                      </h2>
                      <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                        Sign in with your administrator-provisioned Email or Student ID.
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
                      {/* Email or Student ID */}
                      <div>
                        <label
                          htmlFor="student-identifier"
                          className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          Email or Student ID
                        </label>
                        <div className="relative">
                          <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="student-identifier"
                            name="identifier"
                            type="text"
                            autoComplete="username"
                            value={identifier}
                            onChange={(e) => handleIdentifierChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, identifier: true }));
                              setErrors((prev) => ({
                                ...prev,
                                identifier: validateStudentLoginForm(identifier, password)
                                  .identifier,
                              }));
                            }}
                            placeholder="student@edudrishti.edu or ED2023CSE042"
                            aria-invalid={Boolean(errors.identifier)}
                            aria-describedby={
                              errors.identifier ? 'student-identifier-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.identifier
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary-ring)]'
                            }`}
                          />
                        </div>
                        {errors.identifier && (
                          <p
                            id="student-identifier-error"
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
                            htmlFor="student-password"
                            className="block text-sm font-medium text-[var(--color-text-secondary)]"
                          >
                            Password
                          </label>
                          <Link
                            to="/forgot-password"
                            className="text-xs font-semibold text-[var(--color-info)] hover:underline"
                          >
                            Forgot password?
                          </Link>
                        </div>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                          <input
                            id="student-password"
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => handlePasswordChange(e.target.value)}
                            onBlur={() => {
                              setTouched((prev) => ({ ...prev, password: true }));
                              setErrors((prev) => ({
                                ...prev,
                                password: validateStudentLoginForm(identifier, password)
                                  .password,
                              }));
                            }}
                            placeholder="Enter your password"
                            aria-invalid={Boolean(errors.password)}
                            aria-describedby={
                              errors.password ? 'student-password-error' : undefined
                            }
                            className={`w-full rounded-[var(--radius-input)] border bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:outline-none focus:ring-2 ${
                              errors.password
                                ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)] focus:ring-[var(--color-danger)]/20'
                                : 'border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary-ring)]'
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
                            id="student-password-error"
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
                          className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-info)]"
                        />
                        <span>Remember session on this device</span>
                      </label>

                      <button
                        type="submit"
                        disabled={isBusy}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                      >
                        <span>{submitting || authLoading ? 'Signing in...' : 'Sign In'}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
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
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#9AD0FF] bg-[#9AD0FF]/20 px-4 py-2.5 text-sm font-semibold text-[var(--color-text-primary)] transition duration-[120ms] ease-out hover:bg-[#9AD0FF]/35 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
                      <span>
                        {oidcSubmitting
                          ? 'Redirecting to Cognito...'
                          : 'Sign in with Amazon Cognito (OIDC)'}
                      </span>
                    </button>

                    {/* Institutional Provisioning Notice (NO self-registration) */}
                    <div className="mt-6 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2.5 text-center text-xs text-[var(--color-text-muted)]">
                      Accounts are provisioned exclusively by an EduDrishti Administrator.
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

export default LoginPage;
