import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Edit3,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SearchBar,
  StatusBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type {
  AccountStatus,
  AdminAccount,
  AdminPermission,
  CreateAdminAccountPayload,
  UpdateAdminAccountPayload,
} from '../../types';

const ALL_PERMISSIONS: { key: AdminPermission; label: string; description: string }[] = [
  {
    key: 'manage_students',
    label: 'Manage Students',
    description: 'Provision, edit, and activate/deactivate student accounts',
  },
  {
    key: 'manage_admins',
    label: 'Manage Admins',
    description: 'Create and modify administrator accounts and permissions',
  },
  {
    key: 'manage_pyqs',
    label: 'Manage PYQs',
    description: 'Upload, edit, and delete previous year question papers',
  },
  {
    key: 'manage_resources',
    label: 'Manage Resources',
    description: 'Publish, edit, and delete study resources',
  },
  {
    key: 'manage_academics',
    label: 'Manage Academics',
    description: 'Configure branches, semesters, and subject mappings',
  },
  {
    key: 'view_audit_logs',
    label: 'View Audit Logs',
    description: 'Inspect platform-wide administrative audit history',
  },
];

const STATUS_OPTIONS: AccountStatus[] = ['Active', 'PendingSetup', 'Inactive'];

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let pwd = 'Adm';
  for (let i = 0; i < 7; i += 1) {
    pwd += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${pwd}!9`;
}

export function AdminAdminsPage() {
  const {
    currentUser,
    adminAccounts,
    createAdminAccount,
    updateAdminAccount,
    toggleAdminStatus,
    addToast,
  } = useAppContext();

  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'SUPER_ADMIN' | 'ADMIN'>('ALL');
  const [createdAdminNotice, setCreatedAdminNotice] = useState<{
    name: string;
    adminId: string;
    email: string;
    role: 'SUPER_ADMIN' | 'ADMIN';
    status: AccountStatus;
  } | null>(null);

  // Create modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateAdminAccountPayload>({
    name: '',
    adminId: '',
    email: '',
    role: 'ADMIN',
    permissions: ['manage_pyqs', 'manage_resources'],
    status: 'PendingSetup',
    temporaryPassword: '',
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Edit modal
  const [editingAdmin, setEditingAdmin] = useState<AdminAccount | null>(null);
  const [editForm, setEditForm] = useState<UpdateAdminAccountPayload>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Confirm status toggle
  const [statusTarget, setStatusTarget] = useState<{
    admin: AdminAccount;
    nextStatus: AccountStatus;
  } | null>(null);

  const activeSuperAdmins = useMemo(
    () =>
      adminAccounts.filter(
        (a) => a.role === 'SUPER_ADMIN' && a.status === 'Active'
      ),
    [adminAccounts]
  );

  const isLastActiveSuperAdmin = (admin: AdminAccount) =>
    admin.role === 'SUPER_ADMIN' &&
    admin.status === 'Active' &&
    activeSuperAdmins.length <= 1 &&
    activeSuperAdmins[0]?.id === admin.id;

  const filteredAdmins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adminAccounts.filter((admin) => {
      if (roleFilter !== 'ALL' && admin.role !== roleFilter) return false;
      if (!q) return true;
      return (
        admin.name.toLowerCase().includes(q) ||
        admin.adminId.toLowerCase().includes(q) ||
        admin.email.toLowerCase().includes(q)
      );
    });
  }, [adminAccounts, roleFilter, searchQuery]);

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            Admin Management
          </h1>
        </div>
        <EmptyState
          icon={<ShieldAlert className="h-6 w-6" />}
          title="Access Restricted"
          description="Only Super Administrators (SUPER_ADMIN) can view, create, edit, or deactivate administrator accounts. Portal Administrators cannot elevate permissions or manage admin identities."
        />
      </div>
    );
  }

  const openCreateModal = () => {
    setCreateForm({
      name: '',
      adminId: '',
      email: '',
      role: 'ADMIN',
      permissions: ['manage_pyqs', 'manage_resources'],
      status: 'PendingSetup',
      temporaryPassword: generateTempPassword(),
    });
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const toggleCreatePermission = (perm: AdminPermission) => {
    setCreateForm((prev) => {
      const exists = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: exists
          ? prev.permissions.filter((p) => p !== perm)
          : [...prev.permissions, perm],
      };
    });
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!createForm.name.trim()) {
      setCreateError('Full Name is required.');
      return;
    }
    if (!createForm.adminId.trim()) {
      setCreateError('Admin ID is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email.trim())) {
      setCreateError('Please enter a valid email address.');
      return;
    }
    if (!createForm.temporaryPassword || createForm.temporaryPassword.trim().length < 8) {
      setCreateError('Temporary password must be at least 8 characters.');
      return;
    }
    if (createForm.role === 'ADMIN' && createForm.permissions.length === 0) {
      setCreateError('Select at least one permission for an Admin account.');
      return;
    }

    setIsCreating(true);
    try {
      const created = await createAdminAccount({
        ...createForm,
        name: createForm.name.trim(),
        adminId: createForm.adminId.trim().toUpperCase(),
        email: createForm.email.trim().toLowerCase(),
      });
      setCreatedAdminNotice({
        name: created.name,
        adminId: created.adminId,
        email: created.email,
        role: created.role,
        status: created.status,
      });
      setCreateForm((prev) => ({ ...prev, temporaryPassword: '' }));
      setIsCreateOpen(false);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Unable to create administrator account.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const openEditModal = (admin: AdminAccount) => {
    setEditingAdmin(admin);
    setEditForm({
      name: admin.name,
      adminId: admin.adminId,
      role: admin.role,
      permissions: [...admin.permissions],
      status: admin.status,
    });
    setEditError(null);
  };

  const toggleEditPermission = (perm: AdminPermission) => {
    setEditForm((prev) => {
      const current = prev.permissions ?? [];
      const exists = current.includes(perm);
      return {
        ...prev,
        permissions: exists ? current.filter((p) => p !== perm) : [...current, perm],
      };
    });
  };

  const editViolatesLastSuperAdmin = Boolean(
    editingAdmin &&
      isLastActiveSuperAdmin(editingAdmin) &&
      (editForm.role === 'ADMIN' || editForm.status === 'Inactive')
  );

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    setEditError(null);

    if (!editForm.name?.trim()) {
      setEditError('Full Name is required.');
      return;
    }
    if (editViolatesLastSuperAdmin) {
      setEditError(
        'Cannot demote or deactivate the last active Super Admin account.'
      );
      return;
    }

    setIsUpdating(true);
    try {
      await updateAdminAccount(editingAdmin.id, {
        ...editForm,
        name: editForm.name.trim(),
        adminId: editForm.adminId?.trim().toUpperCase(),
        permissions:
          editForm.role === 'SUPER_ADMIN'
            ? ALL_PERMISSIONS.map((p) => p.key)
            : editForm.permissions,
      });
      setEditingAdmin(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update administrator account.'
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDeactivateClick = (admin: AdminAccount) => {
    const isInactive = admin.status === 'Inactive';
    const nextStatus: AccountStatus = isInactive ? 'Active' : 'Inactive';

    if (nextStatus === 'Inactive' && isLastActiveSuperAdmin(admin)) {
      addToast(
        'Cannot deactivate the last active Super Admin account. Promote another Super Admin first.',
        'warning'
      );
      return;
    }

    setStatusTarget({ admin, nextStatus });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            Admin Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Configure administrator roles, granular permissions, and account status across the platform.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Create Admin Account
        </button>
      </div>

      {/* Safeguard Note */}
      <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] px-4 py-3 text-xs text-[var(--color-on-secondary-container)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Governance safeguard:</strong> EduDrishti requires at least one active{' '}
          <span className="font-semibold">SUPER_ADMIN</span> at all times. Currently active Super Admins:{' '}
          <span className="font-bold tabular-nums">{activeSuperAdmins.length}</span>.
        </p>
      </div>

      {/* Temporary Setup Notice (never displays permanent passwords) */}
      {createdAdminNotice && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-[var(--color-on-tertiary-container)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Temporary Setup Notice — {createdAdminNotice.name} ({createdAdminNotice.adminId})
              </p>
              <p className="mt-0.5 leading-relaxed">
                Account provisioned for <span className="font-mono-meta">{createdAdminNotice.email}</span>{' '}
                with role <span className="font-semibold">{createdAdminNotice.role}</span> and status{' '}
                <span className="font-semibold">{createdAdminNotice.status}</span>. First-time login
                requires setting a permanent password. Permanent passwords are never stored or displayed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreatedAdminNotice(null)}
            className="shrink-0 self-end rounded-full border border-current/25 px-3 py-1 text-[11px] font-semibold hover:bg-black/5 sm:self-center cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search admins by name, ID, or email..."
          className="w-full sm:max-w-md"
        />
        <div className="flex items-center gap-2">
          {(['ALL', 'SUPER_ADMIN', 'ADMIN'] as const).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                roleFilter === role
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
              }`}
            >
              {role === 'ALL' ? 'All Roles' : role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'}
            </button>
          ))}
        </div>
      </section>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                <th className="px-4 py-3.5">Administrator</th>
                <th className="px-4 py-3.5">Admin ID</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Permissions</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {filteredAdmins.map((admin) => {
                const isInactive = admin.status === 'Inactive';
                const lastSuper = isLastActiveSuperAdmin(admin);
                return (
                  <tr key={admin.id} className="hover:bg-[var(--color-bg-subtle)]/60">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-container)] text-xs font-bold text-[var(--color-on-primary-container)]">
                          {admin.avatarInitials}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[var(--color-text-primary)]">
                            {admin.name}
                            {admin.id === currentUser.id && (
                              <span className="ml-2 rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-tertiary-container)]">
                                You
                              </span>
                            )}
                          </p>
                          <p className="truncate text-xs text-[var(--color-text-muted)]">
                            {admin.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono-meta text-xs font-semibold tabular-nums text-[var(--color-text-primary)]">
                      {admin.adminId}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          admin.role === 'SUPER_ADMIN'
                            ? 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                            : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                        }`}
                      >
                        {admin.role}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {admin.permissions.slice(0, 3).map((perm) => (
                          <span
                            key={perm}
                            className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
                          >
                            {perm}
                          </span>
                        ))}
                        {admin.permissions.length > 3 && (
                          <span className="rounded-full bg-[var(--color-secondary-container)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--color-on-secondary-container)]">
                            +{admin.permissions.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={admin.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(admin)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeactivateClick(admin)}
                          title={
                            lastSuper
                              ? 'Cannot deactivate the last active Super Admin'
                              : undefined
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                            lastSuper
                              ? 'cursor-not-allowed border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)] opacity-70'
                              : isInactive
                                ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                                : 'border-[var(--color-error)]/25 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                          }`}
                        >
                          {isInactive ? (
                            <>
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Activate
                            </>
                          ) : (
                            <>
                              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                              Deactivate
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {filteredAdmins.map((admin) => {
          const isInactive = admin.status === 'Inactive';
          const lastSuper = isLastActiveSuperAdmin(admin);
          return (
            <article
              key={admin.id}
              className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-[var(--color-text-primary)]">
                    {admin.name}
                  </h3>
                  <p className="truncate text-xs text-[var(--color-text-muted)]">
                    {admin.adminId} · {admin.email}
                  </p>
                </div>
                <StatusBadge status={admin.status} />
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-[var(--color-primary-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-on-primary-container)]">
                  {admin.role}
                </span>
                {admin.permissions.map((perm) => (
                  <span
                    key={perm}
                    className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--color-text-secondary)]"
                  >
                    {perm}
                  </span>
                ))}
              </div>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(admin)}
                  className="flex-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)]"
                >
                  Edit & Permissions
                </button>
                <button
                  type="button"
                  onClick={() => handleDeactivateClick(admin)}
                  className={`flex-1 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                    lastSuper
                      ? 'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]'
                      : isInactive
                        ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                        : 'border-[var(--color-error)]/25 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                  }`}
                >
                  {isInactive ? 'Activate' : 'Deactivate'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Create Admin Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create Admin Account"
        subtitle="Provision a new administrator with role-based permissions."
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-admin-form"
              disabled={isCreating}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isCreating ? 'Creating...' : 'Create Admin'}
            </button>
          </>
        }
      >
        <form id="create-admin-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={createForm.name}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g. Dr. Meera Subramanian"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Admin ID *
              </label>
              <input
                type="text"
                required
                value={createForm.adminId}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, adminId: e.target.value }))
                }
                placeholder="e.g. EDADM004"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Email *
              </label>
              <input
                type="email"
                required
                value={createForm.email}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="meera.s@edudrishti.edu"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Role *
              </label>
              <select
                value={createForm.role}
                onChange={(e) => {
                  const nextRole = e.target.value as 'SUPER_ADMIN' | 'ADMIN';
                  setCreateForm((prev) => ({
                    ...prev,
                    role: nextRole,
                    permissions:
                      nextRole === 'SUPER_ADMIN'
                        ? ALL_PERMISSIONS.map((p) => p.key)
                        : prev.permissions,
                  }));
                }}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                <option value="ADMIN">ADMIN</option>
                <option
                  value="SUPER_ADMIN"
                  disabled={currentUser.role !== 'SUPER_ADMIN'}
                >
                  SUPER_ADMIN {currentUser.role !== 'SUPER_ADMIN' ? '(Super Admin only)' : ''}
                </option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Account Status
              </label>
              <select
                value={createForm.status}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    status: e.target.value as AccountStatus,
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">
                  Temporary Password *
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setCreateForm((prev) => ({
                      ...prev,
                      temporaryPassword: generateTempPassword(),
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-info)] hover:underline"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Generate
                </button>
              </div>
              <div className="relative flex items-center">
                <KeyRound
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--color-text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  required
                  value={createForm.temporaryPassword ?? ''}
                  onChange={(e) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      temporaryPassword: e.target.value,
                    }))
                  }
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2 pl-9 pr-3 font-mono text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>
              <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                One-time setup credential only. The administrator must replace it with a permanent
                password on first login.
              </p>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-[var(--color-text-secondary)]">
              Permissions {createForm.role === 'SUPER_ADMIN' && '(All granted for Super Admin)'}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ALL_PERMISSIONS.map((perm) => {
                const checked =
                  createForm.role === 'SUPER_ADMIN' ||
                  createForm.permissions.includes(perm.key);
                return (
                  <label
                    key={perm.key}
                    className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={createForm.role === 'SUPER_ADMIN'}
                      onChange={() => toggleCreatePermission(perm.key)}
                      className="mt-0.5 h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
                    />
                    <span>
                      <span className="block font-semibold text-[var(--color-text-primary)]">
                        {perm.label}
                      </span>
                      <span className="block text-[11px] text-[var(--color-text-muted)]">
                        {perm.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Admin Modal */}
      <Modal
        isOpen={Boolean(editingAdmin)}
        onClose={() => setEditingAdmin(null)}
        title="Edit Admin & Permissions"
        subtitle={editingAdmin ? `${editingAdmin.adminId} · ${editingAdmin.email}` : undefined}
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingAdmin(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-admin-form"
              disabled={isUpdating || editViolatesLastSuperAdmin}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isUpdating ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-admin-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          {editViolatesLastSuperAdmin && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-text-primary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]" aria-hidden="true" />
              <span>
                Warning: This is the last active Super Admin account. Demoting it to ADMIN or setting its status to Inactive is blocked to prevent administrative lockout.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={editForm.name ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, name: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Admin ID
              </label>
              <input
                type="text"
                value={editForm.adminId ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, adminId: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Role
              </label>
              <select
                value={editForm.role ?? 'ADMIN'}
                onChange={(e) => {
                  const nextRole = e.target.value as 'SUPER_ADMIN' | 'ADMIN';
                  setEditForm((prev) => ({
                    ...prev,
                    role: nextRole,
                    permissions:
                      nextRole === 'SUPER_ADMIN'
                        ? ALL_PERMISSIONS.map((p) => p.key)
                        : prev.permissions ?? [],
                  }));
                }}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                <option value="ADMIN">ADMIN</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Account Status
              </label>
              <select
                value={editForm.status ?? 'Active'}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    status: e.target.value as AccountStatus,
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-[var(--color-text-secondary)]">
              Assigned Permissions
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ALL_PERMISSIONS.map((perm) => {
                const checked =
                  editForm.role === 'SUPER_ADMIN' ||
                  (editForm.permissions ?? []).includes(perm.key);
                return (
                  <label
                    key={perm.key}
                    className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-2.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={editForm.role === 'SUPER_ADMIN'}
                      onChange={() => toggleEditPermission(perm.key)}
                      className="mt-0.5 h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
                    />
                    <span>
                      <span className="block font-semibold text-[var(--color-text-primary)]">
                        {perm.label}
                      </span>
                      <span className="block text-[11px] text-[var(--color-text-muted)]">
                        {perm.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            void toggleAdminStatus(
              statusTarget.admin.id,
              statusTarget.nextStatus
            ).catch(() => {});
          }
        }}
        title={
          statusTarget?.nextStatus === 'Active'
            ? 'Activate Administrator'
            : 'Deactivate Administrator'
        }
        message={
          statusTarget
            ? statusTarget.nextStatus === 'Active'
              ? `Reactivate ${statusTarget.admin.name} (${statusTarget.admin.adminId})?`
              : `Deactivate ${statusTarget.admin.name} (${statusTarget.admin.adminId})? They will lose access to the admin portal.`
            : ''
        }
        confirmLabel={statusTarget?.nextStatus === 'Active' ? 'Activate' : 'Deactivate'}
        variant={statusTarget?.nextStatus === 'Active' ? 'primary' : 'danger'}
      />
    </div>
  );
}

export default AdminAdminsPage;
