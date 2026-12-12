export type ThemeMode = 'light' | 'dark';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'STUDENT';

export type AdminPermission =
  | 'manage_students'
  | 'manage_admins'
  | 'manage_pyqs'
  | 'manage_resources'
  | 'manage_academics'
  | 'view_audit_logs';

export type AccountStatus = 'Active' | 'Inactive' | 'PendingSetup';

export type PortalType = 'super_admin' | 'admin' | 'student';

export type AccountAuthErrorCode =
  | 'PORTAL_UNAUTHORIZED'
  | 'ACCOUNT_DEACTIVATED'
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHENTICATED';

export interface PortalUnauthorizedInfo {
  requiredPortal: PortalType;
  actualRole: UserRole;
  message: string;
}

export type StudyMode = 'Online' | 'In-Person' | 'Hybrid';

export type AcademicBranch =
  | 'CSE'
  | 'AI & ML'
  | 'ECE'
  | 'IT'
  | 'Data Science'
  | 'Mechanical';

export interface TutorProfile {
  id: string;
  studentId: string;
  studentName?: string;
  branch?: string;
  semester?: number;
  subjects: string[];
  expertise: string[];
  availability: string[];
  rating: number;
  sessionsCompleted: number;
  hourlyNote: string;
  isAvailable: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  avatarInitials: string;
  role: UserRole;
  status: AccountStatus;
  memberId: string;
  branch?: string;
  semester?: number;
  academicYear?: string;
  permissions?: AdminPermission[];
  bio?: string;
  subjects?: string[];
  skills?: string[];
  studyPreferences?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  isTutor?: boolean;
  tutorProfile?: TutorProfile;
  gpa?: string;
  collegeId?: string;
  notificationsEnabled?: boolean;
  emailDigestEnabled?: boolean;
  createdAt?: string;
  lastLoginAt?: string;
}

export interface StudentAccount {
  id: string;
  name: string;
  studentId: string;
  email: string;
  avatarInitials: string;
  branch: string;
  semester: number;
  academicYear: string;
  status: AccountStatus;
  bio: string;
  subjects: string[];
  skills: string[];
  studyPreferences: string[];
  studyMode: StudyMode;
  availabilitySlots: string[];
  isTutor: boolean;
  tutorProfile?: TutorProfile;
  gpa?: string;
  createdAt: string;
}

export interface AdminAccount {
  id: string;
  name: string;
  adminId: string;
  email: string;
  avatarInitials: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  permissions: AdminPermission[];
  status: AccountStatus;
  createdAt: string;
  lastLoginAt?: string;
}

export interface AcademicYearItem {
  id: string;
  label: string;
  isCurrent: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BranchItem {
  id: string;
  code: string;
  name: string;
  departmentHead?: string;
  isActive: boolean;
}

export interface SemesterItem {
  id: string;
  number: number;
  label: string;
  academicYear: string;
  isAvailable: boolean;
}

export interface SubjectItem {
  id: string;
  code: string;
  name: string;
  branchId?: string;
  branchCode?: string;
  branchName?: string;
  semesterId?: string;
  semesterNumber: number;
  semester?: number;
  academicYear?: string;
  credits: number;
  description?: string;
  pyqCount?: number;
  resourceCount?: number;
}

export type FileUploadCategory =
  | 'pyqs'
  | 'study-resources'
  | 'notes-pool'
  | 'group-attachments'
  | 'collaborations';

export type DocumentAccessScope =
  | 'PUBLIC'
  | 'GROUP_ONLY'
  | 'COLLABORATION_ONLY'
  | 'PRIVATE';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type UploadPhase = 'presigning' | 'uploading' | 'confirming';

export interface UploadProgressState {
  phase: UploadPhase;
  percent: number;
  label: string;
}

export interface DocumentRecord {
  id: string;
  documentId?: string;
  originalFilename: string;
  objectKey: string;
  s3Key?: string;
  bucketName: string;
  fileSizeBytes: number;
  fileSizeLabel?: string;
  mimeType: string;
  uploadedBy?: string;
  uploadedByName?: string;
  category: string;
  approvalStatus?: ApprovalStatus;
  academicYear?: string;
  branch?: string;
  semester?: number;
  subjectId?: string;
  subjectName?: string;
  subjectCode?: string;
  examType?: string;
  groupId?: string;
  collaborationId?: string;
  visibility?: DocumentAccessScope;
  accessScope?: DocumentAccessScope;
  checksumSha256?: string;
  etag?: string;
  verifiedAt?: string;
  uploadTimestamp?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ListFilesQuery {
  category?: FileUploadCategory | string;
  groupId?: string;
  collaborationId?: string;
  visibility?: DocumentAccessScope;
  accessScope?: DocumentAccessScope;
  branch?: string;
  semester?: number;
  academicYear?: string;
  subjectId?: string;
  subjectCode?: string;
  approvalStatus?: ApprovalStatus;
  uploadedBy?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedFilesResponse {
  items: DocumentRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type ExamType = 'Mid-Semester' | 'End-Semester' | 'Supplementary' | 'Quiz';

export interface PYQPaper {
  id: string;
  documentId?: string;
  approvalStatus?: ApprovalStatus;
  title: string;
  academicYear: string;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  examType: ExamType;
  s3Key: string;
  fileName: string;
  fileSizeLabel: string;
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  branchId?: string;
  semesterId?: string;
  subjectId?: string;
  fileSizeBytes?: number;
}

export type StudyResourceType = 'Notes' | 'PDF Guide' | 'Lab Manual' | 'Question Bank';

export interface StudyResource {
  id: string;
  documentId?: string;
  approvalStatus?: ApprovalStatus;
  title: string;
  description: string;
  resourceType: StudyResourceType;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  s3Key: string;
  fileName: string;
  fileSizeLabel: string;
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  branchId?: string;
  subjectId?: string;
  fileSizeBytes?: number;
}

export interface NotesPoolItem {
  id: string;
  documentId?: string;
  approvalStatus?: ApprovalStatus;
  title: string;
  summary: string;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  tags: string[];
  upvotes: number;
  s3Key: string;
  fileName: string;
  fileSizeLabel: string;
  fileSizeBytes?: number;
  mimeType?: string;
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  branchId?: string;
  subjectId?: string;
}

export type GroupJoinRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type GroupJoinPolicy = 'OPEN' | 'RESTRICTED';

export type GroupStatus = 'ACTIVE' | 'ARCHIVED';

export interface GroupMemberSummary {
  id: string;
  userId: string;
  name: string;
  email: string;
  memberId?: string;
  avatarInitials: string;
  memberRole: 'CREATOR' | 'MODERATOR' | 'MEMBER';
  branch?: string;
  semester?: number;
  studyMode?: StudyMode;
  bio?: string;
  subjects?: string[];
  availabilitySlots?: string[];
  joinedAt: string;
}

export interface GroupJoinRequest {
  id: string;
  groupId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  memberId?: string;
  branch?: string;
  semester?: number;
  message: string;
  status: GroupJoinRequestStatus;
  reviewedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface StudyGroup {
  id: string;
  name: string;
  subjectId?: string;
  subject: string;
  subjectName?: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  memberIds: string[];
  memberCount?: number;
  members?: GroupMemberSummary[];
  creatorId: string;
  creatorName?: string;
  branch?: string;
  semester?: number;
  tags: string[];
  nextSession: string;
  joinPolicy?: GroupJoinPolicy;
  status?: GroupStatus;
  isMember?: boolean;
  myJoinRequestStatus?: GroupJoinRequestStatus;
  createdAt?: string;
  updatedAt?: string;
}

export type TutoringRequestStatus = 'Pending' | 'Accepted' | 'Declined';

export interface TutoringRequest {
  id: string;
  tutorId: string;
  studentId: string;
  studentName: string;
  subject: string;
  topic: string;
  preferredTime: string;
  status: TutoringRequestStatus;
  createdAt: string;
  note?: string;
}

export type AuditLogCategory =
  | 'auth'
  | 'student'
  | 'admin'
  | 'pyq'
  | 'resource'
  | 'academic';

export interface AuditLogItem {
  id: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  target: string;
  timestamp: string;
  category: AuditLogCategory;
}

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export interface AwsIntegrationStatus {
  mode: 'aws' | 'sandbox';
  backendMode?: 'local-api' | 'aws-api' | 'sandbox';
  region: string;
  cognitoConfigured: boolean;
  apiConfigured: boolean;
  cloudfrontConfigured: boolean;
  missingVars: string[];
}

export interface CognitoAuthSession {
  idToken: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  username: string;
  rememberSession: boolean;
}

export interface PendingAuthChallenge {
  challengeName: 'NEW_PASSWORD_REQUIRED';
  session: string;
  username: string;
  portal: PortalType;
  rememberSession: boolean;
  challengeParameters?: Record<string, string>;
}

export interface PresignedUploadResponse {
  documentId?: string;
  uploadUrl: string;
  s3Key: string;
  objectKey?: string;
  bucketName?: string;
  expiresInSeconds?: number;
}

export interface PresignFileUploadPayload {
  category: FileUploadCategory;
  fileName: string;
  contentType: string;
  fileSizeBytes?: number;
  checksumSha256?: string;
  academicYear?: string;
  branch?: string;
  semester?: number;
  subjectId?: string;
  subjectName?: string;
  subjectCode?: string;
  examType?: ExamType;
  groupId?: string;
  collaborationId?: string;
  visibility?: DocumentAccessScope;
  accessScope?: DocumentAccessScope;
}

export interface PresignFileUploadResponse {
  documentId?: string;
  intentId?: string;
  uploadUrl: string;
  objectKey: string;
  s3Key: string;
  bucketName: string;
  expiresInSeconds: number;
  uploadHeaders?: Record<string, string>;
}

export interface ConfirmUploadPayload {
  documentId?: string;
  intentId?: string;
  checksumSha256?: string;
  category?: FileUploadCategory;
  title?: string;
  description?: string;
  summary?: string;
  academicYear?: string;
  examType?: ExamType;
  resourceType?: StudyResourceType;
  branch?: string;
  branchId?: string;
  semester?: number;
  semesterId?: string;
  subject?: string;
  subjectId?: string;
  subjectCode?: string;
  tags?: string[];
  groupId?: string;
  collaborationId?: string;
  visibility?: DocumentAccessScope;
  accessScope?: DocumentAccessScope;
}

export interface PresignedDownloadResponse {
  downloadUrl: string;
  fileName?: string;
  expiresInSeconds?: number;
  documentId?: string;
}

export interface CreateStudentAccountPayload {
  name: string;
  studentId: string;
  email: string;
  branch: string;
  semester: number;
  academicYear: string;
  status?: AccountStatus;
  subjects?: string[];
  skills?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  bio?: string;
  isTutor?: boolean;
  temporaryPassword?: string;
  sendInviteEmail?: boolean;
}

export interface UpdateStudentAccountPayload {
  name?: string;
  studentId?: string;
  branch?: string;
  semester?: number;
  academicYear?: string;
  status?: AccountStatus;
  subjects?: string[];
  skills?: string[];
  studyPreferences?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  bio?: string;
  isTutor?: boolean;
}

export interface CreateAdminAccountPayload {
  name: string;
  adminId: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  permissions: AdminPermission[];
  status?: AccountStatus;
  temporaryPassword?: string;
}

export interface UpdateAdminAccountPayload {
  name?: string;
  adminId?: string;
  role?: 'SUPER_ADMIN' | 'ADMIN';
  permissions?: AdminPermission[];
  status?: AccountStatus;
}

export interface CreateAcademicYearPayload {
  label: string;
  isCurrent?: boolean;
  isActive?: boolean;
}

export interface CreateBranchPayload {
  code: string;
  name: string;
  departmentHead?: string;
  isActive?: boolean;
}

export interface CreateSemesterPayload {
  number: number;
  label: string;
  academicYear: string;
  isAvailable?: boolean;
}

export interface CreateSubjectPayload {
  code: string;
  name: string;
  branchId: string;
  branchName?: string;
  semesterNumber: number;
  credits: number;
  description?: string;
}

export interface CreatePYQPayload {
  title: string;
  academicYear: string;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  examType: ExamType;
  file?: File;
  fileName?: string;
  fileSizeLabel?: string;
  fileSizeBytes?: number;
  s3Key?: string;
  documentId?: string;
  branchId?: string;
  semesterId?: string;
  subjectId?: string;
}

export interface CreateStudyResourcePayload {
  title: string;
  description: string;
  resourceType: StudyResourceType;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  file?: File;
  fileName?: string;
  fileSizeLabel?: string;
  fileSizeBytes?: number;
  s3Key?: string;
  documentId?: string;
  branchId?: string;
  subjectId?: string;
}

export interface CreateNotesPoolPayload {
  title: string;
  summary: string;
  branch: string;
  semester: number;
  subject: string;
  subjectCode: string;
  tags?: string[];
  file?: File;
  fileName?: string;
  fileSizeLabel?: string;
  fileSizeBytes?: number;
  s3Key?: string;
  documentId?: string;
  branchId?: string;
  subjectId?: string;
}

export interface StudentProfileSelfUpdatePayload {
  bio?: string;
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  skills?: string[];
  studyPreferences?: string[];
  notificationsEnabled?: boolean;
  emailDigestEnabled?: boolean;
}

export interface AdminDashboardSummary {
  totalStudents: number;
  activeStudents: number;
  totalAdmins: number;
  totalPyqs: number;
  totalResources: number;
  totalBranches: number;
  totalSubjects: number;
  recentAuditLogs: AuditLogItem[];
  recentResources: StudyResource[];
  recentPyqs: PYQPaper[];
}

export interface StudentDashboardSummary {
  branch: string;
  semester: number;
  academicYear: string;
  pyqCount: number;
  resourceCount: number;
  subjectCount: number;
  groupCount: number;
  tutorCount: number;
  recentPyqs: PYQPaper[];
  recentResources: StudyResource[];
}

// Compatibility types retained for existing peer-study components & pages
export interface Student {
  id: string;
  name: string;
  email: string;
  avatarInitials: string;
  branch: AcademicBranch | string;
  semester: number;
  bio: string;
  subjects: string[];
  skills: string[];
  studyPreferences: string[];
  studyMode: StudyMode;
  availabilitySlots: string[];
  isTutor: boolean;
  tutorProfile?: TutorProfile;
  gpa?: string;
  collegeId?: string;
  studentId?: string;
  academicYear?: string;
  status?: AccountStatus;
}

export type StudyRequestStatus = 'Active' | 'Matched' | 'Completed';

export interface StudyRequest {
  id: string;
  authorId: string;
  subject: string;
  topic: string;
  description: string;
  preferredAvailability: string;
  studyMode: StudyMode;
  preferredGroupSize: string;
  status: StudyRequestStatus;
  createdAt: string;
}

export type MatchStatus = 'Recommended' | 'Pending' | 'Connected' | 'Declined';

export interface MatchRecommendation {
  id: string;
  studentId: string;
  sampleCompatibilityScore: number;
  subjectOverlapScore: number;
  availabilityOverlapScore: number;
  sharedSubjects: string[];
  matchingAvailability: string[];
  matchReason: string;
  status: MatchStatus;
  isSampleData?: boolean;
}

export interface Message {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  messages: Message[];
  lastUpdated: string;
  unreadCount: number;
}

export type NotificationType =
  | 'MATCH_REQUEST_RECEIVED'
  | 'MATCH_REQUEST_ACCEPTED'
  | 'MATCH_REQUEST_DECLINED'
  | 'MATCH_REQUEST_CANCELLED'
  | 'MATCH_REQUEST_EXPIRED'
  | 'COLLABORATION_ACTIVATED'
  | 'SESSION_PROPOSED'
  | 'SESSION_CONFIRMED'
  | 'SESSION_RESCHEDULED'
  | 'SESSION_CANCELLED'
  | 'SESSION_COMPLETED'
  | 'FEEDBACK_RECEIVED'
  | 'match'
  | 'group_invite'
  | 'tutoring'
  | 'request_update';

export interface NotificationItem {
  id: string;
  userId?: string;
  type: NotificationType;
  title: string;
  message?: string;
  description: string;
  timestamp: string;
  createdAt?: string;
  read: boolean;
  isRead?: boolean;
  readAt?: string | null;
  actionPath?: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListNotificationsQuery {
  page?: number;
  limit?: number;
  isRead?: 'all' | 'true' | 'false';
  type?: NotificationType | 'ALL';
}

export interface PaginatedNotificationsResponse {
  items: NotificationItem[];
  pagination: NotificationPagination;
  unreadCount: number;
}

export interface NotificationPreferences {
  peerMatchingEnabled: boolean;
  studyGroupsEnabled: boolean;
  tutoringEnabled: boolean;
  resourcesEnabled: boolean;
  emailEnabled: boolean;
  updatedAt?: string;
}

export interface ActivityItem {
  id: string;
  type: 'group' | 'match' | 'request' | 'tutoring' | 'message';
  title: string;
  detail: string;
  timestamp: string;
}

export interface UpcomingSession {
  id: string;
  title: string;
  subject: string;
  type: 'Study Group' | 'Peer Tutoring' | 'Study Partner';
  dateLabel: string;
  timeLabel: string;
  mode: StudyMode;
  locationOrLink: string;
  participantCount: number;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password?: string;
  branch: string;
  semester: number;
  subjects: string[];
  skills?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  bio?: string;
  collegeId?: string;
  isTutor?: boolean;
}

export interface CreateGroupPayload {
  name: string;
  subject: string;
  subjectId?: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  tags: string[];
  nextSession: string;
  branch?: string;
  semester?: number;
  joinPolicy?: GroupJoinPolicy;
}

export type UpdateGroupPayload = Partial<CreateGroupPayload> & {
  status?: GroupStatus;
};

export interface CreateStudyRequestPayload {
  subject: string;
  topic: string;
  description: string;
  preferredAvailability: string;
  studyMode: StudyMode;
  preferredGroupSize: string;
}

export interface RequestTutoringPayload {
  tutorId: string;
  subject: string;
  topic: string;
  preferredTime: string;
  note?: string;
}

// Smart Peer Connect (Phase 7)
export type KnowledgeLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type LearningGoal =
  | 'Conceptual understanding'
  | 'Exam preparation'
  | 'Practice'
  | 'Project assistance'
  | 'Revision'
  | 'Interview preparation';

export type PeerLearningFormat =
  | 'Online'
  | 'In-Person'
  | 'Group'
  | 'One-to-one'
  | 'Hybrid';

export type PeerLearningMethod =
  | 'Visual learning'
  | 'Practical learning'
  | 'Discussion'
  | 'Step-by-step explanations'
  | 'Practice questions';

export type PeerMatchStatus =
  | 'Pending'
  | 'Accepted'
  | 'Declined'
  | 'Cancelled'
  | 'Expired';

export type PeerCompatibilityBand =
  | 'Excellent Match'
  | 'Strong Match'
  | 'Potential Match'
  | 'Low Compatibility';

export type PeerLearningRequestStatus =
  | 'OPEN'
  | 'MATCHED'
  | 'CLOSED'
  | 'CANCELLED';

export interface PeerAvailabilitySlot {
  id?: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  timezone: string;
  isActive?: boolean;
}

export interface TeachTopicEntry {
  subjectId?: string;
  subjectCode?: string;
  subjectName: string;
  topicIds?: string[];
  topics: string[];
  relatedTopics?: string[];
  maxTeachLevel?: KnowledgeLevel;
  goals?: string[];
}

export type OpportunityType =
  | 'LOOKING_TO_LEARN'
  | 'AVAILABLE_TO_TEACH'
  | 'MUTUAL_LEARNING';

export type OpportunityStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'PAUSED'
  | 'FULFILLED'
  | 'EXPIRED'
  | 'CANCELLED';

export type RecommendationType = 'DIRECT' | 'RECIPROCAL';

export interface SubjectTopicItem {
  id: string;
  subjectId: string;
  slug: string;
  name: string;
  clusterKey?: string;
  aliases: string[];
}

export interface StructuredLearnTopic {
  subjectId?: string;
  subjectCode?: string;
  subjectName: string;
  topicIds?: string[];
  topics: string[];
}

export interface LearningOpportunity {
  id: string;
  studentId: string;
  studentDisplayName?: string;
  branch?: string;
  semester?: number;
  opportunityType: OpportunityType;
  subjectId?: string | null;
  subjectName: string;
  subjectCode?: string | null;
  topicIds: string[];
  selectedTopics: string[];
  reverseSubjectId?: string | null;
  reverseSubjectName?: string | null;
  reverseSubjectCode?: string | null;
  reverseTopicIds: string[];
  reverseTopics: string[];
  learningGoal: LearningGoal | string;
  currentKnowledgeLevel: KnowledgeLevel;
  expertiseLevel?: KnowledgeLevel | null;
  teachingCapabilities: string[];
  preferredLearningMethods: string[];
  languages: string[];
  learningFormat: PeerLearningFormat | string;
  mandatoryFormat: boolean;
  availabilitySlots: PeerAvailabilitySlot[];
  sessionDurationMinutes: number;
  description: string;
  discoverable: boolean;
  maxCollaborations?: number | null;
  activeCollaborationsCount: number;
  status: OpportunityStatus;
  expiresAt?: string | null;
  legacyLearningRequestId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateLearningOpportunityPayload {
  opportunityType: OpportunityType;
  subjectId?: string | null;
  subjectName: string;
  subjectCode?: string | null;
  topicIds?: string[];
  selectedTopics?: string[];
  reverseSubjectId?: string | null;
  reverseSubjectName?: string | null;
  reverseSubjectCode?: string | null;
  reverseTopicIds?: string[];
  reverseTopics?: string[];
  learningGoal?: LearningGoal | string;
  currentKnowledgeLevel?: KnowledgeLevel;
  expertiseLevel?: KnowledgeLevel | null;
  teachingCapabilities?: string[];
  preferredLearningMethods?: string[];
  languages?: string[];
  learningFormat?: PeerLearningFormat | string;
  mandatoryFormat?: boolean;
  availabilitySlots?: PeerAvailabilitySlot[];
  sessionDurationMinutes?: number;
  description?: string;
  discoverable?: boolean;
  maxCollaborations?: number | null;
  status?: OpportunityStatus;
  expiresAt?: string | null;
  confirmed?: boolean;
}

export type UpdateLearningOpportunityPayload = Partial<CreateLearningOpportunityPayload>;

export interface ListLearningOpportunitiesQuery {
  type?: OpportunityType;
  status?: OpportunityStatus;
  mine?: boolean;
  subjectId?: string;
  topic?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedOpportunitiesResponse {
  items: LearningOpportunity[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PeerConnectProfile {
  id?: string;
  userId: string;
  displayName?: string;
  branch?: string;
  semester?: number;
  discoverable: boolean;
  isAvailable?: boolean;
  learningIntro: string;
  teachTopics: TeachTopicEntry[];
  learnTopics: string[];
  learnTopicsStructured?: StructuredLearnTopic[];
  subjects?: string[];
  skills?: string[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots: PeerAvailabilitySlot[];
  maxActiveCollaborations?: number | null;
  activeCollaborationsCount?: number;
  hourlyNote?: string;
  reliabilityScore?: number | null;
  completedCollaborations?: number;
  blockedUserIds?: string[];
  updatedAt?: string;
}

export interface UpsertPeerProfilePayload {
  discoverable: boolean;
  learningIntro: string;
  teachTopics: TeachTopicEntry[];
  learnTopics: string[];
  learnTopicsStructured?: StructuredLearnTopic[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots: PeerAvailabilitySlot[];
  isAvailable?: boolean;
  maxActiveCollaborations?: number | null;
  activeCollaborationsCount?: number;
  hourlyNote?: string;
}

export interface PeerLearningRequest {
  id: string;
  requesterId: string;
  opportunityId?: string;
  subjectId?: string | null;
  subjectName: string;
  subjectCode?: string | null;
  topicIds?: string[];
  selectedTopics: string[];
  learningGoal: LearningGoal | string;
  knowledgeLevel: KnowledgeLevel;
  preferredMethods: string[];
  preferredLanguage: string;
  learningFormat: PeerLearningFormat | string;
  mandatoryFormat: boolean;
  sessionDurationMinutes: number;
  availabilityPreferences?: PeerAvailabilitySlot[];
  description?: string;
  status: PeerLearningRequestStatus;
  createdAt: string;
  updatedAt?: string;
}

export interface CreatePeerRequestPayload {
  subjectId?: string;
  subjectName: string;
  subjectCode?: string;
  topicIds?: string[];
  selectedTopics: string[];
  learningGoal: LearningGoal | string;
  knowledgeLevel: KnowledgeLevel;
  preferredMethods: string[];
  preferredLanguage: string;
  learningFormat: PeerLearningFormat | string;
  mandatoryFormat: boolean;
  sessionDurationMinutes: number;
  availabilityPreferences?: PeerAvailabilitySlot[];
  description?: string;
  confirmed?: boolean;
}

export interface PeerCriterionScores {
  subjectTopic: number | null;
  availability: number | null;
  learningGoal: number | null;
  knowledgeLevel: number | null;
  preferences: number | null;
  language: number | null;
  format: number | null;
  reliability: number | null;
}

export interface PeerRecommendationItem {
  candidateId: string;
  displayName: string;
  branch?: string;
  semester?: number;
  score: number;
  band: PeerCompatibilityBand;
  criterionScores: PeerCriterionScores;
  reasons: string[];
  limitations: string[];
  matchedTopics: string[];
  relatedTopicsMatched: string[];
  overlappingMinutes: number;
  overlapSummary: string;
  algorithmVersion?: string;
  existingMatchStatus?: PeerMatchStatus | null;
  existingMatchId?: string | null;
  targetOpportunityId?: string;
  recommendationType?: RecommendationType;
  forwardScore?: number;
  reverseScore?: number;
  reciprocalSummary?: {
    theyTeachYou: string[];
    youTeachThem: string[];
  };
  candidateCanTeach?: string[];
  candidateWantsToLearn?: string[];
}

export interface RecommendationBundle {
  opportunityId?: string;
  requestId?: string;
  directRecommendations: PeerRecommendationItem[];
  reciprocalRecommendations: PeerRecommendationItem[];
  recommendations: PeerRecommendationItem[];
}

export interface InterestedStudentItem {
  id: string;
  studentId: string;
  displayName: string;
  branch?: string;
  semester?: number;
  opportunityId?: string;
  targetOpportunityId?: string;
  opportunityType?: OpportunityType;
  subjectId?: string | null;
  subjectName?: string;
  subjectCode?: string | null;
  selectedTopics: string[];
  topicIds: string[];
  learningGoal?: string;
  learningFormat?: string;
  score?: number;
  band?: PeerCompatibilityBand;
  reasons?: string[];
  matchedTopics?: string[];
  matchId?: string;
  matchStatus?: PeerMatchStatus | null;
  note?: string;
  source?: string;
  createdAt?: string;
}

export interface TeachingOpportunityFeed {
  opportunities: LearningOpportunity[];
  myOpportunities: LearningOpportunity[];
  interestedStudents: InterestedStudentItem[];
}

export interface PublicPeerProfile {
  studentId: string;
  displayName: string;
  avatarInitials?: string;
  branch?: string;
  semester?: number;
  learningIntro?: string;
  bio?: string;
  teachTopics: TeachTopicEntry[];
  learnTopics?: string[];
  subjects?: string[];
  currentKnowledgeLevel?: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots: PeerAvailabilitySlot[];
  completedCollaborations?: number;
  discoverable?: boolean;
}

export interface PeerMatchRequest {
  id: string;
  requesterId: string;
  candidateId: string;
  learningRequestId?: string;
  opportunityId?: string;
  targetOpportunityId?: string;
  direction?: 'incoming' | 'outgoing';
  peerId?: string;
  peerDisplayName: string;
  peerBranch?: string;
  peerSemester?: number;
  subjectName?: string;
  subjectCode?: string;
  selectedTopics?: string[];
  learningGoal?: string;
  learningFormat?: string;
  compatibilityScore: number;
  compatibilityBand: PeerCompatibilityBand;
  criterionScores?: Partial<PeerCriterionScores>;
  explanationReasons: string[];
  limitationNotes?: string[];
  status: PeerMatchStatus;
  note?: string;
  expiresAt?: string;
  respondedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CreatePeerMatchPayload {
  candidateId: string;
  learningRequestId?: string;
  opportunityId?: string;
  targetOpportunityId?: string;
  note?: string;
}

export interface PeerMatchesOverview {
  incoming: PeerMatchRequest[];
  outgoing: PeerMatchRequest[];
  activeCollaborations: PeerMatchRequest[];
  blockedPeerIds?: string[];
}

export type CollaborationStatus =
  | 'Active'
  | 'Paused'
  | 'Completed'
  | 'Cancelled';

export interface PeerCollaboration {
  id: string;
  matchId: string;
  learningRequestId?: string;
  opportunityId?: string;
  targetOpportunityId?: string;
  collaborationMode?: RecommendationType;
  requesterId: string;
  candidateId: string;
  peerId?: string;
  peerDisplayName: string;
  peerBranch?: string;
  peerSemester?: number;
  subjectId?: string;
  subjectName?: string;
  subjectCode?: string;
  selectedTopics?: string[];
  learningGoal?: string;
  learningFormat?: string;
  compatibilityScore?: number;
  compatibilityBand?: PeerCompatibilityBand;
  status: CollaborationStatus;
  sessionsCount?: number;
  completedSessionsCount?: number;
  upcomingSessionAt?: string | null;
  myFeedbackSubmitted?: boolean;
  startedAt?: string;
  completedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type CollaborationSessionStatus =
  | 'Proposed'
  | 'Confirmed'
  | 'Rescheduled'
  | 'Declined'
  | 'Cancelled'
  | 'Completed';

export type CollaborationSessionAction =
  | 'Confirm'
  | 'Decline'
  | 'Reschedule'
  | 'Cancel'
  | 'Complete';

export interface CollaborationSession {
  id: string;
  collaborationId: string;
  proposedBy: string;
  proposerName?: string;
  title: string;
  subjectTopic?: string;
  description?: string;
  startAt: string;
  endAt: string;
  timezone: string;
  format: PeerLearningFormat | string;
  locationOrLink?: string;
  status: CollaborationSessionStatus;
  note?: string;
  respondedBy?: string;
  respondedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateCollaborationSessionPayload {
  title: string;
  subjectTopic?: string;
  description?: string;
  startAt: string;
  endAt: string;
  timezone: string;
  format: PeerLearningFormat | string;
  locationOrLink?: string;
}

export interface RespondCollaborationSessionPayload {
  action: CollaborationSessionAction;
  startAt?: string;
  endAt?: string;
  timezone?: string;
  locationOrLink?: string;
  note?: string;
}

export interface CollaborationFeedback {
  id: string;
  collaborationId: string;
  reviewerId: string;
  revieweeId?: string;
  reviewerName?: string;
  rating: number;
  attended?: boolean;
  helpfulnessTags?: string[];
  comment?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SubmitCollaborationFeedbackPayload {
  rating: number;
  attended?: boolean;
  helpfulnessTags?: string[];
  comment?: string;
}

export interface PeerCollaborationDetail {
  collaboration: PeerCollaboration;
  sessions: CollaborationSession[];
  feedback: CollaborationFeedback[];
}

// ============================================================================
// Student AI Chatbot
// ============================================================================

export type ChatMessageRole = 'user' | 'assistant' | 'system';

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  subjectContext?: string;
  learningLevel?: string;
  lastMessagePreview?: string;
  messageCount?: number;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: ChatMessageRole;
  content: string;
  modelUsed?: string;
  provider?: string;
  tokenCount?: number;
  createdAt: string;
}

export interface CreateChatSessionPayload {
  title?: string;
  subjectContext?: string;
  learningLevel?: string;
}

export interface UpdateChatSessionPayload {
  title?: string;
  subjectContext?: string;
  learningLevel?: string;
}

export interface SendChatMessagePayload {
  content: string;
}

export interface SendChatMessageResponse {
  session?: ChatSession;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
}

// ============================================================================
// Become a Tutor, Dynamic Assessment & Admin Review
// ============================================================================

export type TutorApplicationStatus =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETAKE_REQUIRED';

export interface TutorSubjectInput {
  id?: string;
  subjectId?: string;
  subjectCode?: string;
  subjectName: string;
  topics: string[];
  academicLevel: string;
  isVerified?: boolean;
}

export interface TutorAssessmentQuestion {
  id: string;
  questionIndex: number;
  topic: string;
  difficulty?: string;
  questionText: string;
  options: string[];
}

export interface TutorAssessmentQuestionReview {
  id: string;
  questionIndex: number;
  topic: string;
  difficulty?: string;
  questionText: string;
  options: string[];
  selectedOptionIndex: number | null;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanation: string;
}

export interface TutorTopicPerformance {
  topic: string;
  totalQuestions: number;
  correctCount: number;
  accuracyPercent: number;
  status?: string;
}

export interface TutorAssessmentResult {
  assessmentId: string;
  subjectName: string;
  academicLevel?: string;
  status: string;
  attemptNumber: number;
  maxAttempts?: number;
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  passingScore?: number;
  reviewScore?: number;
  passed: boolean;
  eligibleForReview?: boolean;
  topicPerformance: TutorTopicPerformance[];
  questions?: TutorAssessmentQuestionReview[];
  submittedAt?: string;
  createdAt?: string;
}

export interface TutorAssessmentSession {
  id: string;
  subjectName: string;
  academicLevel?: string;
  topics: string[];
  status: string;
  attemptNumber: number;
  maxAttempts?: number;
  totalQuestions: number;
  questions: TutorAssessmentQuestion[];
  result?: TutorAssessmentResult;
  createdAt: string;
  submittedAt?: string | null;
}

export interface TutorAssessmentSummary {
  scorePercent: number;
  totalQuestions: number;
  correctCount: number;
  topicPerformance: TutorTopicPerformance[];
  attemptNumber: number;
  submittedAt?: string;
}

export interface TutorApplicationRecord {
  id: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  branch?: string;
  semester?: number;
  qualification?: string;
  experience?: string;
  academicLevels?: string[];
  preferredLanguages?: string[];
  tutoringMode?: string;
  bio?: string;
  subjects?: TutorSubjectInput[];
  latestAssessmentId?: string;
  latestScorePercent?: number;
  assessmentSummary?: TutorAssessmentSummary;
  approvalStatus: TutorApplicationStatus;
  isDiscoverable: boolean;
  adminNotes?: string;
  verifiedQualificationNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface TutorOnboardingProfile {
  studentId: string;
  qualification: string;
  experience: string;
  academicLevels: string[];
  preferredLanguages: string[];
  tutoringMode: string;
  bio: string;
  subjects: TutorSubjectInput[];
  latestAssessment?: TutorAssessmentResult | null;
  activeAssessment?: TutorAssessmentSession | null;
  application?: TutorApplicationRecord | null;
  attemptsUsed?: number;
  maxAttempts?: number;
  updatedAt?: string;
}

export interface ApprovedTutorDirectoryEntry {
  id: string;
  studentId: string;
  name: string;
  avatarInitials?: string;
  branch?: string;
  semester?: number;
  qualification?: string;
  experience?: string;
  academicLevels: string[];
  preferredLanguages: string[];
  tutoringMode?: string;
  bio?: string;
  subjects: TutorSubjectInput[];
  verifiedQualificationNotes?: string;
  assessmentSummary?: TutorAssessmentSummary;
  assessmentScore?: number | null;
  assessmentDate?: string | null;
  assessmentStatus?: string | null;
  verifiedFeedback?: Array<{
    id: string;
    rating: number;
    comment?: string;
    createdAt: string;
  }>;
  averageRating?: number | null;
  feedbackCount?: number;
  scoreDisclaimer?: string;
  approvalStatus: TutorApplicationStatus;
  isDiscoverable: boolean;
  approvedAt?: string;
}

export interface SaveTutorPreferencesPayload {
  qualification: string;
  experience: string;
  academicLevels: string[];
  preferredLanguages: string[];
  tutoringMode: string;
  bio: string;
  subjects: TutorSubjectInput[];
}

export interface GenerateTutorAssessmentPayload {
  subjectName: string;
  subjectId?: string;
  topics: string[];
  academicLevel: string;
  questionCount?: number;
}

export interface TutorAssessmentAnswerInput {
  questionId: string;
  selectedOptionIndex: number;
}

export interface SubmitTutorAssessmentPayload {
  answers: TutorAssessmentAnswerInput[];
}

export interface ReviewTutorApplicationPayload {
  status: 'APPROVED' | 'REJECTED' | 'RETAKE_REQUIRED';
  adminNotes?: string;
  verifiedQualificationNotes?: string;
}
