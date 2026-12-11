import { useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Check,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  ShieldAlert,
  Trash2,
  Upload,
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
  CreatePYQPayload,
  ExamType,
  PYQPaper,
  UploadProgressState,
} from '../../types';

const EXAM_TYPES: ExamType[] = [
  'Mid-Semester',
  'End-Semester',
  'Supplementary',
  'Quiz',
];

const SEMESTER_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];

export function AdminPyqsPage() {
  const location = useLocation();
  const {
    pyqs,
    branches,
    subjects,
    semesters,
    academicYears,
    hasPermission,
    uploadAndCreatePyq,
    updatePyq,
    deletePyq,
    getPyqAccessUrl,
    updateFileApproval,
    addToast,
  } = useAppContext();

  const canManagePyqs = hasPermission('manage_pyqs');

  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [semesterFilter, setSemesterFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [examTypeFilter, setExamTypeFilter] = useState('ALL');

  const initialBranch = branches[0]?.code || 'CSE';
  const initialSubject =
    subjects.find(
      (s) =>
        matchesBranch(s, initialBranch, branches) && s.semesterNumber === 4
    ) ?? subjects[0];

  // Upload modal
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(() => {
    const navState = location.state as { openCreate?: boolean } | null;
    return Boolean(navState?.openCreate && canManagePyqs);
  });
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadYear, setUploadYear] = useState('2026');
  const [uploadBranch, setUploadBranch] = useState(initialBranch);
  const [uploadSemester, setUploadSemester] = useState<number>(
    initialSubject?.semesterNumber ?? 4
  );
  const [uploadSubject, setUploadSubject] = useState(initialSubject?.name ?? '');
  const [uploadSubjectCode, setUploadSubjectCode] = useState(
    initialSubject?.code ?? ''
  );
  const [uploadExamType, setUploadExamType] = useState<ExamType>('End-Semester');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);

  // Edit modal
  const [editingPaper, setEditingPaper] = useState<PYQPaper | null>(null);
  const [editForm, setEditForm] = useState<Partial<PYQPaper>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete ConfirmDialog
  const [deleteTarget, setDeleteTarget] = useState<PYQPaper | null>(null);

  // Preview state
  const [openingId, setOpeningId] = useState<string | null>(null);

  const branchOptions = useMemo(() => {
    const set = new Set<string>(branches.map((b) => b.code));
    pyqs.forEach((p) => {
      if (p.branch) set.add(p.branch);
    });
    return Array.from(set);
  }, [branches, pyqs]);

  const yearOptions = useMemo(() => {
    const set = new Set<string>(['2026', '2025', '2024', '2023']);
    academicYears.forEach((ay) => {
      if (ay.label) set.add(ay.label);
    });
    pyqs.forEach((p) => {
      if (p.academicYear) set.add(p.academicYear);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [academicYears, pyqs]);

  const subjectFilterOptions = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => set.add(s.name));
    pyqs.forEach((p) => set.add(p.subject));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [pyqs, subjects]);

  const uploadMatchingSubjects = useMemo(() => {
    const matched = subjects.filter(
      (s) =>
        matchesBranch(s, uploadBranch, branches) &&
        s.semesterNumber === uploadSemester
    );
    return matched.length > 0 ? matched : subjects;
  }, [branches, subjects, uploadBranch, uploadSemester]);

  const filteredPyqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pyqs.filter((paper) => {
      if (yearFilter !== 'ALL' && paper.academicYear !== yearFilter) return false;
      if (branchFilter !== 'ALL' && !matchesBranch(paper, branchFilter, branches)) {
        return false;
      }
      if (semesterFilter !== 'ALL' && paper.semester !== Number(semesterFilter)) {
        return false;
      }
      if (subjectFilter !== 'ALL' && paper.subject !== subjectFilter) return false;
      if (examTypeFilter !== 'ALL' && paper.examType !== examTypeFilter) return false;
      if (!q) return true;
      return (
        paper.title.toLowerCase().includes(q) ||
        paper.subject.toLowerCase().includes(q) ||
        paper.subjectCode.toLowerCase().includes(q) ||
        paper.fileName.toLowerCase().includes(q)
      );
    });
  }, [
    branchFilter,
    branches,
    examTypeFilter,
    pyqs,
    searchQuery,
    semesterFilter,
    subjectFilter,
    yearFilter,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery) ||
    yearFilter !== 'ALL' ||
    branchFilter !== 'ALL' ||
    semesterFilter !== 'ALL' ||
    subjectFilter !== 'ALL' ||
    examTypeFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setYearFilter('ALL');
    setBranchFilter('ALL');
    setSemesterFilter('ALL');
    setSubjectFilter('ALL');
    setExamTypeFilter('ALL');
  };

  const openUploadModal = () => {
    const initialBranch = branches[0]?.code || 'CSE';
    const initialSem = 4;
    const candidate =
      subjects.find(
        (s) =>
          matchesBranch(s, initialBranch, branches) &&
          s.semesterNumber === initialSem
      ) ?? subjects[0];
    const currentYear =
      academicYears.find((y) => y.isCurrent)?.label ||
      academicYears[0]?.label ||
      '2025-26';
    setUploadTitle('');
    setUploadYear(currentYear);
    setUploadBranch(initialBranch);
    setUploadSemester(candidate?.semesterNumber ?? initialSem);
    setUploadSubject(candidate?.name ?? '');
    setUploadSubjectCode(candidate?.code ?? '');
    setUploadExamType('End-Semester');
    setUploadFile(null);
    setUploadError(null);
    setUploadProgress(null);
    setIsUploadOpen(true);
  };

  const handleSubjectSelect = (selectedName: string) => {
    setUploadSubject(selectedName);
    const match =
      subjects.find(
        (s) =>
          s.name === selectedName &&
          (matchesBranch(s, uploadBranch, branches) ||
            s.semesterNumber === uploadSemester)
      ) ?? subjects.find((s) => s.name === selectedName);
    if (match) {
      setUploadSubjectCode(match.code);
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);

    if (!uploadTitle.trim()) {
      setUploadError('Paper Title is required.');
      return;
    }
    if (!uploadYear.trim()) {
      setUploadError('Academic Year is required.');
      return;
    }
    if (!uploadSubject.trim()) {
      setUploadError('Please select or enter a Subject.');
      return;
    }
    if (!uploadSubjectCode.trim()) {
      setUploadError('Subject Code is required.');
      return;
    }
    if (!uploadFile) {
      setUploadError('Please attach a PDF file to upload.');
      return;
    }
    const fileError = validateUploadFile(uploadFile, 'pyq');
    if (fileError) {
      setUploadError(fileError);
      return;
    }

    const branchObj = branches.find((b) =>
      matchesBranch(branchItemToRef(b), uploadBranch, branches)
    );
    const semObj = semesters.find((s) => s.number === uploadSemester);
    const subObj = subjects.find(
      (s) =>
        s.code.toLowerCase() === uploadSubjectCode.trim().toLowerCase() ||
        s.name === uploadSubject
    );

    const payload: CreatePYQPayload = {
      title: uploadTitle.trim(),
      academicYear: uploadYear.trim(),
      branch: uploadBranch,
      semester: uploadSemester,
      subject: uploadSubject.trim(),
      subjectCode: uploadSubjectCode.trim().toUpperCase(),
      examType: uploadExamType,
      file: uploadFile,
      branchId: branchObj?.id,
      semesterId: semObj?.id,
      subjectId: subObj?.id,
    };

    setIsUploading(true);
    setUploadProgress({
      phase: 'presigning',
      percent: 0,
      label: 'Requesting presigned URL...',
    });
    try {
      await uploadAndCreatePyq(payload, setUploadProgress);
      setIsUploadOpen(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to upload PYQ paper.';
      setUploadError(message);
      addToast(message, 'error');
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const handleModeration = async (
    paper: PYQPaper,
    status: 'APPROVED' | 'REJECTED'
  ) => {
    setModeratingId(paper.id);
    try {
      await updateFileApproval(paper.documentId ?? paper.id, status, {
        kind: 'pyq',
        itemId: paper.id,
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

  const handlePreview = async (paper: PYQPaper) => {
    setOpeningId(paper.id);
    try {
      const { url } = await getPyqAccessUrl(paper.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to open PYQ paper.',
        'error'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const openEditModal = (paper: PYQPaper) => {
    setEditingPaper(paper);
    setEditForm({
      title: paper.title,
      academicYear: paper.academicYear,
      branch: paper.branch,
      semester: paper.semester,
      subject: paper.subject,
      subjectCode: paper.subjectCode,
      examType: paper.examType,
    });
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPaper) return;
    setEditError(null);

    if (!editForm.title?.trim()) {
      setEditError('Paper Title is required.');
      return;
    }
    if (!editForm.subjectCode?.trim()) {
      setEditError('Subject Code is required.');
      return;
    }

    setIsSavingEdit(true);
    try {
      await updatePyq(editingPaper.id, {
        ...editForm,
        title: editForm.title.trim(),
        subjectCode: editForm.subjectCode.trim().toUpperCase(),
      });
      setEditingPaper(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update PYQ paper.'
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  if (!canManagePyqs) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6" />}
        title="Access Restricted"
        description="You need the manage_pyqs permission to upload, edit, or delete previous year question papers."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--color-text-primary)]">
            PYQs Management
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Upload, organize, preview, and maintain Previous Year Question Papers across branches and semesters.
          </p>
        </div>
        <button
          type="button"
          onClick={openUploadModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          Upload PYQ PDF
        </button>
      </div>

      {/* Search & Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by paper title, subject, code, or filename..."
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

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="Filter by academic year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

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
            aria-label="Filter by exam type"
            value={examTypeFilter}
            onChange={(e) => setExamTypeFilter(e.target.value)}
            className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
          >
            <option value="ALL">All Exam Types</option>
            {EXAM_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
          Showing <strong className="text-[var(--color-text-primary)]">{filteredPyqs.length}</strong> of{' '}
          <strong className="text-[var(--color-text-primary)]">{pyqs.length}</strong> question papers
        </p>
      </section>

      {/* Papers List */}
      {filteredPyqs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No PYQ papers found"
          description="Try clearing your filters or upload a new previous year question paper PDF."
          actionLabel="Upload PYQ PDF"
          onAction={openUploadModal}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-card)] lg:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    <th className="px-4 py-3.5">Paper Title</th>
                    <th className="px-4 py-3.5">Subject</th>
                    <th className="px-4 py-3.5">Branch & Sem</th>
                    <th className="px-4 py-3.5">Exam & Year</th>
                    <th className="px-4 py-3.5">File</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredPyqs.map((paper) => (
                    <tr key={paper.id} className="hover:bg-[var(--color-bg-subtle)]/60">
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--color-text-primary)]">
                            {paper.title}
                          </p>
                          {renderApprovalBadge(paper.approvalStatus)}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--color-text-muted)] tabular-nums">
                          Uploaded {paper.uploadDate} by {paper.uploadedBy}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <SubjectBadge label={paper.subjectCode} />
                          <span className="text-xs text-[var(--color-text-secondary)]">
                            {paper.subject}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[var(--color-text-secondary)]">
                        {paper.branch} · Sem {paper.semester}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex rounded-full bg-[var(--color-accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-on-tertiary-container)]">
                          {paper.examType}
                        </span>
                        <span className="mt-1 block text-xs font-medium tabular-nums text-[var(--color-text-muted)]">
                          Year {paper.academicYear}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="max-w-[180px] truncate text-xs font-medium text-[var(--color-text-primary)]">
                          {paper.fileName}
                        </p>
                        <p className="text-[11px] tabular-nums text-[var(--color-text-muted)]">
                          {paper.fileSizeLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {paper.approvalStatus === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                disabled={moderatingId === paper.id}
                                onClick={() => void handleModeration(paper, 'APPROVED')}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-tertiary-container)] hover:opacity-90 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={moderatingId === paper.id}
                                onClick={() => void handleModeration(paper, 'REJECTED')}
                                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-2.5 py-1 text-xs font-semibold text-[var(--color-on-error-container)] hover:opacity-90 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                Reject
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handlePreview(paper)}
                            disabled={openingId === paper.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-primary-container)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            {openingId === paper.id ? 'Opening...' : 'Preview'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(paper)}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-2.5 py-1 text-xs font-medium text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(paper)}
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
            {filteredPyqs.map((paper) => (
              <article
                key={paper.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SubjectBadge label={paper.subjectCode} />
                      {renderApprovalBadge(paper.approvalStatus)}
                    </div>
                    <span className="rounded-full bg-[var(--color-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-on-tertiary-container)]">
                      {paper.examType} · {paper.academicYear}
                    </span>
                  </div>
                  <h3 className="mt-2 font-semibold text-[var(--color-text-primary)]">
                    {paper.title}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)] tabular-nums">
                    {paper.subject} · {paper.branch} Sem {paper.semester}
                  </p>
                  <p className="mt-2 truncate text-xs text-[var(--color-text-secondary)] tabular-nums">
                    {paper.fileName} ({paper.fileSizeLabel})
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
                  {paper.approvalStatus === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        disabled={moderatingId === paper.id}
                        onClick={() => void handleModeration(paper, 'APPROVED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={moderatingId === paper.id}
                        onClick={() => void handleModeration(paper, 'REJECTED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Reject
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePreview(paper)}
                    disabled={openingId === paper.id}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(paper)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-secondary-container)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(paper)}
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

      {/* Upload PYQ Modal */}
      <Modal
        isOpen={isUploadOpen}
        onClose={() => {
          if (!isUploading) setIsUploadOpen(false);
        }}
        title="Upload PYQ PDF"
        subtitle="Attach a Previous Year Question Paper PDF and map it to branch, semester, and subject."
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => setIsUploadOpen(false)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="upload-pyq-form"
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {isUploading
                ? uploadProgress?.label ?? 'Uploading to S3...'
                : 'Upload PYQ'}
            </button>
          </>
        }
      >
        <form id="upload-pyq-form" onSubmit={handleUploadSubmit} className="space-y-4">
          {uploadError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {uploadError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Paper Title *
              </label>
              <input
                type="text"
                required
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="e.g. Operating Systems End-Semester Examination 2026"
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
                value={uploadYear}
                onChange={(e) => setUploadYear(e.target.value)}
                placeholder="e.g. 2026"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Examination Type *
              </label>
              <select
                value={uploadExamType}
                onChange={(e) => setUploadExamType(e.target.value as ExamType)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {EXAM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Branch *
              </label>
              <select
                value={uploadBranch}
                onChange={(e) => setUploadBranch(e.target.value)}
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
                value={uploadSemester}
                onChange={(e) => setUploadSemester(Number(e.target.value))}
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
                value={uploadSubject}
                onChange={(e) => handleSubjectSelect(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                <option value="">Select subject...</option>
                {uploadMatchingSubjects.map((sub) => (
                  <option key={sub.id} value={sub.name}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Subject Code (Auto-filled, editable) *
              </label>
              <input
                type="text"
                required
                value={uploadSubjectCode}
                onChange={(e) => setUploadSubjectCode(e.target.value)}
                placeholder="e.g. CS401"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                PDF File *
              </label>
              <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4">
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-[var(--color-text-secondary)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-primary)] file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--color-on-primary)] hover:file:bg-[var(--color-primary-hover)]"
                />
                {uploadFile && (
                  <p className="mt-2 text-xs font-medium text-[var(--color-text-primary)] tabular-nums">
                    Selected: {uploadFile.name} ({(uploadFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
            </div>

            {isUploading && uploadProgress && (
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

      {/* Edit PYQ Info Modal */}
      <Modal
        isOpen={Boolean(editingPaper)}
        onClose={() => setEditingPaper(null)}
        title="Edit PYQ Paper Info"
        subtitle={editingPaper?.fileName}
        maxWidth="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingPaper(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-pyq-form"
              disabled={isSavingEdit}
              className="rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSavingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <form id="edit-pyq-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {editError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]">
                Paper Title *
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
                Examination Type
              </label>
              <select
                value={editForm.examType ?? 'End-Semester'}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    examType: e.target.value as ExamType,
                  }))
                }
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {EXAM_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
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

            <div>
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
            void deletePyq(deleteTarget.id).catch((err: unknown) => {
              addToast(
                err instanceof Error ? err.message : 'Unable to delete PYQ paper.',
                'error'
              );
            });
          }
        }}
        title="Delete PYQ Paper"
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" (${deleteTarget.fileName}) from the PYQ vault?`
            : ''
        }
        confirmLabel="Delete Paper"
        variant="danger"
      />
    </div>
  );
}

export default AdminPyqsPage;
