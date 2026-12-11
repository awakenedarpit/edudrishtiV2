import { useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Check,
  Edit3,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  SearchBar,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import {
  branchItemToRef,
  matchesBranch,
  validateUploadFile,
} from '../../services/apiClient';
import type {
  ApprovalStatus,
  CreateStudyResourcePayload,
  StudyResource,
  StudyResourceType,
  UploadProgressState,
} from '../../types';

const RESOURCE_TYPES: StudyResourceType[] = [
  'Notes',
  'PDF Guide',
  'Lab Manual',
  'Question Bank',
];

const SEMESTER_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];

export function AdminResourcesPage() {
  const location = useLocation();
  const {
    resources,
    branches,
    subjects,
    hasPermission,
    uploadAndCreateResource,
    updateResource,
    deleteResource,
    getResourceAccessUrl,
    updateFileApproval,
    addToast,
  } = useAppContext();

  const canManageResources = hasPermission('manage_resources');

  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [semesterFilter, setSemesterFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');

  const initialBranch = branches[0]?.code || 'CSE';
  const initialSubject =
    subjects.find(
      (s) =>
        matchesBranch(s, initialBranch, branches) && s.semesterNumber === 4
    ) ?? subjects[0];

  // Create modal
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(() => {
    const navState = location.state as { openCreate?: boolean } | null;
    return Boolean(navState?.openCreate && canManageResources);
  });
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [resourceType, setResourceType] = useState<StudyResourceType>('Notes');
  const [branch, setBranch] = useState(initialBranch);
  const [semester, setSemester] = useState<number>(
    initialSubject?.semesterNumber ?? 4
  );
  const [subject, setSubject] = useState(initialSubject?.name ?? '');
  const [subjectCode, setSubjectCode] = useState(initialSubject?.code ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);

  // Edit modal
  const [editingResource, setEditingResource] = useState<StudyResource | null>(null);
  const [editForm, setEditForm] = useState<Partial<StudyResource>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete ConfirmDialog
  const [deleteTarget, setDeleteTarget] = useState<StudyResource | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const branchOptions = useMemo(() => {
    const set = new Set<string>(branches.map((b) => b.code));
    resources.forEach((r) => {
      if (r.branch) set.add(r.branch);
    });
    return Array.from(set);
  }, [branches, resources]);

  const subjectFilterOptions = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => set.add(s.name));
    resources.forEach((r) => set.add(r.subject));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [resources, subjects]);

  const matchingSubjects = useMemo(() => {
    const matched = subjects.filter(
      (s) =>
        matchesBranch(s, branch, branches) && s.semesterNumber === semester
    );
    return matched.length > 0 ? matched : subjects;
  }, [branch, branches, semester, subjects]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((res) => {
      if (branchFilter !== 'ALL' && !matchesBranch(res, branchFilter, branches)) {
        return false;
      }
      if (semesterFilter !== 'ALL' && res.semester !== Number(semesterFilter)) {
        return false;
      }
      if (subjectFilter !== 'ALL' && res.subject !== subjectFilter) return false;
      if (typeFilter !== 'ALL' && res.resourceType !== typeFilter) return false;
      if (!q) return true;
      return (
        res.title.toLowerCase().includes(q) ||
        res.description.toLowerCase().includes(q) ||
        res.subject.toLowerCase().includes(q) ||
        res.subjectCode.toLowerCase().includes(q) ||
        res.fileName.toLowerCase().includes(q)
      );
    });
  }, [branchFilter, branches, resources, searchQuery, semesterFilter, subjectFilter, typeFilter]);

  const hasActiveFilters =
    Boolean(searchQuery) ||
    branchFilter !== 'ALL' ||
    semesterFilter !== 'ALL' ||
    subjectFilter !== 'ALL' ||
    typeFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setBranchFilter('ALL');
    setSemesterFilter('ALL');
    setSubjectFilter('ALL');
    setTypeFilter('ALL');
  };

  const openCreateModal = () => {
    const initialBranch = branches[0]?.code || 'CSE';
    const initialSem = 4;
    const candidate =
      subjects.find(
        (s) =>
          matchesBranch(s, initialBranch, branches) &&
          s.semesterNumber === initialSem
      ) ?? subjects[0];

    setTitle('');
    setDescription('');
    setResourceType('Notes');
    setBranch(initialBranch);
    setSemester(candidate?.semesterNumber ?? initialSem);
    setSubject(candidate?.name ?? '');
    setSubjectCode(candidate?.code ?? '');
    setFile(null);
    setCreateError(null);
    setUploadProgress(null);
    setIsCreateOpen(true);
  };

  const handleSubjectChange = (selectedName: string) => {
    setSubject(selectedName);
    const match =
      subjects.find(
        (s) =>
          s.name === selectedName &&
          (matchesBranch(s, branch, branches) || s.semesterNumber === semester)
      ) ?? subjects.find((s) => s.name === selectedName);
    if (match) {
      setSubjectCode(match.code);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!title.trim()) {
      setCreateError('Title is required.');
      return;
    }
    if (!description.trim()) {
      setCreateError('Description is required.');
      return;
    }
    if (!subject.trim()) {
      setCreateError('Subject is required.');
      return;
    }
    if (!subjectCode.trim()) {
      setCreateError('Subject Code is required.');
      return;
    }
    if (!file) {
      setCreateError(
        'Please select a document (.pdf, .doc, .docx, .ppt, .pptx, .txt, .png, .jpg).'
      );
      return;
    }
    const fileError = validateUploadFile(file, 'general');
    if (fileError) {
      setCreateError(fileError);
      return;
    }

    const branchObj = branches.find((b) =>
      matchesBranch(branchItemToRef(b), branch, branches)
    );
    const subObj = subjects.find(
      (s) =>
        s.code.toLowerCase() === subjectCode.trim().toLowerCase() ||
        s.name === subject
    );

    const payload: CreateStudyResourcePayload = {
      title: title.trim(),
      description: description.trim(),
      resourceType,
      branch,
      semester,
      subject: subject.trim(),
      subjectCode: subjectCode.trim().toUpperCase(),
      file,
      branchId: branchObj?.id,
      subjectId: subObj?.id,
    };

    setIsCreating(true);
    setUploadProgress({
      phase: 'presigning',
      percent: 0,
      label: 'Requesting presigned URL...',
    });
    try {
      await uploadAndCreateResource(payload, setUploadProgress);
      setIsCreateOpen(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to upload study material.';
      setCreateError(message);
      addToast(message, 'error');
    } finally {
      setIsCreating(false);
      setUploadProgress(null);
    }
  };

  const handleModeration = async (
    resource: StudyResource,
    status: 'APPROVED' | 'REJECTED'
  ) => {
    setModeratingId(resource.id);
    try {
      await updateFileApproval(resource.documentId ?? resource.id, status, {
        kind: 'resource',
        itemId: resource.id,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to update approval status.',
        'error'
      );
    } finally {
      setModeratingId(null);
    }
  };

  const renderApprovalBadge = (status?: ApprovalStatus) => {
    if (!status) return null;
    const classes =
      status === 'APPROVED'
        ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
        : status === 'REJECTED'
          ? 'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
          : 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]';
    return (
      <span
        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${classes}`}
      >
        {status}
      </span>
    );
  };

  const handlePreview = async (resource: StudyResource) => {
    setOpeningId(resource.id);
    try {
      const { url } = await getResourceAccessUrl(resource.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to open study resource.',
        'error'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const openEditModal = (resource: StudyResource) => {
    setEditingResource(resource);
    setEditForm({
      title: resource.title,
      description: resource.description,
      resourceType: resource.resourceType,
      branch: resource.branch,
      semester: resource.semester,
      subject: resource.subject,
      subjectCode: resource.subjectCode,
    });
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingResource) return;
    setEditError(null);

    if (!editForm.title?.trim()) {
      setEditError('Title is required.');
      return;
    }
    if (!editForm.subjectCode?.trim()) {
      setEditError('Subject Code is required.');
      return;
    }

    setIsSavingEdit(true);
    try {
      await updateResource(editingResource.id, {
        ...editForm,
        title: editForm.title.trim(),
        description: editForm.description?.trim(),
        subjectCode: editForm.subjectCode.trim().toUpperCase(),
      });
      setEditingResource(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update study material.'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  if (!canManageResources) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You need the manage_resources permission to publish, edit, or delete study resources."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            Study Resources Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Publish lecture notes, PDF guides, lab manuals, and question banks for students.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <FolderPlus className="h-4 w-4" aria-hidden="true" />
          Add Study Material
        </button>
      </div>

      {/* Search & Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by title, description, subject, or file..."
            className="flex-1"
          />
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-secondary-container)] lg:self-auto"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Filter by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Branches</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by semester"
            value={semesterFilter}
            onChange={(e) => setSemesterFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Semesters</option>
            {SEMESTER_OPTIONS.map((sem) => (
              <option key={sem} value={String(sem)}>
                Semester {sem}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Subjects</option>
            {subjectFilterOptions.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by resource type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Types</option>
            {RESOURCE_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {rt}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
          Showing <strong className="text-[var(--color-text-primary)]">{filteredResources.length}</strong> of{' '}
          <strong className="text-[var(--color-text-primary)]">{resources.length}</strong> study materials
        </p>
      </section>

      {/* Content */}
      {filteredResources.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-6 w-6" />}
          title="No study resources found"
          description="Adjust your search or filters, or upload new study material for students."
          actionLabel="Add Study Material"
          onAction={openCreateModal}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] lg:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    <th className="px-4 py-3.5">Resource</th>
                    <th className="px-4 py-3.5">Type</th>
                    <th className="px-4 py-3.5">Subject</th>
                    <th className="px-4 py-3.5">Branch & Sem</th>
                    <th className="px-4 py-3.5">File</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredResources.map((res) => (
                    <tr key={res.id} className="hover:bg-[var(--color-bg-subtle)]/60">
                      <td className="max-w-xs px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--color-text-primary)]">
                            {res.title}
                          </p>
                          {renderApprovalBadge(res.approvalStatus)}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-[var(--color-text-muted)]">
                          {res.description}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex rounded-full bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-on-secondary-container)]">
                          {res.resourceType}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <SubjectBadge label={res.subjectCode} />
                          <span className="text-xs text-[var(--color-text-secondary)]">
                            {res.subject}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[var(--color-text-secondary)]">
                        {res.branch} · Sem {res.semester}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="max-w-[170px] truncate text-xs font-medium text-[var(--color-text-primary)]">
                          {res.fileName}
                        </p>
                        <p className="text-[11px] tabular-nums text-[var(--color-text-muted)]">
                          {res.fileSizeLabel} · {res.uploadDate}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {res.approvalStatus === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                disabled={moderatingId === res.id}
                                onClick={() => void handleModeration(res, 'APPROVED')}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-tertiary-container)] hover:opacity-90 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={moderatingId === res.id}
                                onClick={() => void handleModeration(res, 'REJECTED')}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                Reject
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handlePreview(res)}
                            disabled={openingId === res.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-primary-container)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            {openingId === res.id ? 'Opening...' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(res)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(res)}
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

          {/* Mobile/Tablet Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
            {filteredResources.map((res) => (
              <article
                key={res.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SubjectBadge label={res.subjectCode} />
                      {renderApprovalBadge(res.approvalStatus)}
                    </div>
                    <span className="rounded-full bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-on-secondary-container)]">
                      {res.resourceType}
                    </span>
                  </div>
                  <h3 className="mt-2 font-semibold text-[var(--color-text-primary)]">
                    {res.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--color-text-muted)]">
                    {res.description}
                  </p>
                  <p className="mt-2 text-xs text-[var(--color-text-secondary)] tabular-nums">
                    {res.subject} · {res.branch} Sem {res.semester} · {res.fileSizeLabel}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
                  {res.approvalStatus === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        disabled={moderatingId === res.id}
                        onClick={() => void handleModeration(res, 'APPROVED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={moderatingId === res.id}
                        onClick={() => void handleModeration(res, 'REJECTED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Reject
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePreview(res)}
                    disabled={openingId === res.id}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(res)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(res)}
                    className="inline-flex items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* Add Study Material Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => {
          if (!isCreating) setIsCreateOpen(false);
        }}
        title="Add Study Material"
        subtitle="Upload notes, PDF guides, lab manuals, or question banks for students."
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              disabled={isCreating}
              onClick={() => setIsCreateOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-resource-form"
              disabled={isCreating}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              {isCreating
                ? uploadProgress?.label ?? 'Uploading to S3...'
                : 'Publish Material'}
            </button>
          </>
        }
      >
        <form id="create-resource-form" onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. DBMS Normalization & Transactions Cheat Sheet"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Description *
              </label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize key topics, chapters, or exam prep value covered in this resource..."
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Resource Type *
              </label>
              <select
                value={resourceType}
                onChange={(e) => setResourceType(e.target.value as StudyResourceType)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {RESOURCE_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Branch *
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Semester *
              </label>
              <select
                value={semester}
                onChange={(e) => setSemester(Number(e.target.value))}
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
                Subject *
              </label>
              <select
                value={subject}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                <option value="">Select subject...</option>
                {matchingSubjects.map((sub) => (
                  <option key={sub.id} value={sub.name}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Code *
              </label>
              <input
                type="text"
                required
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                placeholder="e.g. CS402"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Resource File (.pdf, .doc, .docx, .ppt, .pptx) *
              </label>
              <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4">
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-[var(--color-text-secondary)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-primary)] file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--color-on-primary)] hover:file:bg-[var(--color-primary-hover)]"
                />
                {file && (
                  <p className="mt-2 text-xs font-medium text-[var(--color-text-primary)] tabular-nums">
                    Selected: {file.name} ({(file.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
            </div>

            {isCreating && uploadProgress && (
              <div className="sm:col-span-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="text-[var(--color-text-primary)]">
                    {uploadProgress.label}
                  </span>
                  <span className="font-mono-meta tabular-nums text-[var(--color-info)]">
                    {uploadProgress.percent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={uploadProgress.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={uploadProgress.percent}
                  className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-container)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--color-primary)] transition-all duration-150 ease-out"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* Edit Study Material Modal */}
      <Modal
        isOpen={Boolean(editingResource)}
        onClose={() => setEditingResource(null)}
        title="Edit Study Material"
        subtitle={editingResource?.fileName}
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingResource(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-resource-form"
              disabled={isSavingEdit}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSavingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-resource-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Title *
              </label>
              <input
                type="text"
                required
                value={editForm.title ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, title: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Resource Type
              </label>
              <select
                value={editForm.resourceType ?? 'Notes'}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    resourceType: e.target.value as StudyResourceType,
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {RESOURCE_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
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
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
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
                Subject Name
              </label>
              <input
                type="text"
                value={editForm.subject ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, subject: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Code *
              </label>
              <input
                type="text"
                required
                value={editForm.subjectCode ?? ''}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, subjectCode: e.target.value }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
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
            void deleteResource(deleteTarget.id).catch((err: unknown) => {
              addToast(
                err instanceof Error ? err.message : 'Unable to delete study material.',
                'error'
              );
            });
          }
        }}
        title="Delete Study Material"
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" (${deleteTarget.fileName})? Students will no longer be able to access it.`
            : ''
        }
        confirmLabel="Delete Resource"
        variant="danger"
      />
    </div>
  );
}

export default AdminResourcesPage;
