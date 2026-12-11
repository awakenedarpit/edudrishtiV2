import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { SearchBar, StatusBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type { AuditLogCategory } from '../../types';

const CATEGORY_OPTIONS: Array<{ value: 'ALL' | AuditLogCategory; label: string }> = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'auth', label: 'Auth' },
  { value: 'student', label: 'Student' },
  { value: 'admin', label: 'Admin' },
  { value: 'pyq', label: 'PYQ' },
  { value: 'resource', label: 'Resource' },
  { value: 'academic', label: 'Academic' },
];

export function AdminAccountPage() {
  const { currentUser, auditLogs, changeMyPassword, hasPermission } = useAppContext();

  const canViewAllAuditLogs = hasPermission('view_audit_logs');

  // Password form state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Activity Log filters
  const [logSearch, setLogSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AuditLogCategory>('ALL');
  const [onlyMyActions, setOnlyMyActions] = useState(!canViewAllAuditLogs);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!oldPassword.trim()) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.trim().length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (oldPassword === newPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }

    setIsChangingPassword(true);
    try {
      await changeMyPassword(oldPassword, newPassword);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Your password has been updated.');
    } catch (err) {
      setPasswordError(
        err instanceof Error
          ? err.message
          : 'Unable to change password. Please verify your current password.'
      );
    } finally {
      setIsChangingPassword(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (onlyMyActions && log.actorName !== currentUser.name) {
        return false;
      }
      if (categoryFilter !== 'ALL' && log.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.target.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, categoryFilter, currentUser.name, logSearch, onlyMyActions]);

  const effectivePermissions =
    currentUser.role === 'SUPER_ADMIN'
      ? [
          'manage_students',
          'manage_admins',
          'manage_pyqs',
          'manage_resources',
          'manage_academics',
          'view_audit_logs',
        ]
      : currentUser.permissions ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
        <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
          Account Management
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Inspect your administrator identity, update your password, and review administrative activity logs.
        </p>
      </div>

      {/* Top Two-Column: Profile + Change Password */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Admin Profile Card */}
        <section className="min-w-0 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] font-display text-lg font-bold text-[var(--color-on-primary)]">
                {currentUser.avatarInitials}
              </div>
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl font-bold text-[var(--color-text-primary)]">
                  {currentUser.name}
                </h2>
                <p className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                  <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{currentUser.email}</span>
                </p>
              </div>
            </div>
            <StatusBadge status={currentUser.status} />
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] p-3">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Admin ID
              </dt>
              <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--color-text-primary)]">
                {currentUser.memberId}
              </dd>
            </div>

            <div className="rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] p-3">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Assigned Role
              </dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-semibold text-[var(--color-text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
                {currentUser.role}
              </dd>
            </div>
          </dl>

          <div className="mt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Granted Permissions ({effectivePermissions.length})
            </h3>
            {effectivePermissions.length === 0 ? (
              <p className="text-xs text-[var(--color-text-muted)]">
                No granular permissions assigned.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {effectivePermissions.map((perm) => (
                  <span
                    key={perm}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)]"
                  >
                    <UserCheck className="h-3 w-3" aria-hidden="true" />
                    {perm}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Change Password Card */}
        <section className="min-w-0 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                  Change Password
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Update your administrator sign-in credentials
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            >
              {showPasswords ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Hide
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Show
                </>
              )}
            </button>
          </div>

          <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3.5">
            {passwordError && (
              <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
                {passwordError}
              </div>
            )}
            {passwordSuccess && (
              <div className="flex items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-on-tertiary-container)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Current Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                New Password (8+ characters)
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Confirm New Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={isChangingPassword}
                className="inline-flex items-center justify-center rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isChangingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Administrative Activity Log Viewer */}
      <section className="min-w-0 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                Administrative Activity Log
              </h2>
              <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
                Showing {filteredLogs.length} of {auditLogs.length} recorded events
              </p>
            </div>
          </div>

          {canViewAllAuditLogs && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)]">
              <input
                type="checkbox"
                checked={onlyMyActions}
                onChange={(e) => setOnlyMyActions(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[var(--color-info)]"
              />
              Only my actions
            </label>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchBar
            value={logSearch}
            onChange={setLogSearch}
            placeholder="Filter logs by actor, action, or target..."
            className="flex-1"
          />
          <select
            aria-label="Filter logs by category"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'ALL' | AuditLogCategory)
            }
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="py-10 text-center text-sm text-[var(--color-text-muted)]">
            No audit log entries match the current filters.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  <th className="px-3.5 py-3">Timestamp</th>
                  <th className="px-3.5 py-3">Actor</th>
                  <th className="px-3.5 py-3">Category</th>
                  <th className="px-3.5 py-3">Action</th>
                  <th className="px-3.5 py-3">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--color-bg-subtle)]/60">
                    <td className="whitespace-nowrap px-3.5 py-3 text-xs font-medium tabular-nums text-[var(--color-text-muted)]">
                      {log.timestamp}
                    </td>
                    <td className="px-3.5 py-3">
                      <span className="font-semibold text-[var(--color-text-primary)]">
                        {log.actorName}
                      </span>
                      <span className="ml-1.5 rounded-full bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-text-muted)]">
                        {log.actorRole}
                      </span>
                    </td>
                    <td className="px-3.5 py-3">
                      <span className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[var(--color-on-secondary-container)]">
                        {log.category}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 font-medium text-[var(--color-text-primary)]">
                      {log.action}
                    </td>
                    <td className="px-3.5 py-3 text-xs text-[var(--color-text-secondary)]">
                      {log.target}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default AdminAccountPage;
