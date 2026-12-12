import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from 'react-oidc-context';
import {
  awsEnvConfig,
  cognitoAuthConfig,
  getAwsIntegrationStatus,
} from '../config/awsConfig';
import {
  DEFAULT_ADMIN_USER,
  DEFAULT_CURRENT_USER,
  MOCK_ACADEMIC_YEARS,
  MOCK_ADMIN_ACCOUNTS,
  MOCK_AUDIT_LOGS,
  MOCK_BRANCHES,
  MOCK_CONVERSATIONS,
  MOCK_MATCH_RECOMMENDATIONS,
  MOCK_NOTES_POOL,
  MOCK_NOTIFICATIONS,
  MOCK_PYQS,
  MOCK_RECENT_ACTIVITIES,
  MOCK_SEMESTERS,
  MOCK_STUDENTS,
  MOCK_STUDENT_ACCOUNTS,
  MOCK_STUDY_GROUPS,
  MOCK_STUDY_REQUESTS,
  MOCK_STUDY_RESOURCES,
  MOCK_SUBJECTS,
  MOCK_TUTORING_REQUESTS,
  MOCK_TUTOR_PROFILES,
  MOCK_UPCOMING_SESSIONS,
} from '../data/mockData';
import {
  ApiClientError,
  apiClient,
  computeFileSha256,
  hasStoredCognitoRefreshToken,
  refreshStoredCognitoSession,
  registerForbiddenHandler,
  registerUnauthorizedHandler,
  resolveUploadContentType,
  setTokenRefreshHandler,
  uploadFileToPresignedUrl,
  validateUploadFile,
} from '../services/apiClient';
import * as cognitoAuth from '../services/cognitoAuth';
import type {
  AcademicYearItem,
  AccountStatus,
  ActivityItem,
  AdminAccount,
  AdminPermission,
  ApprovalStatus,
  AuditLogCategory,
  AuditLogItem,
  AuthUser,
  AwsIntegrationStatus,
  BranchItem,
  ConfirmUploadPayload,
  Conversation,
  CreateAcademicYearPayload,
  CreateAdminAccountPayload,
  CreateBranchPayload,
  CreateGroupPayload,
  CreateNotesPoolPayload,
  CreatePYQPayload,
  CreateSemesterPayload,
  CreateStudentAccountPayload,
  CreateStudyRequestPayload,
  CreateStudyResourcePayload,
  CreateSubjectPayload,
  DocumentRecord,
  GroupJoinRequest,
  GroupMemberSummary,
  ListNotificationsQuery,
  MatchRecommendation,
  NotesPoolItem,
  NotificationItem,
  NotificationPagination,
  NotificationPreferences,
  PYQPaper,
  PaginatedNotificationsResponse,
  PendingAuthChallenge,
  PortalType,
  PortalUnauthorizedInfo,
  PresignFileUploadPayload,
  RegisterPayload,
  RequestTutoringPayload,
  SemesterItem,
  Student,
  StudentAccount,
  StudentProfileSelfUpdatePayload,
  StudyGroup,
  StudyRequest,
  StudyResource,
  SubjectItem,
  ThemeMode,
  ToastItem,
  ToastType,
  TutorProfile,
  TutoringRequest,
  TutoringRequestStatus,
  UpcomingSession,
  UpdateAdminAccountPayload,
  UpdateGroupPayload,
  UpdateStudentAccountPayload,
  UploadProgressState,
  UserRole,
} from '../types';

export interface AppContextValue {
  // Environment & Mode
  awsStatus: AwsIntegrationStatus;
  isSandboxMode: boolean;
  sandboxNotice: string | null;

  // Auth
  isAuthenticated: boolean;
  authLoading: boolean;
  isHydratingWorkspace: boolean;
  authError: string | null;
  portalUnauthorized: PortalUnauthorizedInfo | null;
  accountDeactivatedMessage: string | null;
  selectedPortal: PortalType | null;
  pendingChallenge: PendingAuthChallenge | null;
  currentUser: AuthUser;
  startCognitoLogin: (portal: PortalType) => Promise<void>;
  clearAuthStatusErrors: () => void;
  loginWithCredentials: (
    portal: PortalType,
    identifier: string,
    password: string,
    rememberSession?: boolean
  ) => Promise<'AUTHENTICATED' | 'NEW_PASSWORD_REQUIRED'>;
  completeNewPasswordChallenge: (newPassword: string) => Promise<void>;
  cancelPendingChallenge: () => void;
  loginAsStudent: (studentId?: string) => void;
  loginAsAdmin: (roleOrAdminId?: 'SUPER_ADMIN' | 'ADMIN' | string) => void;
  requestPasswordReset: (email: string) => Promise<void>;
  confirmPasswordReset: (
    email: string,
    code: string,
    newPassword: string
  ) => Promise<void>;
  changeMyPassword: (oldPassword: string, newPassword: string) => Promise<void>;
  logout: () => void;
  refreshWorkspaceData: () => Promise<void>;
  hasPermission: (permission: AdminPermission) => boolean;

  // Legacy Auth compatibility
  login: (email: string, password: string) => void;
  register: (data: RegisterPayload) => void;
  updateProfile: (updates: Partial<AuthUser>) => void;
  updateStudentProfileSelf: (
    updates: StudentProfileSelfUpdatePayload
  ) => Promise<AuthUser>;

  // Admin: Student Accounts CRUD
  studentAccounts: StudentAccount[];
  createStudentAccount: (
    payload: CreateStudentAccountPayload
  ) => Promise<StudentAccount>;
  updateStudentAccount: (
    id: string,
    payload: UpdateStudentAccountPayload
  ) => Promise<StudentAccount>;
  toggleStudentStatus: (
    id: string,
    nextStatus?: AccountStatus
  ) => Promise<StudentAccount>;

  // Admin: Admin Accounts CRUD
  adminAccounts: AdminAccount[];
  createAdminAccount: (payload: CreateAdminAccountPayload) => Promise<AdminAccount>;
  updateAdminAccount: (
    id: string,
    payload: UpdateAdminAccountPayload
  ) => Promise<AdminAccount>;
  toggleAdminStatus: (
    id: string,
    nextStatus?: AccountStatus
  ) => Promise<AdminAccount>;

  // Academics: Academic Years, Branches, Semesters, Subjects CRUD
  academicYears: AcademicYearItem[];
  createAcademicYear: (
    payload: CreateAcademicYearPayload
  ) => Promise<AcademicYearItem>;
  updateAcademicYear: (
    id: string,
    updates: Partial<AcademicYearItem>
  ) => Promise<AcademicYearItem>;
  deleteAcademicYear: (id: string) => Promise<void>;

  branches: BranchItem[];
  createBranch: (payload: CreateBranchPayload) => Promise<BranchItem>;
  updateBranch: (id: string, updates: Partial<BranchItem>) => Promise<BranchItem>;
  deleteBranch: (id: string) => Promise<void>;

  semesters: SemesterItem[];
  createSemester: (payload: CreateSemesterPayload) => Promise<SemesterItem>;
  updateSemester: (
    id: string,
    updates: Partial<SemesterItem>
  ) => Promise<SemesterItem>;
  deleteSemester: (id: string) => Promise<void>;

  subjects: SubjectItem[];
  createSubject: (payload: CreateSubjectPayload) => Promise<SubjectItem>;
  updateSubject: (id: string, updates: Partial<SubjectItem>) => Promise<SubjectItem>;
  deleteSubject: (id: string) => Promise<void>;

  // PYQs Vault & Management
  pyqs: PYQPaper[];
  uploadAndCreatePyq: (
    payload: CreatePYQPayload,
    onProgress?: (progress: UploadProgressState) => void
  ) => Promise<PYQPaper>;
  updatePyq: (id: string, updates: Partial<PYQPaper>) => Promise<PYQPaper>;
  deletePyq: (id: string) => Promise<void>;
  getPyqAccessUrl: (id: string) => Promise<{ url: string; fileName: string }>;

  // Study Resources & Management
  resources: StudyResource[];
  uploadAndCreateResource: (
    payload: CreateStudyResourcePayload,
    onProgress?: (progress: UploadProgressState) => void
  ) => Promise<StudyResource>;
  updateResource: (
    id: string,
    updates: Partial<StudyResource>
  ) => Promise<StudyResource>;
  deleteResource: (id: string) => Promise<void>;
  getResourceAccessUrl: (id: string) => Promise<{ url: string; fileName: string }>;

  // Notes Pool (Community & Curated Notes)
  notesPool: NotesPoolItem[];
  uploadAndCreateNotePoolItem: (
    payload: CreateNotesPoolPayload,
    onProgress?: (progress: UploadProgressState) => void
  ) => Promise<NotesPoolItem>;
  upvoteNotePoolItem: (id: string) => Promise<void>;
  deleteNotePoolItem: (id: string) => Promise<void>;
  getNotePoolAccessUrl: (id: string) => Promise<{ url: string; fileName: string }>;

  // File Moderation & Group Attachments
  updateFileApproval: (
    documentId: string,
    approvalStatus: 'APPROVED' | 'REJECTED',
    target?: { kind: 'pyq' | 'resource' | 'note'; itemId: string }
  ) => Promise<void>;
  listGroupAttachments: (groupId: string) => Promise<DocumentRecord[]>;
  uploadGroupAttachment: (
    groupId: string,
    file: File,
    onProgress?: (progress: UploadProgressState) => void
  ) => Promise<DocumentRecord>;
  getGroupAttachmentAccessUrl: (
    documentId: string,
    fileName?: string
  ) => Promise<{ url: string; fileName: string }>;
  deleteGroupAttachment: (groupId: string, documentId: string) => Promise<void>;
  listCollaborationDocuments: (collaborationId: string) => Promise<DocumentRecord[]>;
  uploadCollaborationDocument: (
    collaborationId: string,
    file: File,
    onProgress?: (progress: UploadProgressState) => void
  ) => Promise<DocumentRecord>;
  getCollaborationDocumentDownloadUrl: (
    documentId: string,
    fileName?: string
  ) => Promise<{ url: string; fileName: string }>;
  deleteCollaborationDocument: (
    documentId: string,
    collaborationId?: string
  ) => Promise<void>;

  // Audit Logs
  auditLogs: AuditLogItem[];

  // Peer Collaboration (Students, Groups, Tutoring)
  students: Student[];
  connectedStudentIds: string[];
  connectWithStudent: (studentId: string) => void;
  matches: MatchRecommendation[];
  acceptMatch: (matchId: string) => void;
  declineMatch: (matchId: string) => void;
  sendMatchRequest: (matchId: string) => void;

  groups: StudyGroup[];
  joinedGroupIds: string[];
  joinGroup: (groupId: string) => Promise<void>;
  leaveGroup: (groupId: string) => Promise<void>;
  createGroup: (data: CreateGroupPayload) => Promise<StudyGroup>;
  updateGroup: (groupId: string, updates: UpdateGroupPayload) => Promise<StudyGroup>;
  archiveGroup: (groupId: string) => Promise<StudyGroup>;
  deleteGroup: (groupId: string) => Promise<void>;
  fetchGroupDetail: (groupId: string) => Promise<{
    group: StudyGroup;
    members: GroupMemberSummary[];
    joinRequests?: GroupJoinRequest[];
  }>;
  listCreatedGroups: () => Promise<StudyGroup[]>;
  listJoinedGroups: () => Promise<StudyGroup[]>;
  groupJoinRequests: Record<string, GroupJoinRequest[]>;
  loadGroupJoinRequests: (groupId: string) => Promise<GroupJoinRequest[]>;
  submitGroupJoinRequest: (
    groupId: string,
    message?: string
  ) => Promise<GroupJoinRequest>;
  respondGroupJoinRequest: (
    groupId: string,
    requestId: string,
    status: 'APPROVED' | 'REJECTED'
  ) => Promise<GroupJoinRequest>;

  studyRequests: StudyRequest[];
  createStudyRequest: (data: CreateStudyRequestPayload) => StudyRequest;
  updateStudyRequest: (id: string, updates: Partial<StudyRequest>) => void;
  deleteStudyRequest: (id: string) => void;

  tutors: TutorProfile[];
  tutoringRequests: TutoringRequest[];
  requestTutoring: (data: RequestTutoringPayload) => Promise<TutoringRequest>;
  respondTutoringRequest: (
    id: string,
    status: Exclude<TutoringRequestStatus, 'Pending'>
  ) => Promise<void>;
  updateMyTutorProfile: (updates: Partial<TutorProfile>) => Promise<void>;

  // Messaging & Notifications
  conversations: Conversation[];
  sendMessage: (conversationId: string, text: string) => void;
  startConversationWith: (studentId: string) => string;
  markConversationRead: (conversationId: string) => void;
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  notificationsLoading: boolean;
  notificationsError: string | null;
  notificationPagination: NotificationPagination;
  loadNotifications: (
    query?: ListNotificationsQuery & { append?: boolean }
  ) => Promise<PaginatedNotificationsResponse>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  notificationPreferences: NotificationPreferences;
  notificationPreferencesLoading: boolean;
  notificationPreferencesError: string | null;
  loadNotificationPreferences: () => Promise<NotificationPreferences>;
  updateNotificationPreferences: (
    updates: Partial<Omit<NotificationPreferences, 'updatedAt'>>
  ) => Promise<NotificationPreferences>;

  // Dashboard Feeds
  upcomingSessions: UpcomingSession[];
  recentActivities: ActivityItem[];

  // UI Feedback
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastType) => void;
  dismissToast: (id: string) => void;

  // Theme
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

const THEME_STORAGE_KEY = 'edudrishti-theme';
const SELECTED_PORTAL_STORAGE_KEY = 'edudrishti-selected-portal';

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  peerMatchingEnabled: true,
  studyGroupsEnabled: true,
  tutoringEnabled: true,
  resourcesEnabled: true,
  emailEnabled: true,
};

const EMPTY_AUTH_USER: AuthUser = {
  id: '',
  name: '',
  email: '',
  avatarInitials: 'ED',
  role: 'STUDENT',
  status: 'Active',
  memberId: '',
};

function isPortalType(value: unknown): value is PortalType {
  return value === 'super_admin' || value === 'admin' || value === 'student';
}

function readSelectedPortalFromStorage(): PortalType | null {
  try {
    const raw = window.sessionStorage.getItem(SELECTED_PORTAL_STORAGE_KEY);
    return isPortalType(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeSelectedPortalToStorage(portal: PortalType | null): void {
  try {
    if (portal) {
      window.sessionStorage.setItem(SELECTED_PORTAL_STORAGE_KEY, portal);
    } else {
      window.sessionStorage.removeItem(SELECTED_PORTAL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ED';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatBytesLabel(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestampNow(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const time = now.toTimeString().slice(0, 5);
  return `${date} ${time}`;
}

function studentAccountToPeerStudent(account: StudentAccount): Student {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    avatarInitials: account.avatarInitials,
    branch: account.branch,
    semester: account.semester,
    bio: account.bio,
    subjects: account.subjects,
    skills: account.skills,
    studyPreferences: account.studyPreferences,
    studyMode: account.studyMode,
    availabilitySlots: account.availabilitySlots,
    isTutor: account.isTutor,
    tutorProfile: account.tutorProfile,
    gpa: account.gpa,
    collegeId: account.studentId,
    studentId: account.studentId,
    academicYear: account.academicYear,
    status: account.status,
  };
}

function studentAccountToAuthUser(account: StudentAccount): AuthUser {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    avatarInitials: account.avatarInitials,
    role: 'STUDENT',
    status: account.status,
    memberId: account.studentId,
    branch: account.branch,
    semester: account.semester,
    academicYear: account.academicYear,
    bio: account.bio,
    subjects: account.subjects,
    skills: account.skills,
    studyPreferences: account.studyPreferences,
    studyMode: account.studyMode,
    availabilitySlots: account.availabilitySlots,
    isTutor: account.isTutor,
    tutorProfile: account.tutorProfile,
    gpa: account.gpa,
    collegeId: account.studentId,
    notificationsEnabled: true,
    emailDigestEnabled: true,
    createdAt: account.createdAt,
  };
}

function adminAccountToAuthUser(account: AdminAccount): AuthUser {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    avatarInitials: account.avatarInitials,
    role: account.role,
    status: account.status,
    memberId: account.adminId,
    permissions: account.permissions,
    notificationsEnabled: true,
    emailDigestEnabled: true,
    createdAt: account.createdAt,
    lastLoginAt: account.lastLoginAt,
  };
}

function isPortalRoleValid(portal: PortalType, role: UserRole): boolean {
  if (portal === 'super_admin') {
    return role === 'SUPER_ADMIN';
  }
  if (portal === 'admin') {
    return role === 'ADMIN';
  }
  return role === 'STUDENT';
}

function getPortalUnauthorizedMessage(portal: PortalType): string {
  switch (portal) {
    case 'super_admin':
      return 'This login portal is restricted to Super Administrators.';
    case 'admin':
      return 'This login portal is restricted to Portal Administrators.';
    case 'student':
    default:
      return 'This login portal is restricted to Student accounts.';
  }
}

function createSandboxDocumentBlobUrl(
  title: string,
  subtitle: string,
  s3Key: string
): string {
  const content = [
    `EduDrishti Local Demo Sandbox Document Preview`,
    `==============================================`,
    `Title: ${title}`,
    `Details: ${subtitle}`,
    `Storage Key: ${s3Key}`,
    ``,
    `Note: In AWS production mode, this opens a 5-minute time-limited`,
    `Amazon S3 presigned URL from a private bucket.`,
  ].join('\n');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const oidcAuth = useAuth();
  const awsStatus = useMemo<AwsIntegrationStatus>(() => getAwsIntegrationStatus(), []);
  const isSandboxMode = awsStatus.mode === 'sandbox';
  const sandboxNotice = useMemo<string | null>(() => {
    if (!isSandboxMode) return null;
    return `Local Demo Sandbox active — backend API (${awsStatus.missingVars.join(', ')}) is not configured. Data changes persist in this browser session only.`;
  }, [awsStatus.missingVars, isSandboxMode]);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const hasOidcCallbackParamsInUrl = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.has('code') || params.has('error');
  }, []);
  const [authLoading, setAuthLoading] = useState<boolean>(
    () =>
      !isSandboxMode &&
      (Boolean(
        cognitoAuth.getActiveAuthToken() ||
          cognitoAuth.getStoredSession() ||
          hasStoredCognitoRefreshToken()
      ) ||
        hasOidcCallbackParamsInUrl)
  );
  const [isHydratingWorkspace, setIsHydratingWorkspace] = useState<boolean>(false);
  const [settledOidcToken, setSettledOidcToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [portalUnauthorized, setPortalUnauthorized] =
    useState<PortalUnauthorizedInfo | null>(null);
  const [accountDeactivatedMessage, setAccountDeactivatedMessage] =
    useState<string | null>(null);
  const [selectedPortal, setSelectedPortal] = useState<PortalType | null>(() =>
    readSelectedPortalFromStorage()
  );
  const [pendingChallenge, setPendingChallenge] =
    useState<PendingAuthChallenge | null>(null);

  const [currentUser, setCurrentUser] = useState<AuthUser>(() =>
    isSandboxMode ? DEFAULT_CURRENT_USER : EMPTY_AUTH_USER
  );

  // Core Platform Entities (populated from mocks ONLY in sandbox mode)
  const [studentAccounts, setStudentAccounts] = useState<StudentAccount[]>(() =>
    isSandboxMode ? MOCK_STUDENT_ACCOUNTS : []
  );
  const [adminAccounts, setAdminAccounts] = useState<AdminAccount[]>(() =>
    isSandboxMode ? MOCK_ADMIN_ACCOUNTS : []
  );
  const [academicYears, setAcademicYears] = useState<AcademicYearItem[]>(() =>
    isSandboxMode ? MOCK_ACADEMIC_YEARS : []
  );
  const [branches, setBranches] = useState<BranchItem[]>(() =>
    isSandboxMode ? MOCK_BRANCHES : []
  );
  const [semesters, setSemesters] = useState<SemesterItem[]>(() =>
    isSandboxMode ? MOCK_SEMESTERS : []
  );
  const [subjects, setSubjects] = useState<SubjectItem[]>(() =>
    isSandboxMode ? MOCK_SUBJECTS : []
  );
  const [pyqs, setPyqs] = useState<PYQPaper[]>(() =>
    isSandboxMode ? MOCK_PYQS : []
  );
  const [resources, setResources] = useState<StudyResource[]>(() =>
    isSandboxMode ? MOCK_STUDY_RESOURCES : []
  );
  const [notesPool, setNotesPool] = useState<NotesPoolItem[]>(() =>
    isSandboxMode ? MOCK_NOTES_POOL : []
  );
  const [groupJoinRequests, setGroupJoinRequests] = useState<
    Record<string, GroupJoinRequest[]>
  >({});
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() =>
    isSandboxMode ? MOCK_AUDIT_LOGS : []
  );

  // Collaboration & Peer Study
  const [students, setStudents] = useState<Student[]>(() =>
    isSandboxMode ? MOCK_STUDENTS : []
  );
  const [connectedStudentIds, setConnectedStudentIds] = useState<string[]>(() =>
    isSandboxMode
      ? MOCK_MATCH_RECOMMENDATIONS.filter((m) => m.status === 'Connected').map(
          (m) => m.studentId
        )
      : []
  );
  const [matches, setMatches] = useState<MatchRecommendation[]>(() =>
    isSandboxMode ? MOCK_MATCH_RECOMMENDATIONS : []
  );
  const [groups, setGroups] = useState<StudyGroup[]>(() =>
    isSandboxMode ? MOCK_STUDY_GROUPS : []
  );
  const [joinedGroupIds, setJoinedGroupIds] = useState<string[]>(() =>
    isSandboxMode
      ? MOCK_STUDY_GROUPS.filter((g) =>
          g.memberIds.includes(DEFAULT_CURRENT_USER.id)
        ).map((g) => g.id)
      : []
  );
  const [studyRequests, setStudyRequests] = useState<StudyRequest[]>(() =>
    isSandboxMode ? MOCK_STUDY_REQUESTS : []
  );
  const [tutors, setTutors] = useState<TutorProfile[]>(() =>
    isSandboxMode ? MOCK_TUTOR_PROFILES : []
  );
  const [tutoringRequests, setTutoringRequests] = useState<TutoringRequest[]>(() =>
    isSandboxMode ? MOCK_TUTORING_REQUESTS : []
  );
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    isSandboxMode ? MOCK_CONVERSATIONS : []
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    isSandboxMode ? MOCK_NOTIFICATIONS : []
  );
  const [unreadNotificationCount, setUnreadNotificationCount] = useState<number>(
    () =>
      isSandboxMode
        ? MOCK_NOTIFICATIONS.filter((n) => !n.read).length
        : 0
  );
  const [notificationsLoading, setNotificationsLoading] =
    useState<boolean>(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(
    null
  );
  const [notificationPagination, setNotificationPagination] =
    useState<NotificationPagination>(() => ({
      page: 1,
      limit: 20,
      total: isSandboxMode ? MOCK_NOTIFICATIONS.length : 0,
      totalPages: 1,
    }));
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [notificationPreferencesLoading, setNotificationPreferencesLoading] =
    useState<boolean>(false);
  const [notificationPreferencesError, setNotificationPreferencesError] =
    useState<string | null>(null);
  const [upcomingSessions] = useState<UpcomingSession[]>(() =>
    isSandboxMode ? MOCK_UPCOMING_SESSIONS : []
  );
  const [recentActivities, setRecentActivities] = useState<ActivityItem[]>(() =>
    isSandboxMode ? MOCK_RECENT_ACTIVITIES : []
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  // In-memory sandbox file URLs and group attachments for locally uploaded files during sandbox sessions
  const sandboxFileUrlRef = useRef<Map<string, string>>(new Map());
  const sandboxGroupAttachmentsRef = useRef<Record<string, DocumentRecord[]>>({});
  const sandboxCollaborationDocumentsRef = useRef<Record<string, DocumentRecord[]>>({});

  // Refs for group/user/notification state so callbacks & pollers stay current
  const groupsRef = useRef(groups);
  const joinedGroupIdsRef = useRef(joinedGroupIds);
  const groupJoinRequestsRef = useRef(groupJoinRequests);
  const studentsRef = useRef(students);
  const currentUserRef = useRef(currentUser);
  const selectedPortalRef = useRef(selectedPortal);
  const isAuthenticatedRef = useRef(isAuthenticated);
  const isHydratingWorkspaceRef = useRef<boolean>(false);
  const sessionExpiredHandledRef = useRef<boolean>(false);
  const sandboxNotificationsRef = useRef<NotificationItem[]>(
    isSandboxMode ? MOCK_NOTIFICATIONS : []
  );
  const unreadNotificationCountRef = useRef(unreadNotificationCount);
  const lastNotificationQueryRef = useRef<ListNotificationsQuery>({
    page: 1,
    limit: 20,
    isRead: 'all',
  });

  useLayoutEffect(() => {
    groupsRef.current = groups;
    joinedGroupIdsRef.current = joinedGroupIds;
    groupJoinRequestsRef.current = groupJoinRequests;
    studentsRef.current = students;
    currentUserRef.current = currentUser;
    selectedPortalRef.current = selectedPortal;
    isAuthenticatedRef.current = isAuthenticated;
    unreadNotificationCountRef.current = unreadNotificationCount;
  }, [
    groups,
    joinedGroupIds,
    groupJoinRequests,
    students,
    currentUser,
    selectedPortal,
    isAuthenticated,
    unreadNotificationCount,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    root.style.backgroundColor = '';
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        if (
          type === 'error' &&
          prev.some((t) => t.type === 'error' && t.message === message)
        ) {
          return prev;
        }
        return [...prev, { id, message, type }];
      });
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast]
  );

  const pushActivity = useCallback(
    (type: ActivityItem['type'], title: string, detail: string) => {
      const item: ActivityItem = {
        id: `act-${Date.now()}`,
        type,
        title,
        detail,
        timestamp: 'Just now',
      };
      setRecentActivities((prev) => [item, ...prev.slice(0, 9)]);
    },
    []
  );

  const appendAuditLog = useCallback(
    (
      category: AuditLogCategory,
      action: string,
      target: string,
      actor?: { name: string; role: AuthUser['role'] | 'SYSTEM' }
    ) => {
      const entry: AuditLogItem = {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorName: actor?.name ?? currentUser.name,
        actorRole: actor?.role ?? currentUser.role,
        action,
        target,
        timestamp: formatTimestampNow(),
        category,
      };
      setAuditLogs((prev) => [entry, ...prev]);
    },
    [currentUser.name, currentUser.role]
  );

  // Permission helpers
  const hasPermission = useCallback(
    (permission: AdminPermission): boolean => {
      if (currentUser.role === 'SUPER_ADMIN') return true;
      if (currentUser.role !== 'ADMIN') return false;
      return currentUser.permissions?.includes(permission) ?? false;
    },
    [currentUser.permissions, currentUser.role]
  );

  const assertAdminPermission = useCallback(
    (permission: AdminPermission, actionLabel: string) => {
      if (currentUser.role === 'STUDENT') {
        const msg = `Access denied: Students cannot ${actionLabel}.`;
        addToast(msg, 'error');
        throw new Error(msg);
      }
      if (!hasPermission(permission)) {
        const msg = `Insufficient permissions (${permission}) to ${actionLabel}.`;
        addToast(msg, 'error');
        throw new Error(msg);
      }
    },
    [addToast, currentUser.role, hasPermission]
  );

  const assertSuperAdminOrPermission = useCallback(
    (actionLabel: string) => {
      if (currentUser.role !== 'SUPER_ADMIN' && !hasPermission('manage_admins')) {
        const msg = `Only a Super Admin or authorized Admin can ${actionLabel}.`;
        addToast(msg, 'error');
        throw new Error(msg);
      }
    },
    [addToast, currentUser.role, hasPermission]
  );

  // Hydrate workspace from /api/v1 backend when configured
  const hydrateAwsWorkspace = useCallback(
    async (user: AuthUser, idToken?: string) => {
      isHydratingWorkspaceRef.current = true;
      setIsHydratingWorkspace(true);
      try {
        const isAdminUser = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
        const [
          academicYearList,
          branchList,
          semesterList,
          subjectList,
          pyqList,
          resourceList,
          notesPoolList,
          groupList,
          joinedGroupList,
          tutorData,
        ] = await Promise.all([
          apiClient.listAcademicYears(idToken).catch(() => []),
          apiClient.listBranches(idToken),
          apiClient.listSemesters(idToken),
          apiClient.listSubjects(undefined, idToken),
          apiClient.listPyqs(undefined, idToken),
          apiClient.listResources(undefined, idToken),
          apiClient.listNotesPool(undefined, idToken).catch(() => []),
          apiClient.listGroups(undefined, idToken),
          apiClient.listJoinedGroups(idToken).catch(() => null),
          apiClient.listTutors(idToken),
        ]);

        setAcademicYears(academicYearList);
        setBranches(branchList);
        setSemesters(semesterList);
        setSubjects(subjectList);
        setPyqs(pyqList);
        setResources(resourceList);
        setNotesPool(notesPoolList);
        setGroups(groupList);
        const joinedIds = new Set<string>(
          groupList
            .filter((g) => g.isMember || g.memberIds.includes(user.id))
            .map((g) => g.id)
        );
        if (joinedGroupList) {
          joinedGroupList.forEach((g) => joinedIds.add(g.id));
        }
        setJoinedGroupIds(Array.from(joinedIds));
        setTutors(tutorData.tutors);
        const myTutor = tutorData.tutors.find((t) => t.studentId === user.id);
        if (myTutor) {
          user.tutorProfile = myTutor;
          user.isTutor = myTutor.isAvailable;
          setCurrentUser((prev) =>
            prev.id === user.id
              ? { ...prev, tutorProfile: myTutor, isTutor: myTutor.isAvailable }
              : prev
          );
        }
        if (tutorData.requests) {
          setTutoringRequests(tutorData.requests);
        } else {
          try {
            const reqs = await apiClient.listTutoringRequests(idToken);
            setTutoringRequests(reqs);
          } catch {
            setTutoringRequests([]);
          }
        }

        apiClient
          .listNotifications({ page: 1, limit: 20, isRead: 'all' }, idToken)
          .then((res) => {
            setNotifications(res.items);
            setNotificationPagination(res.pagination);
            setUnreadNotificationCount(res.unreadCount);
            setNotificationsError(null);
          })
          .catch(() => {
            setNotifications([]);
            setNotificationPagination({
              page: 1,
              limit: 20,
              total: 0,
              totalPages: 1,
            });
            setUnreadNotificationCount(0);
          });

        if (!isAdminUser) {
          apiClient
            .listMatchingRecommendations(idToken)
            .then((list) => setMatches(list))
            .catch(() => setMatches([]));
        }

        if (isAdminUser) {
          const adminTasks: Promise<void>[] = [];
          const ignoreForbidden = (err: unknown) => {
            if (err instanceof ApiClientError && err.status === 403) {
              return;
            }
            throw err;
          };

          if (
            user.role === 'SUPER_ADMIN' ||
            user.permissions?.includes('manage_students')
          ) {
            adminTasks.push(
              apiClient
                .listStudents(undefined, idToken)
                .then((list) => {
                  setStudentAccounts(list);
                  setStudents(list.map(studentAccountToPeerStudent));
                })
                .catch(ignoreForbidden)
            );
          } else {
            setStudentAccounts([]);
            setStudents([]);
          }

          if (user.role === 'SUPER_ADMIN') {
            adminTasks.push(
              apiClient
                .listAdmins(idToken)
                .then((list) => setAdminAccounts(list))
                .catch(ignoreForbidden)
            );
          } else {
            setAdminAccounts([]);
          }

          if (
            user.role === 'SUPER_ADMIN' ||
            user.permissions?.includes('view_audit_logs')
          ) {
            adminTasks.push(
              apiClient
                .listAuditLogs(idToken)
                .then((list) => setAuditLogs(list))
                .catch(ignoreForbidden)
            );
          } else {
            setAuditLogs([]);
          }

          await Promise.all(adminTasks);
        }
      } finally {
        isHydratingWorkspaceRef.current = false;
        setIsHydratingWorkspace(false);
      }
    },
    []
  );

  const oidcBearerToken = oidcAuth.user?.id_token ?? oidcAuth.user?.access_token ?? null;
  const oidcIsLoading = oidcAuth.isLoading;
  const oidcIsAuthenticated = oidcAuth.isAuthenticated;
  const oidcErrorMessage = oidcAuth.error?.message ?? null;
  const oidcEndSessionEndpoint = oidcAuth.settings?.metadata?.end_session_endpoint;
  const oidcSigninRedirect = oidcAuth.signinRedirect;
  const oidcSigninSilent = oidcAuth.signinSilent;
  const oidcRemoveUser = oidcAuth.removeUser;

  const oidcIsAuthenticatedRef = useRef(oidcIsAuthenticated);
  const oidcSigninSilentRef = useRef(oidcSigninSilent);
  const oidcRemoveUserRef = useRef(oidcRemoveUser);

  useLayoutEffect(() => {
    oidcIsAuthenticatedRef.current = oidcIsAuthenticated;
    oidcSigninSilentRef.current = oidcSigninSilent;
    oidcRemoveUserRef.current = oidcRemoveUser;
  }, [oidcIsAuthenticated, oidcRemoveUser, oidcSigninSilent]);

  const handleSessionExpired = useCallback(
    (error?: ApiClientError) => {
      if (isSandboxMode || sessionExpiredHandledRef.current) {
        return;
      }
      sessionExpiredHandledRef.current = true;

      const wasAuthenticated = isAuthenticatedRef.current;

      cognitoAuth.clearSession();
      writeSelectedPortalToStorage(null);
      setSelectedPortal(null);
      setSettledOidcToken(null);
      setPendingChallenge(null);
      setAccountDeactivatedMessage(null);
      setPortalUnauthorized(null);
      setIsAuthenticated(false);
      setCurrentUser(EMPTY_AUTH_USER);

      if (oidcIsAuthenticatedRef.current) {
        void oidcRemoveUserRef.current().catch(() => {});
      }

      const rawMessage = error?.message?.trim() ?? '';
      const message =
        rawMessage &&
        rawMessage !== 'HTTP_401' &&
        !rawMessage.startsWith('Request failed with status')
          ? rawMessage
          : 'Your session has expired. Please sign in again.';

      setAuthError(message);
      if (wasAuthenticated || error?.status === 401) {
        addToast(message, 'error');
      }
    },
    [addToast, isSandboxMode]
  );

  const handleForbiddenError = useCallback(
    (error: ApiClientError) => {
      if (isSandboxMode) {
        return;
      }
      const portalHint =
        selectedPortalRef.current ?? readSelectedPortalFromStorage();

      if (error.code === 'ACCOUNT_DEACTIVATED') {
        cognitoAuth.clearSession();
        if (oidcIsAuthenticatedRef.current) {
          void oidcRemoveUserRef.current().catch(() => {});
        }
        setAccountDeactivatedMessage(
          error.message || 'Your account has been deactivated by an administrator.'
        );
        setIsAuthenticated(false);
        setAuthError(
          error.message || 'Your account has been deactivated by an administrator.'
        );
        return;
      }

      if (error.code === 'PORTAL_UNAUTHORIZED') {
        if (!oidcIsAuthenticatedRef.current) {
          cognitoAuth.clearSession();
        }
        setPortalUnauthorized({
          requiredPortal: error.requiredPortal ?? portalHint ?? 'student',
          actualRole:
            error.actualRole ?? currentUserRef.current.role ?? 'STUDENT',
          message: error.message,
        });
        setAuthError(error.message);
        return;
      }

      // Feature-level 403: keep session intact and surface API error toast cleanly
      if (!isHydratingWorkspaceRef.current) {
        addToast(
          error.message || 'You do not have permission to perform this action.',
          'error'
        );
      }
    },
    [addToast, isSandboxMode]
  );

  useEffect(() => {
    if (isSandboxMode) {
      return;
    }

    const unregisterUnauthorized = registerUnauthorizedHandler(handleSessionExpired);
    const unregisterForbidden = registerForbiddenHandler(handleForbiddenError);
    const unregisterRefresh = setTokenRefreshHandler(async () => {
      const refreshedCognitoToken = await refreshStoredCognitoSession();
      if (refreshedCognitoToken) {
        return refreshedCognitoToken;
      }

      if (oidcIsAuthenticatedRef.current && oidcSigninSilentRef.current) {
        try {
          const refreshedUser = await oidcSigninSilentRef.current();
          const nextOidcToken =
            refreshedUser?.id_token ?? refreshedUser?.access_token ?? null;
          if (nextOidcToken) {
            cognitoAuth.setOidcBearerToken(nextOidcToken);
            return nextOidcToken;
          }
        } catch {
          return null;
        }
      }

      return null;
    });

    return () => {
      unregisterUnauthorized();
      unregisterForbidden();
      unregisterRefresh();
    };
  }, [handleForbiddenError, handleSessionExpired, isSandboxMode]);

  // Sync OIDC or local backend session on mount and after Cognito Authorization Code callback
  useEffect(() => {
    if (isSandboxMode || oidcIsLoading) {
      return;
    }

    let cancelled = false;
    async function restoreOrVerifySession() {
      await Promise.resolve();
      if (cancelled) return;

      if (oidcErrorMessage) {
        cognitoAuth.setOidcBearerToken(null);
        setSettledOidcToken(null);
        setAuthError(oidcErrorMessage);
        setIsAuthenticated(false);
        setAuthLoading(false);
        return;
      }

      const portalHint = readSelectedPortalFromStorage();

      if (oidcIsAuthenticated && oidcBearerToken) {
        cognitoAuth.setOidcBearerToken(oidcBearerToken);
      } else {
        cognitoAuth.setOidcBearerToken(null);
        setSettledOidcToken(null);
      }

      let activeToken = cognitoAuth.getActiveAuthToken();
      if (!activeToken && !oidcIsAuthenticated && hasStoredCognitoRefreshToken()) {
        const refreshedToken = await refreshStoredCognitoSession();
        if (cancelled) return;
        if (refreshedToken) {
          activeToken = refreshedToken;
        } else {
          handleSessionExpired(
            new ApiClientError(
              'Your session has expired. Please sign in again.',
              401,
              'SESSION_EXPIRED'
            )
          );
          setAuthLoading(false);
          return;
        }
      }

      if (!activeToken) {
        if (!cancelled) {
          setIsAuthenticated(false);
          setAuthLoading(false);
        }
        return;
      }

      if (!cancelled) {
        setAuthLoading(true);
      }

      try {
        const user = await apiClient.fetchMe(portalHint ?? undefined);
        if (user.status === 'Inactive') {
          cognitoAuth.clearSession();
          if (oidcIsAuthenticated) {
            void oidcRemoveUser().catch(() => {});
          }
          if (!cancelled) {
            setAccountDeactivatedMessage(
              'Your account has been deactivated by an administrator.'
            );
            setIsAuthenticated(false);
            setAuthError('Your account has been deactivated by an administrator.');
          }
          return;
        }

        if (portalHint && !isPortalRoleValid(portalHint, user.role)) {
          if (!oidcIsAuthenticated) {
            cognitoAuth.clearSession();
          }
          const msg = getPortalUnauthorizedMessage(portalHint);
          if (!cancelled) {
            setPortalUnauthorized({
              requiredPortal: portalHint,
              actualRole: user.role,
              message: msg,
            });
            setIsAuthenticated(false);
            setAuthError(msg);
          }
          return;
        }

        if (!cancelled) {
          sessionExpiredHandledRef.current = false;
          setCurrentUser(user);
          setIsAuthenticated(true);
          setAuthLoading(false);
          setPortalUnauthorized(null);
          setAccountDeactivatedMessage(null);
          setAuthError(null);
          void hydrateAwsWorkspace(user).catch((hydrateErr) => {
            console.warn('Background workspace hydration failed:', hydrateErr);
          });
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiClientError) {
          if (err.code === 'ACCOUNT_DEACTIVATED') {
            cognitoAuth.clearSession();
            if (oidcIsAuthenticated) {
              void oidcRemoveUser().catch(() => {});
            }
            setAccountDeactivatedMessage(err.message);
            setIsAuthenticated(false);
            setAuthError(err.message);
            return;
          }
          if (err.code === 'PORTAL_UNAUTHORIZED') {
            if (!oidcIsAuthenticated) {
              cognitoAuth.clearSession();
            }
            setPortalUnauthorized({
              requiredPortal: err.requiredPortal ?? portalHint ?? 'student',
              actualRole: err.actualRole ?? 'STUDENT',
              message: err.message,
            });
            setIsAuthenticated(false);
            setAuthError(err.message);
            return;
          }
        }
        cognitoAuth.clearSession();
        if (oidcIsAuthenticated) {
          void oidcRemoveUser().catch(() => {});
        }
        setIsAuthenticated(false);
        setAuthError(
          err instanceof ApiClientError && err.status === 401
            ? 'Your session has expired. Please sign in again.'
            : err instanceof Error
              ? err.message
              : 'Session expired.'
        );
      } finally {
        if (!cancelled) {
          if (oidcIsAuthenticated && oidcBearerToken) {
            setSettledOidcToken(oidcBearerToken);
          } else {
            setSettledOidcToken(null);
          }
          setAuthLoading(false);
        }
      }
    }

    void restoreOrVerifySession();
    return () => {
      cancelled = true;
    };
  }, [
    handleSessionExpired,
    hydrateAwsWorkspace,
    isSandboxMode,
    oidcBearerToken,
    oidcErrorMessage,
    oidcIsAuthenticated,
    oidcIsLoading,
    oidcRemoveUser,
  ]);

  const refreshWorkspaceData = useCallback(async () => {
    if (isSandboxMode) return;
    if (!cognitoAuth.getActiveAuthToken()) {
      const refreshed = await refreshStoredCognitoSession();
      if (!refreshed) return;
    }
    const portalHint = selectedPortal ?? readSelectedPortalFromStorage();
    const user = await apiClient.fetchMe(portalHint ?? undefined);
    await hydrateAwsWorkspace(user);
    setCurrentUser(user);
  }, [hydrateAwsWorkspace, isSandboxMode, selectedPortal]);

  // Auth Actions
  const clearAuthStatusErrors = useCallback(() => {
    setPortalUnauthorized(null);
    setAccountDeactivatedMessage(null);
    setAuthError(null);
  }, []);

  const startCognitoLogin = useCallback(
    async (portal: PortalType): Promise<void> => {
      clearAuthStatusErrors();
      setSelectedPortal(portal);
      writeSelectedPortalToStorage(portal);

      if (isSandboxMode) {
        const msg =
          'Backend API is not configured. Configure VITE_API_BASE_URL to use Cognito OIDC sign-in.';
        setAuthError(msg);
        addToast(msg, 'error');
        throw new Error(msg);
      }

      await oidcSigninRedirect({ extraQueryParams: {} });
    },
    [addToast, clearAuthStatusErrors, isSandboxMode, oidcSigninRedirect]
  );

  const loginWithCredentials = useCallback(
    async (
      portal: PortalType,
      identifier: string,
      password: string,
      rememberSession = false
    ): Promise<'AUTHENTICATED' | 'NEW_PASSWORD_REQUIRED'> => {
      clearAuthStatusErrors();
      setSelectedPortal(portal);
      writeSelectedPortalToStorage(portal);
      const trimmedId = identifier.trim();
      if (!trimmedId || !password) {
        const msg = 'Please enter your email / ID and password.';
        setAuthError(msg);
        addToast(msg, 'error');
        throw new Error(msg);
      }

      if (!isSandboxMode) {
        setAuthLoading(true);
        try {
          const result = await apiClient.localLogin(
            portal,
            trimmedId,
            password,
            rememberSession
          );
          if (result.status === 'NEW_PASSWORD_REQUIRED') {
            setPendingChallenge({
              challengeName: 'NEW_PASSWORD_REQUIRED',
              session: result.challengeToken,
              username: result.username,
              portal,
              rememberSession,
            });
            addToast(
              'First-time login detected. Set a new permanent password to continue.',
              'info'
            );
            return 'NEW_PASSWORD_REQUIRED';
          }

          const user = await apiClient.fetchMe(portal);
          if (!isPortalRoleValid(portal, user.role)) {
            cognitoAuth.clearSession();
            const msg = getPortalUnauthorizedMessage(portal);
            setPortalUnauthorized({
              requiredPortal: portal,
              actualRole: user.role,
              message: msg,
            });
            setAuthError(msg);
            addToast(msg, 'error');
            throw new Error(msg);
          }

          if (user.status === 'Inactive') {
            cognitoAuth.clearSession();
            const msg = 'Your account is currently deactivated. Contact an administrator.';
            setAccountDeactivatedMessage(msg);
            setAuthError(msg);
            addToast(msg, 'error');
            throw new Error(msg);
          }

          sessionExpiredHandledRef.current = false;
          setCurrentUser(user);
          setIsAuthenticated(true);
          setAuthLoading(false);
          setPendingChallenge(null);
          addToast(`Welcome back, ${user.name}.`, 'success');
          void hydrateAwsWorkspace(user).catch((hydrateErr) => {
            console.warn('Background workspace hydration failed:', hydrateErr);
          });
          return 'AUTHENTICATED';
        } catch (err) {
          if (err instanceof ApiClientError) {
            if (err.code === 'ACCOUNT_DEACTIVATED') {
              cognitoAuth.clearSession();
              setAccountDeactivatedMessage(err.message);
            } else if (err.code === 'PORTAL_UNAUTHORIZED') {
              cognitoAuth.clearSession();
              setPortalUnauthorized({
                requiredPortal: err.requiredPortal ?? portal,
                actualRole: err.actualRole ?? 'STUDENT',
                message: err.message,
              });
            }
          }
          const msg = err instanceof Error ? err.message : 'Sign in failed.';
          setAuthError(msg);
          addToast(msg, 'error');
          throw err;
        } finally {
          setAuthLoading(false);
        }
      }

      // Local Demo Sandbox credential lookup (only active when VITE_API_BASE_URL is unset)
      const normalized = trimmedId.toLowerCase();
      if (portal === 'admin' || portal === 'super_admin') {
        const matchedAdmin = adminAccounts.find(
          (a) =>
            (a.email.toLowerCase() === normalized ||
              a.adminId.toLowerCase() === normalized) &&
            isPortalRoleValid(portal, a.role)
        );
        if (!matchedAdmin) {
          const msg =
            'No matching administrator account found for this portal in the local sandbox.';
          setAuthError(msg);
          addToast(msg, 'error');
          throw new Error(msg);
        }
        if (matchedAdmin.status === 'Inactive') {
          const msg = 'This administrator account is inactive.';
          setAccountDeactivatedMessage(msg);
          setAuthError(msg);
          addToast(msg, 'error');
          throw new Error(msg);
        }
        if (matchedAdmin.status === 'PendingSetup') {
          setPendingChallenge({
            challengeName: 'NEW_PASSWORD_REQUIRED',
            session: `sandbox-challenge-${Date.now()}`,
            username: matchedAdmin.email,
            portal,
            rememberSession,
          });
          addToast(
            'First-time setup required. Please choose a new password.',
            'info'
          );
          return 'NEW_PASSWORD_REQUIRED';
        }
        const user = adminAccountToAuthUser(matchedAdmin);
        setCurrentUser(user);
        setIsAuthenticated(true);
        appendAuditLog('auth', 'Signed in to Admin Portal', user.memberId, {
          name: user.name,
          role: user.role,
        });
        addToast(`Signed in as ${user.name} (${user.role}).`, 'success');
        return 'AUTHENTICATED';
      }

      // Student Portal in Sandbox
      const matchedStudent = studentAccounts.find(
        (s) =>
          s.email.toLowerCase() === normalized ||
          s.studentId.toLowerCase() === normalized
      );
      if (!matchedStudent) {
        const msg =
          'No student account matched that email or Student ID in the local sandbox.';
        setAuthError(msg);
        addToast(msg, 'error');
        throw new Error(msg);
      }
      if (matchedStudent.status === 'Inactive') {
        const msg = 'This student account is inactive. Contact an administrator.';
        setAccountDeactivatedMessage(msg);
        setAuthError(msg);
        addToast(msg, 'error');
        throw new Error(msg);
      }
      if (matchedStudent.status === 'PendingSetup') {
        setPendingChallenge({
          challengeName: 'NEW_PASSWORD_REQUIRED',
          session: `sandbox-challenge-${Date.now()}`,
          username: matchedStudent.email,
          portal: 'student',
          rememberSession,
        });
        addToast(
          'First-time setup required. Please choose a new password.',
          'info'
        );
        return 'NEW_PASSWORD_REQUIRED';
      }

      const authUser = studentAccountToAuthUser(matchedStudent);
      setCurrentUser(authUser);
      setJoinedGroupIds(
        groups.filter((g) => g.memberIds.includes(authUser.id)).map((g) => g.id)
      );
      setIsAuthenticated(true);
      addToast(`Signed in as ${authUser.name}.`, 'success');
      return 'AUTHENTICATED';
    },
    [
      addToast,
      adminAccounts,
      appendAuditLog,
      clearAuthStatusErrors,
      groups,
      hydrateAwsWorkspace,
      isSandboxMode,
      studentAccounts,
    ]
  );

  const completeNewPasswordChallenge = useCallback(
    async (newPassword: string) => {
      if (!pendingChallenge) {
        throw new Error('No active password setup challenge.');
      }
      clearAuthStatusErrors();

      if (!isSandboxMode) {
        setAuthLoading(true);
        try {
          await apiClient.completeLocalNewPassword(
            pendingChallenge.session,
            newPassword,
            pendingChallenge.portal,
            pendingChallenge.rememberSession
          );
          const user = await apiClient.fetchMe(pendingChallenge.portal);
          if (!isPortalRoleValid(pendingChallenge.portal, user.role)) {
            cognitoAuth.clearSession();
            const msg = getPortalUnauthorizedMessage(pendingChallenge.portal);
            setPortalUnauthorized({
              requiredPortal: pendingChallenge.portal,
              actualRole: user.role,
              message: msg,
            });
            throw new Error(msg);
          }
          if (user.status === 'Inactive') {
            cognitoAuth.clearSession();
            const msg = 'Your account is currently deactivated. Contact an administrator.';
            setAccountDeactivatedMessage(msg);
            throw new Error(msg);
          }
          sessionExpiredHandledRef.current = false;
          setCurrentUser(user);
          setIsAuthenticated(true);
          setAuthLoading(false);
          setPendingChallenge(null);
          addToast('Password updated and workspace unlocked.', 'success');
          void hydrateAwsWorkspace(user).catch((hydrateErr) => {
            console.warn('Background workspace hydration failed:', hydrateErr);
          });
        } catch (err) {
          if (err instanceof ApiClientError) {
            if (err.code === 'ACCOUNT_DEACTIVATED') {
              cognitoAuth.clearSession();
              setAccountDeactivatedMessage(err.message);
            } else if (err.code === 'PORTAL_UNAUTHORIZED') {
              cognitoAuth.clearSession();
              setPortalUnauthorized({
                requiredPortal: err.requiredPortal ?? pendingChallenge.portal,
                actualRole: err.actualRole ?? 'STUDENT',
                message: err.message,
              });
            }
          }
          const msg =
            err instanceof Error ? err.message : 'Unable to complete password setup.';
          setAuthError(msg);
          addToast(msg, 'error');
          throw err;
        } finally {
          setAuthLoading(false);
        }
        return;
      }

      // Sandbox challenge completion
      if (newPassword.trim().length < 8) {
        const msg = 'Password must be at least 8 characters.';
        setAuthError(msg);
        addToast(msg, 'error');
        throw new Error(msg);
      }

      const targetEmail = pendingChallenge.username.toLowerCase();
      if (
        pendingChallenge.portal === 'admin' ||
        pendingChallenge.portal === 'super_admin'
      ) {
        const admin = adminAccounts.find((a) => a.email.toLowerCase() === targetEmail);
        if (!admin) throw new Error('Admin account not found.');
        const updated: AdminAccount = { ...admin, status: 'Active' };
        setAdminAccounts((prev) =>
          prev.map((a) => (a.id === updated.id ? updated : a))
        );
        const user = adminAccountToAuthUser(updated);
        setCurrentUser(user);
        setIsAuthenticated(true);
        setPendingChallenge(null);
        appendAuditLog('auth', 'Completed first-time password setup', user.memberId, {
          name: user.name,
          role: user.role,
        });
        addToast('Admin password configured. Signed in.', 'success');
        return;
      }

      const stu = studentAccounts.find((s) => s.email.toLowerCase() === targetEmail);
      if (!stu) throw new Error('Student account not found.');
      const updatedStu: StudentAccount = { ...stu, status: 'Active' };
      setStudentAccounts((prev) =>
        prev.map((s) => (s.id === updatedStu.id ? updatedStu : s))
      );
      setStudents((prev) =>
        prev.map((s) =>
          s.id === updatedStu.id ? studentAccountToPeerStudent(updatedStu) : s
        )
      );
      const authUser = studentAccountToAuthUser(updatedStu);
      setCurrentUser(authUser);
      setIsAuthenticated(true);
      setPendingChallenge(null);
      appendAuditLog('auth', 'Student activated account', authUser.memberId, {
        name: authUser.name,
        role: 'STUDENT',
      });
      addToast('Account activated. Welcome to EduDrishti!', 'success');
    },
    [
      addToast,
      adminAccounts,
      appendAuditLog,
      clearAuthStatusErrors,
      hydrateAwsWorkspace,
      isSandboxMode,
      pendingChallenge,
      studentAccounts,
    ]
  );

  const cancelPendingChallenge = useCallback(() => {
    setPendingChallenge(null);
    setAuthError(null);
  }, []);

  const loginAsStudent = useCallback(
    (studentId?: string) => {
      if (!isSandboxMode) {
        const msg =
          'Demo quick-login is disabled when backend authentication is configured.';
        addToast(msg, 'error');
        throw new Error(msg);
      }
      const target =
        (studentId
          ? studentAccounts.find((s) => s.id === studentId || s.studentId === studentId)
          : studentAccounts.find((s) => s.id === 'stu-00')) ??
        studentAccounts.find((s) => s.status === 'Active');

      if (!target) {
        addToast('No active demo student account available.', 'error');
        return;
      }

      const authUser = studentAccountToAuthUser(target);
      setCurrentUser(authUser);
      setJoinedGroupIds(
        groups.filter((g) => g.memberIds.includes(authUser.id)).map((g) => g.id)
      );
      setPendingChallenge(null);
      setAuthError(null);
      setIsAuthenticated(true);
      addToast(`Sandbox: Signed in as ${authUser.name} (${authUser.memberId}).`, 'success');
    },
    [addToast, groups, isSandboxMode, studentAccounts]
  );

  const loginAsAdmin = useCallback(
    (roleOrAdminId: 'SUPER_ADMIN' | 'ADMIN' | string = 'SUPER_ADMIN') => {
      if (!isSandboxMode) {
        const msg =
          'Demo quick-login is disabled when backend authentication is configured.';
        addToast(msg, 'error');
        throw new Error(msg);
      }
      const target =
        adminAccounts.find(
          (a) =>
            a.status === 'Active' &&
            (a.id === roleOrAdminId ||
              a.adminId === roleOrAdminId ||
              a.role === roleOrAdminId)
        ) ??
        adminAccounts.find((a) => a.status === 'Active') ??
        null;

      const user = target ? adminAccountToAuthUser(target) : DEFAULT_ADMIN_USER;
      setCurrentUser(user);
      setPendingChallenge(null);
      setAuthError(null);
      setIsAuthenticated(true);
      appendAuditLog('auth', 'Sandbox quick sign-in', user.memberId, {
        name: user.name,
        role: user.role,
      });
      addToast(`Sandbox: Signed in as ${user.name} (${user.role}).`, 'success');
    },
    [addToast, adminAccounts, appendAuditLog, isSandboxMode]
  );

  const requestPasswordReset = useCallback(
    async (email: string) => {
      if (!isSandboxMode) {
        await cognitoAuth.forgotPassword(email);
        addToast(
          `Verification code sent to ${email.trim()} via Amazon Cognito.`,
          'success'
        );
        return;
      }
      addToast(
        `Sandbox: Simulated Cognito password reset code sent to ${email.trim()}.`,
        'info'
      );
    },
    [addToast, isSandboxMode]
  );

  const confirmPasswordReset = useCallback(
    async (email: string, code: string, newPassword: string) => {
      if (!isSandboxMode) {
        await cognitoAuth.confirmForgotPassword(email, code, newPassword);
        addToast('Password reset successful. Sign in with your new password.', 'success');
        return;
      }
      if (!code.trim() || newPassword.trim().length < 8) {
        throw new Error('Verification code and an 8+ character password are required.');
      }
      addToast('Sandbox: Password reset confirmed.', 'success');
    },
    [addToast, isSandboxMode]
  );

  const changeMyPassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      if (!isSandboxMode) {
        if (cognitoAuth.getLocalAuthToken()) {
          await apiClient.changeLocalPassword(oldPassword, newPassword);
          addToast('Password updated successfully.', 'success');
          return;
        }
        const cognitoAccessToken =
          cognitoAuth.getStoredSession()?.accessToken ?? oidcAuth.user?.access_token;
        if (!cognitoAccessToken) {
          throw new Error('Active authenticated session required to change password.');
        }
        await cognitoAuth.changePassword(cognitoAccessToken, oldPassword, newPassword);
        addToast('Password changed successfully in Amazon Cognito.', 'success');
        return;
      }
      if (!oldPassword || newPassword.trim().length < 8) {
        throw new Error('Enter your current password and an 8+ character new password.');
      }
      appendAuditLog('auth', 'Updated account password', currentUser.memberId);
      addToast('Sandbox: Password updated.', 'success');
    },
    [addToast, appendAuditLog, currentUser.memberId, isSandboxMode, oidcAuth.user]
  );

  const logout = useCallback(() => {
    const wasOidcAuthenticated = oidcIsAuthenticated;
    void apiClient.logoutBackend().catch(() => {});
    cognitoAuth.clearSession();
    writeSelectedPortalToStorage(null);
    setSelectedPortal(null);
    setSettledOidcToken(null);
    setAccountDeactivatedMessage(null);
    setPortalUnauthorized(null);
    setIsAuthenticated(false);
    setPendingChallenge(null);
    setAuthError(null);
    if (!isSandboxMode) {
      setCurrentUser(EMPTY_AUTH_USER);
      setNotifications([]);
      setUnreadNotificationCount(0);
      setNotificationsError(null);
      setNotificationPagination({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      });
    }
    addToast('You have been signed out.', 'info');

    if (wasOidcAuthenticated && typeof window !== 'undefined') {
      const rawDomain = awsEnvConfig.cognitoDomain.trim().replace(/\/+$/, '');
      const normalizedDomain = rawDomain
        ? /^https?:\/\//i.test(rawDomain)
          ? rawDomain
          : `https://${rawDomain}`
        : '';
      const metadataLogoutEndpoint =
        typeof oidcEndSessionEndpoint === 'string'
          ? oidcEndSessionEndpoint.trim().replace(/\/+$/, '')
          : '';
      const defaultCognitoDomain =
        awsEnvConfig.cognitoUserPoolId === 'us-east-1_blt6qzv6M'
          ? 'https://us-east-1blt6qzv6m.auth.us-east-1.amazoncognito.com'
          : '';
      const cognitoLogoutEndpoint = normalizedDomain
        ? `${normalizedDomain}/logout`
        : metadataLogoutEndpoint ||
          (defaultCognitoDomain ? `${defaultCognitoDomain}/logout` : '');

      if (cognitoLogoutEndpoint) {
        const logoutUri = encodeURIComponent(
          cognitoAuthConfig.post_logout_redirect_uri ?? window.location.origin
        );
        const clientId = encodeURIComponent(awsEnvConfig.cognitoClientId);
        const separator = cognitoLogoutEndpoint.includes('?') ? '&' : '?';
        const targetLogoutUrl = `${cognitoLogoutEndpoint}${separator}client_id=${clientId}&logout_uri=${logoutUri}`;
        void oidcRemoveUser()
          .catch(() => {})
          .finally(() => {
            window.location.assign(targetLogoutUrl);
          });
        return;
      }
    }

    void oidcRemoveUser().catch(() => {});
  }, [
    addToast,
    isSandboxMode,
    oidcEndSessionEndpoint,
    oidcIsAuthenticated,
    oidcRemoveUser,
  ]);

  // Legacy login/register compatibility
  const login = useCallback(
    (email: string, password: string) => {
      if (!isSandboxMode) {
        void loginWithCredentials('student', email, password, false).catch(() => {});
        return;
      }
      const trimmed = email.trim().toLowerCase();
      const matchedAdmin = adminAccounts.find(
        (a) => a.email.toLowerCase() === trimmed || a.adminId.toLowerCase() === trimmed
      );
      if (matchedAdmin) {
        loginAsAdmin(matchedAdmin.id);
        return;
      }
      const matchedStu = studentAccounts.find(
        (s) => s.email.toLowerCase() === trimmed || s.studentId.toLowerCase() === trimmed
      );
      if (matchedStu) {
        loginAsStudent(matchedStu.id);
        return;
      }
      loginAsStudent('stu-00');
    },
    [adminAccounts, isSandboxMode, loginAsAdmin, loginAsStudent, loginWithCredentials, studentAccounts]
  );

  const register = useCallback((data: RegisterPayload) => {
    void data;
    throw new Error('Public registration is disabled.');
  }, []);

  // Restricted Student Profile Self-Update
  const updateStudentProfileSelf = useCallback(
    async (updates: StudentProfileSelfUpdatePayload): Promise<AuthUser> => {
      const sanitized: StudentProfileSelfUpdatePayload = {
        ...(updates.bio !== undefined ? { bio: updates.bio } : {}),
        ...(updates.studyMode !== undefined ? { studyMode: updates.studyMode } : {}),
        ...(updates.availabilitySlots !== undefined
          ? { availabilitySlots: updates.availabilitySlots }
          : {}),
        ...(updates.skills !== undefined ? { skills: updates.skills } : {}),
        ...(updates.studyPreferences !== undefined
          ? { studyPreferences: updates.studyPreferences }
          : {}),
        ...(updates.notificationsEnabled !== undefined
          ? { notificationsEnabled: updates.notificationsEnabled }
          : {}),
        ...(updates.emailDigestEnabled !== undefined
          ? { emailDigestEnabled: updates.emailDigestEnabled }
          : {}),
      };

      if (!isSandboxMode) {
        const updatedUser = await apiClient.updateMyProfile(sanitized);
        setCurrentUser((prev) => ({
          ...updatedUser,
          isTutor: updatedUser.tutorProfile ? updatedUser.isTutor : prev.isTutor,
          tutorProfile: updatedUser.tutorProfile ?? prev.tutorProfile,
        }));
        addToast('Profile preferences saved.', 'success');
        return updatedUser;
      }

      let nextUser: AuthUser = currentUser;
      setCurrentUser((prev) => {
        nextUser = {
          ...prev,
          ...sanitized,
        };
        return nextUser;
      });
      setStudentAccounts((list) =>
        list.map((s) =>
          s.id === currentUser.id
            ? {
                ...s,
                bio: sanitized.bio ?? s.bio,
                studyMode: sanitized.studyMode ?? s.studyMode,
                availabilitySlots: sanitized.availabilitySlots ?? s.availabilitySlots,
                skills: sanitized.skills ?? s.skills,
                studyPreferences: sanitized.studyPreferences ?? s.studyPreferences,
              }
            : s
        )
      );
      setStudents((list) =>
        list.map((s) =>
          s.id === currentUser.id
            ? {
                ...s,
                bio: sanitized.bio ?? s.bio,
                studyMode: sanitized.studyMode ?? s.studyMode,
                availabilitySlots: sanitized.availabilitySlots ?? s.availabilitySlots,
                skills: sanitized.skills ?? s.skills,
                studyPreferences: sanitized.studyPreferences ?? s.studyPreferences,
              }
            : s
        )
      );
      addToast('Profile preferences saved.', 'success');
      return nextUser;
    },
    [addToast, currentUser, isSandboxMode]
  );

  const updateProfile = useCallback(
    (updates: Partial<AuthUser>) => {
      if (currentUser.role === 'STUDENT') {
        void updateStudentProfileSelf({
          bio: updates.bio,
          studyMode: updates.studyMode,
          availabilitySlots: updates.availabilitySlots,
          skills: updates.skills,
          studyPreferences: updates.studyPreferences,
          notificationsEnabled: updates.notificationsEnabled,
          emailDigestEnabled: updates.emailDigestEnabled,
        });
        return;
      }

      // Admins can update display name / notification preferences locally
      setCurrentUser((prev) => {
        const nextName = updates.name ?? prev.name;
        return {
          ...prev,
          name: nextName,
          avatarInitials: updates.name ? getInitials(nextName) : prev.avatarInitials,
          notificationsEnabled:
            updates.notificationsEnabled ?? prev.notificationsEnabled,
          emailDigestEnabled: updates.emailDigestEnabled ?? prev.emailDigestEnabled,
        };
      });
      addToast('Account preferences updated.', 'success');
    },
    [addToast, currentUser.role, updateStudentProfileSelf]
  );

  // Admin: Student Accounts CRUD
  const createStudentAccount = useCallback(
    async (payload: CreateStudentAccountPayload): Promise<StudentAccount> => {
      assertAdminPermission('manage_students', 'provision student accounts');

      if (!isSandboxMode) {
        const res = await apiClient.createStudent(payload);
        setStudentAccounts((prev) => [res.student, ...prev]);
        setStudents((prev) => [studentAccountToPeerStudent(res.student), ...prev]);
        addToast(
          res.message || `Provisioned student ${res.student.name}.`,
          'success'
        );
        return res.student;
      }

      const duplicate = studentAccounts.some(
        (s) =>
          s.email.toLowerCase() === payload.email.trim().toLowerCase() ||
          s.studentId.toLowerCase() === payload.studentId.trim().toLowerCase()
      );
      if (duplicate) {
        const msg = 'A student with that email or Student ID already exists.';
        addToast(msg, 'error');
        throw new Error(msg);
      }

      const created: StudentAccount = {
        id: `stu-${Date.now()}`,
        name: payload.name.trim(),
        studentId: payload.studentId.trim().toUpperCase(),
        email: payload.email.trim().toLowerCase(),
        avatarInitials: getInitials(payload.name),
        branch: payload.branch,
        semester: payload.semester,
        academicYear: payload.academicYear || '2025-26',
        status: payload.status ?? 'PendingSetup',
        bio:
          payload.bio?.trim() ||
          `Student in ${payload.branch} Semester ${payload.semester}.`,
        subjects: payload.subjects ?? [],
        skills: payload.skills ?? [],
        studyPreferences: ['Peer Discussions'],
        studyMode: payload.studyMode ?? 'Hybrid',
        availabilitySlots: payload.availabilitySlots ?? [],
        isTutor: Boolean(payload.isTutor),
        createdAt: new Date().toISOString(),
      };

      setStudentAccounts((prev) => [created, ...prev]);
      setStudents((prev) => [studentAccountToPeerStudent(created), ...prev]);
      appendAuditLog(
        'student',
        'Provisioned student account',
        `${created.name} (${created.studentId})`
      );
      addToast(
        `Student ${created.name} provisioned${payload.sendInviteEmail ? ' (sandbox invite simulated)' : ''}.`,
        'success'
      );
      return created;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, studentAccounts]
  );

  const updateStudentAccount = useCallback(
    async (
      id: string,
      payload: UpdateStudentAccountPayload
    ): Promise<StudentAccount> => {
      assertAdminPermission('manage_students', 'edit student accounts');

      if (!isSandboxMode) {
        const updated = await apiClient.updateStudent(id, payload);
        setStudentAccounts((prev) =>
          prev.map((s) => (s.id === id ? updated : s))
        );
        setStudents((prev) =>
          prev.map((s) => (s.id === id ? studentAccountToPeerStudent(updated) : s))
        );
        addToast(`Updated ${updated.name}.`, 'success');
        return updated;
      }

      let updatedRecord: StudentAccount | undefined;
      setStudentAccounts((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          const nextName = payload.name ?? s.name;
          updatedRecord = {
            ...s,
            ...payload,
            name: nextName,
            avatarInitials: payload.name ? getInitials(nextName) : s.avatarInitials,
          };
          return updatedRecord;
        })
      );

      if (!updatedRecord) {
        throw new Error('Student account not found.');
      }

      const finalStudent = updatedRecord;
      setStudents((prev) =>
        prev.map((s) =>
          s.id === id ? studentAccountToPeerStudent(finalStudent) : s
        )
      );
      appendAuditLog(
        'student',
        'Updated student record',
        `${finalStudent.name} (${finalStudent.studentId})`
      );
      addToast(`Student ${finalStudent.name} updated.`, 'success');
      return finalStudent;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const toggleStudentStatus = useCallback(
    async (id: string, nextStatus?: AccountStatus): Promise<StudentAccount> => {
      assertAdminPermission('manage_students', 'change student status');
      const existing = studentAccounts.find((s) => s.id === id);
      if (!existing) {
        throw new Error('Student account not found.');
      }
      const targetStatus: AccountStatus =
        nextStatus ?? (existing.status === 'Inactive' ? 'Active' : 'Inactive');

      if (!isSandboxMode) {
        const updated = await apiClient.toggleStudentStatus(id, targetStatus);
        setStudentAccounts((prev) => prev.map((s) => (s.id === id ? updated : s)));
        setStudents((prev) =>
          prev.map((s) => (s.id === id ? studentAccountToPeerStudent(updated) : s))
        );
        addToast(`${updated.name} marked ${updated.status}.`, 'info');
        return updated;
      }

      const updated: StudentAccount = { ...existing, status: targetStatus };
      setStudentAccounts((prev) => prev.map((s) => (s.id === id ? updated : s)));
      setStudents((prev) =>
        prev.map((s) => (s.id === id ? studentAccountToPeerStudent(updated) : s))
      );
      appendAuditLog(
        'student',
        `Set student status to ${targetStatus}`,
        `${updated.name} (${updated.studentId})`
      );
      addToast(`${updated.name} is now ${targetStatus}.`, 'info');
      return updated;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, studentAccounts]
  );

  // Admin: Admin Accounts CRUD (SUPER_ADMIN / manage_admins + last active Super Admin guard)
  const createAdminAccount = useCallback(
    async (payload: CreateAdminAccountPayload): Promise<AdminAccount> => {
      assertSuperAdminOrPermission('create admin accounts');
      if (payload.role === 'SUPER_ADMIN' && currentUser.role !== 'SUPER_ADMIN') {
        const msg = 'Only an existing Super Admin can create another Super Admin.';
        addToast(msg, 'error');
        throw new Error(msg);
      }

      if (!isSandboxMode) {
        const created = await apiClient.createAdmin(payload);
        setAdminAccounts((prev) => [created, ...prev]);
        addToast(`Admin ${created.name} created.`, 'success');
        return created;
      }

      const duplicate = adminAccounts.some(
        (a) =>
          a.email.toLowerCase() === payload.email.trim().toLowerCase() ||
          a.adminId.toLowerCase() === payload.adminId.trim().toLowerCase()
      );
      if (duplicate) {
        const msg = 'An admin with that email or Admin ID already exists.';
        addToast(msg, 'error');
        throw new Error(msg);
      }

      const created: AdminAccount = {
        id: `adm-${Date.now()}`,
        name: payload.name.trim(),
        adminId: payload.adminId.trim().toUpperCase(),
        email: payload.email.trim().toLowerCase(),
        avatarInitials: getInitials(payload.name),
        role: payload.role,
        permissions:
          payload.role === 'SUPER_ADMIN'
            ? [
                'manage_students',
                'manage_admins',
                'manage_pyqs',
                'manage_resources',
                'manage_academics',
                'view_audit_logs',
              ]
            : payload.permissions,
        status: payload.status ?? 'Active',
        createdAt: new Date().toISOString(),
      };

      setAdminAccounts((prev) => [created, ...prev]);
      appendAuditLog(
        'admin',
        `Created ${created.role} account`,
        `${created.name} (${created.adminId})`
      );
      addToast(`Admin ${created.name} added.`, 'success');
      return created;
    },
    [
      addToast,
      adminAccounts,
      appendAuditLog,
      assertSuperAdminOrPermission,
      currentUser.role,
      isSandboxMode,
    ]
  );

  const updateAdminAccount = useCallback(
    async (
      id: string,
      payload: UpdateAdminAccountPayload
    ): Promise<AdminAccount> => {
      assertSuperAdminOrPermission('modify admin accounts');

      const existing = adminAccounts.find((a) => a.id === id);
      if (existing) {
        const activeSuperAdmins = adminAccounts.filter(
          (a) => a.role === 'SUPER_ADMIN' && a.status === 'Active'
        );
        const wouldDemote =
          existing.role === 'SUPER_ADMIN' && payload.role === 'ADMIN';
        const wouldDeactivate =
          existing.role === 'SUPER_ADMIN' &&
          existing.status === 'Active' &&
          payload.status === 'Inactive';

        if (
          (wouldDemote || wouldDeactivate) &&
          activeSuperAdmins.length <= 1 &&
          activeSuperAdmins[0]?.id === existing.id
        ) {
          const msg =
            'Cannot demote or deactivate the last active Super Admin account.';
          addToast(msg, 'error');
          throw new Error(msg);
        }
      }

      if (!isSandboxMode) {
        const updated = await apiClient.updateAdmin(id, payload);
        setAdminAccounts((prev) => prev.map((a) => (a.id === id ? updated : a)));
        addToast(`Updated admin ${updated.name}.`, 'success');
        return updated;
      }

      if (!existing) {
        throw new Error('Admin account not found.');
      }

      const nextName = payload.name ?? existing.name;
      const updated: AdminAccount = {
        ...existing,
        ...payload,
        name: nextName,
        avatarInitials: payload.name
          ? getInitials(nextName)
          : existing.avatarInitials,
      };
      setAdminAccounts((prev) => prev.map((a) => (a.id === id ? updated : a)));
      appendAuditLog(
        'admin',
        'Updated admin permissions/profile',
        `${updated.name} (${updated.adminId})`
      );
      addToast(`Admin ${updated.name} updated.`, 'success');
      return updated;
    },
    [
      addToast,
      adminAccounts,
      appendAuditLog,
      assertSuperAdminOrPermission,
      isSandboxMode,
    ]
  );

  const toggleAdminStatus = useCallback(
    async (id: string, nextStatus?: AccountStatus): Promise<AdminAccount> => {
      assertSuperAdminOrPermission('toggle admin status');
      const existing = adminAccounts.find((a) => a.id === id);
      if (!existing) {
        throw new Error('Admin account not found.');
      }

      const targetStatus: AccountStatus =
        nextStatus ?? (existing.status === 'Inactive' ? 'Active' : 'Inactive');

      if (existing.role === 'SUPER_ADMIN' && targetStatus === 'Inactive') {
        const activeSuperAdmins = adminAccounts.filter(
          (a) => a.role === 'SUPER_ADMIN' && a.status === 'Active'
        );
        if (
          activeSuperAdmins.length <= 1 &&
          activeSuperAdmins[0]?.id === existing.id
        ) {
          const msg =
            'Cannot deactivate the last active Super Admin account.';
          addToast(msg, 'error');
          throw new Error(msg);
        }
      }

      if (!isSandboxMode) {
        const updated = await apiClient.toggleAdminStatus(id, targetStatus);
        setAdminAccounts((prev) => prev.map((a) => (a.id === id ? updated : a)));
        addToast(`${updated.name} marked ${updated.status}.`, 'info');
        return updated;
      }

      const updated: AdminAccount = { ...existing, status: targetStatus };
      setAdminAccounts((prev) => prev.map((a) => (a.id === id ? updated : a)));
      appendAuditLog(
        'admin',
        `Set admin status to ${targetStatus}`,
        `${updated.name} (${updated.adminId})`
      );
      addToast(`${updated.name} is now ${targetStatus}.`, 'info');
      return updated;
    },
    [
      addToast,
      adminAccounts,
      appendAuditLog,
      assertSuperAdminOrPermission,
      isSandboxMode,
    ]
  );

  // Academics CRUD: Academic Years
  const createAcademicYear = useCallback(
    async (payload: CreateAcademicYearPayload): Promise<AcademicYearItem> => {
      assertAdminPermission('manage_academics', 'create academic years');

      if (!isSandboxMode) {
        const created = await apiClient.createAcademicYear(payload);
        setAcademicYears((prev) => [created, ...prev]);
        addToast(`Academic year ${created.label} created.`, 'success');
        return created;
      }

      const created: AcademicYearItem = {
        id: `ay-${Date.now()}`,
        label: payload.label.trim(),
        isCurrent: Boolean(payload.isCurrent),
        isActive: payload.isActive ?? true,
      };
      setAcademicYears((prev) => [created, ...prev]);
      appendAuditLog('academic', 'Created academic year', created.label);
      addToast(`Academic year ${created.label} created.`, 'success');
      return created;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const updateAcademicYear = useCallback(
    async (
      id: string,
      updates: Partial<AcademicYearItem>
    ): Promise<AcademicYearItem> => {
      assertAdminPermission('manage_academics', 'update academic years');

      if (!isSandboxMode) {
        const updated = await apiClient.updateAcademicYear(id, updates);
        setAcademicYears((prev) =>
          prev.map((ay) => (ay.id === id ? updated : ay))
        );
        addToast(`Academic year ${updated.label} updated.`, 'success');
        return updated;
      }

      let updatedItem: AcademicYearItem | undefined;
      setAcademicYears((prev) =>
        prev.map((ay) => {
          if (ay.id !== id) return ay;
          updatedItem = { ...ay, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('Academic year not found.');
      appendAuditLog('academic', 'Updated academic year', updatedItem.label);
      addToast(`Academic year ${updatedItem.label} updated.`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deleteAcademicYear = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_academics', 'delete academic years');
      const target = academicYears.find((ay) => ay.id === id);

      if (!isSandboxMode) {
        await apiClient.deleteAcademicYear(id);
        setAcademicYears((prev) => prev.filter((ay) => ay.id !== id));
        addToast('Academic year removed.', 'info');
        return;
      }

      setAcademicYears((prev) => prev.filter((ay) => ay.id !== id));
      if (target) {
        appendAuditLog('academic', 'Removed academic year', target.label);
      }
      addToast('Academic year removed.', 'info');
    },
    [academicYears, addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  // Academics CRUD: Branches
  const createBranch = useCallback(
    async (payload: CreateBranchPayload): Promise<BranchItem> => {
      assertAdminPermission('manage_academics', 'create branches');

      if (!isSandboxMode) {
        const created = await apiClient.createBranch(payload);
        setBranches((prev) => [...prev, created]);
        addToast(`Branch ${created.code} created.`, 'success');
        return created;
      }

      const created: BranchItem = {
        id: `br-${Date.now()}`,
        code: payload.code.trim(),
        name: payload.name.trim(),
        departmentHead: payload.departmentHead?.trim(),
        isActive: payload.isActive ?? true,
      };
      setBranches((prev) => [...prev, created]);
      appendAuditLog('academic', 'Created branch', `${created.code} · ${created.name}`);
      addToast(`Branch ${created.code} created.`, 'success');
      return created;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const updateBranch = useCallback(
    async (id: string, updates: Partial<BranchItem>): Promise<BranchItem> => {
      assertAdminPermission('manage_academics', 'update branches');

      if (!isSandboxMode) {
        const updated = await apiClient.updateBranch(id, updates);
        setBranches((prev) => prev.map((b) => (b.id === id ? updated : b)));
        addToast(`Branch ${updated.code} updated.`, 'success');
        return updated;
      }

      let updatedItem: BranchItem | undefined;
      setBranches((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          updatedItem = { ...b, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('Branch not found.');
      appendAuditLog('academic', 'Updated branch', `${updatedItem.code} · ${updatedItem.name}`);
      addToast(`Branch ${updatedItem.code} updated.`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deleteBranch = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_academics', 'delete branches');
      const target = branches.find((b) => b.id === id);

      if (!isSandboxMode) {
        await apiClient.deleteBranch(id);
        setBranches((prev) => prev.filter((b) => b.id !== id));
        addToast('Branch removed.', 'info');
        return;
      }

      setBranches((prev) => prev.filter((b) => b.id !== id));
      if (target) {
        appendAuditLog('academic', 'Removed branch', `${target.code} · ${target.name}`);
      }
      addToast('Branch removed.', 'info');
    },
    [addToast, appendAuditLog, assertAdminPermission, branches, isSandboxMode]
  );

  // Academics CRUD: Semesters
  const createSemester = useCallback(
    async (payload: CreateSemesterPayload): Promise<SemesterItem> => {
      assertAdminPermission('manage_academics', 'create semesters');

      if (!isSandboxMode) {
        const created = await apiClient.createSemester(payload);
        setSemesters((prev) => [...prev, created]);
        addToast(`${created.label} added.`, 'success');
        return created;
      }

      const created: SemesterItem = {
        id: `sem-${Date.now()}`,
        number: payload.number,
        label: payload.label.trim() || `Semester ${payload.number}`,
        academicYear: payload.academicYear.trim() || '2025-26',
        isAvailable: payload.isAvailable ?? true,
      };
      setSemesters((prev) =>
        [...prev, created].sort((a, b) => a.number - b.number)
      );
      appendAuditLog('academic', 'Created semester', `${created.label} (${created.academicYear})`);
      addToast(`${created.label} added.`, 'success');
      return created;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const updateSemester = useCallback(
    async (
      id: string,
      updates: Partial<SemesterItem>
    ): Promise<SemesterItem> => {
      assertAdminPermission('manage_academics', 'update semesters');

      if (!isSandboxMode) {
        const updated = await apiClient.updateSemester(id, updates);
        setSemesters((prev) => prev.map((s) => (s.id === id ? updated : s)));
        addToast(`${updated.label} updated.`, 'success');
        return updated;
      }

      let updatedItem: SemesterItem | undefined;
      setSemesters((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          updatedItem = { ...s, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('Semester not found.');
      appendAuditLog('academic', 'Updated semester', updatedItem.label);
      addToast(`${updatedItem.label} updated.`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deleteSemester = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_academics', 'delete semesters');
      const target = semesters.find((s) => s.id === id);

      if (!isSandboxMode) {
        await apiClient.deleteSemester(id);
        setSemesters((prev) => prev.filter((s) => s.id !== id));
        addToast('Semester removed.', 'info');
        return;
      }

      setSemesters((prev) => prev.filter((s) => s.id !== id));
      if (target) {
        appendAuditLog('academic', 'Removed semester', target.label);
      }
      addToast('Semester removed.', 'info');
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, semesters]
  );

  // Academics CRUD: Subjects
  const createSubject = useCallback(
    async (payload: CreateSubjectPayload): Promise<SubjectItem> => {
      assertAdminPermission('manage_academics', 'create subjects');
      const branchMatch = branches.find((b) => b.id === payload.branchId);
      const resolvedBranchName = payload.branchName || branchMatch?.code || 'CSE';

      if (!isSandboxMode) {
        const created = await apiClient.createSubject({
          ...payload,
          branchName: resolvedBranchName,
        });
        setSubjects((prev) => [...prev, created]);
        addToast(`Subject ${created.code} created.`, 'success');
        return created;
      }

      const created: SubjectItem = {
        id: `sub-${Date.now()}`,
        code: payload.code.trim().toUpperCase(),
        name: payload.name.trim(),
        branchId: payload.branchId,
        branchCode: branchMatch?.code || resolvedBranchName,
        branchName: branchMatch?.name || resolvedBranchName,
        semesterNumber: payload.semesterNumber,
        semester: payload.semesterNumber,
        credits: payload.credits,
        description: payload.description?.trim(),
      };
      setSubjects((prev) => [...prev, created]);
      appendAuditLog(
        'academic',
        'Created subject mapping',
        `${created.code} · ${created.name} (${created.branchName} Sem ${created.semesterNumber})`
      );
      addToast(`Subject ${created.code} created.`, 'success');
      return created;
    },
    [addToast, appendAuditLog, assertAdminPermission, branches, isSandboxMode]
  );

  const updateSubject = useCallback(
    async (id: string, updates: Partial<SubjectItem>): Promise<SubjectItem> => {
      assertAdminPermission('manage_academics', 'update subjects');

      if (!isSandboxMode) {
        const updated = await apiClient.updateSubject(id, updates);
        setSubjects((prev) => prev.map((s) => (s.id === id ? updated : s)));
        addToast(`Subject ${updated.code} updated.`, 'success');
        return updated;
      }

      let updatedItem: SubjectItem | undefined;
      setSubjects((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          updatedItem = { ...s, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('Subject not found.');
      appendAuditLog(
        'academic',
        'Updated subject',
        `${updatedItem.code} · ${updatedItem.name}`
      );
      addToast(`Subject ${updatedItem.code} updated.`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deleteSubject = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_academics', 'delete subjects');
      const target = subjects.find((s) => s.id === id);

      if (!isSandboxMode) {
        await apiClient.deleteSubject(id);
        setSubjects((prev) => prev.filter((s) => s.id !== id));
        addToast('Subject removed.', 'info');
        return;
      }

      setSubjects((prev) => prev.filter((s) => s.id !== id));
      if (target) {
        appendAuditLog('academic', 'Removed subject', `${target.code} · ${target.name}`);
      }
      addToast('Subject removed.', 'info');
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, subjects]
  );

  // Shared 3-step S3 upload helper
  const executeThreeStepS3Upload = useCallback(
    async (
      file: File,
      presignFields: Omit<
        PresignFileUploadPayload,
        'fileName' | 'contentType' | 'fileSizeBytes' | 'checksumSha256'
      >,
      confirmFields: Omit<
        ConfirmUploadPayload,
        'documentId' | 'intentId' | 'checksumSha256'
      >,
      onProgress?: (progress: UploadProgressState) => void
    ) => {
      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });

      const checksumSha256 = await computeFileSha256(file);
      const presign = await apiClient.requestFileUploadUrl({
        ...presignFields,
        fileName: file.name,
        contentType: resolveUploadContentType(file),
        fileSizeBytes: file.size,
        ...(checksumSha256 ? { checksumSha256 } : {}),
      });

      onProgress?.({
        phase: 'uploading',
        percent: 0,
        label: 'Uploading to S3 (0%)',
      });

      await uploadFileToPresignedUrl(presign.uploadUrl, file, {
        headers: presign.uploadHeaders,
        onProgress: (percent) => {
          onProgress?.({
            phase: 'uploading',
            percent,
            label: `Uploading to S3 (${percent}%)`,
          });
        },
      });

      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const confirmed = await apiClient.confirmFileUpload({
        ...confirmFields,
        documentId: presign.documentId || undefined,
        intentId: presign.intentId,
        ...(checksumSha256 ? { checksumSha256 } : {}),
      });

      return { presign, confirmed, checksumSha256 };
    },
    []
  );

  // PYQs CRUD & S3 Presigned Access
  const uploadAndCreatePyq = useCallback(
    async (
      payload: CreatePYQPayload,
      onProgress?: (progress: UploadProgressState) => void
    ): Promise<PYQPaper> => {
      assertAdminPermission('manage_pyqs', 'upload PYQ papers');
      const fileName =
        payload.file?.name ?? payload.fileName ?? `${payload.subjectCode}-${payload.academicYear}.pdf`;
      const fileSizeLabel = payload.file
        ? formatBytesLabel(payload.file.size)
        : payload.fileSizeLabel ?? '1.0 MB';

      if (!isSandboxMode) {
        if (payload.file) {
          const { presign, confirmed } = await executeThreeStepS3Upload(
            payload.file,
            {
              category: 'pyqs',
              academicYear: payload.academicYear,
              branch: payload.branch,
              semester: payload.semester,
              subjectId: payload.subjectId,
              subjectName: payload.subject,
              subjectCode: payload.subjectCode,
              examType: payload.examType,
            },
            {
              title: payload.title,
              academicYear: payload.academicYear,
              branch: payload.branch,
              branchId: payload.branchId,
              semester: payload.semester,
              semesterId: payload.semesterId,
              subject: payload.subject,
              subjectId: payload.subjectId,
              subjectCode: payload.subjectCode,
              examType: payload.examType,
            },
            onProgress
          );
          const created: PYQPaper =
            confirmed.pyq ??
            (confirmed.metadataId
              ? {
                  id: confirmed.metadataId,
                  documentId: confirmed.document?.id ?? presign.documentId,
                  approvalStatus: confirmed.document?.approvalStatus ?? 'APPROVED',
                  title: payload.title.trim(),
                  academicYear: payload.academicYear,
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  examType: payload.examType,
                  s3Key: confirmed.document?.objectKey ?? presign.objectKey,
                  fileName: confirmed.document?.originalFilename ?? fileName,
                  fileSizeBytes:
                    confirmed.document?.fileSizeBytes ?? payload.file.size,
                  fileSizeLabel: formatBytesLabel(
                    confirmed.document?.fileSizeBytes ?? payload.file.size
                  ),
                  uploadDate: (
                    confirmed.document?.uploadTimestamp ??
                    new Date().toISOString()
                  ).slice(0, 10),
                  uploadedBy: currentUser.name,
                  uploadedById: currentUser.id,
                  branchId: payload.branchId,
                  semesterId: payload.semesterId,
                  subjectId: payload.subjectId,
                }
              : await apiClient.createPyq({
                  title: payload.title,
                  academicYear: payload.academicYear,
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  examType: payload.examType,
                  fileName,
                  fileSizeLabel,
                  fileSizeBytes: payload.file.size,
                  s3Key: presign.objectKey,
                  documentId: presign.documentId,
                  branchId: payload.branchId,
                  semesterId: payload.semesterId,
                  subjectId: payload.subjectId,
                }));
          setPyqs((prev) => [created, ...prev]);
          addToast(`Uploaded PYQ "${created.title}".`, 'success');
          return created;
        }
        const created = await apiClient.createPyq({
          title: payload.title,
          academicYear: payload.academicYear,
          branch: payload.branch,
          semester: payload.semester,
          subject: payload.subject,
          subjectCode: payload.subjectCode,
          examType: payload.examType,
          fileName,
          fileSizeLabel,
          fileSizeBytes: payload.fileSizeBytes,
          s3Key: payload.s3Key ?? '',
          documentId: payload.documentId,
          branchId: payload.branchId,
          semesterId: payload.semesterId,
          subjectId: payload.subjectId,
        });
        setPyqs((prev) => [created, ...prev]);
        addToast(`Uploaded PYQ "${created.title}".`, 'success');
        return created;
      }

      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });
      onProgress?.({
        phase: 'uploading',
        percent: 100,
        label: 'Uploading to S3 (100%)',
      });
      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const id = `pyq-${Date.now()}`;
      const s3Key =
        payload.s3Key ??
        `pyqs/${payload.branch.replace(/\s+/g, '-')}/sem-${payload.semester}/${fileName}`;
      if (payload.file) {
        sandboxFileUrlRef.current.set(id, URL.createObjectURL(payload.file));
      }

      const created: PYQPaper = {
        id,
        documentId: `doc-${id}`,
        approvalStatus: 'APPROVED',
        title: payload.title.trim(),
        academicYear: payload.academicYear,
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectCode: payload.subjectCode,
        examType: payload.examType,
        s3Key,
        fileName,
        fileSizeLabel,
        uploadDate: new Date().toISOString().slice(0, 10),
        uploadedBy: currentUser.name,
        branchId: payload.branchId,
        semesterId: payload.semesterId,
        subjectId: payload.subjectId,
      };
      setPyqs((prev) => [created, ...prev]);
      appendAuditLog('pyq', 'Uploaded PYQ paper', created.fileName);
      addToast(`Uploaded PYQ "${created.title}".`, 'success');
      return created;
    },
    [
      addToast,
      appendAuditLog,
      assertAdminPermission,
      currentUser.id,
      currentUser.name,
      executeThreeStepS3Upload,
      isSandboxMode,
    ]
  );

  const updatePyq = useCallback(
    async (id: string, updates: Partial<PYQPaper>): Promise<PYQPaper> => {
      assertAdminPermission('manage_pyqs', 'edit PYQ papers');

      if (!isSandboxMode) {
        const updated = await apiClient.updatePyq(id, updates);
        setPyqs((prev) => prev.map((p) => (p.id === id ? updated : p)));
        addToast(`Updated "${updated.title}".`, 'success');
        return updated;
      }

      let updatedItem: PYQPaper | undefined;
      setPyqs((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          updatedItem = { ...p, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('PYQ paper not found.');
      appendAuditLog('pyq', 'Updated PYQ metadata', updatedItem.title);
      addToast(`Updated "${updatedItem.title}".`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deletePyq = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_pyqs', 'delete PYQ papers');
      const target = pyqs.find((p) => p.id === id);

      if (!isSandboxMode) {
        await apiClient.deletePyq(id);
        setPyqs((prev) => prev.filter((p) => p.id !== id));
        addToast('PYQ paper deleted.', 'info');
        return;
      }

      setPyqs((prev) => prev.filter((p) => p.id !== id));
      if (target) {
        appendAuditLog('pyq', 'Deleted PYQ paper', target.fileName);
      }
      addToast('PYQ paper deleted.', 'info');
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, pyqs]
  );

  const getPyqAccessUrl = useCallback(
    async (id: string): Promise<{ url: string; fileName: string }> => {
      const target = pyqs.find((p) => p.id === id);
      if (!isSandboxMode) {
        const res = await apiClient.getPyqDownloadUrl(id);
        return {
          url: res.downloadUrl,
          fileName: res.fileName ?? target?.fileName ?? 'pyq-paper.pdf',
        };
      }

      if (!target) {
        throw new Error('PYQ paper not found.');
      }
      const existingUrl = sandboxFileUrlRef.current.get(id);
      if (existingUrl) {
        return { url: existingUrl, fileName: target.fileName };
      }
      const generated = createSandboxDocumentBlobUrl(
        target.title,
        `${target.subjectCode} · ${target.subject} · ${target.branch} Sem ${target.semester} (${target.examType} ${target.academicYear})`,
        target.s3Key
      );
      sandboxFileUrlRef.current.set(id, generated);
      return { url: generated, fileName: target.fileName };
    },
    [isSandboxMode, pyqs]
  );

  // Study Resources CRUD & S3 Presigned Access
  const uploadAndCreateResource = useCallback(
    async (
      payload: CreateStudyResourcePayload,
      onProgress?: (progress: UploadProgressState) => void
    ): Promise<StudyResource> => {
      assertAdminPermission('manage_resources', 'upload study resources');
      const fileName =
        payload.file?.name ?? payload.fileName ?? `${payload.subjectCode}-resource.pdf`;
      const fileSizeLabel = payload.file
        ? formatBytesLabel(payload.file.size)
        : payload.fileSizeLabel ?? '1.5 MB';

      if (!isSandboxMode) {
        if (payload.file) {
          const { presign, confirmed } = await executeThreeStepS3Upload(
            payload.file,
            {
              category: 'study-resources',
              branch: payload.branch,
              semester: payload.semester,
              subjectId: payload.subjectId,
              subjectName: payload.subject,
              subjectCode: payload.subjectCode,
            },
            {
              title: payload.title,
              description: payload.description,
              resourceType: payload.resourceType,
              branch: payload.branch,
              branchId: payload.branchId,
              semester: payload.semester,
              subject: payload.subject,
              subjectId: payload.subjectId,
              subjectCode: payload.subjectCode,
            },
            onProgress
          );
          const created: StudyResource =
            confirmed.resource ??
            (confirmed.metadataId
              ? {
                  id: confirmed.metadataId,
                  documentId: confirmed.document?.id ?? presign.documentId,
                  approvalStatus: confirmed.document?.approvalStatus ?? 'APPROVED',
                  title: payload.title.trim(),
                  description: payload.description.trim(),
                  resourceType: payload.resourceType,
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  s3Key: confirmed.document?.objectKey ?? presign.objectKey,
                  fileName: confirmed.document?.originalFilename ?? fileName,
                  fileSizeBytes:
                    confirmed.document?.fileSizeBytes ?? payload.file.size,
                  fileSizeLabel: formatBytesLabel(
                    confirmed.document?.fileSizeBytes ?? payload.file.size
                  ),
                  uploadDate: (
                    confirmed.document?.uploadTimestamp ??
                    new Date().toISOString()
                  ).slice(0, 10),
                  uploadedBy: currentUser.name,
                  uploadedById: currentUser.id,
                  branchId: payload.branchId,
                  subjectId: payload.subjectId,
                }
              : await apiClient.createResource({
                  title: payload.title,
                  description: payload.description,
                  resourceType: payload.resourceType,
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  fileName,
                  fileSizeLabel,
                  fileSizeBytes: payload.file.size,
                  s3Key: presign.objectKey,
                  documentId: presign.documentId,
                  branchId: payload.branchId,
                  subjectId: payload.subjectId,
                }));
          setResources((prev) => [created, ...prev]);
          addToast(`Published resource "${created.title}".`, 'success');
          return created;
        }
        const created = await apiClient.createResource({
          title: payload.title,
          description: payload.description,
          resourceType: payload.resourceType,
          branch: payload.branch,
          semester: payload.semester,
          subject: payload.subject,
          subjectCode: payload.subjectCode,
          fileName,
          fileSizeLabel,
          fileSizeBytes: payload.fileSizeBytes,
          s3Key: payload.s3Key ?? '',
          documentId: payload.documentId,
          branchId: payload.branchId,
          subjectId: payload.subjectId,
        });
        setResources((prev) => [created, ...prev]);
        addToast(`Published resource "${created.title}".`, 'success');
        return created;
      }

      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });
      onProgress?.({
        phase: 'uploading',
        percent: 100,
        label: 'Uploading to S3 (100%)',
      });
      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const id = `res-${Date.now()}`;
      const s3Key =
        payload.s3Key ??
        `resources/${payload.branch.replace(/\s+/g, '-')}/sem-${payload.semester}/${fileName}`;
      if (payload.file) {
        sandboxFileUrlRef.current.set(id, URL.createObjectURL(payload.file));
      }

      const created: StudyResource = {
        id,
        documentId: `doc-${id}`,
        approvalStatus: 'APPROVED',
        title: payload.title.trim(),
        description: payload.description.trim(),
        resourceType: payload.resourceType,
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectCode: payload.subjectCode,
        s3Key,
        fileName,
        fileSizeLabel,
        uploadDate: new Date().toISOString().slice(0, 10),
        uploadedBy: currentUser.name,
        branchId: payload.branchId,
        subjectId: payload.subjectId,
      };
      setResources((prev) => [created, ...prev]);
      appendAuditLog('resource', 'Published study resource', created.fileName);
      addToast(`Published resource "${created.title}".`, 'success');
      return created;
    },
    [
      addToast,
      appendAuditLog,
      assertAdminPermission,
      currentUser.id,
      currentUser.name,
      executeThreeStepS3Upload,
      isSandboxMode,
    ]
  );

  const updateResource = useCallback(
    async (
      id: string,
      updates: Partial<StudyResource>
    ): Promise<StudyResource> => {
      assertAdminPermission('manage_resources', 'edit study resources');

      if (!isSandboxMode) {
        const updated = await apiClient.updateResource(id, updates);
        setResources((prev) => prev.map((r) => (r.id === id ? updated : r)));
        addToast(`Updated "${updated.title}".`, 'success');
        return updated;
      }

      let updatedItem: StudyResource | undefined;
      setResources((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          updatedItem = { ...r, ...updates };
          return updatedItem;
        })
      );
      if (!updatedItem) throw new Error('Study resource not found.');
      appendAuditLog('resource', 'Updated study resource', updatedItem.title);
      addToast(`Updated "${updatedItem.title}".`, 'success');
      return updatedItem;
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode]
  );

  const deleteResource = useCallback(
    async (id: string): Promise<void> => {
      assertAdminPermission('manage_resources', 'delete study resources');
      const target = resources.find((r) => r.id === id);

      if (!isSandboxMode) {
        await apiClient.deleteResource(id);
        setResources((prev) => prev.filter((r) => r.id !== id));
        addToast('Study resource deleted.', 'info');
        return;
      }

      setResources((prev) => prev.filter((r) => r.id !== id));
      if (target) {
        appendAuditLog('resource', 'Deleted study resource', target.fileName);
      }
      addToast('Study resource deleted.', 'info');
    },
    [addToast, appendAuditLog, assertAdminPermission, isSandboxMode, resources]
  );

  const getResourceAccessUrl = useCallback(
    async (id: string): Promise<{ url: string; fileName: string }> => {
      const target = resources.find((r) => r.id === id);
      if (!isSandboxMode) {
        const res = await apiClient.getResourceDownloadUrl(id);
        return {
          url: res.downloadUrl,
          fileName: res.fileName ?? target?.fileName ?? 'study-resource.pdf',
        };
      }

      if (!target) {
        throw new Error('Study resource not found.');
      }
      const existingUrl = sandboxFileUrlRef.current.get(id);
      if (existingUrl) {
        return { url: existingUrl, fileName: target.fileName };
      }
      const generated = createSandboxDocumentBlobUrl(
        target.title,
        `${target.resourceType} · ${target.subjectCode} ${target.subject} · ${target.branch} Sem ${target.semester}`,
        target.s3Key
      );
      sandboxFileUrlRef.current.set(id, generated);
      return { url: generated, fileName: target.fileName };
    },
    [isSandboxMode, resources]
  );

  // Notes Pool CRUD & S3 Presigned Access
  const uploadAndCreateNotePoolItem = useCallback(
    async (
      payload: CreateNotesPoolPayload,
      onProgress?: (progress: UploadProgressState) => void
    ): Promise<NotesPoolItem> => {
      const fileName =
        payload.file?.name ?? payload.fileName ?? `${payload.subjectCode}-notes.pdf`;
      const fileSizeLabel = payload.file
        ? formatBytesLabel(payload.file.size)
        : payload.fileSizeLabel ?? '1.0 MB';
      const normalizedTags = (payload.tags ?? [])
        .map((t) => t.trim())
        .filter(Boolean);

      if (!isSandboxMode) {
        if (payload.file) {
          const { presign, confirmed } = await executeThreeStepS3Upload(
            payload.file,
            {
              category: 'notes-pool',
              branch: payload.branch,
              semester: payload.semester,
              subjectId: payload.subjectId,
              subjectName: payload.subject,
              subjectCode: payload.subjectCode,
            },
            {
              title: payload.title,
              summary: payload.summary,
              branch: payload.branch,
              branchId: payload.branchId,
              semester: payload.semester,
              subject: payload.subject,
              subjectId: payload.subjectId,
              subjectCode: payload.subjectCode,
              tags: normalizedTags,
            },
            onProgress
          );
          const created: NotesPoolItem =
            confirmed.note ??
            (confirmed.metadataId
              ? {
                  id: confirmed.metadataId,
                  documentId: confirmed.document?.id ?? presign.documentId,
                  approvalStatus: confirmed.document?.approvalStatus ?? 'APPROVED',
                  title: payload.title.trim(),
                  summary: payload.summary.trim(),
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  tags: normalizedTags,
                  upvotes: 0,
                  s3Key: confirmed.document?.objectKey ?? presign.objectKey,
                  fileName: confirmed.document?.originalFilename ?? fileName,
                  fileSizeBytes:
                    confirmed.document?.fileSizeBytes ?? payload.file.size,
                  fileSizeLabel: formatBytesLabel(
                    confirmed.document?.fileSizeBytes ?? payload.file.size
                  ),
                  mimeType: confirmed.document?.mimeType,
                  uploadDate: (
                    confirmed.document?.uploadTimestamp ??
                    new Date().toISOString()
                  ).slice(0, 10),
                  uploadedBy: currentUser.name,
                  uploadedById: currentUser.id,
                  branchId: payload.branchId,
                  subjectId: payload.subjectId,
                }
              : await apiClient.createNotePoolItem({
                  title: payload.title,
                  summary: payload.summary,
                  branch: payload.branch,
                  semester: payload.semester,
                  subject: payload.subject,
                  subjectCode: payload.subjectCode,
                  tags: normalizedTags,
                  fileName,
                  fileSizeLabel,
                  fileSizeBytes: payload.file.size,
                  s3Key: presign.objectKey,
                  documentId: presign.documentId,
                  branchId: payload.branchId,
                  subjectId: payload.subjectId,
                }));
          setNotesPool((prev) => [created, ...prev]);
          addToast(`Shared note "${created.title}" to Notes Pool.`, 'success');
          return created;
        }
        const created = await apiClient.createNotePoolItem({
          title: payload.title,
          summary: payload.summary,
          branch: payload.branch,
          semester: payload.semester,
          subject: payload.subject,
          subjectCode: payload.subjectCode,
          tags: normalizedTags,
          fileName,
          fileSizeLabel,
          fileSizeBytes: payload.fileSizeBytes,
          s3Key: payload.s3Key ?? '',
          documentId: payload.documentId,
          branchId: payload.branchId,
          subjectId: payload.subjectId,
        });
        setNotesPool((prev) => [created, ...prev]);
        addToast(`Shared note "${created.title}" to Notes Pool.`, 'success');
        return created;
      }

      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });
      onProgress?.({
        phase: 'uploading',
        percent: 100,
        label: 'Uploading to S3 (100%)',
      });
      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const id = `note-${Date.now()}`;
      const s3Key =
        payload.s3Key ??
        `notes-pool/${payload.branch.replace(/\s+/g, '-')}/sem-${payload.semester}/${fileName}`;
      if (payload.file) {
        sandboxFileUrlRef.current.set(id, URL.createObjectURL(payload.file));
      }

      const created: NotesPoolItem = {
        id,
        documentId: `doc-${id}`,
        approvalStatus: 'APPROVED',
        title: payload.title.trim(),
        summary: payload.summary.trim(),
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectCode: payload.subjectCode,
        tags: normalizedTags,
        upvotes: 0,
        s3Key,
        fileName,
        fileSizeLabel,
        fileSizeBytes: payload.file?.size ?? payload.fileSizeBytes,
        uploadDate: new Date().toISOString().slice(0, 10),
        uploadedBy: currentUser.name,
        uploadedById: currentUser.id,
        branchId: payload.branchId,
        subjectId: payload.subjectId,
      };
      setNotesPool((prev) => [created, ...prev]);
      addToast(`Shared note "${created.title}" to Notes Pool.`, 'success');
      return created;
    },
    [addToast, currentUser.id, currentUser.name, executeThreeStepS3Upload, isSandboxMode]
  );

  const upvoteNotePoolItem = useCallback(
    async (id: string): Promise<void> => {
      if (!isSandboxMode) {
        const updated = await apiClient.upvoteNotePoolItem(id);
        setNotesPool((prev) =>
          prev.map((item) => (item.id === id ? updated : item))
        );
        return;
      }
      setNotesPool((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, upvotes: item.upvotes + 1 } : item
        )
      );
    },
    [isSandboxMode]
  );

  const deleteNotePoolItem = useCallback(
    async (id: string): Promise<void> => {
      if (!isSandboxMode) {
        await apiClient.deleteNotePoolItem(id);
        setNotesPool((prev) => prev.filter((item) => item.id !== id));
        addToast('Note removed from Notes Pool.', 'info');
        return;
      }
      setNotesPool((prev) => prev.filter((item) => item.id !== id));
      addToast('Note removed from Notes Pool.', 'info');
    },
    [addToast, isSandboxMode]
  );

  const getNotePoolAccessUrl = useCallback(
    async (id: string): Promise<{ url: string; fileName: string }> => {
      const target = notesPool.find((n) => n.id === id);
      if (!isSandboxMode) {
        const res = await apiClient.getNoteDownloadUrl(id);
        return {
          url: res.downloadUrl,
          fileName: res.fileName ?? target?.fileName ?? 'note.pdf',
        };
      }
      if (!target) {
        throw new Error('Note not found.');
      }
      const existingUrl = sandboxFileUrlRef.current.get(id);
      if (existingUrl) {
        return { url: existingUrl, fileName: target.fileName };
      }
      const generated = createSandboxDocumentBlobUrl(
        target.title,
        `Notes Pool · ${target.subjectCode} ${target.subject} · ${target.branch} Sem ${target.semester}`,
        target.s3Key
      );
      sandboxFileUrlRef.current.set(id, generated);
      return { url: generated, fileName: target.fileName };
    },
    [isSandboxMode, notesPool]
  );

  // File Moderation & Group Attachments
  const updateFileApproval = useCallback(
    async (
      documentId: string,
      approvalStatus: 'APPROVED' | 'REJECTED',
      target?: { kind: 'pyq' | 'resource' | 'note'; itemId: string }
    ): Promise<void> => {
      if (target?.kind === 'pyq') {
        assertAdminPermission('manage_pyqs', 'moderate PYQ papers');
      } else {
        assertAdminPermission('manage_resources', 'moderate study files');
      }

      let resolvedStatus: ApprovalStatus = approvalStatus;
      if (!isSandboxMode) {
        const updatedDoc = await apiClient.updateFileApproval(
          documentId,
          approvalStatus
        );
        if (updatedDoc.approvalStatus) {
          resolvedStatus = updatedDoc.approvalStatus;
        }
      }

      const matchesItem = (item: { id: string; documentId?: string }) =>
        item.documentId === documentId ||
        (target?.itemId ? item.id === target.itemId : false);

      setPyqs((prev) =>
        prev.map((p) =>
          matchesItem(p) ? { ...p, approvalStatus: resolvedStatus } : p
        )
      );
      setResources((prev) =>
        prev.map((r) =>
          matchesItem(r) ? { ...r, approvalStatus: resolvedStatus } : r
        )
      );
      setNotesPool((prev) =>
        prev.map((n) =>
          matchesItem(n) ? { ...n, approvalStatus: resolvedStatus } : n
        )
      );

      addToast(
        `File ${resolvedStatus === 'APPROVED' ? 'approved' : 'rejected'}.`,
        resolvedStatus === 'APPROVED' ? 'success' : 'info'
      );
    },
    [addToast, assertAdminPermission, isSandboxMode]
  );

  const listGroupAttachments = useCallback(
    async (groupId: string): Promise<DocumentRecord[]> => {
      if (!isSandboxMode) {
        const res = await apiClient.listFiles({
          category: 'group-attachments',
          groupId,
          page: 1,
          limit: 25,
        });
        return res.items;
      }
      return sandboxGroupAttachmentsRef.current[groupId] ?? [];
    },
    [isSandboxMode]
  );

  const uploadGroupAttachment = useCallback(
    async (
      groupId: string,
      file: File,
      onProgress?: (progress: UploadProgressState) => void
    ): Promise<DocumentRecord> => {
      if (!isSandboxMode) {
        const { presign, confirmed, checksumSha256 } =
          await executeThreeStepS3Upload(
            file,
            {
              category: 'group-attachments',
              groupId,
            },
            {
              category: 'group-attachments',
              groupId,
            },
            onProgress
          );

        const doc: DocumentRecord = confirmed.document ?? {
          id: presign.documentId || `doc-${Date.now()}`,
          documentId: presign.documentId || undefined,
          originalFilename: file.name,
          objectKey: presign.objectKey,
          s3Key: presign.s3Key,
          bucketName: presign.bucketName,
          fileSizeBytes: file.size,
          fileSizeLabel: formatBytesLabel(file.size),
          mimeType: resolveUploadContentType(file),
          uploadedBy: currentUser.id,
          uploadedByName: currentUser.name,
          category: 'GROUP_FILE',
          approvalStatus: 'APPROVED',
          groupId,
          checksumSha256,
          uploadTimestamp: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        };
        addToast(`Uploaded "${doc.originalFilename}" to group.`, 'success');
        return doc;
      }

      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });
      onProgress?.({
        phase: 'uploading',
        percent: 100,
        label: 'Uploading to S3 (100%)',
      });
      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const id = `doc-grp-${Date.now()}`;
      sandboxFileUrlRef.current.set(id, URL.createObjectURL(file));
      const nowIso = new Date().toISOString();
      const doc: DocumentRecord = {
        id,
        documentId: id,
        originalFilename: file.name,
        objectKey: `group-attachments/${groupId}/${file.name}`,
        s3Key: `group-attachments/${groupId}/${file.name}`,
        bucketName: 'sandbox-local',
        fileSizeBytes: file.size,
        fileSizeLabel: formatBytesLabel(file.size),
        mimeType: resolveUploadContentType(file),
        uploadedBy: currentUser.id,
        uploadedByName: currentUser.name,
        category: 'GROUP_FILE',
        approvalStatus: 'APPROVED',
        groupId,
        uploadTimestamp: nowIso,
        createdAt: nowIso,
      };
      const existing = sandboxGroupAttachmentsRef.current[groupId] ?? [];
      sandboxGroupAttachmentsRef.current[groupId] = [doc, ...existing];
      addToast(`Uploaded "${doc.originalFilename}" to group.`, 'success');
      return doc;
    },
    [
      addToast,
      currentUser.id,
      currentUser.name,
      executeThreeStepS3Upload,
      isSandboxMode,
    ]
  );

  const getGroupAttachmentAccessUrl = useCallback(
    async (
      documentId: string,
      fileName = 'attachment'
    ): Promise<{ url: string; fileName: string }> => {
      if (!isSandboxMode) {
        const res = await apiClient.getFileDownloadUrl(documentId);
        return {
          url: res.downloadUrl,
          fileName: res.fileName ?? fileName,
        };
      }
      const existingUrl = sandboxFileUrlRef.current.get(documentId);
      if (existingUrl) {
        return { url: existingUrl, fileName };
      }
      const generated = createSandboxDocumentBlobUrl(
        fileName,
        'Group Attachment (Local Sandbox)',
        `group-attachments/${documentId}/${fileName}`
      );
      sandboxFileUrlRef.current.set(documentId, generated);
      return { url: generated, fileName };
    },
    [isSandboxMode]
  );

  const deleteGroupAttachment = useCallback(
    async (groupId: string, documentId: string): Promise<void> => {
      if (!isSandboxMode) {
        await apiClient.deleteFile(documentId);
      } else {
        sandboxGroupAttachmentsRef.current[groupId] = (
          sandboxGroupAttachmentsRef.current[groupId] ?? []
        ).filter((doc) => doc.id !== documentId);
      }
      addToast('Group attachment deleted.', 'info');
    },
    [addToast, isSandboxMode]
  );

  const listCollaborationDocuments = useCallback(
    async (collaborationId: string): Promise<DocumentRecord[]> => {
      const trimmedId = collaborationId.trim();
      if (!trimmedId) {
        return [];
      }
      if (!isSandboxMode) {
        const res = await apiClient.listFiles({
          category: 'collaborations',
          collaborationId: trimmedId,
          page: 1,
          limit: 50,
        });
        return res.items;
      }
      return sandboxCollaborationDocumentsRef.current[trimmedId] ?? [];
    },
    [isSandboxMode]
  );

  const uploadCollaborationDocument = useCallback(
    async (
      collaborationId: string,
      file: File,
      onProgress?: (progress: UploadProgressState) => void
    ): Promise<DocumentRecord> => {
      const trimmedId = collaborationId.trim();
      if (!trimmedId) {
        throw new Error('Collaboration ID is required to upload a document.');
      }

      const validationError = validateUploadFile(file, 'general');
      if (validationError) {
        throw new Error(validationError);
      }

      if (!isSandboxMode) {
        const { presign, confirmed, checksumSha256 } =
          await executeThreeStepS3Upload(
            file,
            {
              category: 'collaborations',
              collaborationId: trimmedId,
              visibility: 'COLLABORATION_ONLY',
              accessScope: 'COLLABORATION_ONLY',
            },
            {
              category: 'collaborations',
              collaborationId: trimmedId,
              visibility: 'COLLABORATION_ONLY',
              accessScope: 'COLLABORATION_ONLY',
            },
            onProgress
          );

        const nowIso = new Date().toISOString();
        const doc: DocumentRecord = confirmed.document ?? {
          id: presign.documentId || `doc-${Date.now()}`,
          documentId: presign.documentId || undefined,
          originalFilename: file.name,
          objectKey: presign.objectKey,
          s3Key: presign.s3Key,
          bucketName: presign.bucketName,
          fileSizeBytes: file.size,
          fileSizeLabel: formatBytesLabel(file.size),
          mimeType: resolveUploadContentType(file),
          uploadedBy: currentUser.id,
          uploadedByName: currentUser.name,
          category: 'COLLAB_FILE',
          approvalStatus: 'APPROVED',
          collaborationId: trimmedId,
          visibility: 'COLLABORATION_ONLY',
          accessScope: 'COLLABORATION_ONLY',
          checksumSha256,
          uploadTimestamp: nowIso,
          createdAt: nowIso,
        };
        addToast(`Uploaded "${doc.originalFilename}" to collaboration.`, 'success');
        return doc;
      }

      onProgress?.({
        phase: 'presigning',
        percent: 0,
        label: 'Requesting presigned URL...',
      });
      onProgress?.({
        phase: 'uploading',
        percent: 100,
        label: 'Uploading to S3 (100%)',
      });
      onProgress?.({
        phase: 'confirming',
        percent: 100,
        label: 'Verifying & saving metadata...',
      });

      const id = `doc-collab-${Date.now()}`;
      sandboxFileUrlRef.current.set(id, URL.createObjectURL(file));
      const nowIso = new Date().toISOString();
      const doc: DocumentRecord = {
        id,
        documentId: id,
        originalFilename: file.name,
        objectKey: `collaborations/${trimmedId}/${file.name}`,
        s3Key: `collaborations/${trimmedId}/${file.name}`,
        bucketName: 'sandbox-local',
        fileSizeBytes: file.size,
        fileSizeLabel: formatBytesLabel(file.size),
        mimeType: resolveUploadContentType(file),
        uploadedBy: currentUser.id,
        uploadedByName: currentUser.name,
        category: 'COLLAB_FILE',
        approvalStatus: 'APPROVED',
        collaborationId: trimmedId,
        visibility: 'COLLABORATION_ONLY',
        accessScope: 'COLLABORATION_ONLY',
        uploadTimestamp: nowIso,
        createdAt: nowIso,
      };
      const existing = sandboxCollaborationDocumentsRef.current[trimmedId] ?? [];
      sandboxCollaborationDocumentsRef.current[trimmedId] = [doc, ...existing];
      addToast(`Uploaded "${doc.originalFilename}" to collaboration.`, 'success');
      return doc;
    },
    [
      addToast,
      currentUser.id,
      currentUser.name,
      executeThreeStepS3Upload,
      isSandboxMode,
    ]
  );

  const getCollaborationDocumentDownloadUrl = useCallback(
    async (
      documentId: string,
      fileName = 'collaboration-document'
    ): Promise<{ url: string; fileName: string }> => {
      if (!isSandboxMode) {
        const res = await apiClient.getFileDownloadUrl(documentId);
        return {
          url: res.downloadUrl,
          fileName: res.fileName ?? fileName,
        };
      }
      const existingUrl = sandboxFileUrlRef.current.get(documentId);
      if (existingUrl) {
        return { url: existingUrl, fileName };
      }
      const generated = createSandboxDocumentBlobUrl(
        fileName,
        'Collaboration Document (Local Sandbox)',
        `collaborations/${documentId}/${fileName}`
      );
      sandboxFileUrlRef.current.set(documentId, generated);
      return { url: generated, fileName };
    },
    [isSandboxMode]
  );

  const deleteCollaborationDocument = useCallback(
    async (documentId: string, collaborationId?: string): Promise<void> => {
      if (!isSandboxMode) {
        await apiClient.deleteFile(documentId);
      } else if (collaborationId) {
        sandboxCollaborationDocumentsRef.current[collaborationId] = (
          sandboxCollaborationDocumentsRef.current[collaborationId] ?? []
        ).filter((doc) => doc.id !== documentId);
      } else {
        for (const key of Object.keys(sandboxCollaborationDocumentsRef.current)) {
          sandboxCollaborationDocumentsRef.current[key] = (
            sandboxCollaborationDocumentsRef.current[key] ?? []
          ).filter((doc) => doc.id !== documentId);
        }
      }
      addToast('Collaboration document deleted.', 'info');
    },
    [addToast, isSandboxMode]
  );

  // Connections & Matches
  const connectWithStudent = useCallback(
    (studentId: string) => {
      const target = students.find((s) => s.id === studentId);
      setConnectedStudentIds((prev) =>
        prev.includes(studentId) ? prev : [...prev, studentId]
      );
      setMatches((prev) =>
        prev.map((m) =>
          m.studentId === studentId ? { ...m, status: 'Connected' } : m
        )
      );
      if (target) {
        pushActivity(
          'match',
          `Connected with ${target.name}`,
          `${target.branch} · Sem ${target.semester}`
        );
        addToast(`Connected with ${target.name}.`, 'success');
      }
    },
    [addToast, pushActivity, students]
  );

  const acceptMatch = useCallback(
    async (matchId: string) => {
      const existing = matches.find((m) => m.id === matchId);
      const targetStudentId = existing?.studentId ?? null;

      if (!isSandboxMode) {
        try {
          const updated = await apiClient.acceptMatchRecommendation(matchId);
          setMatches((prev) =>
            prev.map((m) =>
              m.id === matchId
                ? { ...m, ...updated, status: updated.status ?? 'Connected' }
                : m
            )
          );
          const sid = updated.studentId || targetStudentId;
          if (sid) {
            setConnectedStudentIds((prev) =>
              prev.includes(sid) ? prev : [...prev, sid]
            );
          }
          addToast('Study partner match accepted!', 'success');
        } catch (err) {
          addToast(
            err instanceof Error ? err.message : 'Unable to accept match.',
            'error'
          );
        }
        return;
      }

      setMatches((prev) =>
        prev.map((m) => (m.id === matchId ? { ...m, status: 'Connected' } : m))
      );
      if (targetStudentId) {
        const sid = targetStudentId;
        setConnectedStudentIds((prev) =>
          prev.includes(sid) ? prev : [...prev, sid]
        );
        const target = students.find((s) => s.id === sid);
        if (target) {
          pushActivity(
            'match',
            `Accepted match with ${target.name}`,
            'Added to your study connections.'
          );
          addToast(`Matched and connected with ${target.name}!`, 'success');
        }
      }
    },
    [addToast, isSandboxMode, matches, pushActivity, students]
  );

  const declineMatch = useCallback(
    async (matchId: string) => {
      if (!isSandboxMode) {
        try {
          const updated = await apiClient.declineMatchRecommendation(matchId);
          setMatches((prev) =>
            prev.map((m) =>
              m.id === matchId
                ? { ...m, ...updated, status: updated.status ?? 'Declined' }
                : m
            )
          );
          addToast('Match recommendation dismissed.', 'info');
        } catch (err) {
          addToast(
            err instanceof Error ? err.message : 'Unable to decline match.',
            'error'
          );
        }
        return;
      }

      setMatches((prev) =>
        prev.map((m) => (m.id === matchId ? { ...m, status: 'Declined' } : m))
      );
      addToast('Match recommendation dismissed.', 'info');
    },
    [addToast, isSandboxMode]
  );

  const sendMatchRequest = useCallback(
    (matchId: string) => {
      let targetName = 'peer';
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === matchId) {
            const stu = students.find((s) => s.id === m.studentId);
            if (stu) targetName = stu.name;
            return { ...m, status: 'Pending' };
          }
          return m;
        })
      );
      pushActivity(
        'match',
        `Sent study match request to ${targetName}`,
        'Awaiting peer confirmation.'
      );
      addToast(`Match request sent to ${targetName}.`, 'success');
    },
    [addToast, pushActivity, students]
  );

  // Study Groups
  const joinGroup = useCallback(
    async (groupId: string): Promise<void> => {
      const target = groups.find((g) => g.id === groupId);
      if (target?.status === 'ARCHIVED') {
        addToast('Archived study groups no longer accept new members.', 'warning');
        return;
      }
      if (
        target &&
        target.memberIds.length >= target.maxMembers &&
        !target.memberIds.includes(currentUser.id)
      ) {
        addToast('This study group is already at maximum capacity.', 'warning');
        return;
      }

      if (!isSandboxMode) {
        const updated = await apiClient.joinGroup(groupId);
        setGroups((prev) => prev.map((g) => (g.id === groupId ? updated : g)));
        setJoinedGroupIds((prev) =>
          prev.includes(groupId) ? prev : [...prev, groupId]
        );
        addToast(`Joined "${updated.name}".`, 'success');
        return;
      }

      if (!target) return;
      if (target.joinPolicy === 'RESTRICTED') {
        const msg = 'This study group is restricted. Submit a join request instead.';
        addToast(msg, 'info');
        throw new Error(msg);
      }

      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId && !g.memberIds.includes(currentUser.id)
            ? { ...g, memberIds: [...g.memberIds, currentUser.id] }
            : g
        )
      );
      setJoinedGroupIds((prev) =>
        prev.includes(groupId) ? prev : [...prev, groupId]
      );
      pushActivity(
        'group',
        `Joined ${target.name}`,
        `${target.subject} · ${target.schedule}`
      );
      addToast(`Joined "${target.name}".`, 'success');
    },
    [addToast, currentUser.id, groups, isSandboxMode, pushActivity]
  );

  const leaveGroup = useCallback(
    async (groupId: string): Promise<void> => {
      const target = groups.find((g) => g.id === groupId);

      if (!isSandboxMode) {
        const updated = await apiClient.leaveGroup(groupId);
        setGroups((prev) => prev.map((g) => (g.id === groupId ? updated : g)));
        setJoinedGroupIds((prev) => prev.filter((id) => id !== groupId));
        if (target) addToast(`Left "${target.name}".`, 'info');
        return;
      }

      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                memberIds: g.memberIds.filter((id) => id !== currentUser.id),
              }
            : g
        )
      );
      setJoinedGroupIds((prev) => prev.filter((id) => id !== groupId));
      if (target) {
        addToast(`Left "${target.name}".`, 'info');
      }
    },
    [addToast, currentUser.id, groups, isSandboxMode]
  );

  const createGroup = useCallback(
    async (data: CreateGroupPayload): Promise<StudyGroup> => {
      if (!isSandboxMode) {
        const created = await apiClient.createGroup(data);
        setGroups((prev) => [created, ...prev]);
        setJoinedGroupIds((prev) =>
          prev.includes(created.id) ? prev : [created.id, ...prev]
        );
        addToast(`Study group "${created.name}" created!`, 'success');
        return created;
      }

      const newGroup: StudyGroup = {
        id: `grp-${Date.now()}`,
        name: data.name.trim(),
        subject: data.subject,
        subjectId: data.subjectId,
        branch: data.branch ?? currentUser.branch,
        semester: data.semester ?? currentUser.semester,
        description: data.description.trim(),
        schedule: data.schedule.trim(),
        studyMode: data.studyMode,
        locationOrLink: data.locationOrLink.trim(),
        maxMembers: data.maxMembers,
        memberIds: [currentUser.id],
        creatorId: currentUser.id,
        creatorName: currentUser.name,
        tags: data.tags.length > 0 ? data.tags : [data.subject],
        nextSession: data.nextSession.trim() || data.schedule.trim(),
        joinPolicy: data.joinPolicy ?? 'OPEN',
        status: 'ACTIVE',
      };
      setGroups((prev) => [newGroup, ...prev]);
      setJoinedGroupIds((prev) => [newGroup.id, ...prev]);
      pushActivity(
        'group',
        `Created study group "${newGroup.name}"`,
        newGroup.subject
      );
      addToast(`Study group "${newGroup.name}" created!`, 'success');
      return newGroup;
    },
    [
      addToast,
      currentUser.branch,
      currentUser.id,
      currentUser.name,
      currentUser.semester,
      isSandboxMode,
      pushActivity,
    ]
  );

  const updateGroup = useCallback(
    async (groupId: string, updates: UpdateGroupPayload): Promise<StudyGroup> => {
      if (!isSandboxMode) {
        const updated = await apiClient.updateGroup(groupId, updates);
        setGroups((prev) => prev.map((g) => (g.id === groupId ? updated : g)));
        addToast(`Updated "${updated.name}".`, 'success');
        return updated;
      }

      const existing = groups.find((g) => g.id === groupId);
      if (!existing) {
        throw new Error('Study group not found.');
      }
      if (
        updates.maxMembers !== undefined &&
        updates.maxMembers < existing.memberIds.length
      ) {
        throw new Error(
          `Max members cannot be less than current member count (${existing.memberIds.length}).`
        );
      }

      const updated: StudyGroup = {
        ...existing,
        ...updates,
        name: updates.name !== undefined ? updates.name.trim() : existing.name,
        description:
          updates.description !== undefined
            ? updates.description.trim()
            : existing.description,
        schedule:
          updates.schedule !== undefined
            ? updates.schedule.trim()
            : existing.schedule,
        locationOrLink:
          updates.locationOrLink !== undefined
            ? updates.locationOrLink.trim()
            : existing.locationOrLink,
        nextSession:
          updates.nextSession !== undefined
            ? updates.nextSession.trim()
            : existing.nextSession,
      };
      setGroups((prev) => prev.map((g) => (g.id === groupId ? updated : g)));
      addToast(`Updated "${updated.name}".`, 'success');
      return updated;
    },
    [addToast, groups, isSandboxMode]
  );

  const archiveGroup = useCallback(
    async (groupId: string): Promise<StudyGroup> => {
      if (!isSandboxMode) {
        const archived = await apiClient.archiveGroup(groupId);
        setGroups((prev) => prev.map((g) => (g.id === groupId ? archived : g)));
        addToast(`Archived "${archived.name}".`, 'info');
        return archived;
      }

      const existing = groups.find((g) => g.id === groupId);
      if (!existing) {
        throw new Error('Study group not found.');
      }
      const archived: StudyGroup = { ...existing, status: 'ARCHIVED' };
      setGroups((prev) => prev.map((g) => (g.id === groupId ? archived : g)));
      addToast(`Archived "${archived.name}".`, 'info');
      return archived;
    },
    [addToast, groups, isSandboxMode]
  );

  const deleteGroup = useCallback(
    async (groupId: string): Promise<void> => {
      if (!isSandboxMode) {
        await apiClient.deleteGroup(groupId);
      }
      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      setJoinedGroupIds((prev) => prev.filter((id) => id !== groupId));
      addToast('Study group deleted.', 'info');
    },
    [addToast, isSandboxMode]
  );

  const fetchGroupDetail = useCallback(
    async (
      groupId: string
    ): Promise<{
      group: StudyGroup;
      members: GroupMemberSummary[];
      joinRequests?: GroupJoinRequest[];
    }> => {
      if (!isSandboxMode) {
        const detail = await apiClient.getGroupDetail(groupId);
        let members = detail.members;
        if (members.length === 0 && detail.group.memberIds.length > 0) {
          members = await apiClient.listGroupMembers(groupId).catch(() => []);
        }
        const mergedGroup: StudyGroup = {
          ...detail.group,
          ...(members.length > 0 ? { members } : {}),
        };
        setGroups((prev) => {
          const exists = prev.some((g) => g.id === groupId);
          return exists
            ? prev.map((g) => (g.id === groupId ? mergedGroup : g))
            : [mergedGroup, ...prev];
        });
        if (mergedGroup.isMember || mergedGroup.memberIds.includes(currentUser.id)) {
          setJoinedGroupIds((prev) =>
            prev.includes(groupId) ? prev : [...prev, groupId]
          );
        }
        if (detail.joinRequests) {
          setGroupJoinRequests((prev) => ({
            ...prev,
            [groupId]: detail.joinRequests!,
          }));
        }
        return {
          group: mergedGroup,
          members,
          joinRequests: detail.joinRequests,
        };
      }

      const existing = groupsRef.current.find((g) => g.id === groupId);
      if (!existing) {
        throw new Error('Study group not found.');
      }
      const activeUser = currentUserRef.current;
      const lookup = new Map<string, Student>();
      studentsRef.current.forEach((s) => lookup.set(s.id, s));
      const members: GroupMemberSummary[] = existing.memberIds.map((id) => {
        if (id === activeUser.id) {
          return {
            id: activeUser.id,
            userId: activeUser.id,
            name: activeUser.name,
            email: activeUser.email,
            memberId: activeUser.memberId,
            avatarInitials: activeUser.avatarInitials,
            memberRole: existing.creatorId === id ? 'CREATOR' : 'MEMBER',
            branch: activeUser.branch,
            semester: activeUser.semester,
            studyMode: activeUser.studyMode,
            bio: activeUser.bio,
            subjects: activeUser.subjects,
            availabilitySlots: activeUser.availabilitySlots,
            joinedAt: new Date().toISOString(),
          };
        }
        const stu = lookup.get(id);
        return {
          id,
          userId: id,
          name: stu?.name ?? 'Campus Peer',
          email: stu?.email ?? '',
          memberId: stu?.studentId,
          avatarInitials: stu?.avatarInitials ?? getInitials(stu?.name ?? 'Peer'),
          memberRole: existing.creatorId === id ? 'CREATOR' : 'MEMBER',
          branch: stu?.branch,
          semester: stu?.semester,
          studyMode: stu?.studyMode,
          bio: stu?.bio,
          subjects: stu?.subjects,
          availabilitySlots: stu?.availabilitySlots,
          joinedAt: new Date().toISOString(),
        };
      });
      return {
        group: { ...existing, members },
        members,
        joinRequests: groupJoinRequestsRef.current[groupId],
      };
    },
    [currentUser.id, isSandboxMode]
  );

  const listCreatedGroups = useCallback(async (): Promise<StudyGroup[]> => {
    if (!isSandboxMode) {
      try {
        const created = await apiClient.listCreatedGroups();
        setGroups((prev) => {
          const map = new Map(prev.map((g) => [g.id, g]));
          created.forEach((g) => map.set(g.id, g));
          return Array.from(map.values());
        });
        return created;
      } catch {
        return groupsRef.current.filter((g) => g.creatorId === currentUser.id);
      }
    }
    return groupsRef.current.filter((g) => g.creatorId === currentUser.id);
  }, [currentUser.id, isSandboxMode]);

  const listJoinedGroups = useCallback(async (): Promise<StudyGroup[]> => {
    if (!isSandboxMode) {
      try {
        const joined = await apiClient.listJoinedGroups();
        setGroups((prev) => {
          const map = new Map(prev.map((g) => [g.id, g]));
          joined.forEach((g) => map.set(g.id, g));
          return Array.from(map.values());
        });
        setJoinedGroupIds((prev) => {
          const set = new Set(prev);
          joined.forEach((g) => set.add(g.id));
          return Array.from(set);
        });
        return joined;
      } catch {
        return groupsRef.current.filter(
          (g) =>
            joinedGroupIdsRef.current.includes(g.id) ||
            g.memberIds.includes(currentUser.id)
        );
      }
    }
    return groupsRef.current.filter(
      (g) =>
        joinedGroupIdsRef.current.includes(g.id) ||
        g.memberIds.includes(currentUser.id)
    );
  }, [currentUser.id, isSandboxMode]);

  const loadGroupJoinRequests = useCallback(
    async (groupId: string): Promise<GroupJoinRequest[]> => {
      if (!isSandboxMode) {
        const list = await apiClient.listGroupJoinRequests(groupId);
        setGroupJoinRequests((prev) => ({ ...prev, [groupId]: list }));
        return list;
      }
      return groupJoinRequestsRef.current[groupId] ?? [];
    },
    [isSandboxMode]
  );

  const submitGroupJoinRequest = useCallback(
    async (groupId: string, message = ''): Promise<GroupJoinRequest> => {
      if (!isSandboxMode) {
        const created = await apiClient.submitGroupJoinRequest(groupId, message);
        setGroupJoinRequests((prev) => {
          const current = prev[groupId] ?? [];
          const filtered = current.filter((r) => r.id !== created.id);
          return { ...prev, [groupId]: [created, ...filtered] };
        });
        addToast('Join request submitted for coordinator review.', 'success');
        return created;
      }

      const created: GroupJoinRequest = {
        id: `gjr-${Date.now()}`,
        groupId,
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email,
        memberId: currentUser.memberId,
        branch: currentUser.branch,
        semester: currentUser.semester,
        message: message.trim(),
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      setGroupJoinRequests((prev) => ({
        ...prev,
        [groupId]: [created, ...(prev[groupId] ?? [])],
      }));
      addToast('Join request submitted for coordinator review.', 'success');
      return created;
    },
    [
      addToast,
      currentUser.branch,
      currentUser.email,
      currentUser.id,
      currentUser.memberId,
      currentUser.name,
      currentUser.semester,
      isSandboxMode,
    ]
  );

  const respondGroupJoinRequest = useCallback(
    async (
      groupId: string,
      requestId: string,
      status: 'APPROVED' | 'REJECTED'
    ): Promise<GroupJoinRequest> => {
      if (!isSandboxMode) {
        const updated = await apiClient.respondGroupJoinRequest(
          groupId,
          requestId,
          status
        );
        setGroupJoinRequests((prev) => ({
          ...prev,
          [groupId]: (prev[groupId] ?? []).map((r) =>
            r.id === requestId ? updated : r
          ),
        }));
        if (status === 'APPROVED') {
          try {
            const detail = await apiClient.getGroupDetail(groupId);
            setGroups((prev) =>
              prev.map((g) => (g.id === groupId ? detail.group : g))
            );
          } catch {
            setGroups((prev) =>
              prev.map((g) =>
                g.id === groupId && !g.memberIds.includes(updated.userId)
                  ? { ...g, memberIds: [...g.memberIds, updated.userId] }
                  : g
              )
            );
          }
        }
        addToast(
          status === 'APPROVED'
            ? 'Member approved and added to study group.'
            : 'Join request declined.',
          status === 'APPROVED' ? 'success' : 'info'
        );
        return updated;
      }

      let updatedItem: GroupJoinRequest | undefined;
      setGroupJoinRequests((prev) => ({
        ...prev,
        [groupId]: (prev[groupId] ?? []).map((r) => {
          if (r.id !== requestId) return r;
          updatedItem = { ...r, status, reviewedBy: currentUser.id };
          return updatedItem;
        }),
      }));
      if (!updatedItem) {
        throw new Error('Join request not found.');
      }
      if (status === 'APPROVED') {
        const approvedUserId = updatedItem.userId;
        setGroups((prev) =>
          prev.map((g) =>
            g.id === groupId && !g.memberIds.includes(approvedUserId)
              ? { ...g, memberIds: [...g.memberIds, approvedUserId] }
              : g
          )
        );
      }
      addToast(
        status === 'APPROVED'
          ? 'Member approved and added to study group.'
          : 'Join request declined.',
        status === 'APPROVED' ? 'success' : 'info'
      );
      return updatedItem;
    },
    [addToast, currentUser.id, isSandboxMode]
  );

  // Study Requests
  const createStudyRequest = useCallback(
    (data: CreateStudyRequestPayload): StudyRequest => {
      const newRequest: StudyRequest = {
        id: `req-${Date.now()}`,
        authorId: currentUser.id,
        subject: data.subject,
        topic: data.topic.trim(),
        description: data.description.trim(),
        preferredAvailability: data.preferredAvailability,
        studyMode: data.studyMode,
        preferredGroupSize: data.preferredGroupSize,
        status: 'Active',
        createdAt: 'Just now',
      };
      setStudyRequests((prev) => [newRequest, ...prev]);
      pushActivity(
        'request',
        `Posted study request: ${newRequest.topic}`,
        newRequest.subject
      );
      addToast('Study request published to peers.', 'success');
      return newRequest;
    },
    [addToast, currentUser.id, pushActivity]
  );

  const updateStudyRequest = useCallback(
    (id: string, updates: Partial<StudyRequest>) => {
      setStudyRequests((prev) =>
        prev.map((req) => (req.id === id ? { ...req, ...updates } : req))
      );
      addToast('Study request updated.', 'success');
    },
    [addToast]
  );

  const deleteStudyRequest = useCallback(
    (id: string) => {
      setStudyRequests((prev) => prev.filter((req) => req.id !== id));
      addToast('Study request removed.', 'info');
    },
    [addToast]
  );

  // Peer Tutoring
  const requestTutoring = useCallback(
    async (data: RequestTutoringPayload): Promise<TutoringRequest> => {
      if (!isSandboxMode) {
        const created = await apiClient.requestTutoring(data);
        setTutoringRequests((prev) => [created, ...prev]);
        addToast('Peer tutoring request sent.', 'success');
        return created;
      }

      const newReq: TutoringRequest = {
        id: `treq-${Date.now()}`,
        tutorId: data.tutorId,
        studentId: currentUser.id,
        studentName: currentUser.name,
        subject: data.subject,
        topic: data.topic.trim(),
        preferredTime: data.preferredTime,
        status: 'Pending',
        createdAt: 'Just now',
        note: data.note?.trim(),
      };
      setTutoringRequests((prev) => [newReq, ...prev]);
      pushActivity(
        'tutoring',
        `Requested tutoring for ${newReq.subject}`,
        newReq.topic
      );
      addToast('Peer tutoring request sent.', 'success');
      return newReq;
    },
    [addToast, currentUser.id, currentUser.name, isSandboxMode, pushActivity]
  );

  const respondTutoringRequest = useCallback(
    async (
      id: string,
      status: Exclude<TutoringRequestStatus, 'Pending'>
    ): Promise<void> => {
      if (!isSandboxMode) {
        const updated = await apiClient.respondTutoringRequest(id, status);
        setTutoringRequests((prev) =>
          prev.map((req) => (req.id === id ? updated : req))
        );
        addToast(
          status === 'Accepted'
            ? 'Tutoring session accepted!'
            : 'Tutoring request declined.',
          status === 'Accepted' ? 'success' : 'info'
        );
        return;
      }

      let targetReq: TutoringRequest | undefined;
      setTutoringRequests((prev) =>
        prev.map((req) => {
          if (req.id === id) {
            targetReq = { ...req, status };
            return targetReq;
          }
          return req;
        })
      );
      if (targetReq) {
        pushActivity(
          'tutoring',
          `${status} tutoring request from ${targetReq.studentName}`,
          targetReq.topic
        );
      }
      addToast(
        status === 'Accepted'
          ? 'Tutoring session accepted!'
          : 'Tutoring request declined.',
        status === 'Accepted' ? 'success' : 'info'
      );
    },
    [addToast, isSandboxMode, pushActivity]
  );

  const updateMyTutorProfile = useCallback(
    async (updates: Partial<TutorProfile>): Promise<void> => {
      if (!isSandboxMode) {
        const existing = currentUserRef.current.tutorProfile;
        const fallbackSubjects =
          existing?.subjects && existing.subjects.length > 0
            ? existing.subjects
            : currentUserRef.current.subjects ?? [];
        const payload: Partial<TutorProfile> = {
          subjects:
            updates.subjects !== undefined ? updates.subjects : fallbackSubjects,
          expertise:
            updates.expertise !== undefined
              ? updates.expertise
              : existing?.expertise ?? [],
          availability:
            updates.availability !== undefined
              ? updates.availability
              : existing?.availability ??
                currentUserRef.current.availabilitySlots ??
                [],
          hourlyNote:
            updates.hourlyNote !== undefined
              ? updates.hourlyNote
              : existing?.hourlyNote ?? '',
          isAvailable:
            updates.isAvailable !== undefined
              ? updates.isAvailable
              : existing?.isAvailable ?? true,
        };

        const updatedProfile = await apiClient.upsertTutorProfile(payload);
        setTutors((list) => {
          const exists = list.some(
            (t) =>
              t.id === updatedProfile.id ||
              t.studentId === updatedProfile.studentId
          );
          if (exists) {
            return list.map((t) =>
              t.id === updatedProfile.id ||
              t.studentId === updatedProfile.studentId
                ? updatedProfile
                : t
            );
          }
          return [updatedProfile, ...list];
        });
        setStudents((list) =>
          list.map((s) =>
            s.id === updatedProfile.studentId
              ? {
                  ...s,
                  isTutor: updatedProfile.isAvailable,
                  tutorProfile: updatedProfile,
                }
              : s
          )
        );
        setCurrentUser((prev) => ({
          ...prev,
          isTutor: updatedProfile.isAvailable,
          tutorProfile: updatedProfile,
        }));
        addToast('Peer tutor availability updated.', 'success');
        return;
      }

      setCurrentUser((prev) => {
        const existing: TutorProfile = prev.tutorProfile ?? {
          id: `tut-${prev.id}`,
          studentId: prev.id,
          studentName: prev.name,
          branch: prev.branch,
          semester: prev.semester,
          subjects: (prev.subjects ?? []).slice(0, 2),
          expertise: [],
          availability: (prev.availabilitySlots ?? []).slice(0, 2),
          rating: 4.8,
          sessionsCompleted: 0,
          hourlyNote: 'Peer support session',
          isAvailable: true,
        };
        const updatedProfile: TutorProfile = {
          ...existing,
          ...updates,
        };

        setTutors((list) => {
          const exists = list.some((t) => t.id === updatedProfile.id);
          if (exists) {
            return list.map((t) =>
              t.id === updatedProfile.id ? updatedProfile : t
            );
          }
          return [updatedProfile, ...list];
        });

        return {
          ...prev,
          isTutor: updatedProfile.isAvailable,
          tutorProfile: updatedProfile,
        };
      });
      addToast('Peer tutor availability updated.', 'success');
    },
    [addToast, isSandboxMode]
  );

  // Messaging & Notifications
  const markConversationRead = useCallback((conversationId: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    );
  }, []);

  const sendMessage = useCallback(
    (conversationId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const msg = {
        id: `msg-${Date.now()}`,
        senderId: currentUser.id,
        text: trimmed,
        timestamp: 'Just now',
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                messages: [...c.messages, msg],
                lastUpdated: 'Just now',
                unreadCount: 0,
              }
            : c
        )
      );
    },
    [currentUser.id]
  );

  const startConversationWith = useCallback(
    (studentId: string): string => {
      const existing = conversations.find(
        (c) =>
          c.participantIds.includes(currentUser.id) &&
          c.participantIds.includes(studentId)
      );
      if (existing) {
        markConversationRead(existing.id);
        return existing.id;
      }

      const newConv: Conversation = {
        id: `conv-${Date.now()}`,
        participantIds: [currentUser.id, studentId],
        messages: [],
        lastUpdated: 'Just now',
        unreadCount: 0,
      };
      setConversations((prev) => [newConv, ...prev]);
      return newConv.id;
    },
    [conversations, currentUser.id, markConversationRead]
  );

  const loadNotifications = useCallback(
    async (
      query?: ListNotificationsQuery & { append?: boolean }
    ): Promise<PaginatedNotificationsResponse> => {
      const page = query?.page ?? 1;
      const limit = query?.limit ?? 20;
      const isRead = query?.isRead ?? 'all';
      const type = query?.type;
      const append = Boolean(query?.append);

      lastNotificationQueryRef.current = { page: 1, limit, isRead, type };

      if (isSandboxMode) {
        const source = sandboxNotificationsRef.current;
        const filtered = source.filter((item) => {
          const itemRead = Boolean(item.read ?? item.isRead);
          if (isRead === 'true' && !itemRead) return false;
          if (isRead === 'false' && itemRead) return false;
          if (type && type !== 'ALL' && item.type !== type) return false;
          return true;
        });
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
        const start = (page - 1) * limit;
        const items = filtered.slice(start, start + limit);
        const unreadCount = source.filter(
          (item) => !(item.read ?? item.isRead)
        ).length;
        const pagination: NotificationPagination = {
          page,
          limit,
          total,
          totalPages,
        };

        setNotifications((prev) => {
          if (!append) return items;
          const seen = new Set(prev.map((n) => n.id));
          return [...prev, ...items.filter((n) => !seen.has(n.id))];
        });
        setNotificationPagination(pagination);
        setUnreadNotificationCount(unreadCount);
        setNotificationsError(null);
        return { items, pagination, unreadCount };
      }

      setNotificationsLoading(true);
      setNotificationsError(null);
      try {
        const res = await apiClient.listNotifications({
          page,
          limit,
          isRead,
          type,
        });
        setNotifications((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((n) => n.id));
          return [...prev, ...res.items.filter((n) => !seen.has(n.id))];
        });
        setNotificationPagination(res.pagination);
        setUnreadNotificationCount(res.unreadCount);
        return res;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load notifications right now.';
        setNotificationsError(message);
        return {
          items: [],
          pagination: { page, limit, total: 0, totalPages: 1 },
          unreadCount: unreadNotificationCountRef.current,
        };
      } finally {
        setNotificationsLoading(false);
      }
    },
    [isSandboxMode]
  );

  useEffect(() => {
    if (isSandboxMode || !isAuthenticated) {
      return;
    }

    const syncUnreadNotifications = async () => {
      try {
        const { unreadCount } = await apiClient.getUnreadNotificationCount();
        const prevCount = unreadNotificationCountRef.current;
        setUnreadNotificationCount(unreadCount);
        if (unreadCount !== prevCount) {
          const q = lastNotificationQueryRef.current;
          const res = await apiClient.listNotifications({
            page: 1,
            limit: q.limit ?? 20,
            isRead: q.isRead ?? 'all',
            type: q.type,
          });
          setNotifications(res.items);
          setNotificationPagination(res.pagination);
          setUnreadNotificationCount(res.unreadCount);
          setNotificationsError(null);
        }
      } catch {
        // Silent background poll failure; keep existing state
      }
    };

    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void syncUnreadNotifications();
      }
    }, 60_000);

    let focusDebounceTimer: number | undefined;
    const scheduleFocusSync = () => {
      if (focusDebounceTimer !== undefined) {
        window.clearTimeout(focusDebounceTimer);
      }
      focusDebounceTimer = window.setTimeout(() => {
        focusDebounceTimer = undefined;
        if (!document.hidden) {
          void syncUnreadNotifications();
        }
      }, 2000);
    };

    const handleFocus = () => {
      scheduleFocusSync();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleFocusSync();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      if (focusDebounceTimer !== undefined) {
        window.clearTimeout(focusDebounceTimer);
      }
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, isSandboxMode]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      let wasUnread = false;
      setNotifications((prev) =>
        prev.map((n) => {
          if (n.id === id) {
            if (!(n.read ?? n.isRead)) wasUnread = true;
            return { ...n, read: true, isRead: true };
          }
          return n;
        })
      );
      if (isSandboxMode) {
        sandboxNotificationsRef.current = sandboxNotificationsRef.current.map(
          (n) => (n.id === id ? { ...n, read: true, isRead: true } : n)
        );
        setUnreadNotificationCount(
          sandboxNotificationsRef.current.filter(
            (n) => !(n.read ?? n.isRead)
          ).length
        );
        return;
      }

      if (wasUnread) {
        setUnreadNotificationCount((prev) => Math.max(0, prev - 1));
      }

      try {
        const updated = await apiClient.markNotificationRead(id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, ...updated, read: true, isRead: true } : n))
        );
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Failed to mark notification as read.',
          'error'
        );
        void loadNotifications(lastNotificationQueryRef.current);
      }
    },
    [addToast, isSandboxMode, loadNotifications]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read: true, isRead: true }))
    );
    setUnreadNotificationCount(0);

    if (isSandboxMode) {
      sandboxNotificationsRef.current = sandboxNotificationsRef.current.map(
        (n) => ({ ...n, read: true, isRead: true })
      );
      addToast('All notifications marked as read.', 'info');
      return;
    }

    try {
      await apiClient.markAllNotificationsRead();
      addToast('All notifications marked as read.', 'info');
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to mark all notifications as read.',
        'error'
      );
      void loadNotifications(lastNotificationQueryRef.current);
    }
  }, [addToast, isSandboxMode, loadNotifications]);

  const deleteNotification = useCallback(
    async (id: string) => {
      let wasUnread = false;
      setNotifications((prev) =>
        prev.filter((n) => {
          if (n.id === id) {
            if (!(n.read ?? n.isRead)) wasUnread = true;
            return false;
          }
          return true;
        })
      );
      setNotificationPagination((prev) => ({
        ...prev,
        total: Math.max(0, prev.total - 1),
      }));

      if (isSandboxMode) {
        sandboxNotificationsRef.current =
          sandboxNotificationsRef.current.filter((n) => n.id !== id);
        setUnreadNotificationCount(
          sandboxNotificationsRef.current.filter(
            (n) => !(n.read ?? n.isRead)
          ).length
        );
        addToast('Notification deleted.', 'info');
        return;
      }

      if (wasUnread) {
        setUnreadNotificationCount((prev) => Math.max(0, prev - 1));
      }

      try {
        await apiClient.deleteNotification(id);
        addToast('Notification deleted.', 'info');
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Failed to delete notification.',
          'error'
        );
        void loadNotifications(lastNotificationQueryRef.current);
      }
    },
    [addToast, isSandboxMode, loadNotifications]
  );

  const notificationPreferencesRef = useRef(notificationPreferences);
  useLayoutEffect(() => {
    notificationPreferencesRef.current = notificationPreferences;
  }, [notificationPreferences]);

  const loadNotificationPreferences = useCallback(async (): Promise<NotificationPreferences> => {
    if (isSandboxMode) {
      setNotificationPreferencesError(null);
      return notificationPreferencesRef.current;
    }

    setNotificationPreferencesLoading(true);
    setNotificationPreferencesError(null);
    try {
      const prefs = await apiClient.getNotificationPreferences();
      setNotificationPreferences(prefs);
      return prefs;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to load notification preferences.';
      setNotificationPreferencesError(message);
      throw err;
    } finally {
      setNotificationPreferencesLoading(false);
    }
  }, [isSandboxMode]);

  const updateNotificationPreferences = useCallback(
    async (
      updates: Partial<Omit<NotificationPreferences, 'updatedAt'>>
    ): Promise<NotificationPreferences> => {
      const previous = notificationPreferencesRef.current;
      const optimistic: NotificationPreferences = {
        ...previous,
        ...updates,
        updatedAt: new Date().toISOString(),
      };

      setNotificationPreferencesError(null);
      setNotificationPreferences(optimistic);

      if (isSandboxMode) {
        addToast('Notification preferences saved (sandbox).', 'success');
        return optimistic;
      }

      try {
        const saved = await apiClient.updateNotificationPreferences(updates);
        setNotificationPreferences(saved);
        return saved;
      } catch (err) {
        setNotificationPreferences(previous);
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to update notification preferences.';
        setNotificationPreferencesError(message);
        addToast(message, 'error');
        throw err;
      }
    },
    [addToast, isSandboxMode]
  );

  const oidcSyncPending =
    !isSandboxMode &&
    oidcIsAuthenticated &&
    Boolean(oidcBearerToken) &&
    settledOidcToken !== oidcBearerToken &&
    !isAuthenticated &&
    !authError &&
    !portalUnauthorized &&
    !accountDeactivatedMessage;
  const effectiveAuthLoading =
    !isSandboxMode &&
    (authLoading || (hasOidcCallbackParamsInUrl && oidcIsLoading) || oidcSyncPending);

  const value = useMemo<AppContextValue>(
    () => ({
      awsStatus,
      isSandboxMode,
      sandboxNotice,
      isAuthenticated,
      authLoading: effectiveAuthLoading,
      isHydratingWorkspace,
      authError,
      portalUnauthorized,
      accountDeactivatedMessage,
      selectedPortal,
      pendingChallenge,
      currentUser,
      startCognitoLogin,
      clearAuthStatusErrors,
      loginWithCredentials,
      completeNewPasswordChallenge,
      cancelPendingChallenge,
      loginAsStudent,
      loginAsAdmin,
      requestPasswordReset,
      confirmPasswordReset,
      changeMyPassword,
      logout,
      refreshWorkspaceData,
      hasPermission,
      login,
      register,
      updateProfile,
      updateStudentProfileSelf,
      studentAccounts,
      createStudentAccount,
      updateStudentAccount,
      toggleStudentStatus,
      adminAccounts,
      createAdminAccount,
      updateAdminAccount,
      toggleAdminStatus,
      academicYears,
      createAcademicYear,
      updateAcademicYear,
      deleteAcademicYear,
      branches,
      createBranch,
      updateBranch,
      deleteBranch,
      semesters,
      createSemester,
      updateSemester,
      deleteSemester,
      subjects,
      createSubject,
      updateSubject,
      deleteSubject,
      pyqs,
      uploadAndCreatePyq,
      updatePyq,
      deletePyq,
      getPyqAccessUrl,
      resources,
      uploadAndCreateResource,
      updateResource,
      deleteResource,
      getResourceAccessUrl,
      notesPool,
      uploadAndCreateNotePoolItem,
      upvoteNotePoolItem,
      deleteNotePoolItem,
      getNotePoolAccessUrl,
      updateFileApproval,
      listGroupAttachments,
      uploadGroupAttachment,
      getGroupAttachmentAccessUrl,
      deleteGroupAttachment,
      listCollaborationDocuments,
      uploadCollaborationDocument,
      getCollaborationDocumentDownloadUrl,
      deleteCollaborationDocument,
      auditLogs,
      students,
      connectedStudentIds,
      connectWithStudent,
      matches,
      acceptMatch,
      declineMatch,
      sendMatchRequest,
      groups,
      joinedGroupIds,
      joinGroup,
      leaveGroup,
      createGroup,
      updateGroup,
      archiveGroup,
      deleteGroup,
      fetchGroupDetail,
      listCreatedGroups,
      listJoinedGroups,
      groupJoinRequests,
      loadGroupJoinRequests,
      submitGroupJoinRequest,
      respondGroupJoinRequest,
      studyRequests,
      createStudyRequest,
      updateStudyRequest,
      deleteStudyRequest,
      tutors,
      tutoringRequests,
      requestTutoring,
      respondTutoringRequest,
      updateMyTutorProfile,
      conversations,
      sendMessage,
      startConversationWith,
      markConversationRead,
      notifications,
      unreadNotificationCount,
      notificationsLoading,
      notificationsError,
      notificationPagination,
      loadNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      notificationPreferences,
      notificationPreferencesLoading,
      notificationPreferencesError,
      loadNotificationPreferences,
      updateNotificationPreferences,
      upcomingSessions,
      recentActivities,
      toasts,
      addToast,
      dismissToast,
      theme,
      setTheme,
      toggleTheme,
    }),
    [
      awsStatus,
      isSandboxMode,
      sandboxNotice,
      isAuthenticated,
      effectiveAuthLoading,
      isHydratingWorkspace,
      authError,
      portalUnauthorized,
      accountDeactivatedMessage,
      selectedPortal,
      pendingChallenge,
      currentUser,
      startCognitoLogin,
      clearAuthStatusErrors,
      loginWithCredentials,
      completeNewPasswordChallenge,
      cancelPendingChallenge,
      loginAsStudent,
      loginAsAdmin,
      requestPasswordReset,
      confirmPasswordReset,
      changeMyPassword,
      logout,
      refreshWorkspaceData,
      hasPermission,
      login,
      register,
      updateProfile,
      updateStudentProfileSelf,
      studentAccounts,
      createStudentAccount,
      updateStudentAccount,
      toggleStudentStatus,
      adminAccounts,
      createAdminAccount,
      updateAdminAccount,
      toggleAdminStatus,
      academicYears,
      createAcademicYear,
      updateAcademicYear,
      deleteAcademicYear,
      branches,
      createBranch,
      updateBranch,
      deleteBranch,
      semesters,
      createSemester,
      updateSemester,
      deleteSemester,
      subjects,
      createSubject,
      updateSubject,
      deleteSubject,
      pyqs,
      uploadAndCreatePyq,
      updatePyq,
      deletePyq,
      getPyqAccessUrl,
      resources,
      uploadAndCreateResource,
      updateResource,
      deleteResource,
      getResourceAccessUrl,
      notesPool,
      uploadAndCreateNotePoolItem,
      upvoteNotePoolItem,
      deleteNotePoolItem,
      getNotePoolAccessUrl,
      updateFileApproval,
      listGroupAttachments,
      uploadGroupAttachment,
      getGroupAttachmentAccessUrl,
      deleteGroupAttachment,
      listCollaborationDocuments,
      uploadCollaborationDocument,
      getCollaborationDocumentDownloadUrl,
      deleteCollaborationDocument,
      auditLogs,
      students,
      connectedStudentIds,
      connectWithStudent,
      matches,
      acceptMatch,
      declineMatch,
      sendMatchRequest,
      groups,
      joinedGroupIds,
      joinGroup,
      leaveGroup,
      createGroup,
      updateGroup,
      archiveGroup,
      deleteGroup,
      fetchGroupDetail,
      listCreatedGroups,
      listJoinedGroups,
      groupJoinRequests,
      loadGroupJoinRequests,
      submitGroupJoinRequest,
      respondGroupJoinRequest,
      studyRequests,
      createStudyRequest,
      updateStudyRequest,
      deleteStudyRequest,
      tutors,
      tutoringRequests,
      requestTutoring,
      respondTutoringRequest,
      updateMyTutorProfile,
      conversations,
      sendMessage,
      startConversationWith,
      markConversationRead,
      notifications,
      unreadNotificationCount,
      notificationsLoading,
      notificationsError,
      notificationPagination,
      loadNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      notificationPreferences,
      notificationPreferencesLoading,
      notificationPreferencesError,
      loadNotificationPreferences,
      updateNotificationPreferences,
      upcomingSessions,
      recentActivities,
      toasts,
      addToast,
      dismissToast,
      theme,
      setTheme,
      toggleTheme,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return ctx;
}
