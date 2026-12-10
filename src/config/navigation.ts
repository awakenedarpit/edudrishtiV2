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
  | 'Settings';

export type NavBadgeKey =
  | 'matches'
  | 'messages'
  | 'notifications'
  | 'tutoring'
  | 'requests';

export interface NavigationItem {
  id: string;
  label: string;
  path: string;
  icon: NavIconKey;
  badgeKey?: NavBadgeKey;
}

export const MAIN_NAVIGATION: NavigationItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
    icon: 'LayoutDashboard',
  },
  {
    id: 'discover',
    label: 'Discover Students',
    path: '/discover',
    icon: 'Compass',
  },
  {
    id: 'groups',
    label: 'Study Groups',
    path: '/groups',
    icon: 'Users',
  },
  {
    id: 'requests',
    label: 'Study Requests',
    path: '/requests',
    icon: 'ClipboardList',
    badgeKey: 'requests',
  },
  {
    id: 'tutoring',
    label: 'Peer Tutoring',
    path: '/tutoring',
    icon: 'GraduationCap',
    badgeKey: 'tutoring',
  },
  {
    id: 'matches',
    label: 'My Matches',
    path: '/matches',
    icon: 'Sparkles',
    badgeKey: 'matches',
  },
  {
    id: 'messages',
    label: 'Messages',
    path: '/messages',
    icon: 'MessageSquare',
    badgeKey: 'messages',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    path: '/notifications',
    icon: 'Bell',
    badgeKey: 'notifications',
  },
  {
    id: 'profile',
    label: 'My Profile',
    path: '/profile',
    icon: 'UserCircle',
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/settings',
    icon: 'Settings',
  },
];
