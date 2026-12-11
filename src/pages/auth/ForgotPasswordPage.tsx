import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  RotateCcw,
  Send,
  Sun,
} from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { useAppContext } from '../../context/AppContext';

export function ForgotPasswordPage() {
  const location = useLocation();
  const { requestPasswordReset, confirmPasswordReset, theme, toggleTheme } =
    useAppContext();

  const isSuperAdminFlow = location.pathname.startsWith('/super-admin');
  const isAdminFlow = location.pathname.startsWith('/admin');
  const isPrivilegedFlow = isSuperAdminFlow || isAdminFlow;
  const backToLoginPath = isSuperAdminFlow
    ? '/super-admin/login'
    : isAdminFlow
      ? '/admin/login'
      : '/login';

  const [step, setStep] = useState<'request' | 'confirm' | 'success'>('request');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequestSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const trimmed = identifier.trim();
    if (!trimmed) {
      setError('Enter your registered email address or member ID.');
      return;
    }

    setSubmitting(true);
    try {
      await requestPasswordReset(trimmed);
      setStep('confirm');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to send password reset verification code.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!code.trim()) {
      setError('Enter the verification code sent to your inbox.');
      return;
    }
    if (newPassword.trim().length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(identifier.trim(), code.trim(), newPassword);
      setStep('success');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to confirm password reset. Check your code and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetFlow = () => {
    setStep('request');
    setCode('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const recoverySubtitle = isSuperAdminFlow
    ? 'Super Admin Credential Recovery'
    : isAdminFlow
      ? 'Portal Administrator Credential Recovery'
      : 'Student Password Recovery';
  const backLabel = isSuperAdminFlow
    ? 'Back to Super Admin Login'
    : isAdminFlow
      ? 'Back to Portal Admin Login'
      : 'Back to Student Login';
  const returnLabel = isSuperAdminFlow
    ? 'Return to Super Admin Login'
    : isAdminFlow
      ? 'Return to Portal Admin Login'
      : 'Return to Student Login';

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex flex-col px-4 py-6 sm:px-8">
      {/* Top-right Theme Toggle */}
      <div className="flex justify-end">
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

      <div className="flex-1 flex flex-col items-center justify-center py-6">
        <div className="w-full max-w-md">
          {/* Brand Header */}
          <div
            className={`mb-5 rounded-[var(--radius-card)] border px-5 py-4 flex flex-col items-center text-center shadow-[var(--shadow-card)] ${
              isSuperAdminFlow
                ? 'border-[#334155] bg-[#0F172A] text-[#F8FAFC]'
                : isAdminFlow
                  ? 'border-[#475569] bg-[#1E293B] text-[#F8FAFC]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] bg-[linear-gradient(135deg,rgba(154,208,255,0.28),rgba(45,212,191,0.22))]'
            }`}
          >
            <Link
              to={backToLoginPath}
              className="inline-flex flex-col items-center focus:outline-none"
            >
              <BrandLogo
                variant="full"
                size="md"
                darkBackdrop={isPrivilegedFlow || theme === 'dark'}
                subtitle={recoverySubtitle}
                className="items-center text-center"
              />
            </Link>
          </div>

          {/* Main Card */}
          <div className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] p-6 sm:p-8">
            {step === 'request' && (
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
                  Reset your password
                </h1>
                <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                  Enter your registered{' '}
                  {isPrivilegedFlow
                    ? 'admin email or Admin ID'
                    : 'college email or Student ID'}{' '}
                  to receive a Cognito verification code.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-danger)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleRequestSubmit} noValidate className="mt-6 space-y-5">
                  <div>
                    <label
                      htmlFor="forgot-identifier"
                      className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                    >
                      {isPrivilegedFlow ? 'Admin Email or Admin ID' : 'Email or Student ID'}
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                      <input
                        id="forgot-identifier"
                        name="identifier"
                        type="text"
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => {
                          setIdentifier(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder={
                          isSuperAdminFlow
                            ? 'superadmin@edudrishti.edu or EDSUPER001'
                            : isAdminFlow
                              ? 'admin@edudrishti.edu or EDADM001'
                              : 'student@edudrishti.edu or ED2023CSE042'
                        }
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer ${
                      isPrivilegedFlow
                        ? 'bg-[#0F172A] text-[#F8FAFC] hover:bg-[#1E293B]'
                        : 'bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]'
                    }`}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{submitting ? 'Sending code...' : 'Send verification code'}</span>
                  </button>
                </form>
              </div>
            )}

            {step === 'confirm' && (
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
                  Enter verification code
                </h1>
                <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                  We sent a verification code for{' '}
                  <span className="font-mono-meta font-semibold text-[var(--color-text-primary)]">
                    {identifier.trim()}
                  </span>
                  . Enter the code and choose a new password.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-danger)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleConfirmSubmit} noValidate className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="reset-code"
                      className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                    >
                      Verification code
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                      <input
                        id="reset-code"
                        name="code"
                        type="text"
                        inputMode="numeric"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="6-digit Cognito code"
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 font-mono-meta text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-new-password"
                      className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                    >
                      New password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                      <input
                        id="reset-new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-10 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm-password"
                      className="block text-sm font-medium text-[var(--color-text-secondary)] mb-1.5"
                    >
                      Confirm new password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]" />
                      <input
                        id="reset-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your new password"
                        className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2.5 pl-10 pr-3.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleResetFlow}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text-secondary)] transition duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Use another email</span>
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className={`flex-1 inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] disabled:opacity-60 cursor-pointer ${
                        isPrivilegedFlow
                          ? 'bg-[#0F172A] text-[#F8FAFC] hover:bg-[#1E293B]'
                          : 'bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]'
                      }`}
                    >
                      <span>{submitting ? 'Confirming...' : 'Confirm new password'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {step === 'success' && (
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-accent-soft)] border border-[var(--color-accent)]/40 text-[var(--color-on-tertiary-container)]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>

                <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)]">
                  Password updated
                </h1>
                <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                  Your password for{' '}
                  <span className="font-mono-meta font-semibold text-[var(--color-text-primary)]">
                    {identifier.trim()}
                  </span>{' '}
                  has been reset. You can now sign in with your new password.
                </p>

                <div className="mt-6">
                  <Link
                    to={backToLoginPath}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition duration-[120ms] ease-out focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
                      isPrivilegedFlow
                        ? 'bg-[#0F172A] text-[#F8FAFC] hover:bg-[#1E293B]'
                        : 'bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]'
                    }`}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>{returnLabel}</span>
                  </Link>
                </div>
              </div>
            )}

            <div className="mt-6 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2.5 text-center text-xs text-[var(--color-text-muted)]">
              Accounts are provisioned exclusively by an EduDrishti Administrator.
            </div>

            {step !== 'success' && (
              <div className="mt-5 text-center">
                <Link
                  to={backToLoginPath}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-info)] hover:underline"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{backLabel}</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ForgotPasswordPage;
