import { useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Edit3,
  Eye,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SearchBar,
  StatusBadge,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type {
  AccountStatus,
  CreateStudentAccountPayload,
  StudentAccount,
  StudyMode,
  UpdateStudentAccountPayload,
} from '../../types';

const STATUS_OPTIONS: AccountStatus[] = ['Active', 'PendingSetup', 'Inactive'];
const SEMESTER_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];
const STUDY_MODE_OPTIONS: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const symbols = '@#$!';
  let pwd = 'Edu';
  for (let i = 0; i < 6; i += 1) {
    pwd += chars[Math.floor(Math.random() * chars.length)];
  }
  pwd += symbols[Math.floor(Math.random() * symbols.length)];
  pwd += Math.floor(10 + Math.random() * 89).toString();
  return pwd;
}

export function AdminStudentsPage() {
  const location = useLocation();
  const {
    studentAccounts,
    branches,
    hasPermission,
    createStudentAccount,
    updateStudentAccount,
    toggleStudentStatus,
  } = useAppContext();

  const canManageStudents = hasPermission('manage_students');

  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [semesterFilter, setSemesterFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [createdStudentNotice, setCreatedStudentNotice] = useState<{
    name: string;
    studentId: string;
    email: string;
    status: AccountStatus;
    sendInviteEmail: boolean;
  } | null>(null);

  // Create modal state
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(() => {
    const navState = location.state as { openCreate?: boolean } | null;
    return Boolean(navState?.openCreate && canManageStudents);
  });
  const [createForm, setCreateForm] = useState<CreateStudentAccountPayload>(() => ({
    name: '',
    studentId: '',
    email: '',
    branch: branches[0]?.code || 'CSE',
    semester: 1,
    academicYear: '2026–2027',
    status: 'PendingSetup',
    temporaryPassword: generateTempPassword(),
    sendInviteEmail: true,
  }));
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // View profile modal
  const [viewingStudent, setViewingStudent] = useState<StudentAccount | null>(null);

  // Edit modal
  const [editingStudent, setEditingStudent] = useState<StudentAccount | null>(null);
  const [editForm, setEditForm] = useState<UpdateStudentAccountPayload>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  // Toggle status ConfirmDialog
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<{
    student: StudentAccount;
    nextStatus: AccountStatus;
  } | null>(null);

  const branchOptions = useMemo(() => {
    const codes = new Set<string>(branches.map((b) => b.code));
    studentAccounts.forEach((s) => {
      if (s.branch) codes.add(s.branch);
    });
    return Array.from(codes);
  }, [branches, studentAccounts]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentAccounts.filter((student) => {
      if (branchFilter !== 'ALL' && student.branch !== branchFilter) return false;
      if (semesterFilter !== 'ALL' && student.semester !== Number(semesterFilter)) {
        return false;
      }
      if (statusFilter !== 'ALL' && student.status !== statusFilter) return false;
      if (!q) return true;
      return (
        student.name.toLowerCase().includes(q) ||
        student.studentId.toLowerCase().includes(q) ||
        student.email.toLowerCase().includes(q)
      );
    });
  }, [branchFilter, searchQuery, semesterFilter, statusFilter, studentAccounts]);

  const activeFilterCount =
    (branchFilter !== 'ALL' ? 1 : 0) +
    (semesterFilter !== 'ALL' ? 1 : 0) +
    (statusFilter !== 'ALL' ? 1 : 0);

  const resetFilters = () => {
    setSearchQuery('');
    setBranchFilter('ALL');
    setSemesterFilter('ALL');
    setStatusFilter('ALL');
  };

  const openCreateModal = () => {
    setCreateForm({
      name: '',
      studentId: '',
      email: '',
      branch: branches[0]?.code || 'CSE',
      semester: 1,
      academicYear: '2026–2027',
      status: 'PendingSetup',
      temporaryPassword: generateTempPassword(),
      sendInviteEmail: true,
    });
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!createForm.name.trim()) {
      setCreateError('Full Name is required.');
      return;
    }
    if (!createForm.studentId.trim()) {
      setCreateError('Student ID / Enrollment Number is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email.trim())) {
      setCreateError('Please enter a valid institutional email address.');
      return;
    }
    if (!createForm.temporaryPassword || createForm.temporaryPassword.trim().length < 8) {
      setCreateError('Temporary password must be at least 8 characters.');
      return;
    }
    if (!createForm.academicYear.trim()) {
      setCreateError('Academic Year is required (e.g. 2026–2027).');
      return;
    }

    setIsCreating(true);
    try {
      const created = await createStudentAccount({
        ...createForm,
        name: createForm.name.trim(),
        studentId: createForm.studentId.trim().toUpperCase(),
        email: createForm.email.trim().toLowerCase(),
        academicYear: createForm.academicYear.trim(),
      });
      setCreatedStudentNotice({
        name: created.name,
        studentId: created.studentId,
        email: created.email,
        status: created.status,
        sendInviteEmail: Boolean(createForm.sendInviteEmail),
      });
      setCreateForm((prev) => ({ ...prev, temporaryPassword: '' }));
      setIsCreateOpen(false);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Unable to create student account.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const openEditModal = (student: StudentAccount) => {
    setEditingStudent(student);
    setEditForm({
      name: student.name,
      studentId: student.studentId,
      branch: student.branch,
      semester: student.semester,
      academicYear: student.academicYear,
      status: student.status,
      studyMode: student.studyMode,
      bio: student.bio,
      isTutor: student.isTutor,
    });
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setEditError(null);

    if (!editForm.name?.trim()) {
      setEditError('Full Name cannot be empty.');
      return;
    }
    if (!editForm.studentId?.trim()) {
      setEditError('Student ID cannot be empty.');
      return;
    }

    setIsUpdating(true);
    try {
      await updateStudentAccount(editingStudent.id, {
        ...editForm,
        name: editForm.name.trim(),
        studentId: editForm.studentId.trim().toUpperCase(),
      });
      setEditingStudent(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update student account.'
      );
    } finally {
      setIsUpdating(false);
    }
  };

  if (!canManageStudents) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You do not have the manage_students permission required to view or provision student accounts."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            Student Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Provision student accounts, manage academic enrollments, and control account activation status.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Create Student Account
        </button>
      </div>

      {/* Temporary Setup Notice (never displays permanent passwords) */}
      {createdStudentNotice && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-4 py-3 text-xs text-[var(--color-on-tertiary-container)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Temporary Setup Notice — {createdStudentNotice.name} ({createdStudentNotice.studentId})
              </p>
              <p className="mt-0.5 leading-relaxed">
                Account provisioned for <span className="font-mono-meta">{createdStudentNotice.email}</span>{' '}
                (Status: <span className="font-semibold">{createdStudentNotice.status}</span>).
                {createdStudentNotice.sendInviteEmail
                  ? ' Onboarding invite dispatched.'
                  : ''}{' '}
                The student must complete first-time password setup on initial sign-in. Permanent
                passwords are never stored or displayed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreatedStudentNotice(null)}
            className="shrink-0 self-end rounded-full border border-current/25 px-3 py-1 text-[11px] font-semibold hover:bg-black/5 sm:self-center cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by name, enrollment ID, or email..."
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="ALL">All Branches</option>
              {branchOptions.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by semester"
              value={semesterFilter}
              onChange={(e) => setSemesterFilter(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="ALL">All Semesters</option>
              {SEMESTER_OPTIONS.map((sem) => (
                <option key={sem} value={String(sem)}>
                  Semester {sem}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <select
              aria-label="Filter by account status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="ALL">All Statuses</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            {(activeFilterCount > 0 || searchQuery) && (
              <button
                type="button"
                onClick={resetFilters}
                className="shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-secondary-container)]"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
          <span className="tabular-nums">
            Showing <strong className="text-[var(--color-text-primary)]">{filteredStudents.length}</strong> of{' '}
            <strong className="text-[var(--color-text-primary)]">{studentAccounts.length}</strong> students
          </span>
          <div className="flex flex-wrap gap-3 tabular-nums">
            <span>Active: {studentAccounts.filter((s) => s.status === 'Active').length}</span>
            <span>PendingSetup: {studentAccounts.filter((s) => s.status === 'PendingSetup').length}</span>
            <span>Inactive: {studentAccounts.filter((s) => s.status === 'Inactive').length}</span>
          </div>
        </div>
      </section>

      {/* Results: Empty / Table (Desktop) + Cards (Mobile) */}
      {filteredStudents.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No matching student accounts"
          description="Try adjusting your search query or filters, or provision a new student account."
          actionLabel="Create Student Account"
          onAction={openCreateModal}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    <th className="px-4 py-3.5">Student</th>
                    <th className="px-4 py-3.5">Student ID</th>
                    <th className="px-4 py-3.5">Branch & Sem</th>
                    <th className="px-4 py-3.5">Academic Year</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredStudents.map((student) => {
                    const isInactive = student.status === 'Inactive';
                    const nextStatus: AccountStatus = isInactive ? 'Active' : 'Inactive';
                    return (
                      <tr
                        key={student.id}
                        className="transition-colors hover:bg-[var(--color-bg-subtle)]/60"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-xs font-bold text-[var(--color-on-secondary-container)]">
                              {student.avatarInitials}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[var(--color-text-primary)]">
                                {student.name}
                              </p>
                              <p className="truncate text-xs text-[var(--color-text-muted)]">
                                {student.email}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono-meta text-xs font-semibold tabular-nums text-[var(--color-text-primary)]">
                          {student.studentId}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-[var(--color-text-secondary)]">
                          {student.branch} · Sem {student.semester}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-[var(--color-text-muted)]">
                          {student.academicYear}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={student.status} />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingStudent(student)}
                              title="View profile"
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(student)}
                              title="Edit student"
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setStatusConfirmTarget({ student, nextStatus })
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                isInactive
                                  ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)] hover:opacity-90'
                                  : 'border-[var(--color-error)]/25 bg-[var(--color-error-container)] text-[var(--color-on-error-container)] hover:opacity-90'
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

          {/* Mobile Card List */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredStudents.map((student) => {
              const isInactive = student.status === 'Inactive';
              const nextStatus: AccountStatus = isInactive ? 'Active' : 'Inactive';
              return (
                <article
                  key={student.id}
                  className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-xs font-bold text-[var(--color-on-secondary-container)]">
                        {student.avatarInitials}
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate font-semibold text-[var(--color-text-primary)]">
                          {student.name}
                        </h3>
                        <p className="truncate text-xs text-[var(--color-text-muted)]">
                          {student.email}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={student.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] p-2.5 text-xs tabular-nums">
                    <div>
                      <span className="text-[var(--color-text-muted)]">ID: </span>
                      <span className="font-semibold text-[var(--color-text-primary)]">
                        {student.studentId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--color-text-muted)]">Year: </span>
                      <span className="font-medium text-[var(--color-text-primary)]">
                        {student.academicYear}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[var(--color-text-muted)]">Program: </span>
                      <span className="font-medium text-[var(--color-text-primary)]">
                        {student.branch} · Semester {student.semester}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setViewingStudent(student)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(student)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-medium text-[var(--color-on-secondary-container)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusConfirmTarget({ student, nextStatus })}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                        isInactive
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
        </>
      )}

      {/* Create Student Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create Student Account"
        subtitle="Provision a new student identity with branch, semester, and temporary credentials."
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
              form="create-student-form"
              disabled={isCreating}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isCreating ? 'Creating...' : 'Create Student'}
            </button>
          </>
        }
      >
        <form id="create-student-form" onSubmit={handleCreateSubmit} className="space-y-4">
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
                placeholder="e.g. Ananya Verma"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Student ID / Enrollment Number *
              </label>
              <input
                type="text"
                required
                value={createForm.studentId}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, studentId: e.target.value }))
                }
                placeholder="e.g. ED2026CSE109"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Institutional Email *
              </label>
              <input
                type="email"
                required
                value={createForm.email}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, email: e.target.value }))
                }
                placeholder="ananya.verma@edudrishti.edu"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Branch *
              </label>
              <select
                value={createForm.branch}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, branch: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {branchOptions.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Semester (1–8) *
              </label>
              <select
                value={createForm.semester}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    semester: Number(e.target.value),
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    Semester {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Academic Year *
              </label>
              <input
                type="text"
                required
                value={createForm.academicYear}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, academicYear: e.target.value }))
                }
                placeholder="2026–2027"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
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
                  Auto-Generate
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
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-2 pl-9 pr-3 font-mono text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
                />
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(createForm.sendInviteEmail)}
              onChange={(e) =>
                setCreateForm((prev) => ({
                  ...prev,
                  sendInviteEmail: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
            />
            <span>
              <span className="flex items-center gap-1.5 font-semibold text-[var(--color-text-primary)]">
                <Mail className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
                Send Amazon SES Invitation Email
              </span>
              <span className="block text-xs text-[var(--color-text-muted)]">
                Dispatches onboarding instructions and temporary sign-in credentials to the student.
              </span>
            </span>
          </label>
        </form>
      </Modal>

      {/* View Student Profile Modal */}
      <Modal
        isOpen={Boolean(viewingStudent)}
        onClose={() => setViewingStudent(null)}
        title={viewingStudent?.name ?? 'Student Profile'}
        subtitle={
          viewingStudent
            ? `${viewingStudent.studentId} · ${viewingStudent.email}`
            : undefined
        }
        maxWidth="md"
        footer={
          <button
            type="button"
            onClick={() => setViewingStudent(null)}
            className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
          >
            Close
          </button>
        }
      >
        {viewingStudent && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] p-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-sm font-bold text-[var(--color-on-secondary-container)]">
                  {viewingStudent.avatarInitials}
                </div>
                <div>
                  <p className="font-semibold text-[var(--color-text-primary)]">
                    {viewingStudent.branch} · Semester {viewingStudent.semester}
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
                    Academic Year {viewingStudent.academicYear} · {viewingStudent.studyMode} Mode
                  </p>
                </div>
              </div>
              <StatusBadge status={viewingStudent.status} />
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Academic Bio
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-[var(--color-text-secondary)]">
                {viewingStudent.bio || 'No bio provided.'}
              </p>
            </div>

            {viewingStudent.subjects.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Enrolled Subjects
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {viewingStudent.subjects.map((sub) => (
                    <SubjectBadge key={sub} label={sub} />
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] p-3 text-xs tabular-nums">
              <div>
                <span className="text-[var(--color-text-muted)]">Peer Tutor: </span>
                <span className="font-semibold text-[var(--color-text-primary)]">
                  {viewingStudent.isTutor ? 'Yes' : 'No'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-text-muted)]">GPA: </span>
                <span className="font-semibold text-[var(--color-text-primary)]">
                  {viewingStudent.gpa ?? '—'}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-[var(--color-text-muted)]">Created: </span>
                <span className="font-medium text-[var(--color-text-primary)]">
                  {new Date(viewingStudent.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Student Details Modal */}
      <Modal
        isOpen={Boolean(editingStudent)}
        onClose={() => setEditingStudent(null)}
        title="Edit Student Details"
        subtitle={editingStudent ? `${editingStudent.email}` : undefined}
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingStudent(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-student-form"
              disabled={isUpdating}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isUpdating ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-student-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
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
                Student ID *
              </label>
              <input
                type="text"
                required
                value={editForm.studentId ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, studentId: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Branch
              </label>
              <select
                value={editForm.branch ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, branch: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {branchOptions.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Semester
              </label>
              <select
                value={editForm.semester ?? 1}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    semester: Number(e.target.value),
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {SEMESTER_OPTIONS.map((sem) => (
                  <option key={sem} value={sem}>
                    Semester {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Academic Year
              </label>
              <input
                type="text"
                value={editForm.academicYear ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, academicYear: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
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

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Preferred Study Mode
              </label>
              <select
                value={editForm.studyMode ?? 'Hybrid'}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    studyMode: e.target.value as StudyMode,
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {STUDY_MODE_OPTIONS.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
                <input
                  type="checkbox"
                  checked={Boolean(editForm.isTutor)}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, isTutor: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
                />
                Peer Tutor Enabled
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Bio
              </label>
              <textarea
                rows={3}
                value={editForm.bio ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, bio: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(statusConfirmTarget)}
        onClose={() => setStatusConfirmTarget(null)}
        onConfirm={() => {
          if (statusConfirmTarget) {
            void toggleStudentStatus(
              statusConfirmTarget.student.id,
              statusConfirmTarget.nextStatus
            ).catch(() => {});
          }
        }}
        title={
          statusConfirmTarget?.nextStatus === 'Active'
            ? 'Activate Student Account'
            : 'Deactivate Student Account'
        }
        message={
          statusConfirmTarget
            ? statusConfirmTarget.nextStatus === 'Active'
              ? `Restore portal access for ${statusConfirmTarget.student.name} (${statusConfirmTarget.student.studentId})?`
              : `Deactivate ${statusConfirmTarget.student.name} (${statusConfirmTarget.student.studentId})? They will no longer be able to sign in until reactivated.`
            : ''
        }
        confirmLabel={
          statusConfirmTarget?.nextStatus === 'Active' ? 'Activate' : 'Deactivate'
        }
        variant={statusConfirmTarget?.nextStatus === 'Active' ? 'primary' : 'danger'}
      />
    </div>
  );
}

export default AdminStudentsPage;
