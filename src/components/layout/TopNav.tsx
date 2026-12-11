import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  GitBranch,
  GraduationCap,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  UserCircle,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { ADMIN_NAVIGATION, STUDENT_NAVIGATION } from '../../config/navigation';
import { useAppContext } from '../../context/AppContext';
import { formatRelativeTime } from '../../services/apiClient';
import type { PortalType } from '../../types';

export interface TopNavProps {
  portal?: PortalType;
  onOpenMobileMenu?: () => void;
}

interface SearchHit {
  id: string;
  kind: 'pyq' | 'resource' | 'subject' | 'student' | 'admin' | 'group' | 'tutor' | 'branch';
  label: string;
  title: string;
  subtitle: string;
  path: string;
}

export function TopNav({ portal, onOpenMobileMenu }: TopNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    currentUser,
    hasPermission,
    pyqs,
    resources,
    subjects,
    branches,
    studentAccounts,
    adminAccounts,
    students,
    groups,
    tutors,
    notifications,
    unreadNotificationCount,
    notificationsLoading,
    loadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    isSandboxMode,
    logout,
    theme,
    toggleTheme,
  } = useAppContext();

  const activePortal: PortalType =
    portal ??
    (currentUser.role === 'SUPER_ADMIN'
      ? 'super_admin'
      : currentUser.role === 'ADMIN'
        ? 'admin'
        : 'student');
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const isAdminPortal = activePortal === 'admin' || activePortal === 'super_admin';

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const unreadCount = unreadNotificationCount;
  const notificationsPagePath = isAdminPortal
    ? '/admin/notifications'
    : '/student/notifications';

  const recentNotifications = useMemo(() => {
    const unreadFirst = [
      ...notifications.filter((n) => !(n.read ?? n.isRead)),
      ...notifications.filter((n) => Boolean(n.read ?? n.isRead)),
    ];
    return unreadFirst.slice(0, 6);
  }, [notifications]);

  // Derive breadcrumb and title from current route
  const routeInfo = useMemo(() => {
    const path = location.pathname;
    const activeNav = isAdminPortal ? ADMIN_NAVIGATION : STUDENT_NAVIGATION;

    const exactMatch = activeNav.find((item) => item.path === path);
    if (exactMatch) {
      return {
        parentLabel: null as string | null,
        parentPath: null as string | null,
        title: exactMatch.label,
      };
    }

    if (path.startsWith('/student/groups/')) {
      const groupId = path.replace('/student/groups/', '');
      const foundGroup = groups.find((g) => g.id === groupId);
      return {
        parentLabel: 'Study Groups',
        parentPath: '/student/groups',
        title: foundGroup ? foundGroup.name : 'Group Details',
      };
    }

    const prefixMatch = activeNav.find((item) =>
      path.startsWith(`${item.path}/`)
    );
    if (prefixMatch) {
      return {
        parentLabel: prefixMatch.label,
        parentPath: prefixMatch.path,
        title: 'Details',
      };
    }

    return {
      parentLabel: null,
      parentPath: null,
      title: isAdminPortal ? 'Admin Workspace' : 'EduDrishti',
    };
  }, [groups, isAdminPortal, location.pathname]);

  // Global search across PYQs, Resources, Subjects, Students/Admins, Groups, and Tutors
  const searchResults = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const hits: SearchHit[] = [];

    // 1. PYQs
    if (!isAdminPortal || hasPermission('manage_pyqs')) {
      let pyqCount = 0;
      for (const pyq of pyqs) {
        const text = `${pyq.title} ${pyq.subject} ${pyq.subjectCode} ${pyq.branch} ${pyq.academicYear} ${pyq.examType}`.toLowerCase();
        if (text.includes(q)) {
          hits.push({
            id: `pyq-${pyq.id}`,
            kind: 'pyq',
            label: 'PYQ',
            title: pyq.title,
            subtitle: `${pyq.subjectCode} · ${pyq.branch} Sem ${pyq.semester} · ${pyq.academicYear}`,
            path: isAdminPortal ? '/admin/pyqs' : '/student/pyqs',
          });
          pyqCount += 1;
        }
        if (pyqCount >= 3) break;
      }
    }

    // 2. Study Resources
    if (!isAdminPortal || hasPermission('manage_resources')) {
      let resCount = 0;
      for (const res of resources) {
        const text = `${res.title} ${res.subject} ${res.subjectCode} ${res.branch} ${res.resourceType}`.toLowerCase();
        if (text.includes(q)) {
          hits.push({
            id: `res-${res.id}`,
            kind: 'resource',
            label: 'Resource',
            title: res.title,
            subtitle: `${res.resourceType} · ${res.subjectCode} · ${res.branch}`,
            path: isAdminPortal ? '/admin/resources' : '/student/resources',
          });
          resCount += 1;
        }
        if (resCount >= 3) break;
      }
    }

    // 3. Subjects
    if (!isAdminPortal || hasPermission('manage_academics')) {
      let subCount = 0;
      for (const sub of subjects) {
        const text = `${sub.name} ${sub.code} ${sub.branchName} Sem ${sub.semesterNumber}`.toLowerCase();
        if (text.includes(q)) {
          hits.push({
            id: `sub-${sub.id}`,
            kind: 'subject',
            label: 'Subject',
            title: `${sub.code} — ${sub.name}`,
            subtitle: `${sub.branchName} · Semester ${sub.semesterNumber} · ${sub.credits} credits`,
            path: isAdminPortal ? '/admin/subjects' : '/student/subjects',
          });
          subCount += 1;
        }
        if (subCount >= 3) break;
      }
    }

    if (isAdminPortal) {
      // 4a. Admin Portal: Student Accounts
      if (hasPermission('manage_students')) {
        let stuCount = 0;
        for (const stu of studentAccounts) {
          const text = `${stu.name} ${stu.studentId} ${stu.email} ${stu.branch}`.toLowerCase();
          if (text.includes(q)) {
            hits.push({
              id: `stu-${stu.id}`,
              kind: 'student',
              label: 'Student',
              title: stu.name,
              subtitle: `${stu.studentId} · ${stu.branch} Sem ${stu.semester}`,
              path: '/admin/students',
            });
            stuCount += 1;
          }
          if (stuCount >= 3) break;
        }
      }

      // 4b. Admin Portal: Admin Accounts (Super Admin only)
      if (currentUser.role === 'SUPER_ADMIN') {
        let admCount = 0;
        for (const adm of adminAccounts) {
          const text = `${adm.name} ${adm.adminId} ${adm.email} ${adm.role}`.toLowerCase();
          if (text.includes(q)) {
            hits.push({
              id: `adm-${adm.id}`,
              kind: 'admin',
              label: 'Admin',
              title: adm.name,
              subtitle: `${adm.adminId} · ${adm.role}`,
              path: '/admin/admins',
            });
            admCount += 1;
          }
          if (admCount >= 2) break;
        }
      }

      // 4c. Admin Portal: Branches
      if (hasPermission('manage_academics')) {
        let brCount = 0;
        for (const br of branches) {
          const text = `${br.code} ${br.name} ${br.departmentHead ?? ''}`.toLowerCase();
          if (text.includes(q)) {
            hits.push({
              id: `br-${br.id}`,
              kind: 'branch',
              label: 'Branch',
              title: `${br.code} — ${br.name}`,
              subtitle: br.departmentHead ? `HOD: ${br.departmentHead}` : 'Academic branch',
              path: '/admin/branches',
            });
            brCount += 1;
          }
          if (brCount >= 2) break;
        }
      }
    } else {
      // 5a. Student Portal: Study Groups
      let groupHits = 0;
      for (const group of groups) {
        const text = [group.name, group.subject, ...group.tags].join(' ').toLowerCase();
        if (text.includes(q)) {
          hits.push({
            id: `grp-${group.id}`,
            kind: 'group',
            label: 'Group',
            title: group.name,
            subtitle: `${group.subject} · ${group.studyMode}`,
            path: `/student/groups/${group.id}`,
          });
          groupHits += 1;
        }
        if (groupHits >= 3) break;
      }

      // 5b. Student Portal: Peer Tutors
      const studentMap = new Map(students.map((s) => [s.id, s]));
      let tutorHits = 0;
      for (const tutor of tutors) {
        const stu = studentMap.get(tutor.studentId);
        const tutorName = tutor.studentName ?? stu?.name ?? 'Peer Tutor';
        const text = [tutorName, ...tutor.subjects, ...tutor.expertise]
          .join(' ')
          .toLowerCase();
        if (text.includes(q)) {
          hits.push({
            id: `tut-${tutor.id}`,
            kind: 'tutor',
            label: 'Tutor',
            title: `${tutorName} (Peer Tutor)`,
            subtitle: tutor.subjects.slice(0, 2).join(', '),
            path: '/student/tutoring',
          });
          tutorHits += 1;
        }
        if (tutorHits >= 2) break;
      }
    }

    return hits;
  }, [
    adminAccounts,
    branches,
    currentUser.role,
    groups,
    hasPermission,
    isAdminPortal,
    pyqs,
    resources,
    searchQuery,
    studentAccounts,
    students,
    subjects,
    tutors,
  ]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSelectSearchHit = (hit: SearchHit) => {
    setSearchOpen(false);
    setSearchQuery('');
    navigate(hit.path);
  };

  const handleSignOut = () => {
    setProfileOpen(false);
    const targetLogin =
      isSuperAdmin || activePortal === 'super_admin'
        ? '/super-admin/login'
        : isAdminPortal
          ? '/admin/login'
          : '/login';
    logout();
    navigate(targetLogin);
  };

  const renderSearchHitIcon = (kind: SearchHit['kind']) => {
    switch (kind) {
      case 'pyq':
        return <FileText className="h-4 w-4" aria-hidden="true" />;
      case 'resource':
        return <FolderOpen className="h-4 w-4" aria-hidden="true" />;
      case 'subject':
        return <BookOpen className="h-4 w-4" aria-hidden="true" />;
      case 'group':
        return <Users className="h-4 w-4" aria-hidden="true" />;
      case 'tutor':
        return <GraduationCap className="h-4 w-4" aria-hidden="true" />;
      case 'admin':
        return <ShieldCheck className="h-4 w-4" aria-hidden="true" />;
      case 'branch':
        return <GitBranch className="h-4 w-4" aria-hidden="true" />;
      case 'student':
      default:
        return <UserCog className="h-4 w-4" aria-hidden="true" />;
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--color-border)] bg-[var(--color-bg-surface)]/95 backdrop-blur-xs">
      {/* Executive Admin vs Airy Student Header Accent Strip */}
      <div
        className={`h-1 w-full ${
          isAdminPortal
            ? 'bg-gradient-to-r from-[#0F172A] via-[#6366F1] to-[#C7D2FE]'
            : 'bg-gradient-to-r from-[#9AD0FF] via-[#C7D2FE] to-[#2DD4BF]'
        }`}
      />

      <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Mobile Menu + Breadcrumb/Title + Executive/Student Badge */}
        <div className="flex min-w-0 items-center gap-3">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          )}

          <div className="min-w-0">
            {routeInfo.parentLabel && routeInfo.parentPath ? (
              <nav
                aria-label="Breadcrumb"
                className="flex items-center gap-1 text-xs text-[var(--color-text-muted)]"
              >
                <Link
                  to={routeInfo.parentPath}
                  className="font-medium transition-colors duration-[120ms] ease-out hover:text-[var(--color-text-primary)]"
                >
                  {routeInfo.parentLabel}
                </Link>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium text-[var(--color-text-secondary)]">
                  {routeInfo.title}
                </span>
              </nav>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    isSuperAdmin
                      ? 'bg-[#0F172A] text-[#C7D2FE] border border-[#C7D2FE]/50'
                      : isAdminPortal
                        ? 'bg-[#1E293B] text-[#C7D2FE] border border-[#C7D2FE]/35'
                        : 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)] border border-[var(--color-primary)]/45'
                  }`}
                >
                  {isSuperAdmin
                    ? 'Super Admin Portal'
                    : isAdminPortal
                      ? 'Portal Admin Workspace'
                      : 'Student Portal'}
                </span>
              </div>
            )}
            <h1 className="truncate font-display text-base font-bold text-[var(--color-text-primary)] sm:text-lg">
              {routeInfo.title}
            </h1>
          </div>
        </div>

        {/* Center/Right: Global Search + Theme Toggle + Notifications + Profile */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Global Search */}
          <div ref={searchRef} className="relative hidden md:block md:w-72 lg:w-80">
            <div className="group relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out group-focus-within:text-[var(--color-text-primary)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={
                  isAdminPortal
                    ? 'Search students, PYQs, resources, subjects...'
                    : 'Search PYQs, resources, subjects, groups...'
                }
                aria-label="Global search"
                className="w-full rounded-full border border-[var(--color-border)] bg-[var(--color-surface-lowest)] py-1.5 pl-9 pr-8 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] shadow-[var(--shadow-xs)] transition-colors duration-[120ms] ease-out focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-ring)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear global search"
                  className="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {searchOpen && searchQuery.trim().length > 0 && (
              <div className="absolute right-0 mt-2 w-96 max-w-[90vw] overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
                <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-low)] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Quick search results
                </div>
                {searchResults.length === 0 ? (
                  <p className="px-4 py-5 text-center text-sm text-[var(--color-text-muted)]">
                    No matching results for &ldquo;{searchQuery}&rdquo;.
                  </p>
                ) : (
                  <ul className="max-h-80 divide-y divide-[var(--color-border)] overflow-y-auto">
                    {searchResults.map((hit) => (
                      <li key={hit.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectSearchHit(hit)}
                          className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)]"
                        >
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-input)] ${
                              isAdminPortal
                                ? 'bg-[#0F172A] text-[#C7D2FE]'
                                : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                            }`}
                          >
                            {renderSearchHitIcon(hit.kind)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[var(--color-text-primary)]">
                              {hit.title}
                            </p>
                            <p className="truncate text-xs text-[var(--color-text-muted)]">
                              {hit.subtitle}
                            </p>
                          </div>
                          <span className="rounded-full bg-[var(--color-surface-low)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--color-text-muted)]">
                            {hit.label}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            title={
              theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
            }
            className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] text-xs font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] sm:w-auto sm:px-3 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-[var(--color-text-primary)]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {theme === 'dark' ? 'Light' : 'Dark'}
            </span>
          </button>

          {/* Notification Bell Dropdown */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => {
                const opening = !notifOpen;
                setNotifOpen(opening);
                setProfileOpen(false);
                if (
                  opening &&
                  !isSandboxMode &&
                  notifications.length === 0 &&
                  !notificationsLoading
                ) {
                  void loadNotifications({ page: 1, limit: 20, isRead: 'all' });
                }
              }}
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={notifOpen}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
            >
              <Bell
                className={`h-4 w-4 ${unreadCount > 0 || notifOpen ? 'text-[var(--color-text-primary)]' : ''}`}
                aria-hidden="true"
              />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--color-accent)] px-1 tabular-nums text-[10px] font-bold text-[#0F172A]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[90vw] overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
                <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                      Notifications
                    </span>
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 tabular-nums text-[11px] font-semibold text-[var(--color-on-tertiary-container)]">
                        {unreadCount} unread
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="text-xs font-medium text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:text-[var(--color-text-primary)] hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {recentNotifications.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[var(--color-text-muted)]">
                    {notificationsLoading
                      ? 'Loading notifications...'
                      : "You're all caught up."}
                  </p>
                ) : (
                  <ul className="max-h-80 divide-y divide-[var(--color-border)] overflow-y-auto">
                    {recentNotifications.map((item) => {
                      const isRead = Boolean(item.read ?? item.isRead);
                      const shortMsg = item.message || item.description;
                      const relTime = formatRelativeTime(
                        item.createdAt || item.timestamp
                      );

                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!isRead) void markNotificationRead(item.id);
                              setNotifOpen(false);
                              navigate(item.actionPath || notificationsPagePath);
                            }}
                            className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] cursor-pointer ${
                              isRead ? '' : 'bg-[var(--color-primary-container)]/35'
                            }`}
                          >
                            <span
                              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                isRead ? 'bg-transparent' : 'bg-[var(--color-accent)]'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[var(--color-text-primary)]">
                                {item.title}
                              </p>
                              {shortMsg && (
                                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--color-text-secondary)]">
                                  {shortMsg}
                                </p>
                              )}
                              <p className="mt-1 tabular-nums text-[11px] text-[var(--color-text-muted)]">
                                {relTime}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-low)] px-4 py-2.5">
                  <Link
                    to={notificationsPagePath}
                    onClick={() => setNotifOpen(false)}
                    className="flex w-full items-center justify-center gap-1 text-xs font-semibold text-[var(--color-info)] transition-colors duration-[120ms] ease-out hover:text-[var(--color-text-primary)]"
                  >
                    View all notifications
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Profile Dropdown */}
          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((prev) => !prev);
                setNotifOpen(false);
              }}
              aria-expanded={profileOpen}
              aria-label="Open profile menu"
              className="flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-low)] py-1 pl-1.5 pr-2.5 text-left transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  isAdminPortal
                    ? 'bg-[#0F172A] text-[#C7D2FE]'
                    : 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                }`}
              >
                {currentUser.avatarInitials}
              </span>
              <div className="hidden sm:block">
                <p className="max-w-[130px] truncate text-xs font-semibold text-[var(--color-text-primary)]">
                  {currentUser.name}
                </p>
                <p className="text-[10px] text-[var(--color-text-muted)]">
                  {isAdminPortal ? (
                    <span>
                      {isSuperAdmin ? 'Super Admin' : 'Portal Admin'} ·{' '}
                      <span className="font-mono-meta">{currentUser.memberId}</span>
                    </span>
                  ) : (
                    <span>
                      {currentUser.branch || 'Student'} ·{' '}
                      <span className="tabular-nums">
                        Sem {currentUser.semester ?? '—'}
                      </span>
                    </span>
                  )}
                </p>
              </div>
              <ChevronDown
                className="h-3.5 w-3.5 text-[var(--color-text-muted)]"
                aria-hidden="true"
              />
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-elevated)]">
                <div className="border-b border-[var(--color-border)] px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                      {currentUser.name}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isAdminPortal
                          ? 'bg-[#0F172A] text-[#C7D2FE]'
                          : 'bg-[var(--color-primary-container)] text-[var(--color-on-primary-container)]'
                      }`}
                    >
                      {isSuperAdmin
                        ? 'Super Admin'
                        : currentUser.role === 'ADMIN'
                          ? 'Portal Admin'
                          : 'Student'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">
                    {currentUser.email}
                  </p>
                  {currentUser.memberId && (
                    <p className="mt-0.5 font-mono-meta text-[11px] text-[var(--color-text-muted)]">
                      ID: {currentUser.memberId}
                    </p>
                  )}
                </div>

                <div className="py-1.5">
                  <Link
                    to={isAdminPortal ? '/admin/account' : '/student/profile'}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2 text-sm text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] hover:text-[var(--color-text-primary)]"
                  >
                    {isAdminPortal ? (
                      <KeyRound className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                    ) : (
                      <UserCircle className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                    )}
                    {isAdminPortal ? 'Account Management' : 'My Profile'}
                  </Link>
                  <Link
                    to={isAdminPortal ? '/admin/settings' : '/student/settings'}
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2 text-sm text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-low)] hover:text-[var(--color-text-primary)]"
                  >
                    <Settings className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                    Settings
                  </Link>
                </div>

                <div className="border-t border-[var(--color-border)] py-1.5">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-[var(--color-error)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
