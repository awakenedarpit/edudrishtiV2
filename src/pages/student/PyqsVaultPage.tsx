import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Download,
  ExternalLink,
  FileText,
  Filter,
  Loader2,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  EmptyState,
  Modal,
  SearchBar,
  StatusBadge,
  SubjectBadge,
} from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { matchesBranch } from '../../services/apiClient';
import type { PYQPaper } from '../../types';

interface PyqSandboxPreview {
  paper: PYQPaper;
  previewUrl?: string;
}

export function PyqsVaultPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    pyqs,
    branches,
    semesters,
    subjects,
    isSandboxMode,
    getPyqAccessUrl,
    addToast,
  } = useAppContext();

  const [searchQuery, setSearchQuery] = useState(
    () => searchParams.get('q') ?? ''
  );
  const selectedYear = searchParams.get('year') ?? '';
  const selectedBranch = searchParams.get('branch') ?? '';
  const selectedSemester = searchParams.get('semester') ?? '';
  const selectedSubject = searchParams.get('subject') ?? '';

  const [loadingPaperId, setLoadingPaperId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<PyqSandboxPreview | null>(null);

  const updateFilterParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };

  const yearOptions = useMemo(() => {
    const set = new Set<string>();
    pyqs.forEach((p) => {
      if (p.academicYear) set.add(p.academicYear);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [pyqs]);

  const branchOptions = useMemo(() => {
    const set = new Set<string>();
    branches.forEach((b) => {
      if (b.code) set.add(b.code);
    });
    pyqs.forEach((p) => {
      if (p.branch) set.add(p.branch);
    });
    return Array.from(set).sort();
  }, [branches, pyqs]);

  const semesterOptions = useMemo(() => {
    const set = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8]);
    semesters.forEach((s) => set.add(s.number));
    pyqs.forEach((p) => set.add(p.semester));
    return Array.from(set).sort((a, b) => a - b);
  }, [pyqs, semesters]);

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
    pyqs.forEach((p) => {
      const branchMatch =
        !selectedBranch || matchesBranch(p, selectedBranch, branches);
      const semMatch =
        !selectedSemester || p.semester === Number(selectedSemester);
      if (branchMatch && semMatch) {
        set.add(p.subject);
      }
    });
    if (selectedSubject) set.add(selectedSubject);
    return Array.from(set).sort();
  }, [branches, pyqs, selectedBranch, selectedSemester, selectedSubject, subjects]);

  const filteredPyqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return [...pyqs]
      .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate))
      .filter((paper) => {
        if (selectedYear && paper.academicYear !== selectedYear) return false;
        if (selectedBranch && !matchesBranch(paper, selectedBranch, branches)) {
          return false;
        }
        if (selectedSemester && paper.semester !== Number(selectedSemester)) {
          return false;
        }
        if (selectedSubject && paper.subject !== selectedSubject) return false;
        if (q) {
          const matches =
            paper.title.toLowerCase().includes(q) ||
            paper.subject.toLowerCase().includes(q) ||
            paper.subjectCode.toLowerCase().includes(q) ||
            paper.fileName.toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      });
  }, [
    branches,
    pyqs,
    searchQuery,
    selectedBranch,
    selectedSemester,
    selectedSubject,
    selectedYear,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedYear ||
      selectedBranch ||
      selectedSemester ||
      selectedSubject
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    if (searchParams.toString()) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleOpenPaper = async (paper: PYQPaper) => {
    setLoadingPaperId(paper.id);
    try {
      const result = await getPyqAccessUrl(paper.id);
      if (isSandboxMode || result.url.startsWith('sandbox://')) {
        setPreviewModal({
          paper,
          previewUrl: result.url,
        });
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to retrieve signed PDF URL from S3.',
        'error'
      );
    } finally {
      setLoadingPaperId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            PYQs Vault
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Search and download previous year question papers by academic year, branch, semester, and subject.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-secondary)] shadow-[var(--shadow-xs)] sm:self-auto">
          <FileText className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
          <span className="font-mono-meta">{filteredPyqs.length}</span>
          <span>of</span>
          <span className="font-mono-meta">{pyqs.length}</span>
          <span>papers</span>
        </div>
      </div>

      {/* Search + Four Primary Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by subject name, subject code (e.g. CS601), or paper title..."
            className="flex-1"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center justify-center gap-1.5 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] sm:self-auto cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Academic Year */}
          <div>
            <label
              htmlFor="pyq-filter-year"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              1. Academic Year
            </label>
            <select
              id="pyq-filter-year"
              value={selectedYear}
              onChange={(e) => updateFilterParam('year', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All years</option>
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Branch */}
          <div>
            <label
              htmlFor="pyq-filter-branch"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              2. Branch
            </label>
            <select
              id="pyq-filter-branch"
              value={selectedBranch}
              onChange={(e) => updateFilterParam('branch', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All branches</option>
              {branchOptions.map((branch) => (
                <option key={branch} value={branch}>
                  {branch}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Semester */}
          <div>
            <label
              htmlFor="pyq-filter-semester"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              3. Semester
            </label>
            <select
              id="pyq-filter-semester"
              value={selectedSemester}
              onChange={(e) => updateFilterParam('semester', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All semesters (1–8)</option>
              {semesterOptions.map((sem) => (
                <option key={sem} value={String(sem)}>
                  Semester {sem}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Subject */}
          <div>
            <label
              htmlFor="pyq-filter-subject"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              4. Subject
            </label>
            <select
              id="pyq-filter-subject"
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

      {/* Papers Grid */}
      {filteredPyqs.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-7 w-7" />}
          title="No question papers match your filters"
          description="Try resetting one or more filters (Year, Branch, Semester, Subject) or searching by a different subject code."
          actionLabel="Reset all filters"
          onAction={handleResetFilters}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredPyqs.map((paper) => {
            const isBusy = loadingPaperId === paper.id;

            return (
              <article
                key={paper.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]"
              >
                <div>
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-primary)]">
                        {paper.subjectCode}
                      </span>
                      <SubjectBadge label={paper.subject} size="sm" />
                      {paper.approvalStatus && paper.approvalStatus !== 'APPROVED' && (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            paper.approvalStatus === 'REJECTED'
                              ? 'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                              : 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]'
                          }`}
                        >
                          {paper.approvalStatus}
                        </span>
                      )}
                    </div>
                    <StatusBadge status={paper.examType} />
                  </div>

                  {/* Title */}
                  <h2 className="mt-3 text-base font-bold leading-snug text-[var(--color-text-primary)]">
                    {paper.title}
                  </h2>

                  {/* Academic Metadata */}
                  <dl className="mt-3 grid grid-cols-3 gap-2 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3 text-xs">
                    <div>
                      <dt className="text-[11px] text-[var(--color-text-muted)]">Year</dt>
                      <dd className="font-mono-meta mt-0.5 font-semibold text-[var(--color-text-primary)]">
                        {paper.academicYear}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--color-text-muted)]">Branch</dt>
                      <dd className="mt-0.5 truncate font-semibold text-[var(--color-text-primary)]">
                        {paper.branch}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--color-text-muted)]">Semester</dt>
                      <dd className="font-mono-meta mt-0.5 font-semibold text-[var(--color-text-primary)]">
                        Sem {paper.semester}
                      </dd>
                    </div>
                  </dl>

                  {/* File Metadata */}
                  <div className="mt-3 space-y-1 text-xs text-[var(--color-text-muted)]">
                    <p className="font-mono-meta truncate text-[var(--color-text-secondary)]">
                      {paper.fileName} ({paper.fileSizeLabel})
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Uploaded <span className="font-mono-meta">{paper.uploadDate}</span> ·{' '}
                        {paper.uploadedBy}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Action */}
                <div className="mt-4 border-t border-[var(--color-border)] pt-3.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleOpenPaper(paper)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{isBusy ? 'Preparing PDF...' : 'Open / Download PDF'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sandbox Document Preview Modal */}
      <Modal
        isOpen={Boolean(previewModal)}
        onClose={() => setPreviewModal(null)}
        title={previewModal?.paper.title ?? 'PYQ Document Preview'}
        subtitle={
          previewModal
            ? `${previewModal.paper.subjectCode} · ${previewModal.paper.subject} · ${previewModal.paper.branch} Sem ${previewModal.paper.semester}`
            : undefined
        }
        maxWidth="md"
        footer={
          previewModal && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {previewModal.previewUrl &&
                previewModal.previewUrl.startsWith('blob:') && (
                  <a
                    href={previewModal.previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-low)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open sandbox summary
                  </a>
                )}
              <button
                type="button"
                onClick={() => setPreviewModal(null)}
                className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
              >
                Close
              </button>
            </div>
          )
        }
      >
        {previewModal && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-[var(--radius-default)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] p-3.5 text-xs text-[var(--color-text-primary)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]" />
              <div>
                <p className="font-semibold">Live PDF download requires S3 configuration</p>
                <p className="mt-0.5 leading-relaxed text-[var(--color-text-secondary)]">
                  EduDrishti is currently running in Local Demo Sandbox mode. In AWS mode, this action fetches a 5-minute presigned Amazon S3 URL for the private PDF object below.
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">Subject</dt>
                <dd className="mt-0.5 font-semibold text-[var(--color-text-primary)]">
                  {previewModal.paper.subjectCode} — {previewModal.paper.subject}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">Examination</dt>
                <dd className="mt-1">
                  <StatusBadge status={previewModal.paper.examType} />
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">Branch & Semester</dt>
                <dd className="font-mono-meta mt-0.5 font-semibold text-[var(--color-text-primary)]">
                  {previewModal.paper.branch} · Semester {previewModal.paper.semester}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">Academic Year</dt>
                <dd className="font-mono-meta mt-0.5 font-semibold text-[var(--color-text-primary)]">
                  {previewModal.paper.academicYear}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">File Name & Size</dt>
                <dd className="font-mono-meta mt-0.5 break-all text-[var(--color-text-primary)]">
                  {previewModal.paper.fileName} ({previewModal.paper.fileSizeLabel})
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[var(--color-text-muted)]">Uploaded</dt>
                <dd className="font-mono-meta mt-0.5 text-[var(--color-text-primary)]">
                  {previewModal.paper.uploadDate} · {previewModal.paper.uploadedBy}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] text-[var(--color-text-muted)]">S3 Key</dt>
                <dd className="font-mono-meta mt-0.5 break-all rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-secondary)]">
                  {previewModal.paper.s3Key}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default PyqsVaultPage;
