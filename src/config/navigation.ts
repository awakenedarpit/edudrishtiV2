import type { AdminPermission, UserRole } from '../types';

export type NavIconKey =
  | 'LayoutDashboard'
  | 'Compass'
  | 'Users'
  | 'ClipboardList'
  | 'GraduationCap'
  | 'Sparkles'
  | 'MessageSquare'
  | 'Bell'
  | 'UserCircle'
  | 'Settings'
  | 'FileText'
  | 'FolderOpen'
  | 'BookOpen'
  | 'UserCog'
  | 'ShieldCheck'
  | 'GitBranch'
  | 'CalendarRange'
  | 'Layers'
  | 'KeyRound'
  | 'StickyNote';

export type NavBadgeKey =
  | 'matches'
  | 'messages'
  | 'notifications'
  | 'tutoring'
  | 'requests'
  | 'pyqs'
  | 'resources'
  | 'notesPool'
  | 'students'
  | 'admins';

export interface NavigationItem {
  id: string;
  label: string;
  path: string;
  icon: NavIconKey;
  badgeKey?: NavBadgeKey;
  requiredPermission?: AdminPermission;
  requiredRoles?: UserRole[];
}

export const STUDENT_NAVIGATION: NavigationItem[] = [
  {
    id: 'student-dashboard',
    label: 'Dashboard',
    path: '/student/dashboard',
    icon: 'LayoutDashboard',
  },
  {
    id: 'student-pyqs',
    label: 'PYQs Vault',
    path: '/student/pyqs',
    icon: 'FileText',
    badgeKey: 'pyqs',
  },
  {
    id: 'student-resources',
    label: 'Study Resources',
    path: '/student/resources',
    icon: 'FolderOpen',
    badgeKey: 'resources',
  },
  {
    id: 'student-notes-pool',
    label: 'Notes Pool',
    path: '/student/notes-pool',
    icon: 'StickyNote',
    badgeKey: 'notesPool',
  },
  {
    id: 'student-subjects',
    label: 'Subject Discovery',
    path: '/student/subjects',
    icon: 'BookOpen',
  },
  {
    id: 'student-groups',
    label: 'Study Groups',
    path: '/student/groups',
    icon: 'Users',
  },
  {
    id: 'student-peer-connect',
    label: 'Smart Peer Connect',
    path: '/student/peer-connect',
    icon: 'Sparkles',
  },
  {
    id: 'student-tutoring',
    label: 'Peer Tutoring',
    path: '/student/tutoring',
    icon: 'GraduationCap',
    badgeKey: 'tutoring',
  },
  {
    id: 'student-chatbot',
    label: 'AI Study Assistant',
    path: '/student/chatbot',
    icon: 'MessageSquare',
  },
  {
    id: 'student-become-tutor',
    label: 'Become a Tutor',
    path: '/student/become-tutor',
    icon: 'GraduationCap',
  },
  {
    id: 'student-notifications',
    label: 'Notifications',
    path: '/student/notifications',
    icon: 'Bell',
    badgeKey: 'notifications',
  },
  {
    id: 'student-profile',
    label: 'My Profile',
    path: '/student/profile',
    icon: 'UserCircle',
  },
  {
    id: 'student-settings',
    label: 'Settings',
    path: '/student/settings',
    icon: 'Settings',
  },
];

export const ADMIN_NAVIGATION: NavigationItem[] = [
  {
    id: 'admin-dashboard',
    label: 'Dashboard',
    path: '/admin/dashboard',
    icon: 'LayoutDashboard',
  },
  {
    id: 'admin-students',
    label: 'Student Management',
    path: '/admin/students',
    icon: 'UserCog',
    badgeKey: 'students',
    requiredPermission: 'manage_students',
  },
  {
    id: 'admin-admins',
    label: 'Admin Management',
    path: '/admin/admins',
    icon: 'ShieldCheck',
    badgeKey: 'admins',
    requiredPermission: 'manage_admins',
  },
  {
    id: 'admin-pyqs',
    label: 'PYQs Management',
    path: '/admin/pyqs',
    icon: 'FileText',
    badgeKey: 'pyqs',
    requiredPermission: 'manage_pyqs',
  },
  {
    id: 'admin-resources',
    label: 'Study Resources',
    path: '/admin/resources',
    icon: 'FolderOpen',
    badgeKey: 'resources',
    requiredPermission: 'manage_resources',
  },
  {
    id: 'admin-branches',
    label: 'Branch Management',
    path: '/admin/branches',
    icon: 'GitBranch',
    requiredPermission: 'manage_academics',
  },
  {
    id: 'admin-semesters',
    label: 'Semester Management',
    path: '/admin/semesters',
    icon: 'CalendarRange',
    requiredPermission: 'manage_academics',
  },
  {
    id: 'admin-subjects',
    label: 'Subject Management',
    path: '/admin/subjects',
    icon: 'Layers',
    requiredPermission: 'manage_academics',
  },
  {
    id: 'admin-tutor-applications',
    label: 'Tutor Applications',
    path: '/admin/tutor-applications',
    icon: 'GraduationCap',
  },
  {
    id: 'admin-notifications',
    label: 'Notifications',
    path: '/admin/notifications',
    icon: 'Bell',
    badgeKey: 'notifications',
  },
  {
    id: 'admin-account',
    label: 'Account Management',
    path: '/admin/account',
    icon: 'KeyRound',
  },
  {
    id: 'admin-settings',
    label: 'Settings',
    path: '/admin/settings',
    icon: 'Settings',
  },
];

export const MAIN_NAVIGATION: NavigationItem[] = STUDENT_NAVIGATION;
