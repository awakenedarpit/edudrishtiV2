import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  FileText,
  FolderOpen,
  GraduationCap,
  Layers,
} from 'lucide-react';
import { EmptyState, SearchBar, SubjectBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { matchesBranch } from '../../services/apiClient';

export function SubjectDiscoveryPage() {
  const navigate = useNavigate();
  const { currentUser, branches, subjects, pyqs, resources } = useAppContext();

  const studentBranch = currentUser.branch || 'CSE';
  const studentSemester = currentUser.semester ?? 6;

  const [showAllSemestersInBranch, setShowAllSemestersInBranch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const matchedSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return subjects
      .filter((subj) => {
        if (!matchesBranch(subj, studentBranch, branches)) return false;
        if (!showAllSemestersInBranch && subj.semesterNumber !== studentSemester) {
          return false;
        }
        if (q) {
          const matches =
            subj.name.toLowerCase().includes(q) ||
            subj.code.toLowerCase().includes(q) ||
            (subj.description ?? '').toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      })
      .sort((a, b) => a.semesterNumber - b.semesterNumber || a.code.localeCompare(b.code));
  }, [branches, searchQuery, showAllSemestersInBranch, studentBranch, studentSemester, subjects]);

  const subjectCounts = useMemo(() => {
    const map = new Map<string, { pyqCount: number; resourceCount: number }>();
    for (const subj of matchedSubjects) {
      const subjCodeLower = subj.code.toLowerCase();
      const subjNameLower = subj.name.toLowerCase();
      const pyqCount = pyqs.filter(
        (p) =>
          p.subjectId === subj.id ||
          (p.subjectCode.toLowerCase() === subjCodeLower &&
            matchesBranch(p, subj, branches)) ||
          (p.subject.toLowerCase() === subjNameLower &&
            matchesBranch(p, subj, branches))
      ).length;
      const resourceCount = resources.filter(
        (r) =>
          r.subjectId === subj.id ||
          (r.subjectCode.toLowerCase() === subjCodeLower &&
            matchesBranch(r, subj, branches)) ||
          (r.subject.toLowerCase() === subjNameLower &&
            matchesBranch(r, subj, branches))
      ).length;
      map.set(subj.id, { pyqCount, resourceCount });
    }
    return map;
  }, [branches, matchedSubjects, pyqs, resources]);

  const openPyqsForSubject = (subjectName: string, branchName: string, sem: number) => {
    const params = new URLSearchParams({
      subject: subjectName,
      branch: branchName,
      semester: String(sem),
    });
    navigate(`/student/pyqs?${params.toString()}`);
  };

  const openResourcesForSubject = (
    subjectName: string,
    branchName: string,
    sem: number
  ) => {
    const params = new URLSearchParams({
      subject: subjectName,
      branch: branchName,
      semester: String(sem),
    });
    navigate(`/student/resources?${params.toString()}`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[28px]">
            Subject Discovery
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Automatically mapped courses for{' '}
            <span className="font-semibold text-[var(--color-text-primary)]">
              {studentBranch}
            </span>{' '}
            ·{' '}
            <span className="font-mono-meta font-semibold text-[var(--color-text-primary)]">
              Semester {studentSemester}
            </span>
            . Jump directly into matching PYQs or study materials.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text-secondary)] shadow-[var(--shadow-xs)] sm:self-auto">
          <GraduationCap className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
          <span className="font-mono-meta">{matchedSubjects.length}</span>
          <span>subjects shown</span>
        </div>
      </div>

      {/* Controls Bar */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Filter subjects by name, course code (e.g. CS601), or topic..."
            className="flex-1"
          />

          <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-surface-container)]">
            <input
              type="checkbox"
              checked={showAllSemestersInBranch}
              onChange={(e) => setShowAllSemestersInBranch(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--color-border-strong)] accent-[var(--color-primary)]"
            />
            <span>Show all semesters in my branch ({studentBranch})</span>
          </label>
        </div>
      </section>

      {/* Subjects Grid */}
      {matchedSubjects.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-7 w-7" />}
          title={
            searchQuery.trim()
              ? 'No subjects match your search'
              : `No subjects mapped to ${studentBranch} Semester ${studentSemester} yet`
          }
          description={
            showAllSemestersInBranch
              ? 'Try clearing your search filter or check with your department administrator.'
              : 'Toggle "Show all semesters in my branch" to explore courses from other semesters.'
          }
          actionLabel={
            searchQuery.trim()
              ? 'Clear search'
              : !showAllSemestersInBranch
                ? `Show all ${studentBranch} semesters`
                : undefined
          }
          onAction={
            searchQuery.trim()
              ? () => setSearchQuery('')
              : !showAllSemestersInBranch
                ? () => setShowAllSemestersInBranch(true)
                : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {matchedSubjects.map((subj) => {
            const counts = subjectCounts.get(subj.id) ?? {
              pyqCount: 0,
              resourceCount: 0,
            };
            const isCurrentSem = subj.semesterNumber === studentSemester;

            return (
              <article
                key={subj.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-border-strong)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-meta rounded-full border border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-on-primary-container)]">
                        {subj.code}
                      </span>
                      <SubjectBadge
                        label={`Sem ${subj.semesterNumber}`}
                        size="sm"
                        active={isCurrentSem}
                      />
                    </div>

                    <span className="font-mono-meta inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                      <Layers className="h-3 w-3 text-[var(--color-info)]" aria-hidden="true" />
                      {subj.credits} credits
                    </span>
                  </div>

                  <h2 className="mt-3 text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                    {subj.name}
                  </h2>

                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                    {subj.description ||
                      `Core curriculum course for ${subj.branchCode || subj.branchName || studentBranch} Semester ${subj.semesterNumber}.`}
                  </p>

                  {/* Matching Counts */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
                      <div>
                        <p className="font-mono-meta text-sm font-bold text-[var(--color-text-primary)]">
                          {counts.pyqCount}
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          Matching PYQs
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <FolderOpen className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
                      <div>
                        <p className="font-mono-meta text-sm font-bold text-[var(--color-text-primary)]">
                          {counts.resourceCount}
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          Study Resources
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="mt-4 flex flex-col gap-2 border-t border-[var(--color-border)] pt-3.5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() =>
                      openPyqsForSubject(
                        subj.name,
                        subj.branchCode || subj.branchName || studentBranch,
                        subj.semesterNumber
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] cursor-pointer"
                  >
                    <span>PYQs Vault</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openResourcesForSubject(
                        subj.name,
                        subj.branchCode || subj.branchName || studentBranch,
                        subj.semesterNumber
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] cursor-pointer"
                  >
                    <span>Resources</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SubjectDiscoveryPage;
