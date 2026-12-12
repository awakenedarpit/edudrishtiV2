import { Suspense, lazy, type ComponentType } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { LoadingState } from './components/ui/LoadingState';
import { ToastContainer } from './components/ui/ToastContainer';
import { AppProvider, useAppContext } from './context/AppContext';
import {
  AccountDeactivatedScreen,
  UnauthorizedPortalScreen,
} from './pages/auth/AuthStatusScreens';
import { LoginPage } from './pages/auth/LoginPage';
import type { UserRole } from './types';

function lazyNamed<T extends ComponentType<Record<string, never>>>(
  loader: () => Promise<Record<string, T>>,
  exportName: string
) {
  return lazy(() => loader().then((mod) => ({ default: mod[exportName] })));
}

const AdminAccountPage = lazyNamed(
  () => import('./pages/admin/AdminAccountPage'),
  'AdminAccountPage'
);
const AdminAdminsPage = lazyNamed(
  () => import('./pages/admin/AdminAdminsPage'),
  'AdminAdminsPage'
);
const AdminBranchesPage = lazyNamed(
  () => import('./pages/admin/AdminBranchesPage'),
  'AdminBranchesPage'
);
const AdminDashboardPage = lazyNamed(
  () => import('./pages/admin/AdminDashboardPage'),
  'AdminDashboardPage'
);
const AdminPyqsPage = lazyNamed(
  () => import('./pages/admin/AdminPyqsPage'),
  'AdminPyqsPage'
);
const AdminResourcesPage = lazyNamed(
  () => import('./pages/admin/AdminResourcesPage'),
  'AdminResourcesPage'
);
const AdminSemestersPage = lazyNamed(
  () => import('./pages/admin/AdminSemestersPage'),
  'AdminSemestersPage'
);
const AdminStudentsPage = lazyNamed(
  () => import('./pages/admin/AdminStudentsPage'),
  'AdminStudentsPage'
);
const AdminSubjectsPage = lazyNamed(
  () => import('./pages/admin/AdminSubjectsPage'),
  'AdminSubjectsPage'
);
const AdminTutorReviewPage = lazyNamed(
  () => import('./pages/admin/AdminTutorReviewPage'),
  'AdminTutorReviewPage'
);

const AdminLoginPage = lazyNamed(
  () => import('./pages/auth/AdminLoginPage'),
  'AdminLoginPage'
);
const ForgotPasswordPage = lazyNamed(
  () => import('./pages/auth/ForgotPasswordPage'),
  'ForgotPasswordPage'
);
const SuperAdminLoginPage = lazyNamed(
  () => import('./pages/auth/SuperAdminLoginPage'),
  'SuperAdminLoginPage'
);

const NotificationsPage = lazyNamed(
  () => import('./pages/NotificationsPage'),
  'NotificationsPage'
);
const PeerTutoringPage = lazyNamed(
  () => import('./pages/PeerTutoringPage'),
  'PeerTutoringPage'
);
const ProfilePage = lazyNamed(() => import('./pages/ProfilePage'), 'ProfilePage');
const SettingsPage = lazyNamed(() => import('./pages/SettingsPage'), 'SettingsPage');
const StudyGroupDetailPage = lazyNamed(
  () => import('./pages/StudyGroupDetailPage'),
  'StudyGroupDetailPage'
);
const StudyGroupsPage = lazyNamed(
  () => import('./pages/StudyGroupsPage'),
  'StudyGroupsPage'
);

const BecomeTutorPage = lazyNamed(
  () => import('./pages/student/BecomeTutorPage'),
  'BecomeTutorPage'
);
const PyqsVaultPage = lazyNamed(
  () => import('./pages/student/PyqsVaultPage'),
  'PyqsVaultPage'
);
const NotesPoolPage = lazyNamed(
  () => import('./pages/student/NotesPoolPage'),
  'NotesPoolPage'
);
const PeerConnectPage = lazyNamed(
  () => import('./pages/student/PeerConnectPage'),
  'PeerConnectPage'
);
const StudentChatbotPage = lazyNamed(
  () => import('./pages/student/StudentChatbotPage'),
  'StudentChatbotPage'
);
const StudentDashboardPage = lazyNamed(
  () => import('./pages/student/StudentDashboardPage'),
  'StudentDashboardPage'
);
const StudyResourcesPage = lazyNamed(
  () => import('./pages/student/StudyResourcesPage'),
  'StudyResourcesPage'
);
const SubjectDiscoveryPage = lazyNamed(
  () => import('./pages/student/SubjectDiscoveryPage'),
  'SubjectDiscoveryPage'
);

function isAdminRole(role: UserRole | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

function PageShellSkeleton() {
  return (
    <div
      className="min-h-screen bg-[var(--color-bg-canvas)] px-4 py-8 sm:px-8"
      role="status"
      aria-label="Loading page"
    >
      <div className="mx-auto max-w-5xl space-y-6 animate-pulse">
        <div className="flex items-center justify-between rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-5 py-3.5 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-3">
            <div className="h-7 w-7 rounded-full bg-[var(--color-primary)]/20" />
            <div className="h-4 w-32 rounded bg-[var(--color-surface-container)]" />
          </div>
          <div className="h-8 w-24 rounded-full bg-[var(--color-surface-container)]" />
        </div>
        <LoadingState count={3} variant="cards" />
      </div>
    </div>
  );
}

function hasPendingAuthSessionOrCallback(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  if ((params.has('code') || params.has('error')) && params.has('state')) {
    return true;
  }
  try {
    if (
      window.sessionStorage.getItem('edudrishti_cognito_session') ||
      window.localStorage.getItem('edudrishti_cognito_session') ||
      window.sessionStorage.getItem('edudrishti_local_session') ||
      window.localStorage.getItem('edudrishti_local_session')
    ) {
      return true;
    }
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith('oidc.user:')) {
        return true;
      }
    }
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith('oidc.user:')) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function AuthLoadingFallback() {
  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <LoadingState count={3} variant="cards" />
      </div>
    </div>
  );
}

function PublicAuthRoute() {
  const {
    isAuthenticated,
    authLoading,
    currentUser,
    accountDeactivatedMessage,
    portalUnauthorized,
  } = useAppContext();

  if (authLoading && hasPendingAuthSessionOrCallback()) {
    return <AuthLoadingFallback />;
  }
  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }
  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }
  if (isAuthenticated) {
    return (
      <Navigate
        to={isAdminRole(currentUser.role) ? '/admin/dashboard' : '/student/dashboard'}
        replace
      />
    );
  }
  return <Outlet />;
}

function StudentRoute() {
  const {
    isAuthenticated,
    authLoading,
    currentUser,
    accountDeactivatedMessage,
    portalUnauthorized,
  } = useAppContext();

  if (authLoading) {
    return <AuthLoadingFallback />;
  }
  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }
  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (currentUser.role !== 'STUDENT') {
    return (
      <UnauthorizedPortalScreen
        requiredPortal="student"
        actualRole={currentUser.role}
        message="This Student Portal route is restricted strictly to Student accounts."
      />
    );
  }
  return <AppLayout portal="student" />;
}

function AdminRoute() {
  const {
    isAuthenticated,
    authLoading,
    currentUser,
    accountDeactivatedMessage,
    portalUnauthorized,
  } = useAppContext();

  if (authLoading) {
    return <AuthLoadingFallback />;
  }
  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }
  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  if (!isAdminRole(currentUser.role)) {
    return (
      <UnauthorizedPortalScreen
        requiredPortal="admin"
        actualRole={currentUser.role}
        message="Administrator Portal routes are restricted to Portal Administrators and Super Administrators."
      />
    );
  }
  return (
    <AppLayout portal={currentUser.role === 'SUPER_ADMIN' ? 'super_admin' : 'admin'} />
  );
}

function SuperAdminRoute() {
  const {
    isAuthenticated,
    authLoading,
    currentUser,
    accountDeactivatedMessage,
    portalUnauthorized,
  } = useAppContext();

  if (authLoading) {
    return <AuthLoadingFallback />;
  }
  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }
  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/super-admin/login" replace />;
  }
  if (currentUser.role !== 'SUPER_ADMIN') {
    return (
      <UnauthorizedPortalScreen
        requiredPortal="super_admin"
        actualRole={currentUser.role}
        message="Admin Management is strictly restricted to Super Administrators (SUPER_ADMIN)."
      />
    );
  }
  return <AppLayout portal="super_admin" />;
}

function RootRedirect() {
  const {
    isAuthenticated,
    authLoading,
    currentUser,
    accountDeactivatedMessage,
    portalUnauthorized,
  } = useAppContext();

  if (authLoading) {
    return <AuthLoadingFallback />;
  }
  if (accountDeactivatedMessage) {
    return <AccountDeactivatedScreen />;
  }
  if (portalUnauthorized) {
    return <UnauthorizedPortalScreen />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return (
    <Navigate
      to={isAdminRole(currentUser.role) ? '/admin/dashboard' : '/student/dashboard'}
      replace
    />
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<PageShellSkeleton />}>
      <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/dashboard" element={<RootRedirect />} />
      <Route path="/unauthorized" element={<UnauthorizedPortalScreen />} />
      <Route path="/deactivated" element={<AccountDeactivatedScreen />} />

      {/* Public Authentication Routes (NO public registration / signup route) */}
      <Route element={<PublicAuthRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/student/login" element={<LoginPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/admin/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/super-admin/forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      {/* Protected Student Portal Routes (STUDENT only) */}
      <Route element={<StudentRoute />}>
        <Route path="/student/dashboard" element={<StudentDashboardPage />} />
        <Route path="/student/pyqs" element={<PyqsVaultPage />} />
        <Route path="/student/resources" element={<StudyResourcesPage />} />
        <Route path="/student/notes-pool" element={<NotesPoolPage />} />
        <Route path="/student/subjects" element={<SubjectDiscoveryPage />} />
        <Route path="/student/groups" element={<StudyGroupsPage />} />
        <Route
          path="/student/study-groups"
          element={<Navigate to="/student/groups" replace />}
        />
        <Route path="/student/groups/:groupId" element={<StudyGroupDetailPage />} />
        <Route path="/student/peer-connect" element={<PeerConnectPage />} />
        <Route path="/student/tutoring" element={<PeerTutoringPage />} />
        <Route path="/student/chatbot" element={<StudentChatbotPage />} />
        <Route path="/student/become-tutor" element={<BecomeTutorPage />} />
        <Route path="/student/notifications" element={<NotificationsPage />} />
        <Route path="/student/profile" element={<ProfilePage />} />
        <Route path="/student/settings" element={<SettingsPage />} />
      </Route>

      {/* Protected Super Admin Only Route */}
      <Route element={<SuperAdminRoute />}>
        <Route path="/admin/admins" element={<AdminAdminsPage />} />
      </Route>

      {/* Protected Admin Portal Routes (ADMIN or SUPER_ADMIN only) */}
      <Route element={<AdminRoute />}>
        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin/students" element={<AdminStudentsPage />} />
        <Route path="/admin/pyqs" element={<AdminPyqsPage />} />
        <Route path="/admin/resources" element={<AdminResourcesPage />} />
        <Route path="/admin/branches" element={<AdminBranchesPage />} />
        <Route path="/admin/semesters" element={<AdminSemestersPage />} />
        <Route path="/admin/subjects" element={<AdminSubjectsPage />} />
        <Route path="/admin/tutor-applications" element={<AdminTutorReviewPage />} />
        <Route path="/admin/notifications" element={<NotificationsPage />} />
        <Route path="/admin/account" element={<AdminAccountPage />} />
        <Route path="/admin/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<RootRedirect />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
      <ToastContainer />
    </AppProvider>
  );
}

export default App;
