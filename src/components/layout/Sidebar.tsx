import { useEffect, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  FileText,
  FolderOpen,
  GitBranch,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
  Sparkles,
  StickyNote,
  UserCircle,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  ADMIN_NAVIGATION,
  STUDENT_NAVIGATION,
  type NavBadgeKey,
  type NavIconKey,
} from '../../config/navigation';
import { useAppContext } from '../../context/AppContext';
import type { PortalType } from '../../types';
import { BrandLogo } from '../ui/BrandLogo';

export interface SidebarProps {
  portal?: PortalType;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ICONS: Record<NavIconKey, LucideIcon> = {
  LayoutDashboard,
  Compass,
  Users,
  ClipboardList,
  GraduationCap,
  Sparkles,
  MessageSquare,
  Bell,
  UserCircle,
  Settings,
  FileText,
  FolderOpen,
  BookOpen,
  UserCog,
  ShieldCheck,
  GitBranch,
  CalendarRange,
  Layers,
  KeyRound,
  StickyNote,
};

export function Sidebar({
  portal,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    currentUser,
    hasPermission,
    logout,
    theme,
    pyqs,
    resources,
    notesPool,
    studentAccounts,
    adminAccounts,
    matches,
    conversations,
    notifications,
    tutoringRequests,
    studyRequests,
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

  const navItems = useMemo(() => {
    const source = isAdminPortal ? ADMIN_NAVIGATION : STUDENT_NAVIGATION;
    return source.filter((item) => {
      if (item.id === 'admin-admins' || item.requiredPermission === 'manage_admins') {
        return currentUser.role === 'SUPER_ADMIN';
      }
      if (item.requiredRoles && !item.requiredRoles.includes(currentUser.role)) {
        return false;
      }
      if (item.requiredPermission && !hasPermission(item.requiredPermission)) {
        return false;
      }
      return true;
    });
  }, [currentUser.role, hasPermission, isAdminPortal]);

  const badgeCounts = useMemo<Record<NavBadgeKey, number>>(
    () => ({
      pyqs: pyqs.length,
      resources: resources.length,
      notesPool: notesPool.length,
      students: studentAccounts.length,
      admins: adminAccounts.length,
      matches: matches.filter(
        (m) => m.status === 'Recommended' || m.status === 'Pending'
      ).length,
      messages: conversations.reduce((sum, c) => sum + c.unreadCount, 0),
      notifications: notifications.filter((n) => !n.read).length,
      tutoring: tutoringRequests.filter(
        (r) =>
          r.status === 'Pending' &&
          (r.tutorId === currentUser.tutorProfile?.id || r.tutorId === currentUser.id)
      ).length,
      requests: studyRequests.filter((r) => r.status === 'Active').length,
    }),
    [
      adminAccounts.length,
      conversations,
      currentUser.id,
      currentUser.tutorProfile?.id,
      matches,
      notifications,
      notesPool.length,
      pyqs.length,
      resources.length,
      studentAccounts.length,
      studyRequests,
      tutoringRequests,
    ]
  );

  useEffect(() => {
    if (!mobileOpen || !onCloseMobile) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const handleLogout = () => {
    if (onCloseMobile) onCloseMobile();
    const targetLogin =
      isSuperAdmin || activePortal === 'super_admin'
        ? '/super-admin/login'
        : isAdminPortal
          ? '/admin/login'
          : '/login';
    logout();
    navigate(targetLogin);
  };

  const homePath = isAdminPortal ? '/admin/dashboard' : '/student/dashboard';

  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div className="flex h-full flex-col border-r border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]">
      {/* Executive Admin / Airy Student Top Strip */}
      <div
        className={`h-1 w-full shrink-0 ${
          isAdminPortal
            ? 'bg-gradient-to-r from-[#0F172A] via-[#6366F1] to-[#C7D2FE]'
            : 'bg-gradient-to-r from-[#9AD0FF] via-[#C7D2FE] to-[#2DD4BF]'
        }`}
      />

      {/* Brand Header */}
      <div
        className={`flex items-center border-b border-[var(--color-border)] px-4 py-3.5 ${
          isAdminPortal
            ? theme === 'dark'
              ? 'bg-[#111C31]'
              : 'bg-[#0F172A] text-[#F8FAFC]'
            : 'bg-[var(--color-bg-surface)]'
        } ${isCompact ? 'justify-center' : 'justify-between gap-2'}`}
      >
        <NavLink
          to={homePath}
          onClick={isMobileDrawer ? onCloseMobile : undefined}
          className={`flex min-w-0 items-center gap-2.5 focus:outline-none ${
            isCompact ? 'justify-center' : ''
          }`}
        >
          <BrandLogo
            variant={isCompact ? 'mark' : 'full'}
            size="sm"
            darkBackdrop={isAdminPortal || theme === 'dark'}
          />
          {!isCompact && (
            <div className="min-w-0">
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                  isSuperAdmin
                    ? 'bg-[#C7D2FE] text-[#0F172A]'
                    : isAdminPortal
                      ? 'bg-[#C7D2FE]/20 text-[#C7D2FE] border border-[#C7D2FE]/35'
                      : 'bg-[var(--color-accent-soft)] text-[var(--color-on-tertiary-container)] border border-[var(--color-accent)]/40'
                }`}
              >
                {isSuperAdmin ? 'Super Admin' : isAdminPortal ? 'Admin Portal' : 'Student Portal'}
              </span>
            </div>
          )}
        </NavLink>

        {isMobileDrawer && onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-[120ms] ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] ${
              isAdminPortal
                ? 'text-[#CBD5E1] hover:bg-white/10 hover:text-white'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = NAV_ICONS[item.icon];
            const badgeCount = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
            const isActive =
              location.pathname === item.path ||
              location.pathname.startsWith(`${item.path}/`);

            const activeClasses = isAdminPortal
              ? theme === 'dark'
                ? 'bg-[#C7D2FE] font-semibold text-[#0F172A] shadow-[var(--shadow-xs)]'
                : 'bg-[#0F172A] font-semibold text-[#F8FAFC] shadow-[var(--shadow-xs)]'
              : 'bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)] shadow-[var(--shadow-xs)]';

            const activeIconClasses = isAdminPortal
              ? theme === 'dark'
                ? 'text-[#0F172A]'
                : 'text-[#C7D2FE]'
              : 'text-[var(--color-on-primary)]';

            const activeBadgeClasses = isAdminPortal
              ? theme === 'dark'
                ? 'bg-[#0F172A] text-[#F8FAFC]'
                : 'bg-[#C7D2FE] text-[#0F172A]'
              : 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]';

            return (
              <li key={item.id}>
                <NavLink
                  to={item.path}
                  onClick={isMobileDrawer ? onCloseMobile : undefined}
                  title={isCompact ? item.label : undefined}
                  className={`group relative flex items-center rounded-full px-3 py-2.5 text-sm font-medium transition-colors duration-[120ms] ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] ${
                    isCompact ? 'justify-center' : 'justify-between gap-2'
                  } ${
                    isActive
                      ? activeClasses
                      : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors duration-[120ms] ease-out ${
                        isActive
                          ? activeIconClasses
                          : 'text-[var(--color-text-muted)] group-hover:text-[var(--color-text-primary)]'
                      }`}
                      aria-hidden="true"
                    />
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </span>

                  {!isCompact && badgeCount > 0 && (
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 tabular-nums text-[11px] font-semibold ${
                        isActive
                          ? activeBadgeClasses
                          : 'bg-[var(--color-secondary-container)] text-[var(--color-on-secondary-container)]'
                      }`}
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}

                  {isCompact && badgeCount > 0 && (
                    <span
                      aria-label={`${badgeCount} items`}
                      className={`absolute right-2 top-2 h-2 w-2 rounded-full ${
                        isAdminPortal ? 'bg-[#C7D2FE]' : 'bg-[var(--color-accent)]'
                      }`}
                    />
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer: Portal Badge, Logout Action & Collapse Control */}
      <div className="border-t border-[var(--color-border)] p-3 space-y-2">
        {!isCompact && (
          <div
            className={`rounded-[var(--radius-input)] border border-[var(--color-border)] px-3 py-2.5 ${
              isAdminPortal
                ? 'bg-[linear-gradient(135deg,rgba(15,23,42,0.06),rgba(199,210,254,0.28))]'
                : 'bg-[linear-gradient(135deg,rgba(154,208,255,0.22),rgba(45,212,191,0.16))]'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-primary)]">
              {isAdminPortal
                ? isSuperAdmin
                  ? 'Super Admin Portal'
                  : 'Portal Admin'
                : 'Student Portal'}
            </p>
            <p className="mt-0.5 truncate text-xs text-[var(--color-text-muted)]">
              {isAdminPortal
                ? `ID: ${currentUser.memberId || 'EDADM'}`
                : `${currentUser.branch || 'Academic'} · Sem ${currentUser.semester ?? '—'}`}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          title={isCompact ? 'Logout' : undefined}
          aria-label="Logout"
          className={`flex w-full items-center rounded-full border border-[var(--color-error)]/25 bg-[var(--color-error-container)]/55 px-3 py-2 text-xs font-semibold text-[var(--color-error)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-error-container)] hover:text-[var(--color-on-error-container)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer ${
            isCompact ? 'justify-center' : 'justify-center gap-2'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCompact && <span>Logout</span>}
        </button>

        {!isMobileDrawer && onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--color-text-secondary)] transition-colors duration-[120ms] ease-out hover:bg-[var(--color-surface-container)] hover:text-[var(--color-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-ring)] cursor-pointer"
          >
            {isCompact ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Collapse sidebar</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:shrink-0 lg:flex-col transition-[width] duration-200 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        <div className="sticky top-0 h-screen w-full">
          {renderNavContent(collapsed, false)}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#0F172A]/40 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-72 max-w-[85vw] shadow-[var(--shadow-elevated)]">
            {renderNavContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
}
