import { useMemo, useState, type FormEvent } from 'react';
import { Edit3, Layers, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SearchBar,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type { CreateSubjectPayload, SubjectItem } from '../../types';

const SEMESTER_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];

export function AdminSubjectsPage() {
  const {
    subjects,
    branches,
    hasPermission,
    createSubject,
    updateSubject,
    deleteSubject,
    addToast,
  } = useAppContext();

  const canManageAcademics = hasPermission('manage_academics');

  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [semesterFilter, setSemesterFilter] = useState('ALL');

  // Add modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<CreateSubjectPayload>({
    code: '',
    name: '',
    branchId: branches[0]?.id ?? '',
    branchName: branches[0]?.code ?? 'CSE',
    semesterNumber: 4,
    credits: 4,
    description: '',
  });
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Edit modal
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);
  const [editForm, setEditForm] = useState<Partial<SubjectItem>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete ConfirmDialog
  const [deleteTarget, setDeleteTarget] = useState<SubjectItem | null>(null);

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjects.filter((sub) => {
      if (branchFilter !== 'ALL' && sub.branchId !== branchFilter && sub.branchName !== branchFilter) {
        return false;
      }
      if (semesterFilter !== 'ALL' && sub.semesterNumber !== Number(semesterFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        sub.name.toLowerCase().includes(q) ||
        sub.code.toLowerCase().includes(q) ||
        (sub.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [branchFilter, searchQuery, semesterFilter, subjects]);

  if (!canManageAcademics) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You need the manage_academics permission to create, edit, or delete subject mappings."
      />
    );
  }

  const openAddModal = () => {
    const defaultBranch = branches[0];
    setAddForm({
      code: '',
      name: '',
      branchId: defaultBranch?.id ?? '',
      branchName: defaultBranch?.code ?? 'CSE',
      semesterNumber: 4,
      credits: 4,
      description: '',
    });
    setAddError(null);
    setIsAddOpen(true);
  };

  const handleAddBranchChange = (branchId: string) => {
    const branchObj = branches.find((b) => b.id === branchId);
    setAddForm((prev) => ({
      ...prev,
      branchId,
      branchName: branchObj?.code ?? prev.branchName,
    }));
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!addForm.code.trim()) {
      setAddError('Subject code is required (e.g. CS501).');
      return;
    }
    if (!addForm.name.trim()) {
      setAddError('Subject name is required.');
      return;
    }
    if (!addForm.branchId) {
      setAddError('Please select a branch.');
      return;
    }
    if (!Number.isFinite(addForm.credits) || addForm.credits < 1 || addForm.credits > 10) {
      setAddError('Credits must be between 1 and 10.');
      return;
    }

    const branchObj = branches.find((b) => b.id === addForm.branchId);

    setIsAdding(true);
    try {
      await createSubject({
        ...addForm,
        code: addForm.code.trim().toUpperCase(),
        name: addForm.name.trim(),
        branchName: branchObj?.code ?? addForm.branchName,
        description: addForm.description?.trim() || undefined,
      });
      setIsAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setIsAdding(false);
    }
  };

  const openEditModal = (sub: SubjectItem) => {
    setEditingSubject(sub);
    setEditForm({
      code: sub.code,
      name: sub.name,
      branchId: sub.branchId,
      branchName: sub.branchName,
      semesterNumber: sub.semesterNumber,
      credits: sub.credits,
      description: sub.description ?? '',
    });
    setEditError(null);
  };

  const handleEditBranchChange = (branchId: string) => {
    const branchObj = branches.find((b) => b.id === branchId);
    setEditForm((prev) => ({
      ...prev,
      branchId,
      branchName: branchObj?.code ?? prev.branchName,
    }));
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSubject) return;
    setEditError(null);

    if (!editForm.code?.trim()) {
      setEditError('Subject code is required.');
      return;
    }
    if (!editForm.name?.trim()) {
      setEditError('Subject name is required.');
      return;
    }

    const branchObj = branches.find((b) => b.id === editForm.branchId);

    setIsSaving(true);
    try {
      await updateSubject(editingSubject.id, {
        ...editForm,
        code: editForm.code.trim().toUpperCase(),
        name: editForm.name.trim(),
        branchName: branchObj?.code ?? editForm.branchName,
        description: editForm.description?.trim() || undefined,
      });
      setEditingSubject(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update subject.');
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
            Subject Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Map courses, subject codes, credit weights, and syllabus summaries to branches and semesters.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Subject
        </button>
      </div>

      {/* Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-6">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by subject name, code, or description..."
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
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

            {(searchQuery || branchFilter !== 'ALL' || semesterFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setBranchFilter('ALL');
                  setSemesterFilter('ALL');
                }}
                className="shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-secondary-container)]"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs text-[var(--color-text-muted)] tabular-nums">
          Showing <strong className="text-[var(--color-text-primary)]">{filteredSubjects.length}</strong> of{' '}
          <strong className="text-[var(--color-text-primary)]">{subjects.length}</strong> subjects
        </p>
      </section>

      {/* Subjects List */}
      {filteredSubjects.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No subjects found"
          description="Try clearing your branch/semester filters or create a new subject mapping."
          actionLabel="Add Subject"
          onAction={openAddModal}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    <th className="px-4 py-3.5">Code</th>
                    <th className="px-4 py-3.5">Subject Name</th>
                    <th className="px-4 py-3.5">Branch</th>
                    <th className="px-4 py-3.5">Semester</th>
                    <th className="px-4 py-3.5">Credits</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredSubjects.map((sub) => (
                    <tr key={sub.id} className="hover:bg-[var(--color-bg-subtle)]/60">
                      <td className="px-4 py-3.5">
                        <SubjectBadge label={sub.code} />
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[var(--color-text-primary)]">
                          {sub.name}
                        </p>
                        {sub.description && (
                          <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-[var(--color-text-muted)]">
                            {sub.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[var(--color-text-secondary)]">
                        {sub.branchName}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[var(--color-text-secondary)]">
                        Sem {sub.semesterNumber}
                      </td>
                      <td className="px-4 py-3.5 font-semibold tabular-nums text-[var(--color-text-primary)]">
                        {sub.credits}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(sub)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(sub)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredSubjects.map((sub) => (
              <article
                key={sub.id}
                className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <SubjectBadge label={sub.code} />
                  <span className="text-xs font-semibold tabular-nums text-[var(--color-text-muted)]">
                    {sub.branchName} · Sem {sub.semesterNumber} · {sub.credits} Cr
                  </span>
                </div>
                <h3 className="mt-2 font-semibold text-[var(--color-text-primary)]">
                  {sub.name}
                </h3>
                {sub.description && (
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    {sub.description}
                  </p>
                )}
                <div className="mt-3 flex gap-2 border-t border-[var(--color-border)] pt-3">
                  <button
                    type="button"
                    onClick={() => openEditModal(sub)}
                    className="flex-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(sub)}
                    className="rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)]"
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* Add Subject Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Subject"
        subtitle="Create a new subject mapped to a branch and semester."
        maxWidth="lg"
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
              form="add-subject-form"
              disabled={isAdding}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isAdding ? 'Adding...' : 'Add Subject'}
            </button>
          </>
        }
      >
        <form id="add-subject-form" onSubmit={handleAddSubmit} className="space-y-4">
          {addError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {addError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Code *
              </label>
              <input
                type="text"
                required
                value={addForm.code}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, code: e.target.value }))
                }
                placeholder="e.g. CS501"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Name *
              </label>
              <input
                type="text"
                required
                value={addForm.name}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g. Compiler Design"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Branch *
              </label>
              <select
                value={addForm.branchId}
                onChange={(e) => handleAddBranchChange(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Semester *
              </label>
              <select
                value={addForm.semesterNumber}
                onChange={(e) =>
                  setAddForm((prev) => ({
                    ...prev,
                    semesterNumber: Number(e.target.value),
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
                Credits *
              </label>
              <input
                type="number"
                min={1}
                max={10}
                required
                value={addForm.credits}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, credits: Number(e.target.value) }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Description
              </label>
              <textarea
                rows={3}
                value={addForm.description ?? ''}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Core topics, prerequisites, and curriculum focus..."
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Subject Modal */}
      <Modal
        isOpen={Boolean(editingSubject)}
        onClose={() => setEditingSubject(null)}
        title="Edit Subject"
        subtitle={editingSubject?.code}
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingSubject(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-subject-form"
              disabled={isSaving}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-subject-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Code *
              </label>
              <input
                type="text"
                required
                value={editForm.code ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, code: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Name *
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
                Branch
              </label>
              <select
                value={editForm.branchId ?? ''}
                onChange={(e) => handleEditBranchChange(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Semester
              </label>
              <select
                value={editForm.semesterNumber ?? 1}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    semesterNumber: Number(e.target.value),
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
                Credits
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={editForm.credits ?? 4}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    credits: Number(e.target.value),
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Description
              </label>
              <textarea
                rows={3}
                value={editForm.description ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, description: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Delete ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteSubject(deleteTarget.id).catch((err: unknown) => {
              addToast(
                err instanceof Error ? err.message : 'Unable to delete subject.',
                'error'
              );
            });
          }
        }}
        title="Delete Subject"
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.code} · ${deleteTarget.name}" from curriculum mappings?`
            : ''
        }
        confirmLabel="Delete Subject"
        variant="danger"
      />
    </div>
  );
}

export default AdminSubjectsPage;
