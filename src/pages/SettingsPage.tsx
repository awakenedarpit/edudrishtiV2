import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  GraduationCap,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  Server,
  Shield,
  Sun,
  UserCog,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { ConfirmDialog, StatusBadge } from '../components/ui';
import type { NotificationPreferences } from '../types';

interface PasswordErrors {
  current?: string;
  next?: string;
  confirm?: string;
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5">
      <div>
        <label
          htmlFor={id}
          className={`text-sm font-medium text-[var(--color-text-primary)] ${
            disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
          }`}
        >
          {label}
        </label>
        <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
          {description}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)] ${
          disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        } ${
          checked ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-strong)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
            checked
              ? 'translate-x-6 bg-[var(--color-on-primary)]'
              : 'translate-x-1 bg-[var(--color-surface-lowest)]'
          }`}
        />
      </button>
    </div>
  );
}

const PASTEL_PALETTE_SWATCHES = [
  { name: 'Sky Blue', role: 'Primary actions & selected nav', hex: '#9AD0FF' },
  { name: 'Lavender', role: 'Secondary actions & soft accents', hex: '#C7D2FE' },
  { name: 'Mint Green', role: 'Success & active indicators', hex: '#2DD4BF' },
  { name: 'Deep Navy', role: 'Headings, body text & icons', hex: '#0F172A' },
  { name: 'Cool White', role: 'Main light canvas', hex: '#F8FAFC' },
  { name: 'Pure White', role: 'Cards, sheets & inputs', hex: '#FFFFFF' },
] as const;

export function SettingsPage() {
  const navigate = useNavigate();
  const {
    awsStatus,
    currentUser,
    updateProfile,
    notificationPreferences,
    notificationPreferencesLoading,
    notificationPreferencesError,
    loadNotificationPreferences,
    updateNotificationPreferences,
    changeMyPassword,
    logout,
    addToast,
    theme,
    setTheme,
  } = useAppContext();

  const isAdmin =
    currentUser.role === 'ADMIN' || currentUser.role === 'SUPER_ADMIN';

  // Phase 5 notification preferences feedback state
  const [prefsSavingKey, setPrefsSavingKey] = useState<string | null>(null);
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    void loadNotificationPreferences().catch(() => {
      // Error surfaced via notificationPreferencesError banner
    });
  }, [loadNotificationPreferences]);

  const handleTogglePreference = async (
    key: keyof Omit<NotificationPreferences, 'updatedAt'>,
    next: boolean
  ) => {
    setPrefsSavingKey(key);
    setPrefsSaved(false);
    try {
      await updateNotificationPreferences({ [key]: next });
      setPrefsSaved(true);
    } catch {
      // Error surfaced via notificationPreferencesError banner and toast
    } finally {
      setPrefsSavingKey(null);
    }
  };

  // Privacy & discoverability local toggles
  const [discoverableProfile, setDiscoverableProfile] = useState(true);
  const [showAvailabilityToMatches, setShowAvailabilityToMatches] = useState(true);
  const [onboardingRoleMode, setOnboardingRoleMode] = useState<
    'STUDENT' | 'STUDENT_PLUS_TUTOR'
  >(() => {
    try {
      const saved = window.localStorage.getItem(
        'edudrishti:onboarding-role-mode'
      );
      return saved === 'STUDENT' ? 'STUDENT' : 'STUDENT_PLUS_TUTOR';
    } catch {
      return 'STUDENT_PLUS_TUTOR';
    }
  });

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwErrors, setPwErrors] = useState<PasswordErrors>({});
  const [pwServerError, setPwServerError] = useState<string | null>(null);
  const [pwSaved, setPwSaved] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  // Sign out confirmation
  const [isSignOutOpen, setIsSignOutOpen] = useState(false);

  const notificationsEnabled = currentUser.notificationsEnabled ?? true;
  const emailDigestEnabled = currentUser.emailDigestEnabled ?? true;

  const handleToggleNotifications = (next: boolean) => {
    updateProfile({ notificationsEnabled: next });
  };

  const handleToggleEmailDigest = (next: boolean) => {
    updateProfile({ emailDigestEnabled: next });
  };

  const handleToggleDiscoverable = (next: boolean) => {
    setDiscoverableProfile(next);
    updateProfile({
      notificationsEnabled,
      emailDigestEnabled,
    });
  };

  const handleToggleAvailabilityVisibility = (next: boolean) => {
    setShowAvailabilityToMatches(next);
    updateProfile({
      notificationsEnabled,
      emailDigestEnabled,
    });
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (pwSubmitting) return;

    const errors: PasswordErrors = {};
    setPwServerError(null);

    if (!currentPassword.trim()) {
      errors.current = 'Enter your current password.';
    }

    if (newPassword.length < 8) {
      errors.next = 'New password must be at least 8 characters.';
    } else if (newPassword === currentPassword) {
      errors.next = 'New password must be different from your current password.';
    }

    if (!confirmPassword) {
      errors.confirm = 'Please confirm your new password.';
    } else if (confirmPassword !== newPassword) {
      errors.confirm = 'Passwords do not match.';
    }

    setPwErrors(errors);
    if (Object.keys(errors).length > 0) {
      setPwSaved(false);
      return;
    }

    setPwSubmitting(true);
    try {
      await changeMyPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSaved(true);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to update password. Please verify your current password.';
      setPwSaved(false);
      setPwServerError(message);
      addToast(message, 'error');
    } finally {
      setPwSubmitting(false);
    }
  };

  const handleConfirmSignOut = () => {
    setIsSignOutOpen(false);
    logout();
    navigate(isAdmin ? '/admin/login' : '/login');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl sm:text-[28px] font-display font-bold tracking-tight text-[var(--color-text-primary)]">
          Settings
        </h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-1">
          Configure your account credentials, AWS integration diagnostics, notifications, and EduDrishti appearance.
        </p>
      </div>

      {/* 1. Account Settings */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-[var(--color-info)]" />
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              Account settings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate(isAdmin ? '/admin/account' : '/student/profile')}
            className="px-3 py-1 rounded-full text-xs font-semibold text-[var(--color-info)] hover:bg-[var(--color-surface-low)] transition-colors cursor-pointer"
          >
            {isAdmin ? 'Manage admin account →' : 'Edit study profile →'}
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <dt className="text-xs font-medium text-[var(--color-text-muted)]">
              Institutional email
            </dt>
            <dd className="text-sm font-semibold text-[var(--color-text-primary)] mt-1 break-all">
              {currentUser.email}
            </dd>
          </div>

          <div className="p-3.5 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <dt className="text-xs font-medium text-[var(--color-text-muted)]">
              {isAdmin ? 'Admin ID' : 'Student ID'}
            </dt>
            <dd className="text-sm font-semibold font-mono-meta text-[var(--color-text-primary)] mt-1">
              {currentUser.memberId || 'Not assigned'}
            </dd>
          </div>

          <div className="p-3.5 rounded-[var(--radius-card)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <dt className="text-xs font-medium text-[var(--color-text-muted)]">
              Role &amp; status
            </dt>
            <dd className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <StatusBadge status={currentUser.role} />
              <StatusBadge status={currentUser.status} />
            </dd>
          </div>
        </dl>
      </section>

      {/* 1.5 Become a Tutor & Onboarding Role Mode (Student only) */}
      {!isAdmin && (
        <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-full bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)] shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
                  Onboarding Role Mode &amp; Peer Tutoring
                </h2>
                <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                  Choose between <strong className="text-[var(--color-text-primary)]">1. Student</strong> and{' '}
                  <strong className="text-[var(--color-text-primary)]">2. Student + Tutor</strong>. Choosing{' '}
                  <strong className="text-[var(--color-text-primary)]">Student + Tutor</strong> requires completing &amp; passing the subject qualification assessment before appearing as an assessment-passed tutor.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/student/become-tutor')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] transition-colors cursor-pointer shrink-0"
            >
              <GraduationCap className="w-4 h-4" />
              Open Tutor Onboarding
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setOnboardingRoleMode('STUDENT');
                try {
                  window.localStorage.setItem(
                    'edudrishti:onboarding-role-mode',
                    'STUDENT'
                  );
                } catch {
                  // ignore storage errors
                }
                addToast('Onboarding Role Mode set to 1. Student.', 'info');
              }}
              className={`rounded-[var(--radius-card)] border p-3.5 text-left transition-all cursor-pointer ${
                onboardingRoleMode === 'STUDENT'
                  ? 'border-[#0D1B2A] bg-[#F4F1DE]/70 shadow-[var(--shadow-xs)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-bg-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--color-text-primary)]">
                  1. Student
                </span>
                {onboardingRoleMode === 'STUDENT' && (
                  <span className="rounded-full bg-[#0D1B2A] px-2.5 py-0.5 text-[10px] font-semibold text-[#F4F1DE]">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Standard learner experience: join peer study groups and browse approved tutors.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setOnboardingRoleMode('STUDENT_PLUS_TUTOR');
                try {
                  window.localStorage.setItem(
                    'edudrishti:onboarding-role-mode',
                    'STUDENT_PLUS_TUTOR'
                  );
                } catch {
                  // ignore storage errors
                }
                addToast(
                  'Onboarding Role Mode set to 2. Student + Tutor. Complete the subject qualification assessment to appear as an assessment-passed tutor.',
                  'info'
                );
              }}
              className={`rounded-[var(--radius-card)] border p-3.5 text-left transition-all cursor-pointer ${
                onboardingRoleMode === 'STUDENT_PLUS_TUTOR'
                  ? 'border-[#0D1B2A] bg-[#F4F1DE]/70 shadow-[var(--shadow-xs)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-low)] hover:bg-[var(--color-bg-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--color-text-primary)]">
                  2. Student + Tutor
                </span>
                {onboardingRoleMode === 'STUDENT_PLUS_TUTOR' && (
                  <span className="rounded-full bg-[#0D1B2A] px-2.5 py-0.5 text-[10px] font-semibold text-[#F4F1DE]">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Requires completing &amp; passing the subject qualification assessment (80–100% Passed · 60–79% Needs further assessment · Below 60% Retake after cooldown) before appearing as an assessment-passed tutor.
              </p>
            </button>
          </div>

          <p className="text-[11px] text-[var(--color-text-muted)]">
            Note: Subject assessment quiz results are not a guarantee of teaching ability.
          </p>
        </section>
      )}

      {/* 2. AWS Infrastructure & Integration Status */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[var(--color-info)]" />
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              AWS Infrastructure &amp; Integration Status
            </h2>
          </div>
          <StatusBadge
            status={awsStatus.mode === 'aws' ? 'Active' : 'PendingSetup'}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <p className="text-[11px] font-medium text-[var(--color-text-muted)]">Mode</p>
            <p className="mt-1 text-xs font-bold text-[var(--color-text-primary)]">
              {awsStatus.mode === 'aws' ? 'AWS Production' : 'Local Demo Sandbox'}
            </p>
          </div>

          <div className="p-3 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <p className="text-[11px] font-medium text-[var(--color-text-muted)]">AWS Region</p>
            <p className="font-mono-meta mt-1 text-xs font-bold text-[var(--color-text-primary)]">
              {awsStatus.region}
            </p>
          </div>

          <div className="p-3 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
              Amazon Cognito
            </p>
            <p className="mt-1 text-xs font-bold text-[var(--color-text-primary)]">
              {awsStatus.cognitoConfigured ? 'Configured' : 'Not configured'}
            </p>
          </div>

          <div className="p-3 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
              API Gateway
            </p>
            <p className="mt-1 text-xs font-bold text-[var(--color-text-primary)]">
              {awsStatus.apiConfigured ? 'Configured' : 'Not configured'}
            </p>
          </div>

          <div className="p-3 rounded-[var(--radius-default)] bg-[var(--color-surface-low)] border border-[var(--color-border)]">
            <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
              CloudFront CDN
            </p>
            <p className="mt-1 text-xs font-bold text-[var(--color-text-primary)]">
              {awsStatus.cloudfrontConfigured ? 'Configured' : 'Optional / Unset'}
            </p>
          </div>
        </div>

        {awsStatus.missingVars.length > 0 ? (
          <div className="rounded-[var(--radius-default)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] p-3.5 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-text-primary)]">
              <Server className="w-4 h-4 text-[var(--color-warning)] shrink-0" />
              <span>
                Missing environment variables ({awsStatus.missingVars.length})
              </span>
            </div>
            <p className="text-[var(--color-text-secondary)]">
              Configure these Vite environment variables to switch from Local Demo Sandbox to live Amazon Cognito, API Gateway, DynamoDB, and S3 presigned URLs:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {awsStatus.missingVars.map((envName) => (
                <code
                  key={envName}
                  className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-primary)]"
                >
                  {envName}
                </code>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-[var(--radius-default)] border border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] p-3 text-xs font-medium text-[var(--color-on-tertiary-container)]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              All required AWS Cognito and API Gateway variables are configured for live cloud operation.
            </span>
          </div>
        )}
      </section>

      {/* 3. Notification & Digest + Privacy Preferences */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[var(--color-info)]" />
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              Notifications, digest &amp; privacy
            </h2>
          </div>
          {(notificationPreferencesLoading || prefsSavingKey) && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              {prefsSavingKey ? 'Saving...' : 'Loading...'}
            </span>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-[var(--radius-input)] border border-[var(--color-info)]/30 bg-[var(--color-surface-low)] p-3 text-xs text-[var(--color-text-secondary)]">
          <Info className="w-4 h-4 shrink-0 text-[var(--color-info)] mt-0.5" aria-hidden="true" />
          <span>Essential account and security notices cannot be disabled.</span>
        </div>

        {prefsSaved && !notificationPreferencesError && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-tertiary)]/40 bg-[var(--color-tertiary-container)] p-3 text-xs font-medium text-[var(--color-on-tertiary-container)]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Notification preferences saved.</span>
          </div>
        )}

        {notificationPreferencesError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-[var(--color-error)]/35 bg-[var(--color-error-container)] p-3 text-xs font-medium text-[var(--color-on-error-container)]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{notificationPreferencesError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPrefsSaved(false);
                void loadNotificationPreferences().catch(() => {});
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/35 bg-[var(--color-bg-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--color-error)] hover:bg-[var(--color-error-container)] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        <div className="divide-y divide-[var(--color-border)]">
          <ToggleRow
            id="toggle-pref-peer-matching"
            label="Peer Matching notifications"
            description="Alerts for incoming match requests, acceptances, declines, and collaboration activations."
            checked={notificationPreferences.peerMatchingEnabled}
            disabled={notificationPreferencesLoading || Boolean(prefsSavingKey)}
            onChange={(next) => void handleTogglePreference('peerMatchingEnabled', next)}
          />

          <ToggleRow
            id="toggle-pref-study-groups"
            label="Study Group notifications"
            description="Alerts for study group join requests, approvals, and group activity updates."
            checked={notificationPreferences.studyGroupsEnabled}
            disabled={notificationPreferencesLoading || Boolean(prefsSavingKey)}
            onChange={(next) => void handleTogglePreference('studyGroupsEnabled', next)}
          />

          <ToggleRow
            id="toggle-pref-tutoring"
            label="Peer-to-Teach / Tutoring notifications"
            description="Alerts for tutoring session proposals, confirmations, reschedules, and feedback."
            checked={notificationPreferences.tutoringEnabled}
            disabled={notificationPreferencesLoading || Boolean(prefsSavingKey)}
            onChange={(next) => void handleTogglePreference('tutoringEnabled', next)}
          />

          <ToggleRow
            id="toggle-pref-resources"
            label="Study Resources / Notes / PYQs notifications"
            description="Alerts when uploaded notes, study resources, or PYQ papers are reviewed or approved."
            checked={notificationPreferences.resourcesEnabled}
            disabled={notificationPreferencesLoading || Boolean(prefsSavingKey)}
            onChange={(next) => void handleTogglePreference('resourcesEnabled', next)}
          />

          <ToggleRow
            id="toggle-pref-email"
            label="Email notifications (SES)"
            description="Receive transactional notification emails via Amazon SES in addition to in-app alerts."
            checked={notificationPreferences.emailEnabled}
            disabled={notificationPreferencesLoading || Boolean(prefsSavingKey)}
            onChange={(next) => void handleTogglePreference('emailEnabled', next)}
          />

          <ToggleRow
            id="toggle-notifications"
            label="In-app notifications"
            description="Receive instant alerts for study match recommendations, group invites, and tutoring updates."
            checked={notificationsEnabled}
            onChange={handleToggleNotifications}
          />

          <ToggleRow
            id="toggle-email-digest"
            label="Weekly study email digest"
            description="Get a weekly summary of upcoming sessions, active study requests, and unread peer messages."
            checked={emailDigestEnabled}
            onChange={handleToggleEmailDigest}
          />

          <ToggleRow
            id="toggle-discoverable"
            label="Discoverable in student directory"
            description="Allow classmates across branches to find your profile by subject and request to connect."
            checked={discoverableProfile}
            onChange={handleToggleDiscoverable}
          />

          <ToggleRow
            id="toggle-availability-visibility"
            label="Show availability windows to matches"
            description="Display your weekly study availability slots on match cards and tutoring previews."
            checked={showAvailabilityToMatches}
            onChange={handleToggleAvailabilityVisibility}
          />
        </div>
      </section>

      {/* 4. Password Change */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-[var(--color-border)] pb-3">
          <KeyRound className="w-4 h-4 text-[var(--color-info)]" />
          <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
            Change password
          </h2>
        </div>

        {pwSaved && (
          <div className="flex items-center gap-2 p-3 rounded-[var(--radius-input)] bg-[var(--color-tertiary-container)] border border-[var(--color-tertiary)]/40 text-xs font-medium text-[var(--color-on-tertiary-container)]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {awsStatus.mode === 'aws'
                ? 'Your password has been updated in Amazon Cognito.'
                : 'Sandbox: Your session password update was recorded.'}
            </span>
          </div>
        )}

        {pwServerError && (
          <div className="flex items-center gap-2 p-3 rounded-[var(--radius-input)] bg-[var(--color-error-container)] border border-[var(--color-error)]/35 text-xs font-medium text-[var(--color-on-error-container)]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{pwServerError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="current-password"
                className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5"
              >
                Current password
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  type={showCurrentPw ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setPwErrors((prev) => ({ ...prev, current: undefined }));
                    setPwServerError(null);
                    setPwSaved(false);
                  }}
                  placeholder="••••••••"
                  className="w-full pl-3 pr-9 py-2 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="button"
                  aria-label={showCurrentPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowCurrentPw((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  {showCurrentPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {pwErrors.current && (
                <p className="text-xs text-[var(--color-error)] mt-1">
                  {pwErrors.current}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showNewPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPwErrors((prev) => ({ ...prev, next: undefined }));
                    setPwServerError(null);
                    setPwSaved(false);
                  }}
                  placeholder="Min. 8 characters"
                  className="w-full pl-3 pr-9 py-2 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="button"
                  aria-label={showNewPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowNewPw((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  {showNewPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {pwErrors.next && (
                <p className="text-xs text-[var(--color-error)] mt-1">
                  {pwErrors.next}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-semibold text-[var(--color-text-secondary)] mb-1.5"
              >
                Confirm new password
              </label>
              <div className="relative">
                <input
                  id="confirm-password"
                  type={showConfirmPw ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setPwErrors((prev) => ({ ...prev, confirm: undefined }));
                    setPwServerError(null);
                    setPwSaved(false);
                  }}
                  placeholder="Re-enter password"
                  className="w-full pl-3 pr-9 py-2 text-sm rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
                <button
                  type="button"
                  aria-label={showConfirmPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowConfirmPw((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  {showConfirmPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {pwErrors.confirm && (
                <p className="text-xs text-[var(--color-error)] mt-1">
                  {pwErrors.confirm}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwSubmitting}
              className="px-5 py-2.5 text-sm font-medium rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 transition-colors duration-150 cursor-pointer"
            >
              {pwSubmitting ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </section>

      {/* 5. Appearance & Design System */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-border)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--color-info)]" />
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              Appearance &amp; design system
            </h2>
          </div>
          <span className="inline-flex items-center self-start sm:self-auto px-3 py-1 rounded-full text-xs font-semibold bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)] border border-[var(--color-secondary)]/50">
            {theme === 'light' ? 'Pastel Light active' : 'Deep Navy Dark active'}
          </span>
        </div>

        <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
          Switch between Cool White pastel daylight surfaces and Deep Navy focus mode, powered by the Ethereal Pastel Pop (Sky Blue + Mint &amp; Lavender) design system.
        </p>

        {/* Interactive Pastel Light vs Deep Navy Dark Selector Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
            className={`text-left p-4 rounded-[var(--radius-card)] border transition-colors duration-150 cursor-pointer space-y-3 ${
              theme === 'light'
                ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary-ring)] bg-[var(--color-surface-low)]'
                : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                <Sun className="w-4 h-4 text-[var(--color-info)]" />
                Pastel Light
              </span>
              {theme === 'light' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-primary)] text-[var(--color-on-primary)]">
                  <Check className="w-3 h-3" />
                  Selected
                </span>
              ) : (
                <span className="text-[11px] font-mono-meta text-[var(--color-text-muted)]">
                  #F8FAFC
                </span>
              )}
            </div>

            <div
              className="p-3 rounded-[var(--radius-input)] border flex items-center justify-between gap-2"
              style={{
                backgroundColor: '#F8FAFC',
                borderColor: '#E2E8F0',
                color: '#0F172A',
              }}
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: '#0F172A' }}>
                  Pastel Light
                </p>
                <p className="text-[11px] font-mono-meta" style={{ color: '#64748B' }}>
                  #F8FAFC · #FFFFFF
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-4 h-4 rounded-full border border-[#CBD5E1]"
                  style={{ backgroundColor: '#9AD0FF' }}
                  title="Sky Blue #9AD0FF"
                />
                <span
                  className="w-4 h-4 rounded-full border border-[#CBD5E1]"
                  style={{ backgroundColor: '#C7D2FE' }}
                  title="Lavender #C7D2FE"
                />
                <span
                  className="w-4 h-4 rounded-full border border-[#CBD5E1]"
                  style={{ backgroundColor: '#2DD4BF' }}
                  title="Mint Green #2DD4BF"
                />
              </div>
            </div>

            <p className="text-xs text-[var(--color-text-muted)]">
              Cool White canvas (#F8FAFC) with Pure White cards, Sky Blue highlights, and Deep Navy ink.
            </p>
          </button>

          <button
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
            className={`text-left p-4 rounded-[var(--radius-card)] border transition-colors duration-150 cursor-pointer space-y-3 ${
              theme === 'dark'
                ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary-ring)] bg-[var(--color-surface-low)]'
                : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                <Moon className="w-4 h-4 text-[var(--color-info)]" />
                Deep Navy Dark
              </span>
              {theme === 'dark' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-primary)] text-[var(--color-on-primary)]">
                  <Check className="w-3 h-3" />
                  Selected
                </span>
              ) : (
                <span className="text-[11px] font-mono-meta text-[var(--color-text-muted)]">
                  #0F172A
                </span>
              )}
            </div>

            <div
              className="p-3 rounded-[var(--radius-input)] border flex items-center justify-between gap-2"
              style={{
                backgroundColor: '#0F172A',
                borderColor: '#334155',
                color: '#F8FAFC',
              }}
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: '#F8FAFC' }}>
                  Deep Navy Dark
                </p>
                <p className="text-[11px] font-mono-meta" style={{ color: '#94A3B8' }}>
                  #0F172A · #1E293B
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-4 h-4 rounded-full"
                  style={{ backgroundColor: '#9AD0FF' }}
                  title="Sky Blue #9AD0FF"
                />
                <span
                  className="w-4 h-4 rounded-full"
                  style={{ backgroundColor: '#C7D2FE' }}
                  title="Lavender #C7D2FE"
                />
                <span
                  className="w-4 h-4 rounded-full"
                  style={{ backgroundColor: '#2DD4BF' }}
                  title="Mint Green #2DD4BF"
                />
              </div>
            </div>

            <p className="text-xs text-[var(--color-text-muted)]">
              Deep Navy canvas (#0F172A) with slate cards and crisp Sky Blue, Lavender, and Mint accents.
            </p>
          </button>
        </div>

        {/* Ethereal Pastel Pop Palette Swatches */}
        <div className="space-y-2.5 pt-1">
          <h3 className="text-xs font-semibold text-[var(--color-text-muted)]">
            Ethereal Pastel Pop palette (Sky Blue + Mint &amp; Lavender)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {PASTEL_PALETTE_SWATCHES.map((swatch) => (
              <div
                key={swatch.hex}
                className="p-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] space-y-2"
              >
                <div
                  className="h-10 w-full rounded-[8px] border border-[var(--color-border)]"
                  style={{ backgroundColor: swatch.hex }}
                />
                <div>
                  <p className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                    {swatch.name}
                  </p>
                  <p className="text-[11px] text-[var(--color-text-muted)] line-clamp-2 min-h-[2rem]">
                    {swatch.role}
                  </p>
                  <p className="text-[11px] font-mono-meta text-[var(--color-text-secondary)] mt-0.5">
                    {swatch.hex}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Session & Sign Out */}
      <section className="bg-[var(--color-bg-surface)] border border-[var(--color-error)]/30 rounded-[var(--radius-card)] shadow-[var(--shadow-card)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-full bg-[var(--color-error-container)] text-[var(--color-on-error-container)] shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-display font-bold tracking-tight text-[var(--color-text-primary)]">
              Session management
            </h2>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              Sign out of your EduDrishti {isAdmin ? 'administrator' : 'student'} session on this browser.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsSignOutOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium bg-[var(--color-error)] text-[var(--color-on-error)] hover:opacity-90 transition-opacity cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </section>

      <ConfirmDialog
        isOpen={isSignOutOpen}
        onClose={() => setIsSignOutOpen(false)}
        onConfirm={handleConfirmSignOut}
        title="Sign out of EduDrishti?"
        message={`You will return to the ${isAdmin ? 'administrator' : 'student'} sign-in screen.`}
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        variant="danger"
      />
    </div>
  );
}

export default SettingsPage;
