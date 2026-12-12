import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { LoadingState } from './components/ui/LoadingState';
import { ToastContainer } from './components/ui/ToastContainer';
import { AppProvider, useAppContext } from './context/AppContext';
import { AdminAccountPage } from './pages/admin/AdminAccountPage';
import { AdminAdminsPage } from './pages/admin/AdminAdminsPage';
import { AdminBranchesPage } from './pages/admin/AdminBranchesPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminPyqsPage } from './pages/admin/AdminPyqsPage';
import { AdminResourcesPage } from './pages/admin/AdminResourcesPage';
import { AdminSemestersPage } from './pages/admin/AdminSemestersPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { AdminSubjectsPage } from './pages/admin/AdminSubjectsPage';
import { AdminTutorReviewPage } from './pages/admin/AdminTutorReviewPage';
import { AdminLoginPage } from './pages/auth/AdminLoginPage';
import {
  AccountDeactivatedScreen,
  UnauthorizedPortalScreen,
} from './pages/auth/AuthStatusScreens';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { SuperAdminLoginPage } from './pages/auth/SuperAdminLoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PeerTutoringPage } from './pages/PeerTutoringPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { StudyGroupDetailPage } from './pages/StudyGroupDetailPage';
import { StudyGroupsPage } from './pages/StudyGroupsPage';
import { BecomeTutorPage } from './pages/student/BecomeTutorPage';
import { PyqsVaultPage } from './pages/student/PyqsVaultPage';
import { NotesPoolPage } from './pages/student/NotesPoolPage';
import { PeerConnectPage } from './pages/student/PeerConnectPage';
import { StudentChatbotPage } from './pages/student/StudentChatbotPage';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage';
import { StudyResourcesPage } from './pages/student/StudyResourcesPage';
import { SubjectDiscoveryPage } from './pages/student/SubjectDiscoveryPage';
import type { UserRole } from './types';

function isAdminRole(role: UserRole | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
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

  if (authLoading) {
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
