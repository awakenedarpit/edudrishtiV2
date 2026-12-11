import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GraduationCap,
  Layers,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { StatusBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import type { AuditLogCategory } from '../../types';

const CATEGORY_BADGE_MAP: Record<
  AuditLogCategory,
  { label: string; className: string }
> = {
  auth: {
    label: 'Auth',
    className:
      'border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]',
  },
  student: {
    label: 'Student',
    className:
      'border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  },
  admin: {
    label: 'Admin',
    className:
      'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  },
  pyq: {
    label: 'PYQ',
    className:
      'border-[var(--color-accent)]/45 bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
  },
  resource: {
    label: 'Resource',
    className:
      'border-[var(--color-primary)]/45 bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
  },
  academic: {
    label: 'Academic',
    className:
      'border-[var(--color-secondary)]/60 bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
  },
};

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const {
    currentUser,
    isSandboxMode,
    studentAccounts,
    adminAccounts,
    pyqs,
    resources,
    branches,
    subjects,
    auditLogs,
    hasPermission,
  } = useAppContext();

  const kpiCards = useMemo(
    () => [
      {
        id: 'students',
        label: 'Total Registered Students',
        value: studentAccounts.length,
        sublabel: `${studentAccounts.filter((s) => s.status === 'Active').length} active accounts`,
        path: '/admin/students',
        icon: Users,
        tone: 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
      },
      {
        id: 'admins',
        label: 'Total Administrators',
        value: adminAccounts.length,
        sublabel: `${adminAccounts.filter((a) => a.status === 'Active').length} active admins`,
        path: '/admin/admins',
        icon: ShieldCheck,
        tone: 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
      },
      {
        id: 'pyqs',
        label: 'Total PYQs',
        value: pyqs.length,
        sublabel: 'Question papers in vault',
        path: '/admin/pyqs',
        icon: FileText,
        tone: 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
      },
      {
        id: 'resources',
        label: 'Total Study Resources',
        value: resources.length,
        sublabel: 'Notes, guides & manuals',
        path: '/admin/resources',
        icon: FolderOpen,
        tone: 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]',
      },
      {
        id: 'branches',
        label: 'Total Branches',
        value: branches.length,
        sublabel: `${branches.filter((b) => b.isActive).length} active departments`,
        path: '/admin/branches',
        icon: GitBranch,
        tone: 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]',
      },
      {
        id: 'subjects',
        label: 'Total Subjects',
        value: subjects.length,
        sublabel: 'Curriculum mappings',
        path: '/admin/subjects',
        icon: Layers,
        tone: 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]',
      },
    ],
    [
      adminAccounts,
      branches,
      pyqs.length,
      resources.length,
      studentAccounts,
      subjects.length,
    ]
  );

  const recentLogs = useMemo(() => auditLogs.slice(0, 8), [auditLogs]);

  const recentUploads = useMemo(() => {
    const pyqItems = pyqs.map((p) => ({
      id: p.id,
      kind: 'PYQ' as const,
      badge: p.examType,
      title: p.title,
      subjectCode: p.subjectCode,
      subject: p.subject,
      branch: p.branch,
      semester: p.semester,
      uploadDate: p.uploadDate,
      uploadedBy: p.uploadedBy,
      fileSizeLabel: p.fileSizeLabel,
      path: '/admin/pyqs',
    }));

    const resourceItems = resources.map((r) => ({
      id: r.id,
      kind: 'Resource' as const,
      badge: r.resourceType,
      title: r.title,
      subjectCode: r.subjectCode,
      subject: r.subject,
      branch: r.branch,
      semester: r.semester,
      uploadDate: r.uploadDate,
      uploadedBy: r.uploadedBy,
      fileSizeLabel: r.fileSizeLabel,
      path: '/admin/resources',
    }));

    return [...pyqItems, ...resourceItems]
      .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate))
      .slice(0, 6);
  }, [pyqs, resources]);

  const quickActions = [
    {
      label: 'Create Student',
      description: 'Provision student identity & branch',
      icon: UserPlus,
      onClick: () => navigate('/admin/students', { state: { openCreate: true } }),
      disabled: !hasPermission('manage_students'),
      style:
        'bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] border-transparent shadow-[var(--shadow-featured)]',
    },
    {
      label: 'Upload PYQ',
      description: 'Add previous year PDF paper',
      icon: FilePlus2,
      onClick: () => navigate('/admin/pyqs', { state: { openCreate: true } }),
      disabled: !hasPermission('manage_pyqs'),
      style:
        'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)] hover:bg-[var(--color-secondary)] border-[var(--color-secondary)]/55',
    },
    {
      label: 'Add Study Resource',
      description: 'Publish notes, guides or manuals',
      icon: FolderPlus,
      onClick: () => navigate('/admin/resources', { state: { openCreate: true } }),
      disabled: !hasPermission('manage_resources'),
      style:
        'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)] hover:opacity-90 border-[var(--color-accent)]/45',
    },
    {
      label: 'Manage Academics',
      description: 'Branches, semesters & subjects',
      icon: BookOpen,
      onClick: () => navigate('/admin/branches'),
      disabled: !hasPermission('manage_academics'),
      style:
        'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)] border-[var(--color-border)]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6 bg-gradient-hero">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--color-text-primary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              <span>EduDrishti Admin Control Center</span>
              {isSandboxMode && (
                <span className="rounded-full bg-[var(--color-secondary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-secondary-container)]">
                  Sandbox Mode
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-3xl">
              Welcome back, {currentUser.name}
            </h1>
            <p className="max-w-2xl text-sm text-[var(--color-text-secondary)]">
              Manage student provisioning, administrator permissions, PYQ archives, study resources, and academic structures from one place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge status={currentUser.status} />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--color-text-primary)] tabular-nums">
              <GraduationCap className="h-3.5 w-3.5 text-[var(--color-info)]" aria-hidden="true" />
              {currentUser.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'} · {currentUser.memberId}
            </span>
          </div>
        </div>
      </section>

      {/* 6 KPI Stat Cards */}
      <section aria-label="Platform overview metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => navigate(card.path)}
                className="group flex flex-col justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 text-left shadow-[var(--shadow-card)] transition-all duration-[120ms] ease-out hover:border-[var(--color-primary)] hover:shadow-[var(--shadow-elevated)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-[var(--radius-input)] ${card.tone}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text-muted)] transition-colors group-hover:text-[var(--color-text-primary)]">
                    Manage
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="mt-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
                    {card.label}
                  </p>
                  <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[var(--color-text-primary)]">
                    {card.value}
                  </p>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)] tabular-nums">
                    {card.sublabel}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Actions Row */}
      <section
        aria-label="Quick actions"
        className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]"
      >
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
              Quick Actions
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">
              Jump directly to common administrative workflows
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                disabled={action.disabled}
                onClick={action.onClick}
                className={`flex items-center gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-left transition-all duration-[120ms] ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] disabled:cursor-not-allowed disabled:opacity-50 ${action.style}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-bg-surface)]/80 text-[var(--color-text-primary)]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">
                    {action.label}
                  </span>
                  <span className="block truncate text-xs opacity-80">
                    {action.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two-Column Feeds: Recent Activities + Recently Added Resources */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Recent Activities Feed */}
        <section className="flex min-w-0 flex-col rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                  Recent Activities
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Latest administrative & system audit events
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/admin/account')}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-secondary-container)]"
            >
              Full Log
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          {recentLogs.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--color-text-muted)]">
              No administrative activities recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {recentLogs.map((log) => {
                const cat = CATEGORY_BADGE_MAP[log.category] ?? CATEGORY_BADGE_MAP.auth;
                return (
                  <li key={log.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cat.className}`}
                        >
                          {cat.label}
                        </span>
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {log.action}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[var(--color-text-secondary)]">
                        Target: <span className="font-medium">{log.target}</span>
                      </p>
                      <p className="text-[11px] text-[var(--color-text-muted)]">
                        By {log.actorName} ({log.actorRole})
                      </p>
                    </div>
                    <time className="shrink-0 text-right text-[11px] font-medium tabular-nums text-[var(--color-text-muted)]">
                      {log.timestamp}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Recently Added Resources Panel */}
        <section className="flex min-w-0 flex-col rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-5 shadow-[var(--shadow-card)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]">
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[var(--color-text-primary)]">
                  Recently Added Resources
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Latest PYQ papers and study materials
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/admin/pyqs')}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-primary-container)]"
              >
                PYQs
              </button>
              <button
                type="button"
                onClick={() => navigate('/admin/resources')}
                className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-primary-container)]"
              >
                Resources
              </button>
            </div>
          </div>

          {recentUploads.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--color-text-muted)]">
              No PYQs or study resources uploaded yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {recentUploads.map((item) => (
                <li
                  key={`${item.kind}-${item.id}`}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          item.kind === 'PYQ'
                            ? 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)]'
                            : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                        }`}
                      >
                        {item.kind} · {item.badge}
                      </span>
                      <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--color-text-secondary)]">
                        {item.subjectCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(item.path)}
                      className="block w-full max-w-full truncate text-left text-sm font-semibold text-[var(--color-text-primary)] hover:underline"
                    >
                      {item.title}
                    </button>
                    <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
                      {item.branch} · Sem {item.semester} · {item.subject} · Uploaded by {item.uploadedBy}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <span className="block text-[11px] font-medium tabular-nums text-[var(--color-text-muted)]">
                      {item.uploadDate}
                    </span>
                    <span className="mt-0.5 inline-block text-[11px] font-semibold tabular-nums text-[var(--color-text-secondary)]">
                      {item.fileSizeLabel}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default AdminDashboardPage;
