import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Check,
  Download,
  ExternalLink,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  ShieldAlert,
  StickyNote,
  ThumbsUp,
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
  CreateNotesPoolPayload,
  NotesPoolItem,
  UploadProgressState,
} from '../../types';

interface NoteSandboxPreview {
  note: NotesPoolItem;
  previewUrl?: string;
}

export function NotesPoolPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    notesPool,
    branches,
    semesters,
    subjects,
    currentUser,
    hasPermission,
    isSandboxMode,
    uploadAndCreateNotePoolItem,
    upvoteNotePoolItem,
    deleteNotePoolItem,
    getNotePoolAccessUrl,
    updateFileApproval,
    addToast,
  } = useAppContext();

  const canModerateNotes =
    currentUser.role === 'SUPER_ADMIN' || hasPermission('manage_resources');

  const [searchQuery, setSearchQuery] = useState(
    () => searchParams.get('q') ?? ''
  );
  const selectedBranch = searchParams.get('branch') ?? '';
  const selectedSemester = searchParams.get('semester') ?? '';
  const selectedSubject = searchParams.get('subject') ?? '';
  const [sortBy, setSortBy] = useState<'upvotes' | 'latest'>('upvotes');

  const [openingId, setOpeningId] = useState<string | null>(null);
  const [upvotingId, setUpvotingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotesPoolItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [previewModal, setPreviewModal] = useState<NoteSandboxPreview | null>(
    null
  );

  // Upload Note Modal
  const initialBranch = currentUser.branch || branches[0]?.code || 'CSE';
  const initialSem = currentUser.semester ?? 4;
  const initialSubject =
    subjects.find(
      (s) =>
        matchesBranch(s, initialBranch, branches) &&
        s.semesterNumber === initialSem
    ) ?? subjects[0];

  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [branch, setBranch] = useState(initialBranch);
  const [semester, setSemester] = useState<number>(
    initialSubject?.semesterNumber ?? initialSem
  );
  const [subject, setSubject] = useState(initialSubject?.name ?? '');
  const [subjectCode, setSubjectCode] = useState(initialSubject?.code ?? '');
  const [tagsInput, setTagsInput] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null);
  const [moderatingId, setModeratingId] = useState<string | null>(null);

  const updateFilterParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b) => {
      if (b.code) set.add(b.code);
    });
    notesPool.forEach((n) => {
      if (n.branch) set.add(n.branch);
    });
    return Array.from(set).sort();
  }, [branches, notesPool]);

  const semesterOptions = useMemo(() => {
    const set = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8]);
    semesters.forEach((s) => set.add(s.number));
    notesPool.forEach((n) => set.add(n.semester));
    return Array.from(set).sort((a, b) => a - b);
  }, [notesPool, semesters]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => {
      const branchMatch =
        !selectedBranch || matchesBranch(s, selectedBranch, branches);
      const semMatch =
        !selectedSemester || s.semesterNumber === Number(selectedSemester);
      if (branchMatch && semMatch) {
        set.add(s.name);
      }
    });
    notesPool.forEach((n) => {
      const branchMatch =
        !selectedBranch || matchesBranch(n, selectedBranch, branches);
      const semMatch =
        !selectedSemester || n.semester === Number(selectedSemester);
      if (branchMatch && semMatch) {
        set.add(n.subject);
      }
    });
    if (selectedSubject) set.add(selectedSubject);
    return Array.from(set).sort();
  }, [branches, notesPool, selectedBranch, selectedSemester, selectedSubject, subjects]);

  const modalSubjects = useMemo(() => {
    const matched = subjects.filter(
      (s) => matchesBranch(s, branch, branches) && s.semesterNumber === semester
    );
    return matched.length > 0 ? matched : subjects;
  }, [branch, branches, semester, subjects]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return [...notesPool]
      .sort((a, b) => {
        if (sortBy === 'upvotes') {
          if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
        }
        return b.uploadDate.localeCompare(a.uploadDate);
      })
      .filter((note) => {
        if (selectedBranch && !matchesBranch(note, selectedBranch, branches)) {
          return false;
        }
        if (selectedSemester && note.semester !== Number(selectedSemester)) {
          return false;
        }
        if (selectedSubject && note.subject !== selectedSubject) return false;
        if (q) {
          const matches =
            note.title.toLowerCase().includes(q) ||
            note.summary.toLowerCase().includes(q) ||
            note.subject.toLowerCase().includes(q) ||
            note.subjectCode.toLowerCase().includes(q) ||
            note.fileName.toLowerCase().includes(q) ||
            note.uploadedBy.toLowerCase().includes(q) ||
            note.tags.some((tag) => tag.toLowerCase().includes(q));
          if (!matches) return false;
        }
        return true;
      });
  }, [
    branches,
    notesPool,
    searchQuery,
    selectedBranch,
    selectedSemester,
    selectedSubject,
    sortBy,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedBranch || selectedSemester || selectedSubject
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    if (searchParams.toString()) {
      setSearchParams({}, { replace: true });
    }
  };

  const openUploadModal = () => {
    const defaultBranch = currentUser.branch || branches[0]?.code || 'CSE';
    const defaultSem = currentUser.semester ?? 4;
    const candidate =
      subjects.find(
        (s) =>
          matchesBranch(s, defaultBranch, branches) &&
          s.semesterNumber === defaultSem
      ) ?? subjects[0];

    setTitle('');
    setSummary('');
    setBranch(defaultBranch);
    setSemester(candidate?.semesterNumber ?? defaultSem);
    setSubject(candidate?.name ?? '');
    setSubjectCode(candidate?.code ?? '');
    setTagsInput('');
    setFile(null);
    setUploadError(null);
    setUploadProgress(null);
    setIsUploadOpen(true);
  };

  const handleModalSubjectChange = (selectedName: string) => {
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

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);

    if (!title.trim()) {
      setUploadError('Note title is required.');
      return;
    }
    if (!summary.trim()) {
      setUploadError('Please provide a short summary of what these notes cover.');
      return;
    }
    if (!branch.trim()) {
      setUploadError('Branch is required.');
      return;
    }
    if (!subject.trim()) {
      setUploadError('Please select or enter a subject.');
      return;
    }
    if (!subjectCode.trim()) {
      setUploadError('Subject code is required.');
      return;
    }
    if (!file) {
      setUploadError('Please choose a file to upload.');
      return;
    }

    const fileError = validateUploadFile(file, 'general');
    if (fileError) {
      setUploadError(fileError);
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
    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);

    const payload: CreateNotesPoolPayload = {
      title: title.trim(),
      summary: summary.trim(),
      branch,
      semester,
      subject: subject.trim(),
      subjectCode: subjectCode.trim().toUpperCase(),
      tags: parsedTags,
      file,
      branchId: branchObj?.id,
      subjectId: subObj?.id,
    };

    setIsUploading(true);
    setUploadProgress({
      phase: 'presigning',
      percent: 0,
      label: 'Requesting presigned URL...',
    });
    try {
      await uploadAndCreateNotePoolItem(payload, setUploadProgress);
      setIsUploadOpen(false);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to upload note to S3 Notes Pool.';
      setUploadError(message);
      addToast(message, 'error');
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const handleOpenNote = async (note: NotesPoolItem) => {
    setOpeningId(note.id);
    try {
      const result = await getNotePoolAccessUrl(note.id);
      if (isSandboxMode || result.url.startsWith('sandbox://')) {
        setPreviewModal({
          note,
          previewUrl: result.url,
        });
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to retrieve presigned download URL.',
        'error'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleUpvote = async (note: NotesPoolItem) => {
    setUpvotingId(note.id);
    try {
      await upvoteNotePoolItem(note.id);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to upvote note.',
        'error'
      );
    } finally {
      setUpvotingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteNotePoolItem(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to delete note.',
        'error'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const canDeleteNote = (note: NotesPoolItem) => {
    if (currentUser.role === 'SUPER_ADMIN') {
      return true;
    }
    if (currentUser.role === 'ADMIN' && hasPermission('manage_resources')) {
      return true;
    }
    if (note.uploadedById) {
      return note.uploadedById === currentUser.id;
    }
    return note.uploadedBy === currentUser.name;
  };

  const handleModeration = async (
    note: NotesPoolItem,
    status: 'APPROVED' | 'REJECTED'
  ) => {
    setModeratingId(note.id);
    try {
      await updateFileApproval(note.documentId ?? note.id, status, {
        kind: 'note',
        itemId: note.id,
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
    if (!canModerateNotes && status === 'APPROVED') return null;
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Notes Pool
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Peer-contributed lecture notes, cheat sheets, and exam summaries across branches and semesters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-secondary)] shadow-[var(--shadow-xs)]">
            <StickyNote className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
            <span className="font-mono-meta">{filteredNotes.length}</span>
            <span>of</span>
            <span className="font-mono-meta">{notesPool.length}</span>
            <span>notes</span>
          </div>

          <button
            type="button"
            onClick={openUploadModal}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-featured)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Share Note</span>
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by title, subject, tag, author, or filename..."
            className="flex-1"
          />

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] p-1">
              <button
                type="button"
                onClick={() => setSortBy('upvotes')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  sortBy === 'upvotes'
                    ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                Top Upvoted
              </button>
              <button
                type="button"
                onClick={() => setSortBy('latest')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  sortBy === 'latest'
                    ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                Newest
              </button>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset filters</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="notes-filter-branch"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Branch
            </label>
            <select
              id="notes-filter-branch"
              value={selectedBranch}
              onChange={(e) => updateFilterParam('branch', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All branches</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="notes-filter-semester"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Semester
            </label>
            <select
              id="notes-filter-semester"
              value={selectedSemester}
              onChange={(e) => updateFilterParam('semester', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All semesters</option>
              {semesterOptions.map((sem) => (
                <option key={sem} value={String(sem)}>
                  Semester {sem}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="notes-filter-subject"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Subject
            </label>
            <select
              id="notes-filter-subject"
              value={selectedSubject}
              onChange={(e) => updateFilterParam('subject', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All subjects</option>
              {subjectOptions.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Notes Grid */}
      {filteredNotes.length === 0 ? (
        <EmptyState
          icon={<StickyNote className="h-7 w-7 text-[var(--color-text-muted)]" />}
          title="No notes match your filters"
          description={
            hasActiveFilters
              ? 'Try clearing your branch, semester, or search filters to view more shared notes.'
              : 'Be the first student to share concise lecture notes or cheat sheets with your peers.'
          }
          actionLabel={hasActiveFilters ? 'Clear all filters' : 'Share Note'}
          onAction={hasActiveFilters ? handleResetFilters : openUploadModal}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredNotes.map((note) => {
            const isOpening = openingId === note.id;
            const isUpvoting = upvotingId === note.id;
            const isOwner = canDeleteNote(note);

            return (
              <article
                key={note.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SubjectBadge label={note.subjectCode} size="sm" />
                      {renderApprovalBadge(note.approvalStatus)}
                    </div>
                    <span className="rounded-full border border-[var(--color-secondary)]/50 bg-[var(--color-secondary-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-on-secondary-container)]">
                      {note.branch} · Sem {note.semester}
                    </span>
                  </div>

                  <h2 className="mt-3 text-base font-bold text-[var(--color-text-primary)]">
                    {note.title}
                  </h2>

                  <p className="mt-1 text-xs font-medium text-[var(--color-text-secondary)]">
                    {note.subject}
                  </p>

                  {note.summary && (
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
                      {note.summary}
                    </p>
                  )}

                  {note.tags.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {note.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-muted)]">
                    <span className="truncate font-medium text-[var(--color-text-secondary)]">
                      By {note.uploadedBy}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-meta">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      {note.uploadDate} · {note.fileSizeLabel}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isUpvoting}
                    onClick={() => void handleUpvote(note)}
                    aria-label={`Upvote ${note.title}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors hover:bg-[var(--color-secondary)] disabled:opacity-60 cursor-pointer"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-mono-meta">{note.upvotes}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isOpening}
                    onClick={() => void handleOpenNote(note)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                  >
                    {isOpening ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Opening...</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download / View</span>
                      </>
                    )}
                  </button>

                  {canModerateNotes && note.approvalStatus === 'PENDING' && (
                    <div className="mt-1 flex w-full items-center gap-2">
                      <button
                        type="button"
                        disabled={moderatingId === note.id}
                        onClick={() => void handleModeration(note, 'APPROVED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-tertiary-container)] disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={moderatingId === note.id}
                        onClick={() => void handleModeration(note, 'REJECTED')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-error-container)] disabled:opacity-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}

                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(note)}
                      aria-label={`Delete ${note.title}`}
                      className="inline-flex items-center justify-center rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)] p-2 text-[var(--color-on-error-container)] transition-opacity hover:opacity-90 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Share Note Upload Modal (3-step S3 workflow) */}
      <Modal
        isOpen={isUploadOpen}
        onClose={() => {
          if (!isUploading) setIsUploadOpen(false);
        }}
        title="Share Note to Notes Pool"
        subtitle="Files upload securely via 300-second Amazon S3 presigned URLs."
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
              form="notes-pool-upload-form"
              disabled={isUploading}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-2 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{uploadProgress?.label ?? 'Uploading to S3...'}</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Upload &amp; Share Note</span>
                </>
              )}
            </button>
          </>
        }
      >
        <form
          id="notes-pool-upload-form"
          onSubmit={handleUploadSubmit}
          className="space-y-4"
        >
          {uploadError && (
            <div className="rounded-[var(--radius-input)] border border-[var(--color-error)]/30 bg-[var(--color-error-container)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-on-error-container)]">
              {uploadError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="note-title"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Note Title *
              </label>
              <input
                id="note-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. CS401 CPU Scheduling & Deadlocks Revision Sheet"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="note-summary"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Summary *
              </label>
              <textarea
                id="note-summary"
                rows={3}
                required
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Briefly describe topics, formulas, or exam modules included..."
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div>
              <label
                htmlFor="note-branch"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Branch *
              </label>
              <select
                id="note-branch"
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
              <label
                htmlFor="note-semester"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Semester *
              </label>
              <select
                id="note-semester"
                value={semester}
                onChange={(e) => setSemester(Number(e.target.value))}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                  <option key={sem} value={sem}>
                    Semester {sem}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="note-subject"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Subject *
              </label>
              <select
                id="note-subject"
                value={subject}
                onChange={(e) => handleModalSubjectChange(e.target.value)}
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              >
                <option value="">Select subject...</option>
                {modalSubjects.map((sub) => (
                  <option key={sub.id} value={sub.name}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="note-subject-code"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Subject Code *
              </label>
              <input
                id="note-subject-code"
                type="text"
                required
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                placeholder="e.g. CS401"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm uppercase tabular-nums text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="note-tags"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Tags (comma-separated)
              </label>
              <input
                id="note-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="e.g. CheatSheet, MidSem, Algorithms"
                className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="note-file"
                className="mb-1 block text-xs font-semibold text-[var(--color-text-secondary)]"
              >
                Notes File (.pdf, .doc, .docx, .ppt, .pptx, .txt, .png, .jpg) *
              </label>
              <div className="rounded-[var(--radius-input)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4">
                <input
                  id="note-file"
                  type="file"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setUploadError(null);
                  }}
                  className="block w-full text-xs text-[var(--color-text-secondary)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-primary)] file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--color-on-primary)] hover:file:bg-[var(--color-primary-hover)]"
                />
                {file && (
                  <p className="mt-2 text-xs font-medium text-[var(--color-text-primary)] tabular-nums">
                    Selected: {file.name} ({(file.size / 1024).toFixed(1)} KB)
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

      {/* Delete ConfirmDialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
        title="Delete Note"
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" (${deleteTarget.fileName}) from Notes Pool?`
            : ''
        }
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete Note'}
        variant="danger"
      />

      {/* Sandbox Preview Modal */}
      <Modal
        isOpen={Boolean(previewModal)}
        onClose={() => setPreviewModal(null)}
        title={previewModal?.note.title ?? 'Note Preview'}
        subtitle={
          previewModal
            ? `${previewModal.note.subjectCode} · ${previewModal.note.subject} · ${previewModal.note.branch} Sem ${previewModal.note.semester}`
            : undefined
        }
        maxWidth="lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreviewModal(null)}
              className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
            >
              Close
            </button>
            {previewModal?.previewUrl &&
              !previewModal.previewUrl.startsWith('sandbox://') && (
                <a
                  href={previewModal.previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open in New Tab</span>
                </a>
              )}
          </div>
        }
      >
        {previewModal && (
          <div className="space-y-4">
            <div className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                <span className="font-mono-meta font-semibold text-[var(--color-text-primary)]">
                  {previewModal.note.fileName}
                </span>
                <span className="font-mono-meta">
                  {previewModal.note.fileSizeLabel}
                </span>
              </div>
              <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                {previewModal.note.summary}
              </p>
            </div>

            <div className="flex items-start gap-2.5 rounded-[var(--radius-default)] border border-[var(--color-info)]/25 bg-[var(--color-info-soft)] p-3.5 text-xs text-[var(--color-text-secondary)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" />
              <span>
                <strong>Local Demo Sandbox:</strong> In production mode, downloading opens a 5-minute time-limited Amazon S3 presigned URL from a private bucket.
              </span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default NotesPoolPage;
