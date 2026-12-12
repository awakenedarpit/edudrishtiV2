import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ExternalLink,
  FileText,
  FolderOpen,
  GraduationCap,
  IdCard,
  Loader2,
  MapPin,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { EmptyState, Modal, StatusBadge, SubjectBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { matchesBranch } from '../../services/apiClient';
import type { PYQPaper, StudyResource } from '../../types';

interface SandboxPreviewState {
  kind: 'PYQ' | 'Resource';
  title: string;
  subtitle: string;
  subject: string;
  subjectCode: string;
  branch: string;
  semester: number;
  badge: string;
  fileName: string;
  fileSizeLabel: string;
  uploadDate: string;
  uploadedBy: string;
  s3Key: string;
  previewUrl?: string;
}

export function StudentDashboardPage() {
  const navigate = useNavigate();
  const {
    currentUser,
    isSandboxMode,
    pyqs,
    resources,
    branches,
    subjects,
    groups,
    joinedGroupIds,
    tutors,
    getPyqAccessUrl,
    getResourceAccessUrl,
    addToast,
  } = useAppContext();

  const [openingId, setOpeningId] = useState<string | null>(null);
  const [sandboxPreview, setSandboxPreview] = useState<SandboxPreviewState | null>(null);

  const firstName = currentUser.name.trim().split(/\s+/)[0] || 'Student';
  const studentBranch = currentUser.branch || 'CSE';
  const studentSemester = currentUser.semester ?? 6;
  const studentAcademicYear = currentUser.academicYear || '2025–2026';

  const recentPyqs = useMemo(() => {
    const sorted = [...pyqs].sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
    const matching = sorted.filter(
      (p) => matchesBranch(p, studentBranch, branches) && p.semester === studentSemester
    );
    const branchOnly = sorted.filter(
      (p) => matchesBranch(p, studentBranch, branches) && p.semester !== studentSemester
    );
    const rest = sorted.filter((p) => !matchesBranch(p, studentBranch, branches));
    return [...matching, ...branchOnly, ...rest].slice(0, 4);
  }, [branches, pyqs, studentBranch, studentSemester]);

  const recentResources = useMemo(() => {
    const sorted = [...resources].sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
    const matching = sorted.filter(
      (r) => matchesBranch(r, studentBranch, branches) && r.semester === studentSemester
    );
    const branchOnly = sorted.filter(
      (r) => matchesBranch(r, studentBranch, branches) && r.semester !== studentSemester
    );
    const rest = sorted.filter((r) => !matchesBranch(r, studentBranch, branches));
    return [...matching, ...branchOnly, ...rest].slice(0, 4);
  }, [branches, resources, studentBranch, studentSemester]);

  const mySubjectsCount = useMemo(
    () =>
      subjects.filter(
        (s) =>
          matchesBranch(s, studentBranch, branches) &&
          s.semesterNumber === studentSemester
      ).length,
    [branches, studentBranch, studentSemester, subjects]
  );

  const studyGroupHighlights = useMemo(() => {
    const joinedSet = new Set(joinedGroupIds);
    const ordered = [...groups].sort((a, b) => {
      const aJoined = joinedSet.has(a.id) || a.memberIds.includes(currentUser.id) ? 1 : 0;
      const bJoined = joinedSet.has(b.id) || b.memberIds.includes(currentUser.id) ? 1 : 0;
      return bJoined - aJoined;
    });
    return ordered.slice(0, 4);
  }, [currentUser.id, groups, joinedGroupIds]);

  const handleOpenPyq = async (paper: PYQPaper) => {
    setOpeningId(paper.id);
    try {
      const result = await getPyqAccessUrl(paper.id);
      if (isSandboxMode || result.url.startsWith('sandbox://')) {
        setSandboxPreview({
          kind: 'PYQ',
          title: paper.title,
          subtitle: `Academic Year ${paper.academicYear} · ${paper.examType}`,
          subject: paper.subject,
          subjectCode: paper.subjectCode,
          branch: paper.branch,
          semester: paper.semester,
          badge: paper.examType,
          fileName: result.fileName || paper.fileName,
          fileSizeLabel: paper.fileSizeLabel,
          uploadDate: paper.uploadDate,
          uploadedBy: paper.uploadedBy,
          s3Key: paper.s3Key,
          previewUrl: result.url,
        });
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to open PYQ paper.',
        'error'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleOpenResource = async (res: StudyResource) => {
    setOpeningId(res.id);
    try {
      const result = await getResourceAccessUrl(res.id);
      if (isSandboxMode || result.url.startsWith('sandbox://')) {
        setSandboxPreview({
          kind: 'Resource',
          title: res.title,
          subtitle: res.description,
          subject: res.subject,
          subjectCode: res.subjectCode,
          branch: res.branch,
          semester: res.semester,
          badge: res.resourceType,
          fileName: result.fileName || res.fileName,
          fileSizeLabel: res.fileSizeLabel,
          uploadDate: res.uploadDate,
          uploadedBy: res.uploadedBy,
          s3Key: res.s3Key,
          previewUrl: result.url,
        });
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to open study resource.',
        'error'
      );
    } finally {
      setOpeningId(null);
    }
  };

  const quickAccessCards = [
    {
      title: 'PYQs Vault',
      description: 'Filter past exam papers by year, branch, semester & subject.',
      count: `${pyqs.length} papers`,
      path: '/student/pyqs',
      icon: FileText,
      tone: 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
    },
    {
      title: 'Study Resources',
      description: 'Browse verified notes, PDF guides, lab manuals & banks.',
      count: `${resources.length} materials`,
      path: '/student/resources',
      icon: FolderOpen,
      tone: 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
    },
    {
      title: 'Subject Discovery',
      description: 'Subjects mapped to your branch & semester with quick links.',
      count: `${mySubjectsCount} mapped`,
      path: '/student/subjects',
      icon: BookOpen,
      tone: 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
    },
    {
      title: 'Study Groups',
      description: 'Collaborate in subject pods and track upcoming sessions.',
      count: `${joinedGroupIds.length} joined`,
      path: '/student/groups',
      icon: Users,
      tone: 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
    },
    {
      title: 'Peer Tutoring',
      description: 'Book 1-on-1 doubt-clearing sessions with senior peers.',
      count: `${tutors.filter((t) => t.isAvailable).length} tutors`,
      path: '/student/tutoring',
      icon: GraduationCap,
      tone: 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
    },
    {
      title: 'AI Study Assistant',
      description: 'Get instant concept breakdowns, problem-solving steps & revision help.',
      count: '24/7 AI Tutor',
      path: '/student/chatbot',
      icon: MessageSquare,
      tone: 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
    },
    {
      title: 'Become a Tutor',
      description: 'Apply, complete your subject assessment & mentor fellow students.',
      count: '4-step onboarding',
      path: '/student/become-tutor',
      icon: GraduationCap,
      tone: 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <section className="rounded-[var(--radius-card-lg)] border border-[var(--color-border)] bg-gradient-hero p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)]/90 px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>Student Academic Portal</span>
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-[30px]">
              Welcome back, {firstName}
            </h1>
            <p className="max-w-2xl text-sm text-[var(--color-text-secondary)]">
              Signed in as{' '}
              <span className="font-semibold text-[var(--color-text-primary)]">
                {currentUser.name || 'EduDrishti Student'}
              </span>
              . Access branch-aligned question papers, curated study materials, and peer collaboration circles.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)]/95 px-3.5 py-3 shadow-[var(--shadow-xs)]">
              <p className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)]">
                <IdCard className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
                Student ID
              </p>
              <p className="font-mono-meta mt-1 truncate text-sm font-bold text-[var(--color-text-primary)]">
                {currentUser.memberId || 'Assigned by Admin'}
              </p>
            </div>

            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)]/95 px-3.5 py-3 shadow-[var(--shadow-xs)]">
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">Branch</p>
              <p className="mt-1 truncate text-sm font-bold text-[var(--color-text-primary)]">
                {studentBranch}
              </p>
            </div>

            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)]/95 px-3.5 py-3 shadow-[var(--shadow-xs)]">
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">Semester</p>
              <p className="font-mono-meta mt-1 text-sm font-bold text-[var(--color-text-primary)]">
                Semester {studentSemester}
              </p>
            </div>

            <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)]/95 px-3.5 py-3 shadow-[var(--shadow-xs)]">
              <p className="text-[11px] font-medium text-[var(--color-text-muted)]">
                Academic Year
              </p>
              <p className="font-mono-meta mt-1 text-sm font-bold text-[var(--color-text-primary)]">
                {studentAcademicYear}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Access Navigation Cards */}
      <section aria-labelledby="quick-access-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            id="quick-access-heading"
            className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]"
          >
            Quick access
          </h2>
          <Link
            to="/student/profile"
            className="text-xs font-semibold text-[var(--color-info)] hover:underline"
          >
            View student profile →
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {quickAccessCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.path}
                type="button"
                onClick={() => navigate(card.path)}
                className="group flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-4 text-left shadow-[var(--shadow-card)] transition-colors duration-[120ms] ease-out hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-low)] cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-input)] ${card.tone}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono-meta rounded-full bg-[var(--color-surface-container)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">
                      {card.count}
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-[var(--color-text-primary)] group-hover:text-[var(--color-info)]">
                    {card.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">
                    {card.description}
                  </p>
                </div>

                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-info)]">
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recently Added PYQs + Recently Added Study Materials */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Recently Added PYQs */}
        <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Recently added PYQs
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Prioritized for {studentBranch} · Semester {studentSemester}
                </p>
              </div>
            </div>
            <Link
              to="/student/pyqs"
              className="text-xs font-semibold text-[var(--color-info)] hover:underline"
            >
              View all ({pyqs.length})
            </Link>
          </div>

          {recentPyqs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No PYQs available yet"
              description="Question papers uploaded by faculty administrators will appear here."
              actionLabel="Browse PYQs Vault"
              onAction={() => navigate('/student/pyqs')}
            />
          ) : (
            <div className="space-y-2.5">
              {recentPyqs.map((paper) => {
                const isBusy = openingId === paper.id;
                return (
                  <div
                    key={paper.id}
                    className="flex flex-col justify-between gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-text-primary)]">
                          {paper.subjectCode}
                        </span>
                        <StatusBadge status={paper.examType} />
                        <span className="font-mono-meta text-[11px] text-[var(--color-text-muted)]">
                          {paper.academicYear} · {paper.branch} Sem {paper.semester}
                        </span>
                      </div>
                      <h3 className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                        {paper.title}
                      </h3>
                      <p className="font-mono-meta truncate text-xs text-[var(--color-text-muted)]">
                        {paper.fileName} · {paper.fileSizeLabel} · Uploaded {paper.uploadDate}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenPyq(paper)}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--color-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-primary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-primary-hover)] disabled:opacity-60 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}
                      <span>{isBusy ? 'Opening...' : 'Open PDF'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recently Added Study Materials */}
        <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                  Recently added study materials
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Curated notes, PDF guides, and lab manuals
                </p>
              </div>
            </div>
            <Link
              to="/student/resources"
              className="text-xs font-semibold text-[var(--color-info)] hover:underline"
            >
              View all ({resources.length})
            </Link>
          </div>

          {recentResources.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="h-6 w-6" />}
              title="No study materials yet"
              description="Notes, guides, and lab manuals shared by your department will appear here."
              actionLabel="Browse Study Resources"
              onAction={() => navigate('/student/resources')}
            />
          ) : (
            <div className="space-y-2.5">
              {recentResources.map((res) => {
                const isBusy = openingId === res.id;
                return (
                  <div
                    key={res.id}
                    className="flex flex-col justify-between gap-3 rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-meta rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-text-primary)]">
                          {res.subjectCode}
                        </span>
                        <StatusBadge status={res.resourceType} />
                        <span className="font-mono-meta text-[11px] text-[var(--color-text-muted)]">
                          {res.branch} Sem {res.semester}
                        </span>
                      </div>
                      <h3 className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                        {res.title}
                      </h3>
                      <p className="font-mono-meta truncate text-xs text-[var(--color-text-muted)]">
                        {res.fileName} · {res.fileSizeLabel} · Uploaded {res.uploadDate}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenResource(res)}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--color-secondary)]/55 bg-[var(--color-secondary-container)] px-3.5 py-2 text-xs font-semibold text-[var(--color-on-secondary-container)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-secondary)] disabled:opacity-60 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}
                      <span>{isBusy ? 'Opening...' : 'Open'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Study Group Updates */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-[var(--color-text-primary)]">
                Study group updates
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Your joined circles and active peer study pods
              </p>
            </div>
          </div>

          <Link
            to="/student/groups"
            className="text-xs font-semibold text-[var(--color-info)] hover:underline"
          >
            Explore all groups ({groups.length}) →
          </Link>
        </div>

        {studyGroupHighlights.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No study groups yet"
            description="Create or join a study group to collaborate with peers on your semester subjects."
            actionLabel="Go to Study Groups"
            onAction={() => navigate('/student/groups')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {studyGroupHighlights.map((group) => {
              const isJoined =
                joinedGroupIds.includes(group.id) ||
                group.memberIds.includes(currentUser.id);

              return (
                <Link
                  key={group.id}
                  to={`/student/groups/${group.id}`}
                  className="flex flex-col justify-between rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 transition-colors duration-[120ms] ease-out hover:border-[var(--color-primary)] hover:bg-[var(--color-bg-surface)]"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <SubjectBadge label={group.subject} size="sm" />
                      <StatusBadge status={isJoined ? 'Joined' : group.studyMode} />
                    </div>
                    <h3 className="line-clamp-1 text-sm font-bold text-[var(--color-text-primary)]">
                      {group.name}
                    </h3>
                    <p className="line-clamp-2 text-xs text-[var(--color-text-secondary)]">
                      {group.description}
                    </p>
                  </div>

                  <div className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-2.5 text-xs text-[var(--color-text-muted)]">
                    <p className="flex items-center gap-1.5 truncate">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--color-info)]" />
                      <span className="truncate">{group.nextSession || group.schedule}</span>
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{group.locationOrLink}</span>
                      </span>
                      <span className="font-mono-meta shrink-0 font-semibold text-[var(--color-text-primary)]">
                        {group.memberIds.length}/{group.maxMembers}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Sandbox Document Preview Modal */}
      <Modal
        isOpen={Boolean(sandboxPreview)}
        onClose={() => setSandboxPreview(null)}
        title={sandboxPreview?.title ?? 'Document Preview'}
        subtitle={
          sandboxPreview
            ? `${sandboxPreview.subjectCode} · ${sandboxPreview.subject} · ${sandboxPreview.branch} Sem ${sandboxPreview.semester}`
            : undefined
        }
        maxWidth="md"
        footer={
          sandboxPreview && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {sandboxPreview.previewUrl &&
                sandboxPreview.previewUrl.startsWith('blob:') && (
                  <a
                    href={sandboxPreview.previewUrl}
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
                onClick={() => setSandboxPreview(null)}
                className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] cursor-pointer"
              >
                Close preview
              </button>
            </div>
          )
        }
      >
        {sandboxPreview && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-[var(--radius-default)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-soft)] p-3.5 text-xs text-[var(--color-text-primary)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warning)]" />
              <div>
                <p className="font-semibold">Local Demo Sandbox Preview</p>
                <p className="mt-0.5 leading-relaxed text-[var(--color-text-secondary)]">
                  Live PDF download requires Amazon S3 and API Gateway configuration. Below is the stored document metadata and S3 object key.
                </p>
              </div>
            </div>

            <div className="rounded-[var(--radius-default)] border border-[var(--color-border)] bg-[var(--color-surface-low)] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={sandboxPreview.badge} />
                <span className="font-mono-meta text-[var(--color-text-muted)]">
                  {sandboxPreview.fileSizeLabel}
                </span>
              </div>
              <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                {sandboxPreview.title}
              </p>
              <p className="text-[var(--color-text-secondary)]">{sandboxPreview.subtitle}</p>
              <dl className="grid grid-cols-1 gap-2 border-t border-[var(--color-border)] pt-2.5 sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] text-[var(--color-text-muted)]">File Name</dt>
                  <dd className="font-mono-meta mt-0.5 break-all font-medium text-[var(--color-text-primary)]">
                    {sandboxPreview.fileName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--color-text-muted)]">Uploaded</dt>
                  <dd className="font-mono-meta mt-0.5 font-medium text-[var(--color-text-primary)]">
                    {sandboxPreview.uploadDate} · {sandboxPreview.uploadedBy}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] text-[var(--color-text-muted)]">S3 Object Key</dt>
                  <dd className="font-mono-meta mt-0.5 break-all rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-secondary)]">
                    {sandboxPreview.s3Key}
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

export default StudentDashboardPage;
