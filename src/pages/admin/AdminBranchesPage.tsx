import { useMemo, useState, type FormEvent } from 'react';
import {
  Edit3,
  GitBranch,
  Plus,
  ShieldAlert,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SearchBar,
  StatusBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { branchItemToRef, matchesBranch } from '../../services/apiClient';
import type { BranchItem, CreateBranchPayload } from '../../types';

export function AdminBranchesPage() {
  const {
    branches,
    subjects,
    studentAccounts,
    hasPermission,
    createBranch,
    updateBranch,
    deleteBranch,
  } = useAppContext();

  const canManageAcademics = hasPermission('manage_academics');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  // Add modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<CreateBranchPayload>({
    code: '',
    name: '',
    departmentHead: '',
    isActive: true,
  });
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Edit modal
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [editForm, setEditForm] = useState<Partial<BranchItem>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete ConfirmDialog
  const [deleteTarget, setDeleteTarget] = useState<BranchItem | null>(null);

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branches.filter((branch) => {
      if (statusFilter === 'ACTIVE' && !branch.isActive) return false;
      if (statusFilter === 'INACTIVE' && branch.isActive) return false;
      if (!q) return true;
      return (
        branch.code.toLowerCase().includes(q) ||
        branch.name.toLowerCase().includes(q) ||
        (branch.departmentHead?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [branches, searchQuery, statusFilter]);

  const branchMetrics = useMemo(() => {
    const map = new Map<string, { subjectCount: number; studentCount: number }>();
    branches.forEach((b) => {
      const branchRef = branchItemToRef(b);
      const subjectCount = subjects.filter((s) =>
        matchesBranch(s, branchRef, branches)
      ).length;
      const studentCount = studentAccounts.filter((stu) =>
        matchesBranch(stu, branchRef, branches)
      ).length;
      map.set(b.id, { subjectCount, studentCount });
    });
    return map;
  }, [branches, studentAccounts, subjects]);

  if (!canManageAcademics) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You need the manage_academics permission to create, update, or remove academic branches."
      />
    );
  }

  const openAddModal = () => {
    setAddForm({
      code: '',
      name: '',
      departmentHead: '',
      isActive: true,
    });
    setAddError(null);
    setIsAddOpen(true);
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!addForm.code.trim()) {
      setAddError('Branch code is required (e.g. CSE, ECE, AI & ML).');
      return;
    }
    if (!addForm.name.trim()) {
      setAddError('Branch full name is required.');
      return;
    }
    const duplicate = branches.some(
      (b) => b.code.toLowerCase() === addForm.code.trim().toLowerCase()
    );
    if (duplicate) {
      setAddError('A branch with that code already exists.');
      return;
    }

    setIsAdding(true);
    try {
      await createBranch({
        code: addForm.code.trim(),
        name: addForm.name.trim(),
        departmentHead: addForm.departmentHead?.trim() || undefined,
        isActive: addForm.isActive ?? true,
      });
      setIsAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create branch.');
    } finally {
      setIsAdding(false);
    }
  };

  const openEditModal = (branch: BranchItem) => {
    setEditingBranch(branch);
    setEditForm({
      code: branch.code,
      name: branch.name,
      departmentHead: branch.departmentHead ?? '',
      isActive: branch.isActive,
    });
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    setEditError(null);

    if (!editForm.code?.trim()) {
      setEditError('Branch code is required.');
      return;
    }
    if (!editForm.name?.trim()) {
      setEditError('Branch name is required.');
      return;
    }

    setIsSaving(true);
    try {
      await updateBranch(editingBranch.id, {
        code: editForm.code.trim(),
        name: editForm.name.trim(),
        departmentHead: editForm.departmentHead?.trim() || undefined,
        isActive: Boolean(editForm.isActive),
      });
      setEditingBranch(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update branch.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            Branch Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Manage engineering & academic departments, department heads, and active enrollment availability.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Branch
        </button>
      </div>

      {/* Search & Status Filter */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search branches by code, name, or department head..."
          className="w-full sm:max-w-md"
        />

        <div className="flex items-center gap-2">
          {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === status
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
              }`}
            >
              {status === 'ALL' ? 'All' : status === 'ACTIVE' ? 'Active' : 'Inactive'}
            </button>
          ))}
        </div>
      </section>

      {/* Branches Grid / Table */}
      {filteredBranches.length === 0 ? (
        <EmptyState
          icon={<GitBranch className="h-6 w-6" />}
          title="No branches match your search"
          description="Try another keyword or add a new academic branch."
          actionLabel="Add Branch"
          onAction={openAddModal}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredBranches.map((branch) => {
            const metrics = branchMetrics.get(branch.id) ?? {
              subjectCount: 0,
              studentCount: 0,
            };
            return (
              <article
                key={branch.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="inline-flex items-center rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-3 py-1 text-xs font-bold text-[var(--color-on-primary-container)]">
                      {branch.code}
                    </span>
                    <StatusBadge status={branch.isActive ? 'Active' : 'Inactive'} />
                  </div>

                  <h2 className="mt-3 font-display text-lg font-bold text-[var(--color-text-primary)]">
                    {branch.name}
                  </h2>

                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Head:{' '}
                    <span className="font-medium text-[var(--color-text-secondary)]">
                      {branch.departmentHead || 'Unassigned'}
                    </span>
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-[var(--radius-input)] bg-[var(--color-bg-subtle)] p-3 text-xs tabular-nums">
                    <div>
                      <span className="block text-[var(--color-text-muted)]">Subjects</span>
                      <span className="text-base font-bold text-[var(--color-text-primary)]">
                        {metrics.subjectCount}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[var(--color-text-muted)]">Students</span>
                      <span className="text-base font-bold text-[var(--color-text-primary)]">
                        {metrics.studentCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      void updateBranch(branch.id, { isActive: !branch.isActive })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                  >
                    {branch.isActive ? (
                      <>
                        <ToggleRight className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
                        Active
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
                        Inactive
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(branch)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(branch)}
                    aria-label={`Delete ${branch.name}`}
                    className="inline-flex items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add Branch Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Academic Branch"
        subtitle="Create a new department / degree specialization."
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-branch-form"
              disabled={isAdding}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isAdding ? 'Adding...' : 'Add Branch'}
            </button>
          </>
        }
      >
        <form id="add-branch-form" onSubmit={handleAddSubmit} className="space-y-4">
          {addError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {addError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Branch Code *
            </label>
            <input
              type="text"
              required
              value={addForm.code}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, code: e.target.value }))
              }
              placeholder="e.g. CSE or Cybersecurity"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Branch Full Name *
            </label>
            <input
              type="text"
              required
              value={addForm.name}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, name: e.target.value }))
              }
              placeholder="e.g. Computer Science & Engineering"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Department Head
            </label>
            <input
              type="text"
              value={addForm.departmentHead ?? ''}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, departmentHead: e.target.value }))
              }
              placeholder="e.g. Dr. Kavita Deshpande"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={Boolean(addForm.isActive)}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, isActive: e.target.checked }))
              }
              className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
            />
            Active for enrollment & resource mapping
          </label>
        </form>
      </Modal>

      {/* Edit Branch Modal */}
      <Modal
        isOpen={Boolean(editingBranch)}
        onClose={() => setEditingBranch(null)}
        title="Edit Branch"
        subtitle={editingBranch?.code}
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingBranch(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-branch-form"
              disabled={isSaving}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-branch-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Branch Code *
            </label>
            <input
              type="text"
              required
              value={editForm.code ?? ''}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, code: e.target.value }))
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Branch Full Name *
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
              Department Head
            </label>
            <input
              type="text"
              value={editForm.departmentHead ?? ''}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, departmentHead: e.target.value }))
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={Boolean(editForm.isActive)}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, isActive: e.target.checked }))
              }
              className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
            />
            Branch Active
          </label>
        </form>
      </Modal>

      {/* Delete Branch ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteBranch(deleteTarget.id);
          }
        }}
        title="Delete Branch"
        message={
          deleteTarget
            ? `Remove branch "${deleteTarget.code} · ${deleteTarget.name}"? Existing subject or student labels will remain untouched.`
            : ''
        }
        confirmLabel="Delete Branch"
        variant="danger"
      />
    </div>
  );
}

export default AdminBranchesPage;
