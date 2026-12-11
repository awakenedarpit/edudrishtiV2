import { useMemo, useState, type FormEvent } from 'react';
import {
  CalendarRange,
  Edit3,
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
  StatusBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type { CreateSemesterPayload, SemesterItem } from '../../types';

export function AdminSemestersPage() {
  const {
    semesters,
    subjects,
    hasPermission,
    createSemester,
    updateSemester,
    deleteSemester,
  } = useAppContext();

  const canManageAcademics = hasPermission('manage_academics');

  const [availabilityFilter, setAvailabilityFilter] = useState<
    'ALL' | 'AVAILABLE' | 'UNAVAILABLE'
  >('ALL');

  // Add modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<CreateSemesterPayload>({
    number: 1,
    label: 'Semester 1',
    academicYear: '2026-27',
    isAvailable: true,
  });
  const [addError, setAddError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Edit modal
  const [editingSemester, setEditingSemester] = useState<SemesterItem | null>(null);
  const [editForm, setEditForm] = useState<Partial<SemesterItem>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Delete ConfirmDialog
  const [deleteTarget, setDeleteTarget] = useState<SemesterItem | null>(null);

  const sortedSemesters = useMemo(() => {
    return [...semesters]
      .sort((a, b) => a.number - b.number)
      .filter((sem) => {
        if (availabilityFilter === 'AVAILABLE') return sem.isAvailable;
        if (availabilityFilter === 'UNAVAILABLE') return !sem.isAvailable;
        return true;
      });
  }, [availabilityFilter, semesters]);

  if (!canManageAcademics) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You need the manage_academics permission to configure academic semesters."
      />
    );
  }

  const openAddModal = () => {
    const nextNum =
      semesters.length > 0
        ? Math.min(8, Math.max(...semesters.map((s) => s.number)) + 1)
        : 1;
    setAddForm({
      number: nextNum,
      label: `Semester ${nextNum}`,
      academicYear: '2026-27',
      isAvailable: true,
    });
    setAddError(null);
    setIsAddOpen(true);
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!Number.isFinite(addForm.number) || addForm.number < 1 || addForm.number > 12) {
      setAddError('Semester number must be between 1 and 12.');
      return;
    }
    if (!addForm.label.trim()) {
      setAddError('Semester label is required.');
      return;
    }
    if (!addForm.academicYear.trim()) {
      setAddError('Academic Year is required.');
      return;
    }

    setIsAdding(true);
    try {
      await createSemester({
        number: Number(addForm.number),
        label: addForm.label.trim(),
        academicYear: addForm.academicYear.trim(),
        isAvailable: addForm.isAvailable ?? true,
      });
      setIsAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to add semester.');
    } finally {
      setIsAdding(false);
    }
  };

  const openEditModal = (sem: SemesterItem) => {
    setEditingSemester(sem);
    setEditForm({
      number: sem.number,
      label: sem.label,
      academicYear: sem.academicYear,
      isAvailable: sem.isAvailable,
    });
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSemester) return;
    setEditError(null);

    if (!editForm.label?.trim()) {
      setEditError('Semester label is required.');
      return;
    }
    if (!editForm.academicYear?.trim()) {
      setEditError('Academic Year is required.');
      return;
    }

    setIsSaving(true);
    try {
      await updateSemester(editingSemester.id, {
        number: Number(editForm.number ?? editingSemester.number),
        label: editForm.label.trim(),
        academicYear: editForm.academicYear.trim(),
        isAvailable: Boolean(editForm.isAvailable),
      });
      setEditingSemester(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update semester.');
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
            Semester Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Manage semester terms, academic years, and portal availability toggles.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Semester
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
        <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
          Total configured terms:{' '}
          <strong className="text-[var(--color-text-primary)]">{semesters.length}</strong> · Available:{' '}
          <strong className="text-[var(--color-text-primary)]">
            {semesters.filter((s) => s.isAvailable).length}
          </strong>
        </p>

        <div className="flex items-center gap-2">
          {(['ALL', 'AVAILABLE', 'UNAVAILABLE'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setAvailabilityFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                availabilityFilter === status
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
              }`}
            >
              {status === 'ALL'
                ? 'All'
                : status === 'AVAILABLE'
                  ? 'Available'
                  : 'Unavailable'}
            </button>
          ))}
        </div>
      </div>

      {/* Semesters List */}
      {sortedSemesters.length === 0 ? (
        <EmptyState
          icon={<CalendarRange className="h-6 w-6" />}
          title="No semesters found"
          description="Add an academic semester term or switch the availability filter."
          actionLabel="Add Semester"
          onAction={openAddModal}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {sortedSemesters.map((sem) => {
            const mappedSubjects = subjects.filter(
              (sub) => sub.semesterNumber === sem.number
            ).length;
            return (
              <article
                key={sem.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-input)] bg-[var(--color-secondary-container)] font-display text-base font-bold tabular-nums text-[var(--color-on-secondary-container)]">
                      S{sem.number}
                    </span>
                    <StatusBadge
                      status={sem.isAvailable ? 'Available' : 'Unavailable'}
                    />
                  </div>

                  <h2 className="mt-3 font-display text-lg font-bold text-[var(--color-text-primary)]">
                    {sem.label}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)] tabular-nums">
                    Academic Year: <strong className="text-[var(--color-text-secondary)]">{sem.academicYear}</strong>
                  </p>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)] tabular-nums">
                    Mapped Subjects: <strong className="text-[var(--color-text-secondary)]">{mappedSubjects}</strong>
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      void updateSemester(sem.id, { isAvailable: !sem.isAvailable })
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                  >
                    {sem.isAvailable ? (
                      <>
                        <ToggleRight className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
                        Hide
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
                        Enable
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(sem)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(sem)}
                    aria-label={`Delete ${sem.label}`}
                    className="inline-flex items-center justify-center rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-2.5 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add Semester Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add Semester"
        subtitle="Define a semester term and its academic year."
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
              form="add-semester-form"
              disabled={isAdding}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isAdding ? 'Adding...' : 'Add Semester'}
            </button>
          </>
        }
      >
        <form id="add-semester-form" onSubmit={handleAddSubmit} className="space-y-4">
          {addError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {addError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Semester Number *
            </label>
            <input
              type="number"
              min={1}
              max={12}
              required
              value={addForm.number}
              onChange={(e) => {
                const num = Number(e.target.value);
                setAddForm((prev) => ({
                  ...prev,
                  number: num,
                  label: `Semester ${num}`,
                }));
              }}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Label *
            </label>
            <input
              type="text"
              required
              value={addForm.label}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, label: e.target.value }))
              }
              placeholder="e.g. Semester 1"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Academic Year *
            </label>
            <input
              type="text"
              required
              value={addForm.academicYear}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, academicYear: e.target.value }))
              }
              placeholder="e.g. 2026-27"
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={Boolean(addForm.isAvailable)}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, isAvailable: e.target.checked }))
              }
              className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
            />
            Available in student & upload selectors
          </label>
        </form>
      </Modal>

      {/* Edit Semester Modal */}
      <Modal
        isOpen={Boolean(editingSemester)}
        onClose={() => setEditingSemester(null)}
        title="Edit Semester"
        subtitle={editingSemester?.label}
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingSemester(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-semester-form"
              disabled={isSaving}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-semester-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Semester Number
            </label>
            <input
              type="number"
              min={1}
              max={12}
              value={editForm.number ?? 1}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, number: Number(e.target.value) }))
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Label *
            </label>
            <input
              type="text"
              required
              value={editForm.label ?? ''}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, label: e.target.value }))
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
              Academic Year *
            </label>
            <input
              type="text"
              required
              value={editForm.academicYear ?? ''}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, academicYear: e.target.value }))
              }
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={Boolean(editForm.isAvailable)}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, isAvailable: e.target.checked }))
              }
              className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-info)]"
            />
            Available
          </label>
        </form>
      </Modal>

      {/* Delete Semester ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteSemester(deleteTarget.id);
          }
        }}
        title="Delete Semester"
        message={
          deleteTarget
            ? `Remove "${deleteTarget.label}" (${deleteTarget.academicYear}) from academic terms?`
            : ''
        }
        confirmLabel="Delete Semester"
        variant="danger"
      />
    </div>
  );
}

export default AdminSemestersPage;
