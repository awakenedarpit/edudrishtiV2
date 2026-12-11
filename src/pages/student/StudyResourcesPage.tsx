import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Download,
  ExternalLink,
  Filter,
  FolderOpen,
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
import type { StudyResource, StudyResourceType } from '../../types';

const RESOURCE_TYPES: StudyResourceType[] = [
  'Notes',
  'PDF Guide',
  'Lab Manual',
  'Question Bank',
];

interface ResourceSandboxPreview {
  resource: StudyResource;
  previewUrl?: string;
}

export function StudyResourcesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    resources,
    branches,
    semesters,
    subjects,
    isSandboxMode,
    getResourceAccessUrl,
    addToast,
  } = useAppContext();

  const [searchQuery, setSearchQuery] = useState(
    () => searchParams.get('q') ?? ''
  );
  const selectedBranch = searchParams.get('branch') ?? '';
  const selectedSemester = searchParams.get('semester') ?? '';
  const selectedSubject = searchParams.get('subject') ?? '';
  const selectedType = searchParams.get('type') ?? '';

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] =
    useState<ResourceSandboxPreview | null>(null);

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
    resources.forEach((r) => {
      if (r.branch) set.add(r.branch);
    });
    return Array.from(set).sort();
  }, [branches, resources]);

  const semesterOptions = useMemo(() => {
    const set = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8]);
    semesters.forEach((s) => set.add(s.number));
    resources.forEach((r) => set.add(r.semester));
    return Array.from(set).sort((a, b) => a - b);
  }, [resources, semesters]);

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
    resources.forEach((r) => {
      const branchMatch =
        !selectedBranch || matchesBranch(r, selectedBranch, branches);
      const semMatch =
        !selectedSemester || r.semester === Number(selectedSemester);
      if (branchMatch && semMatch) {
        set.add(r.subject);
      }
    });
    if (selectedSubject) set.add(selectedSubject);
    return Array.from(set).sort();
  }, [branches, resources, selectedBranch, selectedSemester, selectedSubject, subjects]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return [...resources]
      .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate))
      .filter((res) => {
        if (selectedBranch && !matchesBranch(res, selectedBranch, branches)) {
          return false;
        }
        if (selectedSemester && res.semester !== Number(selectedSemester)) {
          return false;
        }
        if (selectedSubject && res.subject !== selectedSubject) return false;
        if (selectedType && res.resourceType !== selectedType) return false;
        if (q) {
          const matches =
            res.title.toLowerCase().includes(q) ||
            res.description.toLowerCase().includes(q) ||
            res.subject.toLowerCase().includes(q) ||
            res.subjectCode.toLowerCase().includes(q) ||
            res.fileName.toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      });
  }, [
    branches,
    resources,
    searchQuery,
    selectedBranch,
    selectedSemester,
    selectedSubject,
    selectedType,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedBranch ||
      selectedSemester ||
      selectedSubject ||
      selectedType
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    if (searchParams.toString()) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleOpenResource = async (res: StudyResource) => {
    setLoadingId(res.id);
    try {
      const result = await getResourceAccessUrl(res.id);
      if (isSandboxMode || result.url.startsWith('sandbox://')) {
        setPreviewModal({
          resource: res,
          previewUrl: result.url,
        });
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to retrieve signed download URL from S3.',
        'error'
      );
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Study Resources
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Browse faculty-curated lecture notes, PDF guides, lab manuals, and question banks (read-only access).
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-secondary)] shadow-[var(--shadow-xs)] sm:self-auto">
          <FolderOpen className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
          <span className="font-mono-meta">{filteredResources.length}</span>
          <span>of</span>
          <span className="font-mono-meta">{resources.length}</span>
          <span>materials</span>
        </div>
      </div>

      {/* Search & Filters */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by title, description, subject, or subject code..."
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
          <div>
            <label
              htmlFor="res-filter-branch"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Branch
            </label>
            <select
              id="res-filter-branch"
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

          <div>
            <label
              htmlFor="res-filter-semester"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Semester
            </label>
            <select
              id="res-filter-semester"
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
              htmlFor="res-filter-subject"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Subject
            </label>
            <select
              id="res-filter-subject"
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

          <div>
            <label
              htmlFor="res-filter-type"
              className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--color-text-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              Resource Type
            </label>
            <select
              id="res-filter-type"
              value={selectedType}
              onChange={(e) => updateFilterParam('type', e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-lowest)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-ring)]"
            >
              <option value="">All types</option>
              {RESOURCE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Resource Type Quick Pills */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
          <span className="text-xs font-medium text-[var(--color-text-muted)]">
            Resource type:
          </span>
          <button
            type="button"
            onClick={() => updateFilterParam('type', '')}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
              selectedType === ''
                ? 'border-[var(--color-primary)] bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
            }`}
          >
            All
          </button>
          {RESOURCE_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() =>
                updateFilterParam('type', selectedType === type ? '' : type)
              }
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                selectedType === type
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-container)]'
              }`}
            >
              {type}
            </button>
          ))}
        </div>
      </section>

      {/* Resources Grid */}
      {filteredResources.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-7 w-7" />}
          title="No study materials match your filters"
          description="Try clearing your search query or switching to another branch, semester, or resource type."
          actionLabel="Reset filters"
          onAction={handleResetFilters}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredResources.map((res) => {
            const isBusy = loadingId === res.id;

            return (
              <article
                key={res.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-primary)]">
                        {res.subjectCode}
                      </span>
                      <SubjectBadge label={res.subject} size="sm" />
                      {res.approvalStatus && res.approvalStatus !== 'APPROVED' && (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            res.approvalStatus === 'REJECTED'
                              ? 'border-[var(--color-error)]/30 bg-[var(--color-error-container)] text-[var(--color-on-error-container)]'
                              : 'border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] text-[var(--color-text-primary)]'
                          }`}
                        >
                          {res.approvalStatus}
                        </span>
                      )}
                    </div>
                    <StatusBadge status={res.resourceType} />
                  </div>

                  <h2 className="mt-3 text-base font-bold leading-snug text-[var(--color-text-primary)]">
                    {res.title}
                  </h2>

                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                    {res.description}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] px-3 py-2 text-xs">
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {res.branch}
                    </span>
                    <span className="text-[var(--color-text-muted)]">·</span>
                    <span className="font-mono-meta font-semibold text-[var(--color-text-primary)]">
                      Semester {res.semester}
                    </span>
                    <span className="text-[var(--color-text-muted)]">·</span>
                    <span className="font-mono-meta text-[var(--color-text-muted)]">
                      {res.fileSizeLabel}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-[var(--color-text-muted)]">
                    <p className="font-mono-meta truncate text-[var(--color-text-secondary)]">
                      {res.fileName}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Added <span className="font-mono-meta">{res.uploadDate}</span> ·{' '}
                        {res.uploadedBy}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--color-border)] pt-3.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleOpenResource(res)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{isBusy ? 'Preparing...' : 'View / Download'}</span>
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
        title={previewModal?.resource.title ?? 'Study Material Preview'}
        subtitle={
          previewModal
            ? `${previewModal.resource.subjectCode} · ${previewModal.resource.subject} · ${previewModal.resource.branch} Sem ${previewModal.resource.semester}`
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
                <p className="font-semibold">Live file download requires S3 configuration</p>
                <p className="mt-0.5 leading-relaxed text-[var(--color-text-secondary)]">
                  EduDrishti is running in Local Demo Sandbox mode. In AWS mode, this button retrieves a presigned Amazon S3 download URL for the private document below.
                </p>
              </div>
            </div>

            <div className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={previewModal.resource.resourceType} />
                <span className="font-mono-meta text-[var(--color-text-muted)]">
                  {previewModal.resource.fileSizeLabel}
                </span>
              </div>

              <p className="leading-relaxed text-[var(--color-text-secondary)]">
                {previewModal.resource.description}
              </p>

              <dl className="grid grid-cols-1 gap-2.5 border-t border-[var(--color-border)] pt-2.5 sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] text-[var(--color-text-muted)]">File Name</dt>
                  <dd className="font-mono-meta mt-0.5 break-all font-medium text-[var(--color-text-primary)]">
                    {previewModal.resource.fileName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--color-text-muted)]">Uploaded</dt>
                  <dd className="font-mono-meta mt-0.5 font-medium text-[var(--color-text-primary)]">
                    {previewModal.resource.uploadDate} · {previewModal.resource.uploadedBy}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] text-[var(--color-text-muted)]">S3 Key</dt>
                  <dd className="font-mono-meta mt-0.5 break-all rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-secondary)]">
                    {previewModal.resource.s3Key}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default StudyResourcesPage;
