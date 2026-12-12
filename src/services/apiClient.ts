import { awsEnvConfig, getAwsIntegrationStatus } from '../config/awsConfig';
import type {
  AcademicYearItem,
  AccountStatus,
  AdminAccount,
  AdminDashboardSummary,
  ApprovalStatus,
  ApprovedTutorDirectoryEntry,
  AuditLogItem,
  AuthUser,
  BranchItem,
  ChatMessage,
  ChatMessageRole,
  ChatSession,
  CollaborationFeedback,
  CollaborationSession,
  CollaborationSessionStatus,
  CollaborationStatus,
  ConfirmUploadPayload,
  CreateAcademicYearPayload,
  CreateAdminAccountPayload,
  CreateBranchPayload,
  CreateChatSessionPayload,
  CreateCollaborationSessionPayload,
  CreateGroupPayload,
  CreateLearningOpportunityPayload,
  CreateNotesPoolPayload,
  CreatePYQPayload,
  CreatePeerMatchPayload,
  CreatePeerRequestPayload,
  CreateSemesterPayload,
  CreateStudentAccountPayload,
  CreateStudyResourcePayload,
  CreateSubjectPayload,
  DocumentAccessScope,
  DocumentRecord,
  GenerateTutorAssessmentPayload,
  GroupJoinPolicy,
  GroupJoinRequest,
  GroupMemberSummary,
  GroupStatus,
  InterestedStudentItem,
  KnowledgeLevel,
  LearningOpportunity,
  ListFilesQuery,
  ListLearningOpportunitiesQuery,
  ListNotificationsQuery,
  MatchRecommendation,
  NotesPoolItem,
  NotificationItem,
  NotificationPreferences,
  NotificationType,
  OpportunityStatus,
  OpportunityType,
  PYQPaper,
  PaginatedFilesResponse,
  PaginatedNotificationsResponse,
  PaginatedOpportunitiesResponse,
  PeerAvailabilitySlot,
  PeerCollaboration,
  PeerCollaborationDetail,
  PeerCompatibilityBand,
  PeerConnectProfile,
  PeerCriterionScores,
  PeerLearningRequest,
  PeerLearningRequestStatus,
  PeerMatchRequest,
  PeerMatchStatus,
  PeerMatchesOverview,
  PeerRecommendationItem,
  PortalType,
  PresignFileUploadPayload,
  PresignFileUploadResponse,
  PresignedDownloadResponse,
  PresignedUploadResponse,
  PublicPeerProfile,
  RecommendationBundle,
  RecommendationType,
  RequestTutoringPayload,
  RespondCollaborationSessionPayload,
  ReviewTutorApplicationPayload,
  SaveTutorPreferencesPayload,
  SemesterItem,
  SendChatMessagePayload,
  SendChatMessageResponse,
  StructuredLearnTopic,
  StudentAccount,
  StudentDashboardSummary,
  StudentProfileSelfUpdatePayload,
  StudyGroup,
  StudyMode,
  StudyResource,
  SubjectItem,
  SubjectTopicItem,
  SubmitCollaborationFeedbackPayload,
  SubmitTutorAssessmentPayload,
  TeachTopicEntry,
  TeachingOpportunityFeed,
  TutorApplicationRecord,
  TutorApplicationStatus,
  TutorAssessmentQuestion,
  TutorAssessmentQuestionReview,
  TutorAssessmentResult,
  TutorAssessmentSession,
  TutorAssessmentSummary,
  TutorOnboardingProfile,
  TutorProfile,
  TutorSubjectInput,
  TutorTopicPerformance,
  TutoringRequest,
  TutoringRequestStatus,
  UpdateAdminAccountPayload,
  UpdateChatSessionPayload,
  UpdateGroupPayload,
  UpdateLearningOpportunityPayload,
  UpdateStudentAccountPayload,
  UpsertPeerProfilePayload,
  UserRole,
} from '../types';
import {
  getActiveAuthToken,
  getStoredSession,
  refreshSession as refreshCognitoSession,
  saveLocalAuthToken,
} from './cognitoAuth';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly requiredPortal?: PortalType;
  public readonly actualRole?: UserRole;

  constructor(
    message: string,
    status: number,
    code = 'ApiError',
    details?: unknown,
    requiredPortal?: PortalType,
    actualRole?: UserRole
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requiredPortal = requiredPortal;
    this.actualRole = actualRole;
  }
}

interface RawErrorDetails {
  requiredPortal?: PortalType;
  actualRole?: UserRole;
}

interface RawErrorBody {
  success?: boolean;
  code?: string;
  error?: string;
  message?: string;
  details?: unknown;
  requiredPortal?: PortalType;
  actualRole?: UserRole;
}

interface RawSuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

const API_V1_PREFIX = '/api/v1';

function buildV1Path(path: string): string {
  if (path.startsWith(API_V1_PREFIX)) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_V1_PREFIX}${normalized}`;
}

function isSuccessEnvelope<T>(value: unknown): value is RawSuccessEnvelope<T> {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'success' in value &&
      (value as { success?: unknown }).success === true &&
      'data' in value
  );
}

function normalizeStatus(status?: string): AccountStatus {
  if (!status) return 'Active';
  const upper = status.toUpperCase();
  if (upper === 'INACTIVE') return 'Inactive';
  if (upper === 'PENDINGSETUP' || upper === 'PENDING_SETUP') return 'PendingSetup';
  return 'Active';
}

function toBackendStatus(status?: AccountStatus): 'ACTIVE' | 'INACTIVE' | undefined {
  if (!status) return undefined;
  return status === 'Inactive' ? 'INACTIVE' : 'ACTIVE';
}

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

export function formatRelativeTime(raw?: string): string {
  if (!raw || !raw.trim()) return 'Just now';
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) {
    return raw;
  }

  const diffSeconds = Math.floor((Date.now() - parsed) / 1000);
  if (diffSeconds < 45) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  const date = new Date(parsed);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function formatDateLabel(raw?: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    return new Date().toISOString().slice(0, 10);
  }
  return raw.slice(0, 10);
}

export interface BranchRef {
  branch?: string;
  branchId?: string;
  branchCode?: string;
  branchName?: string;
}

export type BranchMatchInput = string | BranchRef | null | undefined;

function collectBranchTokens(
  value: BranchMatchInput,
  branches?: BranchItem[]
): Set<string> {
  const tokens = new Set<string>();
  if (!value) return tokens;

  const add = (raw?: string) => {
    const trimmed = raw?.trim().toLowerCase();
    if (trimmed) tokens.add(trimmed);
  };

  if (typeof value === 'string') {
    add(value);
  } else {
    add(value.branch);
    add(value.branchId);
    add(value.branchCode);
    add(value.branchName);
  }

  if (branches && branches.length > 0 && tokens.size > 0) {
    for (const b of branches) {
      const candidates = [b.id, b.code, b.name]
        .map((v) => v?.trim().toLowerCase())
        .filter((v): v is string => Boolean(v));
      if (candidates.some((c) => tokens.has(c))) {
        candidates.forEach((c) => tokens.add(c));
      }
    }
  }

  return tokens;
}

export function branchItemToRef(branch: BranchItem): BranchRef {
  return {
    branchId: branch.id,
    branchCode: branch.code,
    branchName: branch.name,
  };
}

export function matchesBranch(
  left: BranchMatchInput,
  right: BranchMatchInput,
  branches?: BranchItem[]
): boolean {
  const leftTokens = collectBranchTokens(left, branches);
  const rightTokens = collectBranchTokens(right, branches);
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) return true;
  }
  return false;
}

function mapRawSubject(raw: Record<string, unknown>): SubjectItem {
  const semesterNumber =
    Number(raw.semesterNumber ?? raw.semester_number ?? raw.semester ?? 1) || 1;
  const branchId = raw.branchId ?? raw.branch_id;
  const branchCode = raw.branchCode ?? raw.branch_code;
  const branchName = raw.branchName ?? raw.branch_name;
  const semesterId = raw.semesterId ?? raw.semester_id;
  const academicYear = raw.academicYear ?? raw.academic_year;

  return {
    id: String(raw.id ?? ''),
    code: String(raw.code ?? ''),
    name: String(raw.name ?? ''),
    branchId: branchId ? String(branchId) : undefined,
    branchCode: branchCode ? String(branchCode) : undefined,
    branchName: branchName
      ? String(branchName)
      : branchCode
        ? String(branchCode)
        : undefined,
    semesterId: semesterId ? String(semesterId) : undefined,
    semesterNumber,
    semester: typeof raw.semester === 'number' ? raw.semester : semesterNumber,
    academicYear: academicYear ? String(academicYear) : undefined,
    credits: Number(raw.credits ?? 4) || 4,
    description: raw.description ? String(raw.description) : undefined,
    pyqCount: typeof raw.pyqCount === 'number' ? raw.pyqCount : undefined,
    resourceCount:
      typeof raw.resourceCount === 'number' ? raw.resourceCount : undefined,
  };
}

function mapRawUser(raw: Record<string, unknown>): AuthUser {
  const name = String(raw.name ?? 'EduDrishti User');
  const id = String(raw.id ?? raw.userId ?? '');
  return {
    id,
    name,
    email: String(raw.email ?? ''),
    avatarInitials: String(raw.avatarInitials ?? getInitials(name)),
    role: (raw.role as AuthUser['role']) ?? 'STUDENT',
    status: normalizeStatus(raw.status as string | undefined),
    memberId: String(raw.memberId ?? raw.studentId ?? raw.adminId ?? id),
    branch: raw.branch ? String(raw.branch) : undefined,
    semester: typeof raw.semester === 'number' ? raw.semester : undefined,
    academicYear: raw.academicYear ? String(raw.academicYear) : undefined,
    permissions: Array.isArray(raw.permissions)
      ? (raw.permissions as AuthUser['permissions'])
      : undefined,
    bio: raw.bio ? String(raw.bio) : undefined,
    subjects: Array.isArray(raw.subjects) ? (raw.subjects as string[]) : undefined,
    skills: Array.isArray(raw.skills) ? (raw.skills as string[]) : undefined,
    studyPreferences: Array.isArray(raw.studyPreferences)
      ? (raw.studyPreferences as string[])
      : undefined,
    studyMode: raw.studyMode as AuthUser['studyMode'],
    availabilitySlots: Array.isArray(raw.availabilitySlots)
      ? (raw.availabilitySlots as string[])
      : undefined,
    isTutor: Boolean(raw.isTutor),
    notificationsEnabled:
      typeof raw.notificationsEnabled === 'boolean' ? raw.notificationsEnabled : true,
    emailDigestEnabled:
      typeof raw.emailDigestEnabled === 'boolean' ? raw.emailDigestEnabled : true,
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    lastLoginAt: raw.lastLoginAt ? String(raw.lastLoginAt) : undefined,
  };
}

function mapRawStudent(raw: Record<string, unknown>): StudentAccount {
  const name = String(raw.name ?? 'Student');
  const id = String(raw.id ?? raw.userId ?? '');
  return {
    id,
    name,
    studentId: String(raw.studentId ?? raw.memberId ?? id),
    email: String(raw.email ?? ''),
    avatarInitials: String(raw.avatarInitials ?? getInitials(name)),
    branch: String(raw.branch ?? 'CSE'),
    semester: typeof raw.semester === 'number' ? raw.semester : Number(raw.semester ?? 1) || 1,
    academicYear: String(raw.academicYear ?? '2025-26'),
    status: normalizeStatus(raw.status as string | undefined),
    bio: String(raw.bio ?? ''),
    subjects: Array.isArray(raw.subjects) ? (raw.subjects as string[]) : [],
    skills: Array.isArray(raw.skills) ? (raw.skills as string[]) : [],
    studyPreferences: Array.isArray(raw.studyPreferences)
      ? (raw.studyPreferences as string[])
      : [],
    studyMode: (raw.studyMode as StudentAccount['studyMode']) ?? 'Hybrid',
    availabilitySlots: Array.isArray(raw.availabilitySlots)
      ? (raw.availabilitySlots as string[])
      : [],
    isTutor: Boolean(raw.isTutor),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
  };
}

function mapRawAdmin(raw: Record<string, unknown>): AdminAccount {
  const name = String(raw.name ?? 'Administrator');
  const id = String(raw.id ?? raw.userId ?? '');
  const role = raw.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
  return {
    id,
    name,
    adminId: String(raw.adminId ?? raw.memberId ?? id),
    email: String(raw.email ?? ''),
    avatarInitials: String(raw.avatarInitials ?? getInitials(name)),
    role,
    permissions: Array.isArray(raw.permissions)
      ? (raw.permissions as AdminAccount['permissions'])
      : [],
    status: normalizeStatus(raw.status as string | undefined),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    lastLoginAt: raw.lastLoginAt ? String(raw.lastLoginAt) : undefined,
  };
}

function normalizeApprovalStatus(raw: unknown): ApprovalStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === 'PENDING' || upper === 'APPROVED' || upper === 'REJECTED') {
    return upper;
  }
  return undefined;
}

function normalizeDocumentAccessScope(
  raw: unknown
): DocumentAccessScope | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'PUBLIC' ||
    upper === 'GROUP_ONLY' ||
    upper === 'COLLABORATION_ONLY' ||
    upper === 'PRIVATE'
  ) {
    return upper;
  }
  return undefined;
}

function mapRawDocument(raw: Record<string, unknown>): DocumentRecord {
  const fileSizeBytes =
    typeof raw.fileSizeBytes === 'number'
      ? raw.fileSizeBytes
      : Number(raw.fileSizeBytes ?? raw.file_size_bytes ?? 0) || 0;
  const objectKey = String(raw.objectKey ?? raw.object_key ?? raw.s3Key ?? '');
  const id = String(raw.id ?? raw.documentId ?? raw.document_id ?? '');

  return {
    id,
    documentId: raw.documentId
      ? String(raw.documentId)
      : raw.document_id
        ? String(raw.document_id)
        : id || undefined,
    originalFilename: String(
      raw.originalFilename ?? raw.original_filename ?? raw.fileName ?? 'document'
    ),
    objectKey,
    s3Key: String(raw.s3Key ?? objectKey),
    bucketName: String(raw.bucketName ?? raw.bucket_name ?? ''),
    fileSizeBytes,
    fileSizeLabel: raw.fileSizeLabel
      ? String(raw.fileSizeLabel)
      : formatBytesLabel(fileSizeBytes),
    mimeType: String(raw.mimeType ?? raw.mime_type ?? 'application/octet-stream'),
    uploadedBy: raw.uploadedBy
      ? String(raw.uploadedBy)
      : raw.uploaded_by
        ? String(raw.uploaded_by)
        : undefined,
    uploadedByName: raw.uploadedByName
      ? String(raw.uploadedByName)
      : raw.uploaded_by_name
        ? String(raw.uploaded_by_name)
        : undefined,
    category: String(raw.category ?? 'OTHER'),
    approvalStatus: normalizeApprovalStatus(raw.approvalStatus ?? raw.approval_status),
    academicYear: raw.academicYear
      ? String(raw.academicYear)
      : raw.academic_year
        ? String(raw.academic_year)
        : undefined,
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester !== undefined && raw.semester !== null
          ? Number(raw.semester) || undefined
          : undefined,
    subjectId: raw.subjectId
      ? String(raw.subjectId)
      : raw.subject_id
        ? String(raw.subject_id)
        : undefined,
    subjectName: raw.subjectName
      ? String(raw.subjectName)
      : raw.subject_name
        ? String(raw.subject_name)
        : undefined,
    subjectCode: raw.subjectCode
      ? String(raw.subjectCode)
      : raw.subject_code
        ? String(raw.subject_code)
        : undefined,
    examType: raw.examType
      ? String(raw.examType)
      : raw.exam_type
        ? String(raw.exam_type)
        : undefined,
    groupId: raw.groupId
      ? String(raw.groupId)
      : raw.group_id
        ? String(raw.group_id)
        : undefined,
    collaborationId: raw.collaborationId
      ? String(raw.collaborationId)
      : raw.collaboration_id
        ? String(raw.collaboration_id)
        : undefined,
    visibility: normalizeDocumentAccessScope(raw.visibility),
    accessScope: normalizeDocumentAccessScope(raw.accessScope ?? raw.access_scope),
    checksumSha256: raw.checksumSha256
      ? String(raw.checksumSha256)
      : raw.checksum_sha256
        ? String(raw.checksum_sha256)
        : undefined,
    etag: raw.etag ? String(raw.etag) : undefined,
    verifiedAt: raw.verifiedAt
      ? String(raw.verifiedAt)
      : raw.verified_at
        ? String(raw.verified_at)
        : undefined,
    uploadTimestamp: raw.uploadTimestamp
      ? String(raw.uploadTimestamp)
      : raw.upload_timestamp
        ? String(raw.upload_timestamp)
        : undefined,
    createdAt: raw.createdAt
      ? String(raw.createdAt)
      : raw.created_at
        ? String(raw.created_at)
        : undefined,
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawPyq(raw: Record<string, unknown>): PYQPaper {
  const fileSizeBytes =
    typeof raw.fileSizeBytes === 'number'
      ? raw.fileSizeBytes
      : typeof raw.file_size_bytes === 'number'
        ? raw.file_size_bytes
        : undefined;
  const s3Key = String(raw.s3Key ?? raw.objectKey ?? raw.object_key ?? '');
  const fileName = String(
    raw.fileName ?? raw.originalFilename ?? raw.original_filename ?? 'pyq-paper.pdf'
  );
  return {
    id: String(raw.id ?? raw.pyqId ?? ''),
    documentId: raw.documentId
      ? String(raw.documentId)
      : raw.document_id
        ? String(raw.document_id)
        : undefined,
    approvalStatus: normalizeApprovalStatus(raw.approvalStatus ?? raw.approval_status),
    title: String(raw.title ?? ''),
    academicYear: String(raw.academicYear ?? raw.academic_year ?? '2025-26'),
    branch: String(raw.branch ?? ''),
    semester: Number(raw.semester ?? 1) || 1,
    subject: String(raw.subject ?? raw.subjectName ?? ''),
    subjectCode: String(raw.subjectCode ?? raw.subject_code ?? ''),
    examType: (raw.examType ?? raw.exam_type ?? 'End-Semester') as PYQPaper['examType'],
    s3Key,
    fileName,
    fileSizeBytes,
    fileSizeLabel: String(
      raw.fileSizeLabel ?? formatBytesLabel(fileSizeBytes)
    ),
    uploadDate: formatDateLabel(raw.uploadDate ?? raw.uploadTimestamp ?? raw.createdAt),
    uploadedBy: String(raw.uploadedBy ?? raw.uploadedByName ?? 'Admin'),
    uploadedById: raw.uploadedById ? String(raw.uploadedById) : undefined,
    branchId: raw.branchId ? String(raw.branchId) : undefined,
    semesterId: raw.semesterId ? String(raw.semesterId) : undefined,
    subjectId: raw.subjectId ? String(raw.subjectId) : undefined,
  };
}

function mapRawResource(raw: Record<string, unknown>): StudyResource {
  const fileSizeBytes =
    typeof raw.fileSizeBytes === 'number'
      ? raw.fileSizeBytes
      : typeof raw.file_size_bytes === 'number'
        ? raw.file_size_bytes
        : undefined;
  const s3Key = String(raw.s3Key ?? raw.objectKey ?? raw.object_key ?? '');
  const fileName = String(
    raw.fileName ?? raw.originalFilename ?? raw.original_filename ?? 'resource.pdf'
  );
  return {
    id: String(raw.id ?? raw.resourceId ?? ''),
    documentId: raw.documentId
      ? String(raw.documentId)
      : raw.document_id
        ? String(raw.document_id)
        : undefined,
    approvalStatus: normalizeApprovalStatus(raw.approvalStatus ?? raw.approval_status),
    title: String(raw.title ?? ''),
    description: String(raw.description ?? ''),
    resourceType: (raw.resourceType ??
      raw.resource_type ??
      'Notes') as StudyResource['resourceType'],
    branch: String(raw.branch ?? ''),
    semester: Number(raw.semester ?? 1) || 1,
    subject: String(raw.subject ?? raw.subjectName ?? ''),
    subjectCode: String(raw.subjectCode ?? raw.subject_code ?? ''),
    s3Key,
    fileName,
    fileSizeBytes,
    fileSizeLabel: String(
      raw.fileSizeLabel ?? formatBytesLabel(fileSizeBytes)
    ),
    uploadDate: formatDateLabel(raw.uploadDate ?? raw.uploadTimestamp ?? raw.createdAt),
    uploadedBy: String(raw.uploadedBy ?? raw.uploadedByName ?? 'Admin'),
    uploadedById: raw.uploadedById ? String(raw.uploadedById) : undefined,
    branchId: raw.branchId ? String(raw.branchId) : undefined,
    subjectId: raw.subjectId ? String(raw.subjectId) : undefined,
  };
}

function mapRawNotePoolItem(raw: Record<string, unknown>): NotesPoolItem {
  const fileSizeBytes =
    typeof raw.fileSizeBytes === 'number'
      ? raw.fileSizeBytes
      : typeof raw.file_size_bytes === 'number'
        ? raw.file_size_bytes
        : undefined;
  const s3Key = String(raw.s3Key ?? raw.objectKey ?? raw.object_key ?? '');
  const fileName = String(
    raw.fileName ?? raw.originalFilename ?? raw.original_filename ?? 'notes.pdf'
  );
  return {
    id: String(raw.id ?? raw.noteId ?? ''),
    documentId: raw.documentId
      ? String(raw.documentId)
      : raw.document_id
        ? String(raw.document_id)
        : undefined,
    approvalStatus: normalizeApprovalStatus(raw.approvalStatus ?? raw.approval_status),
    title: String(raw.title ?? ''),
    summary: String(raw.summary ?? raw.description ?? ''),
    branch: String(raw.branch ?? ''),
    semester: Number(raw.semester ?? 1) || 1,
    subject: String(raw.subject ?? raw.subjectName ?? ''),
    subjectCode: String(raw.subjectCode ?? raw.subject_code ?? ''),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    upvotes: Number(raw.upvotes ?? 0) || 0,
    s3Key,
    fileName,
    fileSizeBytes,
    fileSizeLabel: String(
      raw.fileSizeLabel ?? formatBytesLabel(fileSizeBytes)
    ),
    mimeType: raw.mimeType ? String(raw.mimeType) : undefined,
    uploadDate: formatDateLabel(raw.uploadDate ?? raw.uploadTimestamp ?? raw.createdAt),
    uploadedBy: String(raw.uploadedBy ?? raw.uploadedByName ?? 'Campus Peer'),
    uploadedById: raw.uploadedById
      ? String(raw.uploadedById)
      : raw.uploaded_by
        ? String(raw.uploaded_by)
        : undefined,
    branchId: raw.branchId ? String(raw.branchId) : undefined,
    subjectId: raw.subjectId ? String(raw.subjectId) : undefined,
  };
}

function mapRawGroupMember(raw: Record<string, unknown>): GroupMemberSummary {
  const name = String(raw.name ?? raw.userName ?? 'Member');
  const userId = String(raw.userId ?? raw.user_id ?? raw.id ?? '');
  const roleRaw = String(raw.memberRole ?? raw.member_role ?? 'MEMBER').toUpperCase();
  const memberRole: GroupMemberSummary['memberRole'] =
    roleRaw === 'CREATOR' || roleRaw === 'MODERATOR' ? roleRaw : 'MEMBER';

  return {
    id: String(raw.id ?? userId),
    userId,
    name,
    email: String(raw.email ?? raw.userEmail ?? ''),
    memberId: raw.memberId
      ? String(raw.memberId)
      : raw.member_id
        ? String(raw.member_id)
        : undefined,
    avatarInitials: String(
      raw.avatarInitials ?? raw.avatar_initials ?? getInitials(name)
    ),
    memberRole,
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester !== undefined && raw.semester !== null
          ? Number(raw.semester) || undefined
          : undefined,
    studyMode: (raw.studyMode ?? raw.study_mode) as StudyMode | undefined,
    bio: raw.bio ? String(raw.bio) : undefined,
    subjects: Array.isArray(raw.subjects) ? raw.subjects.map(String) : undefined,
    availabilitySlots: Array.isArray(raw.availabilitySlots)
      ? raw.availabilitySlots.map(String)
      : undefined,
    joinedAt: String(raw.joinedAt ?? raw.joined_at ?? new Date().toISOString()),
  };
}

function mapRawGroup(raw: Record<string, unknown>): StudyGroup {
  const members = Array.isArray(raw.members)
    ? raw.members.map((m) => mapRawGroupMember(m as Record<string, unknown>))
    : undefined;
  const rawMemberIds = Array.isArray(raw.memberIds)
    ? raw.memberIds.map(String)
    : Array.isArray(raw.member_ids)
      ? raw.member_ids.map(String)
      : members
        ? members.map((m) => m.userId).filter(Boolean)
        : [];
  const rawPolicy = String(raw.joinPolicy ?? raw.join_policy ?? 'OPEN').toUpperCase();
  const joinPolicy: GroupJoinPolicy =
    rawPolicy === 'RESTRICTED' ? 'RESTRICTED' : 'OPEN';
  const rawStatus = String(raw.status ?? 'ACTIVE').toUpperCase();
  const status: GroupStatus = rawStatus === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
  const subject = String(
    raw.subject ?? raw.subjectName ?? raw.subject_name ?? ''
  );

  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    subjectId: raw.subjectId
      ? String(raw.subjectId)
      : raw.subject_id
        ? String(raw.subject_id)
        : undefined,
    subject,
    subjectName: raw.subjectName
      ? String(raw.subjectName)
      : raw.subject_name
        ? String(raw.subject_name)
        : subject || undefined,
    description: String(raw.description ?? ''),
    schedule: String(raw.schedule ?? ''),
    studyMode: (raw.studyMode ?? raw.study_mode ?? 'Hybrid') as StudyGroup['studyMode'],
    locationOrLink: String(raw.locationOrLink ?? raw.location_or_link ?? ''),
    maxMembers: Number(raw.maxMembers ?? raw.max_members ?? 10) || 10,
    memberIds: rawMemberIds,
    memberCount:
      typeof raw.memberCount === 'number'
        ? raw.memberCount
        : typeof raw.member_count === 'number'
          ? raw.member_count
          : rawMemberIds.length,
    ...(members ? { members } : {}),
    creatorId: String(raw.creatorId ?? raw.creator_id ?? ''),
    creatorName: raw.creatorName
      ? String(raw.creatorName)
      : raw.creator_name
        ? String(raw.creator_name)
        : undefined,
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester !== undefined && raw.semester !== null
          ? Number(raw.semester) || undefined
          : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    nextSession: String(raw.nextSession ?? raw.next_session ?? ''),
    joinPolicy,
    status,
    isMember:
      typeof raw.isMember === 'boolean'
        ? raw.isMember
        : typeof raw.is_member === 'boolean'
          ? raw.is_member
          : undefined,
    myJoinRequestStatus: raw.myJoinRequestStatus
      ? (String(raw.myJoinRequestStatus).toUpperCase() as GroupJoinRequest['status'])
      : raw.my_join_request_status
        ? (String(raw.my_join_request_status).toUpperCase() as GroupJoinRequest['status'])
        : undefined,
    createdAt: raw.createdAt
      ? String(raw.createdAt)
      : raw.created_at
        ? String(raw.created_at)
        : undefined,
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawJoinRequest(raw: Record<string, unknown>): GroupJoinRequest {
  return {
    id: String(raw.id ?? ''),
    groupId: String(raw.groupId ?? raw.group_id ?? ''),
    userId: String(raw.userId ?? raw.user_id ?? ''),
    userName: raw.userName ? String(raw.userName) : raw.name ? String(raw.name) : undefined,
    userEmail: raw.userEmail ? String(raw.userEmail) : raw.email ? String(raw.email) : undefined,
    memberId: raw.memberId ? String(raw.memberId) : undefined,
    branch: raw.branch ? String(raw.branch) : undefined,
    semester: typeof raw.semester === 'number' ? raw.semester : undefined,
    message: String(raw.message ?? ''),
    status: (String(raw.status ?? 'PENDING').toUpperCase()) as GroupJoinRequest['status'],
    reviewedBy: raw.reviewedBy ? String(raw.reviewedBy) : undefined,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

function normalizeKnowledgeLevel(raw: unknown): KnowledgeLevel {
  const value = String(raw ?? 'Intermediate');
  if (value === 'Beginner' || value === 'Intermediate' || value === 'Advanced') {
    return value;
  }
  return 'Intermediate';
}

function normalizeCompatibilityBand(
  raw: unknown,
  score: number
): PeerCompatibilityBand {
  const value = String(raw ?? '');
  if (
    value === 'Excellent Match' ||
    value === 'Strong Match' ||
    value === 'Potential Match' ||
    value === 'Low Compatibility'
  ) {
    return value;
  }
  if (score >= 85) return 'Excellent Match';
  if (score >= 70) return 'Strong Match';
  if (score >= 50) return 'Potential Match';
  return 'Low Compatibility';
}

function normalizePeerMatchStatus(raw: unknown): PeerMatchStatus {
  const value = String(raw ?? 'Pending');
  if (
    value === 'Pending' ||
    value === 'Accepted' ||
    value === 'Declined' ||
    value === 'Cancelled' ||
    value === 'Expired'
  ) {
    return value;
  }
  return 'Pending';
}

function mapRawAvailabilitySlot(raw: Record<string, unknown>): PeerAvailabilitySlot {
  return {
    id: raw.id ? String(raw.id) : undefined,
    dayOfWeek: Number(raw.dayOfWeek ?? raw.day_of_week ?? 1),
    startMinute: Number(raw.startMinute ?? raw.start_minute ?? 1080),
    endMinute: Number(raw.endMinute ?? raw.end_minute ?? 1140),
    timezone: String(raw.timezone ?? 'Asia/Kolkata'),
    isActive:
      typeof raw.isActive === 'boolean'
        ? raw.isActive
        : typeof raw.is_active === 'boolean'
          ? raw.is_active
          : true,
  };
}

function mapRawTeachTopicEntry(raw: Record<string, unknown>): TeachTopicEntry {
  const rawTopicIds = raw.topicIds ?? raw.topic_ids;
  return {
    subjectId: raw.subjectId
      ? String(raw.subjectId)
      : raw.subject_id
        ? String(raw.subject_id)
        : undefined,
    subjectCode: raw.subjectCode
      ? String(raw.subjectCode)
      : raw.subject_code
        ? String(raw.subject_code)
        : undefined,
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    topicIds: Array.isArray(rawTopicIds) ? rawTopicIds.map(String) : undefined,
    topics: Array.isArray(raw.topics) ? raw.topics.map(String) : [],
    relatedTopics: Array.isArray(raw.relatedTopics ?? raw.related_topics)
      ? ((raw.relatedTopics ?? raw.related_topics) as unknown[]).map(String)
      : undefined,
    maxTeachLevel:
      raw.maxTeachLevel || raw.max_teach_level
        ? normalizeKnowledgeLevel(raw.maxTeachLevel ?? raw.max_teach_level)
        : undefined,
    goals: Array.isArray(raw.goals) ? raw.goals.map(String) : undefined,
  };
}

function mapRawStructuredLearnTopic(
  raw: Record<string, unknown>
): StructuredLearnTopic {
  const rawTopicIds = raw.topicIds ?? raw.topic_ids;
  return {
    subjectId: raw.subjectId
      ? String(raw.subjectId)
      : raw.subject_id
        ? String(raw.subject_id)
        : undefined,
    subjectCode: raw.subjectCode
      ? String(raw.subjectCode)
      : raw.subject_code
        ? String(raw.subject_code)
        : undefined,
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    topicIds: Array.isArray(rawTopicIds) ? rawTopicIds.map(String) : undefined,
    topics: Array.isArray(raw.topics) ? raw.topics.map(String) : [],
  };
}

function normalizeOpportunityType(raw: unknown): OpportunityType {
  const upper = String(raw ?? 'LOOKING_TO_LEARN').trim().toUpperCase();
  if (upper === 'AVAILABLE_TO_TEACH') return 'AVAILABLE_TO_TEACH';
  if (upper === 'MUTUAL_LEARNING') return 'MUTUAL_LEARNING';
  return 'LOOKING_TO_LEARN';
}

function normalizeOpportunityStatus(raw: unknown): OpportunityStatus {
  const upper = String(raw ?? 'ACTIVE').trim().toUpperCase();
  if (
    upper === 'DRAFT' ||
    upper === 'ACTIVE' ||
    upper === 'PAUSED' ||
    upper === 'FULFILLED' ||
    upper === 'EXPIRED' ||
    upper === 'CANCELLED'
  ) {
    return upper;
  }
  return 'ACTIVE';
}

function normalizeRecommendationType(raw: unknown): RecommendationType | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === 'DIRECT') return 'DIRECT';
  if (upper === 'RECIPROCAL') return 'RECIPROCAL';
  return undefined;
}

function mapRawSubjectTopic(raw: Record<string, unknown>): SubjectTopicItem {
  return {
    id: String(raw.id ?? ''),
    subjectId: String(raw.subjectId ?? raw.subject_id ?? ''),
    slug: String(raw.slug ?? ''),
    name: String(raw.name ?? ''),
    clusterKey:
      raw.clusterKey != null
        ? String(raw.clusterKey)
        : raw.cluster_key != null
          ? String(raw.cluster_key)
          : undefined,
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map(String) : [],
  };
}

function mapRawLearningOpportunity(
  raw: Record<string, unknown>
): LearningOpportunity {
  const rawSlots = raw.availabilitySlots ?? raw.availability_slots;
  const maxCollabsRaw = raw.maxCollaborations ?? raw.max_collaborations;
  const activeCountRaw =
    raw.activeCollaborationsCount ?? raw.active_collaborations_count ?? 0;

  return {
    id: String(raw.id ?? ''),
    studentId: String(raw.studentId ?? raw.student_id ?? ''),
    studentDisplayName:
      raw.studentDisplayName != null
        ? String(raw.studentDisplayName)
        : raw.student_display_name != null
          ? String(raw.student_display_name)
          : raw.displayName != null
            ? String(raw.displayName)
            : undefined,
    branch: raw.branch != null ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester != null
          ? Number(raw.semester) || undefined
          : undefined,
    opportunityType: normalizeOpportunityType(
      raw.opportunityType ?? raw.opportunity_type
    ),
    subjectId:
      raw.subjectId != null
        ? String(raw.subjectId)
        : raw.subject_id != null
          ? String(raw.subject_id)
          : null,
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    subjectCode:
      raw.subjectCode != null
        ? String(raw.subjectCode)
        : raw.subject_code != null
          ? String(raw.subject_code)
          : null,
    topicIds: Array.isArray(raw.topicIds ?? raw.topic_ids)
      ? ((raw.topicIds ?? raw.topic_ids) as unknown[]).map(String)
      : [],
    selectedTopics: Array.isArray(raw.selectedTopics ?? raw.selected_topics)
      ? ((raw.selectedTopics ?? raw.selected_topics) as unknown[]).map(String)
      : [],
    reverseSubjectId:
      raw.reverseSubjectId != null
        ? String(raw.reverseSubjectId)
        : raw.reverse_subject_id != null
          ? String(raw.reverse_subject_id)
          : null,
    reverseSubjectName:
      raw.reverseSubjectName != null
        ? String(raw.reverseSubjectName)
        : raw.reverse_subject_name != null
          ? String(raw.reverse_subject_name)
          : null,
    reverseSubjectCode:
      raw.reverseSubjectCode != null
        ? String(raw.reverseSubjectCode)
        : raw.reverse_subject_code != null
          ? String(raw.reverse_subject_code)
          : null,
    reverseTopicIds: Array.isArray(raw.reverseTopicIds ?? raw.reverse_topic_ids)
      ? ((raw.reverseTopicIds ?? raw.reverse_topic_ids) as unknown[]).map(String)
      : [],
    reverseTopics: Array.isArray(raw.reverseTopics ?? raw.reverse_topics)
      ? ((raw.reverseTopics ?? raw.reverse_topics) as unknown[]).map(String)
      : [],
    learningGoal: String(
      raw.learningGoal ?? raw.learning_goal ?? 'Conceptual understanding'
    ),
    currentKnowledgeLevel: normalizeKnowledgeLevel(
      raw.currentKnowledgeLevel ?? raw.current_knowledge_level
    ),
    expertiseLevel:
      raw.expertiseLevel != null || raw.expertise_level != null
        ? normalizeKnowledgeLevel(raw.expertiseLevel ?? raw.expertise_level)
        : null,
    teachingCapabilities: Array.isArray(
      raw.teachingCapabilities ?? raw.teaching_capabilities
    )
      ? ((raw.teachingCapabilities ?? raw.teaching_capabilities) as unknown[]).map(
          String
        )
      : [],
    preferredLearningMethods: Array.isArray(
      raw.preferredLearningMethods ?? raw.preferred_learning_methods
    )
      ? ((raw.preferredLearningMethods ??
          raw.preferred_learning_methods) as unknown[]).map(String)
      : [],
    languages: Array.isArray(raw.languages)
      ? raw.languages.map(String)
      : ['English'],
    learningFormat: String(
      raw.learningFormat ?? raw.learning_format ?? 'Online'
    ),
    mandatoryFormat: Boolean(
      raw.mandatoryFormat ?? raw.mandatory_format ?? true
    ),
    availabilitySlots: Array.isArray(rawSlots)
      ? rawSlots
          .filter((item): item is Record<string, unknown> =>
            Boolean(item && typeof item === 'object')
          )
          .map(mapRawAvailabilitySlot)
      : [],
    sessionDurationMinutes: Number(
      raw.sessionDurationMinutes ?? raw.session_duration_minutes ?? 60
    ),
    description: String(raw.description ?? ''),
    discoverable:
      typeof raw.discoverable === 'boolean' ? raw.discoverable : true,
    maxCollaborations:
      typeof maxCollabsRaw === 'number'
        ? maxCollabsRaw
        : maxCollabsRaw === null
          ? null
          : maxCollabsRaw != null
            ? Number(maxCollabsRaw) || null
            : null,
    activeCollaborationsCount: Number(activeCountRaw) || 0,
    status: normalizeOpportunityStatus(raw.status),
    expiresAt:
      raw.expiresAt != null
        ? String(raw.expiresAt)
        : raw.expires_at != null
          ? String(raw.expires_at)
          : null,
    legacyLearningRequestId:
      raw.legacyLearningRequestId != null
        ? String(raw.legacyLearningRequestId)
        : raw.legacy_learning_request_id != null
          ? String(raw.legacy_learning_request_id)
          : null,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawPeerProfile(raw: Record<string, unknown>): PeerConnectProfile {
  const rawTeach = raw.teachTopics ?? raw.teach_topics;
  const rawLearnStructured =
    raw.learnTopicsStructured ?? raw.learn_topics_structured;
  const rawSlots = raw.availabilitySlots ?? raw.availability_slots;
  const maxActiveRaw =
    raw.maxActiveCollaborations ?? raw.max_active_collaborations;
  const activeCountRaw =
    raw.activeCollaborationsCount ?? raw.active_collaborations_count;

  return {
    id: raw.id ? String(raw.id) : undefined,
    userId: String(raw.userId ?? raw.user_id ?? ''),
    displayName: raw.displayName
      ? String(raw.displayName)
      : raw.name
        ? String(raw.name)
        : undefined,
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester != null
          ? Number(raw.semester) || undefined
          : undefined,
    discoverable:
      typeof raw.discoverable === 'boolean' ? raw.discoverable : true,
    isAvailable:
      typeof raw.isAvailable === 'boolean'
        ? raw.isAvailable
        : typeof raw.is_available === 'boolean'
          ? raw.is_available
          : true,
    learningIntro: String(raw.learningIntro ?? raw.learning_intro ?? ''),
    teachTopics: Array.isArray(rawTeach)
      ? rawTeach
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawTeachTopicEntry)
      : [],
    learnTopics: Array.isArray(raw.learnTopics ?? raw.learn_topics)
      ? ((raw.learnTopics ?? raw.learn_topics) as unknown[]).map(String)
      : [],
    learnTopicsStructured: Array.isArray(rawLearnStructured)
      ? rawLearnStructured
          .filter((item): item is Record<string, unknown> =>
            Boolean(item && typeof item === 'object')
          )
          .map(mapRawStructuredLearnTopic)
      : undefined,
    subjects: Array.isArray(raw.subjects) ? raw.subjects.map(String) : undefined,
    skills: Array.isArray(raw.skills) ? raw.skills.map(String) : undefined,
    currentKnowledgeLevel: normalizeKnowledgeLevel(
      raw.currentKnowledgeLevel ?? raw.current_knowledge_level
    ),
    preferredLearningMethods: Array.isArray(
      raw.preferredLearningMethods ?? raw.preferred_learning_methods
    )
      ? ((raw.preferredLearningMethods ?? raw.preferred_learning_methods) as unknown[]).map(
          String
        )
      : [],
    languages: Array.isArray(raw.languages)
      ? raw.languages.map(String)
      : ['English'],
    preferredFormats: Array.isArray(raw.preferredFormats ?? raw.preferred_formats)
      ? ((raw.preferredFormats ?? raw.preferred_formats) as unknown[]).map(String)
      : ['Online'],
    availabilitySlots: Array.isArray(rawSlots)
      ? rawSlots
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawAvailabilitySlot)
      : [],
    maxActiveCollaborations:
      typeof maxActiveRaw === 'number'
        ? maxActiveRaw
        : maxActiveRaw === null
          ? null
          : undefined,
    activeCollaborationsCount:
      typeof activeCountRaw === 'number'
        ? activeCountRaw
        : activeCountRaw != null
          ? Number(activeCountRaw) || 0
          : undefined,
    hourlyNote:
      raw.hourlyNote != null
        ? String(raw.hourlyNote)
        : raw.hourly_note != null
          ? String(raw.hourly_note)
          : undefined,
    reliabilityScore:
      typeof raw.reliabilityScore === 'number'
        ? raw.reliabilityScore
        : typeof raw.reliability_score === 'number'
          ? raw.reliability_score
          : null,
    completedCollaborations:
      typeof raw.completedCollaborations === 'number'
        ? raw.completedCollaborations
        : typeof raw.completed_collaborations === 'number'
          ? raw.completed_collaborations
          : 0,
    blockedUserIds: Array.isArray(raw.blockedUserIds ?? raw.blocked_user_ids)
      ? ((raw.blockedUserIds ?? raw.blocked_user_ids) as unknown[]).map(String)
      : undefined,
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawPeerLearningRequest(
  raw: Record<string, unknown>
): PeerLearningRequest {
  const rawAvail = raw.availabilityPreferences ?? raw.availability_preferences;
  const rawStatus = String(raw.status ?? 'OPEN').toUpperCase();
  const status: PeerLearningRequestStatus =
    rawStatus === 'MATCHED' || rawStatus === 'CLOSED' || rawStatus === 'CANCELLED'
      ? rawStatus
      : 'OPEN';

  return {
    id: String(raw.id ?? ''),
    requesterId: String(raw.requesterId ?? raw.requester_id ?? ''),
    opportunityId:
      raw.opportunityId != null
        ? String(raw.opportunityId)
        : raw.opportunity_id != null
          ? String(raw.opportunity_id)
          : undefined,
    subjectId:
      raw.subjectId != null
        ? String(raw.subjectId)
        : raw.subject_id != null
          ? String(raw.subject_id)
          : null,
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    subjectCode:
      raw.subjectCode != null
        ? String(raw.subjectCode)
        : raw.subject_code != null
          ? String(raw.subject_code)
          : null,
    topicIds: Array.isArray(raw.topicIds ?? raw.topic_ids)
      ? ((raw.topicIds ?? raw.topic_ids) as unknown[]).map(String)
      : undefined,
    selectedTopics: Array.isArray(raw.selectedTopics ?? raw.selected_topics)
      ? ((raw.selectedTopics ?? raw.selected_topics) as unknown[]).map(String)
      : [],
    learningGoal: String(raw.learningGoal ?? raw.learning_goal ?? 'Conceptual understanding'),
    knowledgeLevel: normalizeKnowledgeLevel(
      raw.knowledgeLevel ?? raw.knowledge_level
    ),
    preferredMethods: Array.isArray(raw.preferredMethods ?? raw.preferred_methods)
      ? ((raw.preferredMethods ?? raw.preferred_methods) as unknown[]).map(String)
      : [],
    preferredLanguage: String(
      raw.preferredLanguage ?? raw.preferred_language ?? 'English'
    ),
    learningFormat: String(raw.learningFormat ?? raw.learning_format ?? 'Online'),
    mandatoryFormat: Boolean(raw.mandatoryFormat ?? raw.mandatory_format ?? true),
    sessionDurationMinutes: Number(
      raw.sessionDurationMinutes ?? raw.session_duration_minutes ?? 60
    ),
    availabilityPreferences: Array.isArray(rawAvail)
      ? rawAvail
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawAvailabilitySlot)
      : undefined,
    description: raw.description ? String(raw.description) : undefined,
    status,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawCriterionScores(raw: unknown): PeerCriterionScores {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const toNullableNum = (v: unknown): number | null =>
    typeof v === 'number' && !Number.isNaN(v) ? v : null;
  return {
    subjectTopic: toNullableNum(obj.subjectTopic),
    availability: toNullableNum(obj.availability),
    learningGoal: toNullableNum(obj.learningGoal),
    knowledgeLevel: toNullableNum(obj.knowledgeLevel),
    preferences: toNullableNum(obj.preferences),
    language: toNullableNum(obj.language),
    format: toNullableNum(obj.format),
    reliability: toNullableNum(obj.reliability),
  };
}

function mapRawPeerRecommendation(
  raw: Record<string, unknown>
): PeerRecommendationItem {
  const score = Number(raw.score ?? raw.compatibilityScore ?? raw.compatibility_score ?? 0);
  const rawReciprocal =
    raw.reciprocalSummary ?? raw.reciprocal_summary;
  const reciprocalSummary =
    rawReciprocal && typeof rawReciprocal === 'object'
      ? {
          theyTeachYou: Array.isArray(
            (rawReciprocal as Record<string, unknown>).theyTeachYou ??
              (rawReciprocal as Record<string, unknown>).they_teach_you
          )
            ? (
                ((rawReciprocal as Record<string, unknown>).theyTeachYou ??
                  (rawReciprocal as Record<string, unknown>).they_teach_you) as unknown[]
              ).map(String)
            : [],
          youTeachThem: Array.isArray(
            (rawReciprocal as Record<string, unknown>).youTeachThem ??
              (rawReciprocal as Record<string, unknown>).you_teach_them
          )
            ? (
                ((rawReciprocal as Record<string, unknown>).youTeachThem ??
                  (rawReciprocal as Record<string, unknown>).you_teach_them) as unknown[]
              ).map(String)
            : [],
        }
      : undefined;

  const forwardRaw = raw.forwardScore ?? raw.forward_score;
  const reverseRaw = raw.reverseScore ?? raw.reverse_score;
  const targetOppRaw = raw.targetOpportunityId ?? raw.target_opportunity_id;
  const canTeachRaw = raw.candidateCanTeach ?? raw.candidate_can_teach;
  const wantsLearnRaw = raw.candidateWantsToLearn ?? raw.candidate_wants_to_learn;

  return {
    candidateId: String(
      raw.candidateId ?? raw.candidate_id ?? raw.matchedStudentId ?? raw.studentId ?? ''
    ),
    displayName: String(raw.displayName ?? raw.display_name ?? raw.name ?? 'Peer Student'),
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester != null
          ? Number(raw.semester) || undefined
          : undefined,
    score,
    band: normalizeCompatibilityBand(raw.band ?? raw.compatibilityBand, score),
    criterionScores: mapRawCriterionScores(raw.criterionScores ?? raw.criterion_scores),
    reasons: Array.isArray(raw.reasons ?? raw.explanationReasons ?? raw.explanation_reasons)
      ? ((raw.reasons ?? raw.explanationReasons ?? raw.explanation_reasons) as unknown[]).map(
          String
        )
      : [],
    limitations: Array.isArray(raw.limitations ?? raw.limitationNotes ?? raw.limitation_notes)
      ? ((raw.limitations ?? raw.limitationNotes ?? raw.limitation_notes) as unknown[]).map(
          String
        )
      : [],
    matchedTopics: Array.isArray(raw.matchedTopics ?? raw.matched_topics)
      ? ((raw.matchedTopics ?? raw.matched_topics) as unknown[]).map(String)
      : [],
    relatedTopicsMatched: Array.isArray(
      raw.relatedTopicsMatched ?? raw.related_topics_matched
    )
      ? ((raw.relatedTopicsMatched ?? raw.related_topics_matched) as unknown[]).map(
          String
        )
      : [],
    overlappingMinutes: Number(
      raw.overlappingMinutes ?? raw.overlapping_minutes ?? 0
    ),
    overlapSummary: String(
      raw.overlapSummary ?? raw.overlap_summary ?? 'Availability not specified'
    ),
    algorithmVersion: raw.algorithmVersion
      ? String(raw.algorithmVersion)
      : raw.algorithm_version
        ? String(raw.algorithm_version)
        : undefined,
    existingMatchStatus:
      raw.existingMatchStatus || raw.existing_match_status
        ? normalizePeerMatchStatus(raw.existingMatchStatus ?? raw.existing_match_status)
        : null,
    existingMatchId: raw.existingMatchId
      ? String(raw.existingMatchId)
      : raw.existing_match_id
        ? String(raw.existing_match_id)
        : null,
    targetOpportunityId: targetOppRaw != null ? String(targetOppRaw) : undefined,
    recommendationType: normalizeRecommendationType(
      raw.recommendationType ?? raw.recommendation_type
    ),
    forwardScore: typeof forwardRaw === 'number' ? forwardRaw : undefined,
    reverseScore: typeof reverseRaw === 'number' ? reverseRaw : undefined,
    reciprocalSummary,
    candidateCanTeach: Array.isArray(canTeachRaw)
      ? canTeachRaw.map(String)
      : undefined,
    candidateWantsToLearn: Array.isArray(wantsLearnRaw)
      ? wantsLearnRaw.map(String)
      : undefined,
  };
}

function mapRawRecommendationBundle(
  raw: unknown,
  fallbackIds: { opportunityId?: string; requestId?: string } = {}
): RecommendationBundle {
  if (Array.isArray(raw)) {
    const recommendations = raw.map((item) =>
      mapRawPeerRecommendation(item as Record<string, unknown>)
    );
    return {
      ...(fallbackIds.opportunityId
        ? { opportunityId: fallbackIds.opportunityId }
        : {}),
      ...(fallbackIds.requestId ? { requestId: fallbackIds.requestId } : {}),
      directRecommendations: recommendations.filter(
        (item) => item.recommendationType !== 'RECIPROCAL'
      ),
      reciprocalRecommendations: recommendations.filter(
        (item) => item.recommendationType === 'RECIPROCAL'
      ),
      recommendations,
    };
  }

  const obj =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawAll = Array.isArray(obj.recommendations)
    ? obj.recommendations
    : Array.isArray(obj.items)
      ? obj.items
      : null;
  const rawDirect = Array.isArray(obj.directRecommendations)
    ? obj.directRecommendations
    : null;
  const rawReciprocal = Array.isArray(obj.reciprocalRecommendations)
    ? obj.reciprocalRecommendations
    : null;

  const mappedAll = rawAll
    ? rawAll.map((item) =>
        mapRawPeerRecommendation(item as Record<string, unknown>)
      )
    : [];
  const directRecommendations = rawDirect
    ? rawDirect.map((item) =>
        mapRawPeerRecommendation(item as Record<string, unknown>)
      )
    : mappedAll.filter((item) => item.recommendationType !== 'RECIPROCAL');
  const reciprocalRecommendations = rawReciprocal
    ? rawReciprocal.map((item) =>
        mapRawPeerRecommendation(item as Record<string, unknown>)
      )
    : mappedAll.filter((item) => item.recommendationType === 'RECIPROCAL');
  const recommendations =
    mappedAll.length > 0
      ? mappedAll
      : [...directRecommendations, ...reciprocalRecommendations];

  const oppId =
    obj.opportunityId != null
      ? String(obj.opportunityId)
      : obj.opportunity_id != null
        ? String(obj.opportunity_id)
        : fallbackIds.opportunityId;
  const reqId =
    obj.requestId != null
      ? String(obj.requestId)
      : obj.request_id != null
        ? String(obj.request_id)
        : fallbackIds.requestId;

  return {
    ...(oppId ? { opportunityId: oppId } : {}),
    ...(reqId ? { requestId: reqId } : {}),
    directRecommendations,
    reciprocalRecommendations,
    recommendations,
  };
}

function mapRawInterestedStudent(
  raw: Record<string, unknown>
): InterestedStudentItem {
  const scoreRaw = raw.score ?? raw.compatibilityScore ?? raw.compatibility_score;
  const score =
    typeof scoreRaw === 'number' && !Number.isNaN(scoreRaw)
      ? scoreRaw
      : undefined;
  const studentId = String(
    raw.studentId ?? raw.student_id ?? raw.requesterId ?? raw.requester_id ?? ''
  );
  const opportunityId =
    raw.opportunityId != null
      ? String(raw.opportunityId)
      : raw.opportunity_id != null
        ? String(raw.opportunity_id)
        : raw.learningRequestId != null
          ? String(raw.learningRequestId)
          : undefined;
  const matchId =
    raw.matchId != null
      ? String(raw.matchId)
      : raw.match_id != null
        ? String(raw.match_id)
        : undefined;
  const matchStatusRaw = raw.matchStatus ?? raw.match_status;

  return {
    id: String(raw.id ?? matchId ?? opportunityId ?? studentId),
    studentId,
    displayName: String(
      raw.displayName ??
        raw.display_name ??
        raw.studentDisplayName ??
        raw.student_display_name ??
        raw.peerDisplayName ??
        raw.requesterName ??
        'Peer Student'
    ),
    branch: raw.branch
      ? String(raw.branch)
      : raw.peerBranch
        ? String(raw.peerBranch)
        : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.peerSemester != null
          ? Number(raw.peerSemester) || undefined
          : undefined,
    opportunityId,
    targetOpportunityId:
      raw.targetOpportunityId != null
        ? String(raw.targetOpportunityId)
        : raw.target_opportunity_id != null
          ? String(raw.target_opportunity_id)
          : undefined,
    opportunityType:
      raw.opportunityType != null || raw.opportunity_type != null
        ? normalizeOpportunityType(raw.opportunityType ?? raw.opportunity_type)
        : undefined,
    subjectId:
      raw.subjectId != null
        ? String(raw.subjectId)
        : raw.subject_id != null
          ? String(raw.subject_id)
          : null,
    subjectName:
      raw.subjectName != null
        ? String(raw.subjectName)
        : raw.subject_name != null
          ? String(raw.subject_name)
          : undefined,
    subjectCode:
      raw.subjectCode != null
        ? String(raw.subjectCode)
        : raw.subject_code != null
          ? String(raw.subject_code)
          : null,
    selectedTopics: Array.isArray(
      raw.selectedTopics ?? raw.selected_topics ?? raw.topics
    )
      ? ((raw.selectedTopics ?? raw.selected_topics ?? raw.topics) as unknown[]).map(
          String
        )
      : [],
    topicIds: Array.isArray(raw.topicIds ?? raw.topic_ids)
      ? ((raw.topicIds ?? raw.topic_ids) as unknown[]).map(String)
      : [],
    learningGoal:
      raw.learningGoal != null
        ? String(raw.learningGoal)
        : raw.learning_goal != null
          ? String(raw.learning_goal)
          : undefined,
    learningFormat:
      raw.learningFormat != null
        ? String(raw.learningFormat)
        : raw.learning_format != null
          ? String(raw.learning_format)
          : undefined,
    score,
    band:
      score !== undefined
        ? normalizeCompatibilityBand(
            raw.band ?? raw.compatibilityBand ?? raw.compatibility_band,
            score
          )
        : undefined,
    reasons: Array.isArray(raw.reasons ?? raw.explanationReasons)
      ? ((raw.reasons ?? raw.explanationReasons) as unknown[]).map(String)
      : undefined,
    matchedTopics: Array.isArray(raw.matchedTopics ?? raw.matched_topics)
      ? ((raw.matchedTopics ?? raw.matched_topics) as unknown[]).map(String)
      : undefined,
    matchId,
    matchStatus: matchStatusRaw
      ? normalizePeerMatchStatus(matchStatusRaw)
      : null,
    note: raw.note != null ? String(raw.note) : undefined,
    source: raw.source != null ? String(raw.source) : undefined,
    createdAt:
      raw.createdAt != null
        ? String(raw.createdAt)
        : raw.created_at != null
          ? String(raw.created_at)
          : undefined,
  };
}

function mapRawPublicPeerProfile(raw: Record<string, unknown>): PublicPeerProfile {
  const displayName = String(
    raw.displayName ?? raw.display_name ?? raw.name ?? 'Peer Student'
  );
  const rawTeach = raw.teachTopics ?? raw.teach_topics;
  const rawSlots = raw.availabilitySlots ?? raw.availability_slots;
  return {
    studentId: String(raw.studentId ?? raw.student_id ?? raw.userId ?? raw.id ?? ''),
    displayName,
    avatarInitials: raw.avatarInitials
      ? String(raw.avatarInitials)
      : getInitials(displayName),
    branch: raw.branch ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number'
        ? raw.semester
        : raw.semester != null
          ? Number(raw.semester) || undefined
          : undefined,
    learningIntro: raw.learningIntro
      ? String(raw.learningIntro)
      : raw.learning_intro
        ? String(raw.learning_intro)
        : undefined,
    bio: raw.bio ? String(raw.bio) : undefined,
    teachTopics: Array.isArray(rawTeach)
      ? rawTeach
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawTeachTopicEntry)
      : [],
    learnTopics: Array.isArray(raw.learnTopics ?? raw.learn_topics)
      ? ((raw.learnTopics ?? raw.learn_topics) as unknown[]).map(String)
      : undefined,
    subjects: Array.isArray(raw.subjects) ? raw.subjects.map(String) : undefined,
    currentKnowledgeLevel:
      raw.currentKnowledgeLevel || raw.current_knowledge_level
        ? normalizeKnowledgeLevel(raw.currentKnowledgeLevel ?? raw.current_knowledge_level)
        : undefined,
    preferredLearningMethods: Array.isArray(
      raw.preferredLearningMethods ?? raw.preferred_learning_methods
    )
      ? ((raw.preferredLearningMethods ?? raw.preferred_learning_methods) as unknown[]).map(
          String
        )
      : [],
    languages: Array.isArray(raw.languages) ? raw.languages.map(String) : [],
    preferredFormats: Array.isArray(raw.preferredFormats ?? raw.preferred_formats)
      ? ((raw.preferredFormats ?? raw.preferred_formats) as unknown[]).map(String)
      : [],
    availabilitySlots: Array.isArray(rawSlots)
      ? rawSlots
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(mapRawAvailabilitySlot)
      : [],
    completedCollaborations:
      typeof raw.completedCollaborations === 'number'
        ? raw.completedCollaborations
        : typeof raw.completed_collaborations === 'number'
          ? raw.completed_collaborations
          : undefined,
    discoverable:
      typeof raw.discoverable === 'boolean' ? raw.discoverable : undefined,
  };
}

function mapRawPeerMatchRequest(raw: Record<string, unknown>): PeerMatchRequest {
  const score = Number(
    raw.compatibilityScore ?? raw.compatibility_score ?? raw.score ?? 0
  );
  const rawDir = raw.direction ? String(raw.direction).toLowerCase() : undefined;
  const direction: 'incoming' | 'outgoing' | undefined =
    rawDir === 'incoming' || rawDir === 'outgoing' ? rawDir : undefined;

  return {
    id: String(raw.id ?? ''),
    requesterId: String(raw.requesterId ?? raw.requester_id ?? ''),
    candidateId: String(raw.candidateId ?? raw.candidate_id ?? ''),
    learningRequestId:
      raw.learningRequestId != null
        ? String(raw.learningRequestId)
        : raw.learning_request_id != null
          ? String(raw.learning_request_id)
          : undefined,
    opportunityId:
      raw.opportunityId != null
        ? String(raw.opportunityId)
        : raw.opportunity_id != null
          ? String(raw.opportunity_id)
          : undefined,
    targetOpportunityId:
      raw.targetOpportunityId != null
        ? String(raw.targetOpportunityId)
        : raw.target_opportunity_id != null
          ? String(raw.target_opportunity_id)
          : undefined,
    direction,
    peerId: raw.peerId ? String(raw.peerId) : raw.peer_id ? String(raw.peer_id) : undefined,
    peerDisplayName: String(
      raw.peerDisplayName ??
        raw.peer_display_name ??
        raw.displayName ??
        raw.candidateName ??
        raw.requesterName ??
        'Peer Student'
    ),
    peerBranch: raw.peerBranch
      ? String(raw.peerBranch)
      : raw.peer_branch
        ? String(raw.peer_branch)
        : raw.branch
          ? String(raw.branch)
          : undefined,
    peerSemester:
      typeof raw.peerSemester === 'number'
        ? raw.peerSemester
        : raw.peer_semester != null
          ? Number(raw.peer_semester) || undefined
          : typeof raw.semester === 'number'
            ? raw.semester
            : undefined,
    subjectName: raw.subjectName
      ? String(raw.subjectName)
      : raw.subject_name
        ? String(raw.subject_name)
        : undefined,
    subjectCode: raw.subjectCode
      ? String(raw.subjectCode)
      : raw.subject_code
        ? String(raw.subject_code)
        : undefined,
    selectedTopics: Array.isArray(raw.selectedTopics ?? raw.selected_topics)
      ? ((raw.selectedTopics ?? raw.selected_topics) as unknown[]).map(String)
      : undefined,
    learningGoal: raw.learningGoal
      ? String(raw.learningGoal)
      : raw.learning_goal
        ? String(raw.learning_goal)
        : undefined,
    learningFormat: raw.learningFormat
      ? String(raw.learningFormat)
      : raw.learning_format
        ? String(raw.learning_format)
        : undefined,
    compatibilityScore: score,
    compatibilityBand: normalizeCompatibilityBand(
      raw.compatibilityBand ?? raw.compatibility_band ?? raw.band,
      score
    ),
    criterionScores:
      raw.criterionScores || raw.criterion_scores
        ? mapRawCriterionScores(raw.criterionScores ?? raw.criterion_scores)
        : undefined,
    explanationReasons: Array.isArray(
      raw.explanationReasons ?? raw.explanation_reasons ?? raw.reasons
    )
      ? ((
          raw.explanationReasons ??
          raw.explanation_reasons ??
          raw.reasons
        ) as unknown[]).map(String)
      : [],
    limitationNotes: Array.isArray(
      raw.limitationNotes ?? raw.limitation_notes ?? raw.limitations
    )
      ? ((
          raw.limitationNotes ??
          raw.limitation_notes ??
          raw.limitations
        ) as unknown[]).map(String)
      : undefined,
    status: normalizePeerMatchStatus(raw.status),
    note: raw.note ? String(raw.note) : undefined,
    expiresAt:
      raw.expiresAt != null
        ? String(raw.expiresAt)
        : raw.expires_at != null
          ? String(raw.expires_at)
          : undefined,
    respondedAt: raw.respondedAt
      ? String(raw.respondedAt)
      : raw.responded_at
        ? String(raw.responded_at)
        : null,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawNotification(n: Record<string, unknown>): NotificationItem {
  const isRead = Boolean(n.isRead ?? n.is_read ?? n.read ?? false);
  const message =
    n.message != null
      ? String(n.message)
      : n.description != null
        ? String(n.description)
        : '';
  const createdAt = n.createdAt
    ? String(n.createdAt)
    : n.created_at
      ? String(n.created_at)
      : n.timestamp
        ? String(n.timestamp)
        : undefined;

  return {
    id: String(n.id ?? ''),
    userId: n.userId
      ? String(n.userId)
      : n.user_id
        ? String(n.user_id)
        : undefined,
    type: String(n.type ?? 'request_update') as NotificationType,
    title: String(n.title ?? ''),
    message,
    description: String(n.description ?? message),
    timestamp: String(n.timestamp ?? createdAt ?? ''),
    createdAt,
    read: isRead,
    isRead,
    readAt:
      n.readAt != null
        ? String(n.readAt)
        : n.read_at != null
          ? String(n.read_at)
          : null,
    actionPath: n.actionPath
      ? String(n.actionPath)
      : n.action_path
        ? String(n.action_path)
        : undefined,
    entityType: n.entityType
      ? String(n.entityType)
      : n.entity_type
        ? String(n.entity_type)
        : undefined,
    entityId: n.entityId
      ? String(n.entityId)
      : n.entity_id
        ? String(n.entity_id)
        : undefined,
    metadata:
      n.metadata && typeof n.metadata === 'object'
        ? (n.metadata as Record<string, unknown>)
        : undefined,
  };
}

function normalizeCollaborationStatus(raw: unknown): CollaborationStatus {
  const value = String(raw ?? 'Active');
  if (
    value === 'Active' ||
    value === 'Paused' ||
    value === 'Completed' ||
    value === 'Cancelled'
  ) {
    return value;
  }
  const upper = value.toUpperCase();
  if (upper === 'PAUSED') return 'Paused';
  if (upper === 'COMPLETED') return 'Completed';
  if (upper === 'CANCELLED') return 'Cancelled';
  return 'Active';
}

function normalizeCollaborationSessionStatus(
  raw: unknown
): CollaborationSessionStatus {
  const value = String(raw ?? 'Proposed').trim();
  if (
    value === 'Proposed' ||
    value === 'Confirmed' ||
    value === 'Rescheduled' ||
    value === 'Declined' ||
    value === 'Cancelled' ||
    value === 'Completed'
  ) {
    return value;
  }
  const upper = value.toUpperCase();
  if (upper === 'CONFIRMED') return 'Confirmed';
  if (upper === 'RESCHEDULED' || upper === 'RESCHEDULE REQUESTED' || upper === 'RESCHEDULE_REQUESTED') {
    return 'Rescheduled';
  }
  if (upper === 'DECLINED') return 'Declined';
  if (upper === 'CANCELLED') return 'Cancelled';
  if (upper === 'COMPLETED') return 'Completed';
  return 'Proposed';
}

function mapRawPeerCollaboration(
  raw: Record<string, unknown>
): PeerCollaboration {
  const scoreRaw =
    raw.compatibilityScore ?? raw.compatibility_score ?? raw.score;
  const score =
    typeof scoreRaw === 'number' && !Number.isNaN(scoreRaw)
      ? scoreRaw
      : undefined;

  const peerObj =
    raw.peer && typeof raw.peer === 'object'
      ? (raw.peer as Record<string, unknown>)
      : undefined;
  const nextSessionObj =
    raw.nextSession && typeof raw.nextSession === 'object'
      ? (raw.nextSession as Record<string, unknown>)
      : raw.next_session && typeof raw.next_session === 'object'
        ? (raw.next_session as Record<string, unknown>)
        : undefined;

  const rawTopics =
    raw.selectedTopics ?? raw.selected_topics ?? raw.topics;
  const rawSessionsCount =
    raw.sessionsCount ?? raw.sessions_count ?? raw.sessionCount ?? raw.session_count;
  const rawUpcomingAt =
    raw.upcomingSessionAt ??
    raw.upcoming_session_at ??
    nextSessionObj?.startAt ??
    nextSessionObj?.start_at;
  const rawFeedbackSubmitted =
    raw.myFeedbackSubmitted ??
    raw.my_feedback_submitted ??
    raw.hasSubmittedFeedback ??
    raw.has_submitted_feedback;

  const peerSemesterRaw =
    raw.peerSemester ?? raw.peer_semester ?? peerObj?.semester;

  return {
    id: String(raw.id ?? ''),
    matchId: String(
      raw.matchId ?? raw.match_id ?? raw.matchRequestId ?? raw.match_request_id ?? ''
    ),
    learningRequestId:
      raw.learningRequestId != null
        ? String(raw.learningRequestId)
        : raw.learning_request_id != null
          ? String(raw.learning_request_id)
          : undefined,
    opportunityId:
      raw.opportunityId != null
        ? String(raw.opportunityId)
        : raw.opportunity_id != null
          ? String(raw.opportunity_id)
          : undefined,
    targetOpportunityId:
      raw.targetOpportunityId != null
        ? String(raw.targetOpportunityId)
        : raw.target_opportunity_id != null
          ? String(raw.target_opportunity_id)
          : undefined,
    collaborationMode: normalizeRecommendationType(
      raw.collaborationMode ?? raw.collaboration_mode
    ),
    requesterId: String(raw.requesterId ?? raw.requester_id ?? ''),
    candidateId: String(raw.candidateId ?? raw.candidate_id ?? ''),
    peerId: raw.peerId
      ? String(raw.peerId)
      : raw.peer_id
        ? String(raw.peer_id)
        : peerObj?.userId
          ? String(peerObj.userId)
          : peerObj?.id
            ? String(peerObj.id)
            : undefined,
    peerDisplayName: String(
      raw.peerDisplayName ??
        raw.peer_display_name ??
        peerObj?.displayName ??
        raw.displayName ??
        raw.peerName ??
        'Study Partner'
    ),
    peerBranch: raw.peerBranch
      ? String(raw.peerBranch)
      : raw.peer_branch
        ? String(raw.peer_branch)
        : peerObj?.branch
          ? String(peerObj.branch)
          : undefined,
    peerSemester:
      typeof peerSemesterRaw === 'number'
        ? peerSemesterRaw
        : peerSemesterRaw != null
          ? Number(peerSemesterRaw) || undefined
          : undefined,
    subjectId: raw.subjectId
      ? String(raw.subjectId)
      : raw.subject_id
        ? String(raw.subject_id)
        : undefined,
    subjectName: raw.subjectName
      ? String(raw.subjectName)
      : raw.subject_name
        ? String(raw.subject_name)
        : undefined,
    subjectCode: raw.subjectCode
      ? String(raw.subjectCode)
      : raw.subject_code
        ? String(raw.subject_code)
        : undefined,
    selectedTopics: Array.isArray(rawTopics)
      ? (rawTopics as unknown[]).map(String)
      : undefined,
    learningGoal: raw.learningGoal
      ? String(raw.learningGoal)
      : raw.learning_goal
        ? String(raw.learning_goal)
        : undefined,
    learningFormat: raw.learningFormat
      ? String(raw.learningFormat)
      : raw.learning_format
        ? String(raw.learning_format)
        : undefined,
    compatibilityScore: score,
    compatibilityBand:
      score !== undefined
        ? normalizeCompatibilityBand(
            raw.compatibilityBand ?? raw.compatibility_band,
            score
          )
        : undefined,
    status: normalizeCollaborationStatus(raw.status),
    sessionsCount:
      typeof rawSessionsCount === 'number' ? rawSessionsCount : undefined,
    completedSessionsCount:
      typeof raw.completedSessionsCount === 'number'
        ? raw.completedSessionsCount
        : typeof raw.completed_sessions_count === 'number'
          ? raw.completed_sessions_count
          : undefined,
    upcomingSessionAt: rawUpcomingAt != null ? String(rawUpcomingAt) : null,
    myFeedbackSubmitted:
      typeof rawFeedbackSubmitted === 'boolean' ? rawFeedbackSubmitted : undefined,
    startedAt: raw.startedAt
      ? String(raw.startedAt)
      : raw.started_at
        ? String(raw.started_at)
        : undefined,
    completedAt:
      raw.completedAt != null
        ? String(raw.completedAt)
        : raw.completed_at != null
          ? String(raw.completed_at)
          : null,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawCollaborationSession(
  raw: Record<string, unknown>
): CollaborationSession {
  return {
    id: String(raw.id ?? ''),
    collaborationId: String(
      raw.collaborationId ?? raw.collaboration_id ?? ''
    ),
    proposedBy: String(raw.proposedBy ?? raw.proposed_by ?? ''),
    proposerName: raw.proposerName
      ? String(raw.proposerName)
      : raw.proposer_name
        ? String(raw.proposer_name)
        : undefined,
    title: String(raw.title ?? ''),
    subjectTopic: raw.subjectTopic
      ? String(raw.subjectTopic)
      : raw.subject_topic
        ? String(raw.subject_topic)
        : undefined,
    description: raw.description ? String(raw.description) : undefined,
    startAt: String(raw.startAt ?? raw.start_at ?? ''),
    endAt: String(raw.endAt ?? raw.end_at ?? ''),
    timezone: String(raw.timezone ?? 'Asia/Kolkata'),
    format: String(raw.format ?? 'Online'),
    locationOrLink: raw.locationOrLink
      ? String(raw.locationOrLink)
      : raw.location_or_link
        ? String(raw.location_or_link)
        : undefined,
    status: normalizeCollaborationSessionStatus(raw.status),
    note: raw.note
      ? String(raw.note)
      : raw.rescheduleNote
        ? String(raw.rescheduleNote)
        : raw.reschedule_note
          ? String(raw.reschedule_note)
          : undefined,
    respondedBy: raw.respondedBy
      ? String(raw.respondedBy)
      : raw.responded_by
        ? String(raw.responded_by)
        : undefined,
    respondedAt:
      raw.respondedAt != null
        ? String(raw.respondedAt)
        : raw.responded_at != null
          ? String(raw.responded_at)
          : null,
    completedAt:
      raw.completedAt != null
        ? String(raw.completedAt)
        : raw.completed_at != null
          ? String(raw.completed_at)
          : null,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function mapRawCollaborationFeedback(
  raw: Record<string, unknown>
): CollaborationFeedback {
  return {
    id: String(raw.id ?? ''),
    collaborationId: String(
      raw.collaborationId ?? raw.collaboration_id ?? ''
    ),
    reviewerId: String(raw.reviewerId ?? raw.reviewer_id ?? ''),
    revieweeId: raw.revieweeId
      ? String(raw.revieweeId)
      : raw.reviewee_id
        ? String(raw.reviewee_id)
        : undefined,
    reviewerName: raw.reviewerName
      ? String(raw.reviewerName)
      : raw.reviewer_name
        ? String(raw.reviewer_name)
        : undefined,
    rating: Number(raw.rating ?? 0),
    attended:
      typeof raw.attended === 'boolean' ? raw.attended : undefined,
    helpfulnessTags: Array.isArray(raw.helpfulnessTags ?? raw.helpfulness_tags)
      ? ((raw.helpfulnessTags ?? raw.helpfulness_tags) as unknown[]).map(String)
      : undefined,
    comment: raw.comment ? String(raw.comment) : undefined,
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
    updatedAt: raw.updatedAt
      ? String(raw.updatedAt)
      : raw.updated_at
        ? String(raw.updated_at)
        : undefined,
  };
}

function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '' && value !== 'All') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

const COGNITO_SESSION_STORAGE_KEY = 'edudrishti_cognito_session';

export type UnauthorizedHandler = (error: ApiClientError) => void;
export type ForbiddenHandler = (error: ApiClientError) => void;
export type TokenRefreshHandler = () => Promise<string | null>;

let unauthorizedHandler: UnauthorizedHandler | null = null;
let forbiddenHandler: ForbiddenHandler | null = null;
let tokenRefreshHandler: TokenRefreshHandler | null = null;
let inFlightTokenRefresh: Promise<string | null> | null = null;

/**
 * Registers a callback invoked when an authenticated request fails with HTTP 401
 * after any silent token refresh attempt is unavailable or fails.
 */
export function registerUnauthorizedHandler(
  handler: UnauthorizedHandler | null
): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

/**
 * Registers a callback invoked when an authenticated request fails with HTTP 403.
 */
export function registerForbiddenHandler(
  handler: ForbiddenHandler | null
): () => void {
  forbiddenHandler = handler;
  return () => {
    if (forbiddenHandler === handler) {
      forbiddenHandler = null;
    }
  };
}

/**
 * Registers a silent token refresh handler used once before failing a 401 request.
 */
export function setTokenRefreshHandler(
  handler: TokenRefreshHandler | null
): () => void {
  tokenRefreshHandler = handler;
  return () => {
    if (tokenRefreshHandler === handler) {
      tokenRefreshHandler = null;
    }
  };
}

interface RefreshCandidate {
  refreshToken: string;
  username: string;
  rememberSession: boolean;
}

function getCognitoRefreshCandidate(): RefreshCandidate | null {
  const activeSession = getStoredSession();
  if (activeSession?.refreshToken && activeSession.username) {
    return {
      refreshToken: activeSession.refreshToken,
      username: activeSession.username,
      rememberSession: activeSession.rememberSession,
    };
  }

  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw =
      window.sessionStorage.getItem(COGNITO_SESSION_STORAGE_KEY) ??
      window.localStorage.getItem(COGNITO_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RefreshCandidate>;
    if (
      typeof parsed?.refreshToken === 'string' &&
      parsed.refreshToken.trim() &&
      typeof parsed?.username === 'string' &&
      parsed.username.trim()
    ) {
      return {
        refreshToken: parsed.refreshToken,
        username: parsed.username,
        rememberSession: Boolean(parsed.rememberSession),
      };
    }
  } catch {
    // Ignore storage read/parse errors
  }

  return null;
}

export function hasStoredCognitoRefreshToken(): boolean {
  return getCognitoRefreshCandidate() !== null;
}

export async function refreshStoredCognitoSession(): Promise<string | null> {
  const candidate = getCognitoRefreshCandidate();
  if (!candidate) {
    return null;
  }
  try {
    const refreshed = await refreshCognitoSession(
      candidate.refreshToken,
      candidate.username,
      candidate.rememberSession
    );
    return refreshed.idToken || null;
  } catch {
    return null;
  }
}

async function attemptSilentTokenRefresh(): Promise<string | null> {
  if (inFlightTokenRefresh) {
    return inFlightTokenRefresh;
  }

  inFlightTokenRefresh = (async () => {
    try {
      if (tokenRefreshHandler) {
        return await tokenRefreshHandler();
      }
      return await refreshStoredCognitoSession();
    } catch {
      return null;
    } finally {
      inFlightTokenRefresh = null;
    }
  })();

  return inFlightTokenRefresh;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const LONG_REQUEST_TIMEOUT_MS = 45_000;
const STATIC_LOOKUP_TTL_MS = 5 * 60 * 1000;

const inFlightGetRequests = new Map<string, Promise<unknown>>();

interface StaticCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const staticLookupCache = new Map<string, StaticCacheEntry<unknown>>();

function getCachedLookup<T>(key: string): T | undefined {
  const entry = staticLookupCache.get(key);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    staticLookupCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

function setCachedLookup<T>(key: string, value: T): T {
  staticLookupCache.set(key, {
    value,
    expiresAt: Date.now() + STATIC_LOOKUP_TTL_MS,
  });
  return value;
}

function invalidateLookupCache(prefix: string): void {
  for (const key of staticLookupCache.keys()) {
    if (key === prefix || key.startsWith(`${prefix}:`)) {
      staticLookupCache.delete(key);
    }
  }
}

function getRequestTimeoutMs(path: string): number {
  if (path.includes('/chat/') || path.includes('/assessments/generate')) {
    return LONG_REQUEST_TIMEOUT_MS;
  }
  return DEFAULT_REQUEST_TIMEOUT_MS;
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    idToken?: string;
    skipAuth?: boolean;
    suppressUnauthorizedHandler?: boolean;
    suppressForbiddenHandler?: boolean;
    _retriedAfterRefresh?: boolean;
  } = {}
): Promise<T> {
  const status = getAwsIntegrationStatus();
  const baseUrl = awsEnvConfig.apiBaseUrl;
  if (!status.apiConfigured || !baseUrl) {
    throw new ApiClientError(
      `Backend API is not configured. Missing: ${status.missingVars.join(', ')}`,
      0,
      'ApiNotConfigured'
    );
  }

  let token = options.skipAuth ? undefined : options.idToken ?? getActiveAuthToken();
  if (!options.skipAuth && !token) {
    if (!options.idToken && !options._retriedAfterRefresh) {
      const refreshedToken = await attemptSilentTokenRefresh();
      if (refreshedToken) {
        token = refreshedToken;
      }
    }
    if (!token) {
      const unauthError = new ApiClientError(
        'Authentication required. Please sign in again.',
        401,
        'UNAUTHENTICATED'
      );
      if (!options.suppressUnauthorizedHandler) {
        unauthorizedHandler?.(unauthError);
      }
      throw unauthError;
    }
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const method = options.method ?? 'GET';
  const targetUrl = `${baseUrl}${buildV1Path(path)}`;
  const dedupKey =
    method === 'GET' && !options._retriedAfterRefresh
      ? `${targetUrl}::${token ?? ''}`
      : null;

  if (dedupKey) {
    const inFlight = inFlightGetRequests.get(dedupKey);
    if (inFlight) {
      return inFlight as Promise<T>;
    }
  }

  const executeRequest = async (): Promise<T> => {
    const timeoutMs = getRequestTimeoutMs(path);
    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    let response: Response;
    let text: string;
    try {
      response = await fetch(targetUrl, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      text = await response.text();
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw new ApiClientError(
          `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`,
          408,
          'REQUEST_TIMEOUT'
        );
      }
      throw err;
    } finally {
      globalThis.clearTimeout(timeoutId);
    }

    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    const isEnvelopeError = Boolean(
      parsed &&
        typeof parsed === 'object' &&
        'success' in parsed &&
        (parsed as { success?: unknown }).success === false
    );

    if (!response.ok || isEnvelopeError) {
      const errBody = (parsed && typeof parsed === 'object' ? parsed : {}) as RawErrorBody;
      const detailObj = (
        errBody.details && typeof errBody.details === 'object' ? errBody.details : {}
      ) as RawErrorDetails;
      const code =
        errBody.code ??
        (typeof errBody.error === 'string' && /^[A-Z0-9_]+$/.test(errBody.error)
          ? errBody.error
          : `HTTP_${response.status}`);
      const message =
        errBody.message ||
        (typeof errBody.error === 'string' && errBody.error !== code ? errBody.error : '') ||
        (typeof parsed === 'string' && parsed) ||
        `Request failed with status ${response.status}`;
      const apiError = new ApiClientError(
        message,
        response.status,
        code,
        errBody.details,
        errBody.requiredPortal ?? detailObj.requiredPortal,
        errBody.actualRole ?? detailObj.actualRole
      );

      if (!options.skipAuth && response.status === 401) {
        if (!options._retriedAfterRefresh) {
          const refreshedToken = await attemptSilentTokenRefresh();
          if (refreshedToken) {
            return request<T>(path, {
              ...options,
              idToken: refreshedToken,
              _retriedAfterRefresh: true,
            });
          }
        }
        if (!options.suppressUnauthorizedHandler) {
          unauthorizedHandler?.(apiError);
        }
      } else if (
        !options.skipAuth &&
        response.status === 403 &&
        !options.suppressForbiddenHandler
      ) {
        forbiddenHandler?.(apiError);
      }

      throw apiError;
    }

    if (isSuccessEnvelope<T>(parsed)) {
      return parsed.data;
    }

    return parsed as T;
  };

  if (!dedupKey) {
    return executeRequest();
  }

  const executionPromise = executeRequest();
  inFlightGetRequests.set(dedupKey, executionPromise);
  try {
    return await executionPromise;
  } finally {
    inFlightGetRequests.delete(dedupKey);
  }
}

export const MAX_UPLOAD_FILE_BYTES = 25 * 1024 * 1024;

export const ALLOWED_ACADEMIC_DOC_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
] as const;

export const ALLOWED_ACADEMIC_DOC_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'image/png',
  'image/jpeg',
] as const;

const EXTENSION_MIME_FALLBACK: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export function resolveUploadContentType(file: File): string {
  const rawType = file.type.trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (rawType) return rawType;
  const lowerName = file.name.toLowerCase();
  const matchedExt = Object.keys(EXTENSION_MIME_FALLBACK).find((ext) =>
    lowerName.endsWith(ext)
  );
  return matchedExt
    ? EXTENSION_MIME_FALLBACK[matchedExt]
    : 'application/octet-stream';
}

export function validateUploadFile(
  file: File,
  mode: 'pyq' | 'general'
): string | null {
  if (file.size <= 0) {
    return 'Selected file is empty (0 bytes).';
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    return 'File size must be 25 MB or smaller.';
  }

  const lowerName = file.name.toLowerCase();
  const rawMime = file.type.trim().toLowerCase();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (mode === 'pyq') {
    if (
      !lowerName.endsWith('.pdf') ||
      (normalizedMime && normalizedMime !== 'application/pdf')
    ) {
      return 'Only .pdf files (application/pdf) are accepted for PYQ papers.';
    }
    return null;
  }

  const hasAllowedExt = ALLOWED_ACADEMIC_DOC_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext)
  );
  const hasAllowedMime =
    !normalizedMime ||
    (ALLOWED_ACADEMIC_DOC_MIME_TYPES as readonly string[]).includes(
      normalizedMime
    );

  if (!hasAllowedExt || !hasAllowedMime) {
    return `Unsupported file type. Allowed formats: ${ALLOWED_ACADEMIC_DOC_EXTENSIONS.join(', ')}`;
  }

  return null;
}

export async function computeFileSha256(
  file: File
): Promise<string | undefined> {
  try {
    if (
      typeof crypto === 'undefined' ||
      !crypto.subtle ||
      typeof file.arrayBuffer !== 'function'
    ) {
      return undefined;
    }
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

export interface UploadToPresignedUrlOptions {
  headers?: Record<string, string>;
  onProgress?: (percent: number) => void;
}

export function uploadFileToPresignedUrl(
  uploadUrl: string,
  file: File,
  options?: UploadToPresignedUrlOptions
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);

    const headers = options?.headers ?? {};
    let hasContentType = false;
    for (const [key, value] of Object.entries(headers)) {
      if (!value) continue;
      if (key.toLowerCase() === 'content-type') {
        hasContentType = true;
      }
      xhr.setRequestHeader(key, value);
    }

    if (!hasContentType) {
      xhr.setRequestHeader('Content-Type', resolveUploadContentType(file));
    }

    options?.onProgress?.(0);

    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(
          100,
          Math.max(0, Math.round((event.loaded / event.total) * 100))
        );
        options?.onProgress?.(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        options?.onProgress?.(100);
        resolve();
      } else {
        reject(
          new ApiClientError(
            `S3 document upload failed with status ${xhr.status}.`,
            xhr.status,
            'S3UploadFailed'
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiClientError(
          'Network error while uploading document to S3. Check S3 CORS configuration and connectivity.',
          0,
          'S3UploadFailed'
        )
      );
    };

    xhr.onabort = () => {
      reject(
        new ApiClientError('Document upload was cancelled.', 0, 'S3UploadAborted')
      );
    };

    xhr.send(file);
  });
}

export type LocalLoginResponse =
  | { status: 'AUTHENTICATED'; user: AuthUser }
  | { status: 'NEW_PASSWORD_REQUIRED'; challengeToken: string; username: string };

interface RawLocalAuthPayload {
  status?: string;
  challengeName?: string;
  challengeToken?: string;
  username?: string;
  token?: string;
  accessToken?: string;
  sessionToken?: string;
  idToken?: string;
  expiresAt?: number;
  user?: Record<string, unknown>;
}

export interface ListUsersQuery {
  role?: UserRole;
  status?: AccountStatus | 'ACTIVE' | 'INACTIVE';
  branch?: string;
  semester?: number;
  search?: string;
}

export interface CreateUserPayload {
  name: string;
  email: string;
  role?: UserRole;
  status?: AccountStatus | 'ACTIVE' | 'INACTIVE';
  memberId?: string;
  studentId?: string;
  adminId?: string;
  branch?: string;
  semester?: number;
  academicYear?: string;
  temporaryPassword?: string;
  permissions?: AuthUser['permissions'];
  bio?: string;
  subjects?: string[];
  skills?: string[];
  studyPreferences?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  isTutor?: boolean;
}

export interface ListPeerMatchesQuery {
  status?: PeerMatchStatus | 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | string;
  direction?: 'incoming' | 'outgoing' | 'all';
  candidateId?: string;
  requesterId?: string;
  limit?: number;
  offset?: number;
}

export interface UpdatePeerMatchStatusPayload {
  action?: 'Accept' | 'Decline' | 'Cancel';
  status?: PeerMatchStatus | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | string;
  note?: string;
}

export const apiClient = {
  // Health
  async getHealth(): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>('/health', { skipAuth: true });
  },

  // Auth & Self Profile
  async localLogin(
    portal: PortalType,
    identifier: string,
    password: string,
    rememberSession = false
  ): Promise<LocalLoginResponse> {
    const res = await request<RawLocalAuthPayload & Record<string, unknown>>(
      '/auth/local-login',
      {
        method: 'POST',
        body: {
          portal,
          identifier: identifier.trim(),
          password,
        },
        skipAuth: true,
      }
    );

    if (
      (res.challengeName === 'NEW_PASSWORD_REQUIRED' ||
        res.status === 'NEW_PASSWORD_REQUIRED') &&
      res.challengeToken
    ) {
      return {
        status: 'NEW_PASSWORD_REQUIRED',
        challengeToken: String(res.challengeToken),
        username: String(res.username ?? identifier.trim()),
      };
    }

    const token = res.token ?? res.accessToken ?? res.sessionToken ?? res.idToken;
    if (!token || typeof token !== 'string') {
      throw new ApiClientError(
        'Authentication response did not include a valid session.',
        500,
        'UNAUTHENTICATED'
      );
    }

    saveLocalAuthToken(token, rememberSession, res.expiresAt);
    const rawUser =
      res.user && typeof res.user === 'object'
        ? res.user
        : (res as Record<string, unknown>);
    return {
      status: 'AUTHENTICATED',
      user: mapRawUser(rawUser),
    };
  },

  async completeLocalNewPassword(
    challengeToken: string,
    newPassword: string,
    portal: PortalType,
    rememberSession = false
  ): Promise<{ status: 'AUTHENTICATED'; user: AuthUser }> {
    const res = await request<RawLocalAuthPayload & Record<string, unknown>>(
      '/auth/complete-new-password',
      {
        method: 'POST',
        body: {
          challengeToken,
          newPassword,
          portal,
        },
        skipAuth: true,
      }
    );

    const token = res.token ?? res.accessToken ?? res.sessionToken ?? res.idToken;
    if (!token || typeof token !== 'string') {
      throw new ApiClientError(
        'Password setup response did not include a valid session.',
        500,
        'UNAUTHENTICATED'
      );
    }

    saveLocalAuthToken(token, rememberSession, res.expiresAt);
    const rawUser =
      res.user && typeof res.user === 'object'
        ? res.user
        : (res as Record<string, unknown>);
    return {
      status: 'AUTHENTICATED',
      user: mapRawUser(rawUser),
    };
  },

  async changeLocalPassword(oldPassword: string, newPassword: string): Promise<void> {
    await request<unknown>('/auth/change-password', {
      method: 'POST',
      body: { oldPassword, newPassword },
    });
  },

  async fetchMe(portal?: PortalType, idToken?: string): Promise<AuthUser> {
    const query = portal ? `?portal=${encodeURIComponent(portal)}` : '';
    const res = await request<Record<string, unknown> | { user: Record<string, unknown> }>(
      `/auth/me${query}`,
      { idToken }
    );
    const raw =
      'user' in res && res.user && typeof res.user === 'object'
        ? (res.user as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawUser(raw);
  },

  async getAuthMe(idToken?: string): Promise<AuthUser> {
    return this.fetchMe(undefined, idToken);
  },

  async logoutBackend(): Promise<void> {
    const token = getActiveAuthToken();
    if (!token) return;
    try {
      await request<unknown>('/auth/logout', {
        method: 'POST',
        idToken: token,
        suppressUnauthorizedHandler: true,
        suppressForbiddenHandler: true,
      });
    } catch {
      // Best-effort token revocation on sign-out
    }
  },

  async updateMyProfile(
    payload: StudentProfileSelfUpdatePayload,
    idToken?: string
  ): Promise<AuthUser> {
    const res = await request<Record<string, unknown> | { user: Record<string, unknown> }>(
      '/auth/profile',
      { method: 'PATCH', body: payload, idToken }
    );
    const raw =
      'user' in res && res.user && typeof res.user === 'object'
        ? (res.user as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawUser(raw);
  },

  // Dashboards
  async getAdminDashboard(idToken?: string): Promise<AdminDashboardSummary> {
    return request<AdminDashboardSummary>('/dashboard/admin', { idToken });
  },

  async getStudentDashboard(idToken?: string): Promise<StudentDashboardSummary> {
    return request<StudentDashboardSummary>('/dashboard/student', { idToken });
  },

  // Users (/api/v1/users)
  async listUsers(
    query?: ListUsersQuery,
    idToken?: string
  ): Promise<AuthUser[]> {
    const normalizedStatus =
      query?.status === undefined
        ? undefined
        : query.status.toUpperCase() === 'INACTIVE'
          ? 'INACTIVE'
          : 'ACTIVE';
    const res = await request<
      Record<string, unknown>[] | { users?: Record<string, unknown>[] }
    >(
      `/users${buildQuery(
        query ? { ...query, status: normalizedStatus } : undefined
      )}`,
      { idToken }
    );
    const list = Array.isArray(res) ? res : res.users ?? [];
    return list.map(mapRawUser);
  },

  async createUser(
    payload: CreateUserPayload,
    idToken?: string
  ): Promise<AuthUser> {
    const body: Record<string, unknown> = {
      ...payload,
      ...(payload.status !== undefined
        ? {
            status:
              payload.status.toUpperCase() === 'INACTIVE'
                ? 'INACTIVE'
                : 'ACTIVE',
          }
        : {}),
    };
    const res = await request<
      Record<string, unknown> | { user?: Record<string, unknown> }
    >('/users', {
      method: 'POST',
      body,
      idToken,
    });
    const raw =
      'user' in res && res.user
        ? (res.user as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawUser(raw);
  },

  async getUserById(userId: string, idToken?: string): Promise<AuthUser> {
    const res = await request<
      Record<string, unknown> | { user?: Record<string, unknown> }
    >(`/users/${encodeURIComponent(userId)}`, { idToken });
    const raw =
      'user' in res && res.user
        ? (res.user as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawUser(raw);
  },

  async updateUserStatus(
    userId: string,
    status: AccountStatus | 'ACTIVE' | 'INACTIVE',
    idToken?: string
  ): Promise<AuthUser> {
    const normalizedStatus =
      status.toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const res = await request<
      Record<string, unknown> | { user?: Record<string, unknown> }
    >(`/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: { status: normalizedStatus },
      idToken,
    });
    const raw =
      'user' in res && res.user
        ? (res.user as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawUser(raw);
  },

  // Admin: Students
  async listStudents(
    params?: { branch?: string; semester?: number; status?: string; search?: string },
    idToken?: string
  ): Promise<StudentAccount[]> {
    const res = await request<
      Record<string, unknown>[] | { students: Record<string, unknown>[] }
    >(`/admin/students${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.students ?? [];
    return list.map(mapRawStudent);
  },

  async createStudent(
    payload: CreateStudentAccountPayload,
    idToken?: string
  ): Promise<{ student: StudentAccount; inviteSent?: boolean; message?: string }> {
    const res = await request<{
      student?: Record<string, unknown>;
      inviteSent?: boolean;
      message?: string;
    } & Record<string, unknown>>('/admin/students', {
      method: 'POST',
      body: {
        ...payload,
        memberId: payload.studentId,
        tempPassword: payload.temporaryPassword,
        status: toBackendStatus(payload.status) ?? 'ACTIVE',
      },
      idToken,
    });
    const rawStudent = res.student ?? res;
    return {
      student: mapRawStudent(rawStudent),
      inviteSent: res.inviteSent,
      message: res.message,
    };
  },

  async updateStudent(
    id: string,
    payload: UpdateStudentAccountPayload,
    idToken?: string
  ): Promise<StudentAccount> {
    const res = await request<Record<string, unknown> | { student: Record<string, unknown> }>(
      `/admin/students/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: {
          ...payload,
          ...(payload.status ? { status: toBackendStatus(payload.status) } : {}),
        },
        idToken,
      }
    );
    const raw =
      'student' in res && res.student
        ? (res.student as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawStudent(raw);
  },

  async toggleStudentStatus(
    id: string,
    status: AccountStatus,
    idToken?: string
  ): Promise<StudentAccount> {
    const res = await request<Record<string, unknown> | { student: Record<string, unknown> }>(
      `/admin/students/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: { status: toBackendStatus(status) },
        idToken,
      }
    );
    const raw =
      'student' in res && res.student
        ? (res.student as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawStudent(raw);
  },

  // Admin: Admins & Audit Logs
  async listAdmins(idToken?: string): Promise<AdminAccount[]> {
    const res = await request<
      Record<string, unknown>[] | { admins: Record<string, unknown>[] }
    >('/admin/admins', { idToken });
    const list = Array.isArray(res) ? res : res.admins ?? [];
    return list.map(mapRawAdmin);
  },

  async createAdmin(
    payload: CreateAdminAccountPayload,
    idToken?: string
  ): Promise<AdminAccount> {
    const res = await request<Record<string, unknown> | { admin: Record<string, unknown> }>(
      '/admin/admins',
      {
        method: 'POST',
        body: {
          ...payload,
          memberId: payload.adminId,
          tempPassword: payload.temporaryPassword,
          status: toBackendStatus(payload.status) ?? 'ACTIVE',
        },
        idToken,
      }
    );
    const raw =
      'admin' in res && res.admin
        ? (res.admin as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawAdmin(raw);
  },

  async updateAdmin(
    id: string,
    payload: UpdateAdminAccountPayload,
    idToken?: string
  ): Promise<AdminAccount> {
    const res = await request<Record<string, unknown> | { admin: Record<string, unknown> }>(
      `/admin/admins/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: {
          ...payload,
          ...(payload.status ? { status: toBackendStatus(payload.status) } : {}),
        },
        idToken,
      }
    );
    const raw =
      'admin' in res && res.admin
        ? (res.admin as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawAdmin(raw);
  },

  async toggleAdminStatus(
    id: string,
    status: AccountStatus,
    idToken?: string
  ): Promise<AdminAccount> {
    const res = await request<Record<string, unknown> | { admin: Record<string, unknown> }>(
      `/admin/admins/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: { status: toBackendStatus(status) },
        idToken,
      }
    );
    const raw =
      'admin' in res && res.admin
        ? (res.admin as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawAdmin(raw);
  },

  async listAuditLogs(idToken?: string): Promise<AuditLogItem[]> {
    const res = await request<AuditLogItem[] | { logs: AuditLogItem[] }>(
      '/admin/audit-logs',
      { idToken }
    );
    return Array.isArray(res) ? res : res.logs ?? [];
  },

  // Academics: Years, Branches, Semesters, Subjects
  async listAcademicYears(idToken?: string): Promise<AcademicYearItem[]> {
    const cached = getCachedLookup<AcademicYearItem[]>('academicYears');
    if (cached) return cached;
    const res = await request<
      AcademicYearItem[] | { years?: AcademicYearItem[]; academicYears?: AcademicYearItem[] }
    >('/academics/years', { idToken });
    const list = Array.isArray(res) ? res : res.years ?? res.academicYears ?? [];
    return setCachedLookup('academicYears', list);
  },

  async createAcademicYear(
    payload: CreateAcademicYearPayload,
    idToken?: string
  ): Promise<AcademicYearItem> {
    const res = await request<AcademicYearItem | { year?: AcademicYearItem; academicYear?: AcademicYearItem }>(
      '/academics/years',
      { method: 'POST', body: payload, idToken }
    );
    invalidateLookupCache('academicYears');
    if ('year' in res && res.year) return res.year;
    if ('academicYear' in res && res.academicYear) return res.academicYear;
    return res as AcademicYearItem;
  },

  async updateAcademicYear(
    id: string,
    payload: Partial<AcademicYearItem>,
    idToken?: string
  ): Promise<AcademicYearItem> {
    const res = await request<AcademicYearItem | { year?: AcademicYearItem; academicYear?: AcademicYearItem }>(
      `/academics/years/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload, idToken }
    );
    invalidateLookupCache('academicYears');
    if ('year' in res && res.year) return res.year;
    if ('academicYear' in res && res.academicYear) return res.academicYear;
    return res as AcademicYearItem;
  },

  async deleteAcademicYear(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/academics/years/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
    invalidateLookupCache('academicYears');
  },

  async listBranches(idToken?: string): Promise<BranchItem[]> {
    const cached = getCachedLookup<BranchItem[]>('branches');
    if (cached) return cached;
    const res = await request<BranchItem[] | { branches: BranchItem[] }>(
      '/academics/branches',
      { idToken }
    );
    const list = Array.isArray(res) ? res : res.branches ?? [];
    return setCachedLookup('branches', list);
  },

  async createBranch(payload: CreateBranchPayload, idToken?: string): Promise<BranchItem> {
    const res = await request<BranchItem | { branch: BranchItem }>('/academics/branches', {
      method: 'POST',
      body: payload,
      idToken,
    });
    invalidateLookupCache('branches');
    return 'branch' in res ? res.branch : res;
  },

  async updateBranch(
    id: string,
    payload: Partial<BranchItem>,
    idToken?: string
  ): Promise<BranchItem> {
    const res = await request<BranchItem | { branch: BranchItem }>(
      `/academics/branches/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload, idToken }
    );
    invalidateLookupCache('branches');
    return 'branch' in res ? res.branch : res;
  },

  async deleteBranch(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/academics/branches/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
    invalidateLookupCache('branches');
  },

  async listSemesters(idToken?: string): Promise<SemesterItem[]> {
    const cached = getCachedLookup<SemesterItem[]>('semesters');
    if (cached) return cached;
    const res = await request<SemesterItem[] | { semesters: SemesterItem[] }>(
      '/academics/semesters',
      { idToken }
    );
    const list = Array.isArray(res) ? res : res.semesters ?? [];
    return setCachedLookup('semesters', list);
  },

  async createSemester(
    payload: CreateSemesterPayload,
    idToken?: string
  ): Promise<SemesterItem> {
    const res = await request<SemesterItem | { semester: SemesterItem }>(
      '/academics/semesters',
      { method: 'POST', body: payload, idToken }
    );
    invalidateLookupCache('semesters');
    return 'semester' in res ? res.semester : res;
  },

  async updateSemester(
    id: string,
    payload: Partial<SemesterItem>,
    idToken?: string
  ): Promise<SemesterItem> {
    const res = await request<SemesterItem | { semester: SemesterItem }>(
      `/academics/semesters/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload, idToken }
    );
    invalidateLookupCache('semesters');
    return 'semester' in res ? res.semester : res;
  },

  async deleteSemester(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/academics/semesters/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
    invalidateLookupCache('semesters');
  },

  async listSubjects(
    params?: { branchId?: string; semesterNumber?: number; search?: string },
    idToken?: string
  ): Promise<SubjectItem[]> {
    const cacheKey = `subjects:${buildQuery(params)}`;
    const cached = getCachedLookup<SubjectItem[]>(cacheKey);
    if (cached) return cached;
    const res = await request<
      Record<string, unknown>[] | { subjects: Record<string, unknown>[] }
    >(`/academics/subjects${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.subjects ?? [];
    return setCachedLookup(cacheKey, list.map(mapRawSubject));
  },

  async createSubject(payload: CreateSubjectPayload, idToken?: string): Promise<SubjectItem> {
    const res = await request<
      Record<string, unknown> | { subject: Record<string, unknown> }
    >('/academics/subjects', {
      method: 'POST',
      body: payload,
      idToken,
    });
    invalidateLookupCache('subjects');
    const raw =
      'subject' in res && res.subject
        ? (res.subject as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawSubject(raw);
  },

  async updateSubject(
    id: string,
    payload: Partial<SubjectItem>,
    idToken?: string
  ): Promise<SubjectItem> {
    const res = await request<
      Record<string, unknown> | { subject: Record<string, unknown> }
    >(`/academics/subjects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    invalidateLookupCache('subjects');
    const raw =
      'subject' in res && res.subject
        ? (res.subject as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawSubject(raw);
  },

  async deleteSubject(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/academics/subjects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
    invalidateLookupCache('subjects');
  },

  // Generic S3 3-Step File Pipeline (/api/v1/files)
  async requestFileUploadUrl(
    payload: PresignFileUploadPayload,
    idToken?: string
  ): Promise<PresignFileUploadResponse> {
    const body: PresignFileUploadPayload = {
      ...payload,
      ...(payload.groupId ? { groupId: payload.groupId.trim() } : {}),
      ...(payload.collaborationId
        ? { collaborationId: payload.collaborationId.trim() }
        : {}),
    };
    const res = await request<
      PresignFileUploadResponse & {
        s3Key?: string;
        intentId?: string;
        uploadHeaders?: Record<string, string>;
      }
    >('/files/upload-url', {
      method: 'POST',
      body,
      idToken,
    });
    const objectKey = res.objectKey ?? res.s3Key ?? '';
    return {
      documentId: res.documentId ?? res.intentId ?? '',
      intentId: res.intentId,
      uploadUrl: res.uploadUrl,
      objectKey,
      s3Key: res.s3Key ?? objectKey,
      bucketName: res.bucketName ?? '',
      expiresInSeconds: res.expiresInSeconds ?? 300,
      uploadHeaders: res.uploadHeaders,
    };
  },

  async confirmFileUpload(
    payload: ConfirmUploadPayload,
    idToken?: string
  ): Promise<{
    document?: DocumentRecord;
    metadataId?: string;
    pyq?: PYQPaper;
    resource?: StudyResource;
    note?: NotesPoolItem;
    item?: Record<string, unknown>;
  }> {
    const { category: _category, ...rest } = payload;
    void _category;
    const body = {
      ...rest,
      ...(rest.groupId ? { groupId: rest.groupId.trim() } : {}),
      ...(rest.collaborationId
        ? { collaborationId: rest.collaborationId.trim() }
        : {}),
    };
    const res = await request<Record<string, unknown>>('/files/confirm-upload', {
      method: 'POST',
      body,
      idToken,
    });

    const rawDoc =
      'document' in res && res.document && typeof res.document === 'object'
        ? mapRawDocument(res.document as Record<string, unknown>)
        : undefined;
    const metadataId =
      typeof res.metadataId === 'string' && res.metadataId.trim()
        ? res.metadataId
        : undefined;
    const rawPyq =
      'pyq' in res && res.pyq && typeof res.pyq === 'object'
        ? mapRawPyq(res.pyq as Record<string, unknown>)
        : undefined;
    const rawResource =
      'resource' in res && res.resource && typeof res.resource === 'object'
        ? mapRawResource(res.resource as Record<string, unknown>)
        : undefined;
    const rawNote =
      'note' in res && res.note && typeof res.note === 'object'
        ? mapRawNotePoolItem(res.note as Record<string, unknown>)
        : undefined;

    return {
      document: rawDoc,
      metadataId,
      pyq: rawPyq,
      resource: rawResource,
      note: rawNote,
      item:
        'item' in res && res.item && typeof res.item === 'object'
          ? (res.item as Record<string, unknown>)
          : undefined,
    };
  },

  async listFiles(
    query?: ListFilesQuery,
    idToken?: string
  ): Promise<PaginatedFilesResponse> {
    const qs = buildQuery(
      query
        ? {
            ...(query as Record<string, string | number | boolean | undefined>),
            ...(query.groupId ? { groupId: query.groupId.trim() } : {}),
            ...(query.collaborationId
              ? { collaborationId: query.collaborationId.trim() }
              : {}),
          }
        : undefined
    );
    const res = await request<
      | Record<string, unknown>[]
      | {
          items?: Record<string, unknown>[];
          files?: Record<string, unknown>[];
          documents?: Record<string, unknown>[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            totalPages?: number;
          };
        }
    >(`/files${qs}`, { idToken });

    if (Array.isArray(res)) {
      const items = res.map(mapRawDocument);
      const limit = query?.limit ?? 25;
      return {
        items,
        pagination: {
          page: query?.page ?? 1,
          limit,
          total: items.length,
          totalPages: Math.max(1, Math.ceil(items.length / Math.max(1, limit))),
        },
      };
    }

    const rawList = res.items ?? res.files ?? res.documents ?? [];
    const items = rawList.map(mapRawDocument);
    const limit = Number(res.pagination?.limit ?? query?.limit ?? 25) || 25;
    const total = Number(res.pagination?.total ?? items.length) || items.length;
    const page = Number(res.pagination?.page ?? query?.page ?? 1) || 1;
    const totalPages =
      Number(
        res.pagination?.totalPages ?? Math.max(1, Math.ceil(total / Math.max(1, limit)))
      ) || 1;

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  },

  async updateFileApproval(
    id: string,
    approvalStatus: 'APPROVED' | 'REJECTED',
    idToken?: string
  ): Promise<DocumentRecord> {
    const res = await request<
      Record<string, unknown> | { document: Record<string, unknown> }
    >(`/files/${encodeURIComponent(id)}/approval`, {
      method: 'PATCH',
      body: { approvalStatus },
      idToken,
    });
    const raw =
      'document' in res && res.document
        ? (res.document as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawDocument(raw);
  },

  async getFileMetadata(id: string, idToken?: string): Promise<DocumentRecord> {
    const res = await request<
      Record<string, unknown> | { document: Record<string, unknown> }
    >(`/files/${encodeURIComponent(id)}`, { idToken });
    const raw =
      'document' in res && res.document
        ? (res.document as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawDocument(raw);
  },

  async getFileDownloadUrl(
    id: string,
    idToken?: string
  ): Promise<PresignedDownloadResponse> {
    return request<PresignedDownloadResponse>(
      `/files/${encodeURIComponent(id)}/download`,
      { idToken }
    );
  },

  async deleteFile(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  // PYQs
  async listPyqs(
    params?: {
      year?: string;
      branch?: string;
      semester?: number;
      subject?: string;
      examType?: string;
      search?: string;
    },
    idToken?: string
  ): Promise<PYQPaper[]> {
    const res = await request<
      Record<string, unknown>[] | { pyqs: Record<string, unknown>[] }
    >(`/pyqs${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.pyqs ?? [];
    return list.map(mapRawPyq);
  },

  async getPyqUploadUrl(
    payload: {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
      academicYear?: string;
    },
    idToken?: string
  ): Promise<PresignedUploadResponse> {
    const res = await request<PresignedUploadResponse & { objectKey?: string }>(
      '/pyqs/upload-url',
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const s3Key = res.s3Key ?? res.objectKey ?? '';
    return {
      ...res,
      s3Key,
      objectKey: res.objectKey ?? s3Key,
    };
  },

  async createPyq(
    payload: Omit<CreatePYQPayload, 'file'>,
    idToken?: string
  ): Promise<PYQPaper> {
    const res = await request<Record<string, unknown> | { pyq: Record<string, unknown> }>(
      '/pyqs',
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const raw =
      'pyq' in res && res.pyq
        ? (res.pyq as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPyq(raw);
  },

  async updatePyq(
    id: string,
    payload: Partial<PYQPaper>,
    idToken?: string
  ): Promise<PYQPaper> {
    const res = await request<Record<string, unknown> | { pyq: Record<string, unknown> }>(
      `/pyqs/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: payload, idToken }
    );
    const raw =
      'pyq' in res && res.pyq
        ? (res.pyq as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPyq(raw);
  },

  async deletePyq(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/pyqs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  async getPyqDownloadUrl(id: string, idToken?: string): Promise<PresignedDownloadResponse> {
    return request<PresignedDownloadResponse>(
      `/pyqs/${encodeURIComponent(id)}/download-url`,
      { idToken }
    );
  },

  // Study Resources
  async listResources(
    params?: {
      branch?: string;
      semester?: number;
      subject?: string;
      resourceType?: string;
      search?: string;
    },
    idToken?: string
  ): Promise<StudyResource[]> {
    const res = await request<
      Record<string, unknown>[] | { resources: Record<string, unknown>[] }
    >(`/resources${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.resources ?? [];
    return list.map(mapRawResource);
  },

  async getResourceUploadUrl(
    payload: {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
    },
    idToken?: string
  ): Promise<PresignedUploadResponse> {
    const res = await request<PresignedUploadResponse & { objectKey?: string }>(
      '/resources/upload-url',
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const s3Key = res.s3Key ?? res.objectKey ?? '';
    return {
      ...res,
      s3Key,
      objectKey: res.objectKey ?? s3Key,
    };
  },

  async getResourceById(
    resourceId: string,
    idToken?: string
  ): Promise<StudyResource> {
    const res = await request<
      Record<string, unknown> | { resource?: Record<string, unknown> }
    >(`/resources/${encodeURIComponent(resourceId)}`, { idToken });
    const raw =
      'resource' in res && res.resource
        ? (res.resource as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawResource(raw);
  },

  async createResource(
    payload: Omit<CreateStudyResourcePayload, 'file'>,
    idToken?: string
  ): Promise<StudyResource> {
    const res = await request<
      Record<string, unknown> | { resource: Record<string, unknown> }
    >('/resources', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      'resource' in res && res.resource
        ? (res.resource as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawResource(raw);
  },

  async updateResource(
    id: string,
    payload: Partial<StudyResource>,
    idToken?: string
  ): Promise<StudyResource> {
    const res = await request<
      Record<string, unknown> | { resource: Record<string, unknown> }
    >(`/resources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    const raw =
      'resource' in res && res.resource
        ? (res.resource as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawResource(raw);
  },

  async deleteResource(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/resources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  async getResourceDownloadUrl(
    id: string,
    idToken?: string
  ): Promise<PresignedDownloadResponse> {
    return request<PresignedDownloadResponse>(
      `/resources/${encodeURIComponent(id)}/download-url`,
      { idToken }
    );
  },

  // Notes Pool (/api/v1/notes-pool)
  async listNotesPool(
    params?: {
      branch?: string;
      semester?: number;
      subject?: string;
      tag?: string;
      search?: string;
    },
    idToken?: string
  ): Promise<NotesPoolItem[]> {
    const res = await request<
      Record<string, unknown>[] | { notes?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >(`/notes-pool${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.notes ?? res.items ?? [];
    return list.map(mapRawNotePoolItem);
  },

  async getNoteUploadUrl(
    payload: {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
    },
    idToken?: string
  ): Promise<PresignedUploadResponse> {
    const res = await request<PresignedUploadResponse & { objectKey?: string }>(
      '/notes-pool/upload-url',
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const s3Key = res.s3Key ?? res.objectKey ?? '';
    return {
      ...res,
      s3Key,
      objectKey: res.objectKey ?? s3Key,
    };
  },

  async createNotePoolItem(
    payload: Omit<CreateNotesPoolPayload, 'file'>,
    idToken?: string
  ): Promise<NotesPoolItem> {
    const res = await request<
      Record<string, unknown> | { note?: Record<string, unknown>; item?: Record<string, unknown> }
    >('/notes-pool', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      'note' in res && res.note
        ? (res.note as Record<string, unknown>)
        : 'item' in res && res.item
          ? (res.item as Record<string, unknown>)
          : (res as Record<string, unknown>);
    return mapRawNotePoolItem(raw);
  },

  async upvoteNotePoolItem(id: string, idToken?: string): Promise<NotesPoolItem> {
    const res = await request<
      Record<string, unknown> | { note?: Record<string, unknown>; item?: Record<string, unknown> }
    >(`/notes-pool/${encodeURIComponent(id)}/upvote`, {
      method: 'POST',
      idToken,
    });
    const raw =
      'note' in res && res.note
        ? (res.note as Record<string, unknown>)
        : 'item' in res && res.item
          ? (res.item as Record<string, unknown>)
          : (res as Record<string, unknown>);
    return mapRawNotePoolItem(raw);
  },

  async deleteNotePoolItem(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/notes-pool/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  async getNoteDownloadUrl(
    id: string,
    idToken?: string
  ): Promise<PresignedDownloadResponse> {
    return request<PresignedDownloadResponse>(
      `/notes-pool/${encodeURIComponent(id)}/download-url`,
      { idToken }
    );
  },

  // Study Groups & Join Requests (/api/v1/groups)
  async listGroups(
    params?: {
      branch?: string;
      semester?: number;
      subject?: string;
      studyMode?: string;
      status?: string;
      joinPolicy?: string;
      includeArchived?: boolean;
      search?: string;
    },
    idToken?: string
  ): Promise<StudyGroup[]> {
    const res = await request<
      Record<string, unknown>[] | { groups: Record<string, unknown>[] }
    >(`/groups${buildQuery(params)}`, { idToken });
    const list = Array.isArray(res) ? res : res.groups ?? [];
    return list.map(mapRawGroup);
  },

  async listCreatedGroups(idToken?: string): Promise<StudyGroup[]> {
    const res = await request<
      Record<string, unknown>[] | { groups: Record<string, unknown>[] }
    >('/groups/created', { idToken });
    const list = Array.isArray(res) ? res : res.groups ?? [];
    return list.map(mapRawGroup);
  },

  async listJoinedGroups(idToken?: string): Promise<StudyGroup[]> {
    const res = await request<
      Record<string, unknown>[] | { groups: Record<string, unknown>[] }
    >('/groups/joined', { idToken });
    const list = Array.isArray(res) ? res : res.groups ?? [];
    return list.map(mapRawGroup);
  },

  async listGroupMembers(
    groupId: string,
    idToken?: string
  ): Promise<GroupMemberSummary[]> {
    const res = await request<
      Record<string, unknown>[] | { members?: Record<string, unknown>[] }
    >(`/groups/${encodeURIComponent(groupId)}/members`, { idToken });
    const list = Array.isArray(res) ? res : res.members ?? [];
    return list.map(mapRawGroupMember);
  },

  async getGroupDetail(
    id: string,
    idToken?: string
  ): Promise<{
    group: StudyGroup;
    members: GroupMemberSummary[];
    joinRequests?: GroupJoinRequest[];
  }> {
    const res = await request<
      Record<string, unknown> & {
        group?: Record<string, unknown>;
        members?: Record<string, unknown>[];
        joinRequests?: Record<string, unknown>[];
        requests?: Record<string, unknown>[];
      }
    >(`/groups/${encodeURIComponent(id)}`, { idToken });

    const rawGroup =
      'group' in res && res.group && typeof res.group === 'object'
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    const mappedGroup = mapRawGroup(rawGroup);

    const rawMembers = Array.isArray(res.members)
      ? res.members
      : Array.isArray(rawGroup.members)
        ? (rawGroup.members as Record<string, unknown>[])
        : [];
    const members =
      rawMembers.length > 0
        ? rawMembers.map(mapRawGroupMember)
        : mappedGroup.members ?? [];

    const rawJoinRequests = Array.isArray(res.joinRequests)
      ? res.joinRequests
      : Array.isArray(res.requests)
        ? res.requests
        : Array.isArray(rawGroup.joinRequests)
          ? (rawGroup.joinRequests as Record<string, unknown>[])
          : undefined;
    const joinRequests = rawJoinRequests?.map(mapRawJoinRequest);

    const groupWithMembers: StudyGroup = {
      ...mappedGroup,
      ...(members.length > 0 ? { members } : {}),
    };

    return {
      group: groupWithMembers,
      members,
      ...(joinRequests ? { joinRequests } : {}),
    };
  },

  async createGroup(payload: CreateGroupPayload, idToken?: string): Promise<StudyGroup> {
    const res = await request<
      Record<string, unknown> | { group: Record<string, unknown> }
    >('/groups', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      'group' in res && res.group
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawGroup(raw);
  },

  async updateGroup(
    id: string,
    payload: UpdateGroupPayload,
    idToken?: string,
    method: 'PUT' | 'PATCH' = 'PATCH'
  ): Promise<StudyGroup> {
    const res = await request<
      Record<string, unknown> | { group: Record<string, unknown> }
    >(`/groups/${encodeURIComponent(id)}`, {
      method,
      body: payload,
      idToken,
    });
    const raw =
      'group' in res && res.group
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawGroup(raw);
  },

  async archiveGroup(groupId: string, idToken?: string): Promise<StudyGroup> {
    const res = await request<
      Record<string, unknown> | { group: Record<string, unknown> }
    >(`/groups/${encodeURIComponent(groupId)}/archive`, {
      method: 'POST',
      idToken,
    });
    const raw =
      'group' in res && res.group
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawGroup(raw);
  },

  async deleteGroup(id: string, idToken?: string): Promise<void> {
    await request<unknown>(`/groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  async joinGroup(id: string, idToken?: string): Promise<StudyGroup> {
    const res = await request<
      Record<string, unknown> | { group: Record<string, unknown> }
    >(`/groups/${encodeURIComponent(id)}/join`, { method: 'POST', idToken });
    const raw =
      'group' in res && res.group
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawGroup(raw);
  },

  async leaveGroup(id: string, idToken?: string): Promise<StudyGroup> {
    const res = await request<
      Record<string, unknown> | { group: Record<string, unknown> }
    >(`/groups/${encodeURIComponent(id)}/leave`, { method: 'POST', idToken });
    const raw =
      'group' in res && res.group
        ? (res.group as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawGroup(raw);
  },

  async removeStudyGroupMember(
    groupId: string,
    userId: string,
    idToken?: string
  ): Promise<void> {
    await request<unknown>(
      `/study-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        idToken,
      }
    );
  },

  async listGroupJoinRequests(
    groupId: string,
    idToken?: string
  ): Promise<GroupJoinRequest[]> {
    const res = await request<
      Record<string, unknown>[] | { requests?: Record<string, unknown>[]; joinRequests?: Record<string, unknown>[] }
    >(`/groups/${encodeURIComponent(groupId)}/join-requests`, { idToken });
    const list = Array.isArray(res) ? res : res.requests ?? res.joinRequests ?? [];
    return list.map(mapRawJoinRequest);
  },

  async submitGroupJoinRequest(
    groupId: string,
    message = '',
    idToken?: string
  ): Promise<GroupJoinRequest> {
    const res = await request<
      Record<string, unknown> | { request?: Record<string, unknown>; joinRequest?: Record<string, unknown> }
    >(`/groups/${encodeURIComponent(groupId)}/join-requests`, {
      method: 'POST',
      body: { message },
      idToken,
    });
    const raw =
      'request' in res && res.request
        ? (res.request as Record<string, unknown>)
        : 'joinRequest' in res && res.joinRequest
          ? (res.joinRequest as Record<string, unknown>)
          : (res as Record<string, unknown>);
    return mapRawJoinRequest(raw);
  },

  async respondGroupJoinRequest(
    groupId: string,
    requestId: string,
    status: 'APPROVED' | 'REJECTED',
    idToken?: string
  ): Promise<GroupJoinRequest> {
    const res = await request<
      Record<string, unknown> | { request?: Record<string, unknown>; joinRequest?: Record<string, unknown> }
    >(
      `/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
      {
        method: 'PATCH',
        body: { status },
        idToken,
      }
    );
    const raw =
      'request' in res && res.request
        ? (res.request as Record<string, unknown>)
        : 'joinRequest' in res && res.joinRequest
          ? (res.joinRequest as Record<string, unknown>)
          : (res as Record<string, unknown>);
    return mapRawJoinRequest(raw);
  },

  // Peer Tutoring & Matching
  async listTutors(idToken?: string): Promise<{
    tutors: TutorProfile[];
    requests?: TutoringRequest[];
  }> {
    const res = await request<
      TutorProfile[] | { tutors: TutorProfile[]; requests?: TutoringRequest[] }
    >('/tutors', { idToken });
    if (Array.isArray(res)) {
      return { tutors: res };
    }
    return { tutors: res.tutors ?? [], requests: res.requests };
  },

  async upsertTutorProfile(
    payload: Partial<TutorProfile>,
    idToken?: string
  ): Promise<TutorProfile> {
    const res = await request<TutorProfile | { tutor: TutorProfile }>('/tutors', {
      method: 'POST',
      body: payload,
      idToken,
    });
    return 'tutor' in res ? res.tutor : res;
  },

  async listTutoringRequests(idToken?: string): Promise<TutoringRequest[]> {
    const res = await request<TutoringRequest[] | { requests: TutoringRequest[] }>(
      '/tutors/requests',
      { idToken }
    );
    return Array.isArray(res) ? res : res.requests ?? [];
  },

  async requestTutoring(
    payload: RequestTutoringPayload,
    idToken?: string
  ): Promise<TutoringRequest> {
    const res = await request<TutoringRequest | { request: TutoringRequest }>(
      '/tutors/requests',
      { method: 'POST', body: payload, idToken }
    );
    return 'request' in res ? res.request : res;
  },

  async respondTutoringRequest(
    id: string,
    status: Exclude<TutoringRequestStatus, 'Pending'>,
    idToken?: string
  ): Promise<TutoringRequest> {
    const res = await request<TutoringRequest | { request: TutoringRequest }>(
      `/tutors/requests/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: { status }, idToken }
    );
    return 'request' in res ? res.request : res;
  },

  async listMatchingRecommendations(idToken?: string): Promise<MatchRecommendation[]> {
    const res = await request<
      MatchRecommendation[] | { recommendations?: MatchRecommendation[]; matches?: MatchRecommendation[] }
    >('/matching/recommendations', { idToken });
    if (Array.isArray(res)) return res;
    return res.recommendations ?? res.matches ?? [];
  },

  async acceptMatchRecommendation(
    matchId: string,
    idToken?: string
  ): Promise<MatchRecommendation> {
    const res = await request<MatchRecommendation | { match: MatchRecommendation }>(
      `/matching/${encodeURIComponent(matchId)}/accept`,
      { method: 'POST', idToken }
    );
    return 'match' in res ? res.match : res;
  },

  async declineMatchRecommendation(
    matchId: string,
    idToken?: string
  ): Promise<MatchRecommendation> {
    const res = await request<MatchRecommendation | { match: MatchRecommendation }>(
      `/matching/${encodeURIComponent(matchId)}/decline`,
      { method: 'POST', idToken }
    );
    return 'match' in res ? res.match : res;
  },

  // Notifications (/api/v1/notifications)
  async listNotifications(
    params?: ListNotificationsQuery,
    idToken?: string
  ): Promise<PaginatedNotificationsResponse> {
    const qs = buildQuery({
      page: params?.page,
      limit: params?.limit,
      isRead: params?.isRead,
      type: params?.type && params.type !== 'ALL' ? params.type : undefined,
    });
    const res = await request<
      | Record<string, unknown>[]
      | {
          items?: Record<string, unknown>[];
          notifications?: Record<string, unknown>[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            totalPages?: number;
          };
          unreadCount?: number;
        }
    >(`/notifications${qs}`, { idToken });

    if (Array.isArray(res)) {
      const items = res.map(mapRawNotification);
      const limit = params?.limit ?? 20;
      const total = items.length;
      return {
        items,
        pagination: {
          page: params?.page ?? 1,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))),
        },
        unreadCount: items.filter((i) => !i.read).length,
      };
    }

    const rawList = Array.isArray(res.items)
      ? res.items
      : Array.isArray(res.notifications)
        ? res.notifications
        : [];
    const items = rawList.map(mapRawNotification);
    const page = Number(res.pagination?.page ?? params?.page ?? 1) || 1;
    const limit = Number(res.pagination?.limit ?? params?.limit ?? 20) || 20;
    const total = Number(res.pagination?.total ?? items.length);
    const totalPages =
      Number(
        res.pagination?.totalPages ??
          Math.max(1, Math.ceil(total / Math.max(1, limit)))
      ) || 1;
    const unreadCount =
      typeof res.unreadCount === 'number'
        ? res.unreadCount
        : items.filter((i) => !i.read).length;

    return {
      items,
      pagination: { page, limit, total, totalPages },
      unreadCount,
    };
  },

  async getUnreadNotificationCount(
    idToken?: string
  ): Promise<{ unreadCount: number }> {
    const res = await request<{ unreadCount?: number }>(
      '/notifications/unread-count',
      { idToken }
    );
    return {
      unreadCount: typeof res?.unreadCount === 'number' ? res.unreadCount : 0,
    };
  },

  async markNotificationRead(
    id: string,
    idToken?: string
  ): Promise<NotificationItem> {
    const res = await request<
      Record<string, unknown> | { notification: Record<string, unknown> }
    >(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'notification' in res && res.notification
        ? (res.notification as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawNotification(raw);
  },

  async markAllNotificationsRead(
    idToken?: string
  ): Promise<{ updatedCount: number }> {
    const res = await request<{
      updatedCount?: number;
      markedRead?: number;
    }>('/notifications/read-all', {
      method: 'PATCH',
      idToken,
    });
    return {
      updatedCount: Number(res?.updatedCount ?? res?.markedRead ?? 0) || 0,
    };
  },

  async deleteNotification(
    id: string,
    idToken?: string
  ): Promise<{ deleted: true; id: string }> {
    const res = await request<{ deleted?: boolean; id?: string }>(
      `/notifications/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        idToken,
      }
    );
    return {
      deleted: true,
      id: res?.id ? String(res.id) : id,
    };
  },

  async getNotificationPreferences(
    idToken?: string
  ): Promise<NotificationPreferences> {
    const res = await request<
      Record<string, unknown> | { preferences?: Record<string, unknown> }
    >('/notifications/preferences', {
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'preferences' in res && res.preferences
        ? (res.preferences as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return {
      peerMatchingEnabled:
        typeof raw?.peerMatchingEnabled === 'boolean'
          ? raw.peerMatchingEnabled
          : typeof raw?.peer_matching_enabled === 'boolean'
            ? raw.peer_matching_enabled
            : true,
      studyGroupsEnabled:
        typeof raw?.studyGroupsEnabled === 'boolean'
          ? raw.studyGroupsEnabled
          : typeof raw?.study_groups_enabled === 'boolean'
            ? raw.study_groups_enabled
            : true,
      tutoringEnabled:
        typeof raw?.tutoringEnabled === 'boolean'
          ? raw.tutoringEnabled
          : typeof raw?.tutoring_enabled === 'boolean'
            ? raw.tutoring_enabled
            : true,
      resourcesEnabled:
        typeof raw?.resourcesEnabled === 'boolean'
          ? raw.resourcesEnabled
          : typeof raw?.resources_enabled === 'boolean'
            ? raw.resources_enabled
            : true,
      emailEnabled:
        typeof raw?.emailEnabled === 'boolean'
          ? raw.emailEnabled
          : typeof raw?.email_enabled === 'boolean'
            ? raw.email_enabled
            : true,
      updatedAt:
        typeof raw?.updatedAt === 'string'
          ? raw.updatedAt
          : typeof raw?.updated_at === 'string'
            ? raw.updated_at
            : undefined,
    };
  },

  async updateNotificationPreferences(
    payload: Partial<Omit<NotificationPreferences, 'updatedAt'>>,
    idToken?: string
  ): Promise<NotificationPreferences> {
    const res = await request<
      Record<string, unknown> | { preferences?: Record<string, unknown> }
    >('/notifications/preferences', {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'preferences' in res && res.preferences
        ? (res.preferences as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return {
      peerMatchingEnabled:
        typeof raw?.peerMatchingEnabled === 'boolean'
          ? raw.peerMatchingEnabled
          : typeof raw?.peer_matching_enabled === 'boolean'
            ? raw.peer_matching_enabled
            : true,
      studyGroupsEnabled:
        typeof raw?.studyGroupsEnabled === 'boolean'
          ? raw.studyGroupsEnabled
          : typeof raw?.study_groups_enabled === 'boolean'
            ? raw.study_groups_enabled
            : true,
      tutoringEnabled:
        typeof raw?.tutoringEnabled === 'boolean'
          ? raw.tutoringEnabled
          : typeof raw?.tutoring_enabled === 'boolean'
            ? raw.tutoring_enabled
            : true,
      resourcesEnabled:
        typeof raw?.resourcesEnabled === 'boolean'
          ? raw.resourcesEnabled
          : typeof raw?.resources_enabled === 'boolean'
            ? raw.resources_enabled
            : true,
      emailEnabled:
        typeof raw?.emailEnabled === 'boolean'
          ? raw.emailEnabled
          : typeof raw?.email_enabled === 'boolean'
            ? raw.email_enabled
            : true,
      updatedAt:
        typeof raw?.updatedAt === 'string'
          ? raw.updatedAt
          : typeof raw?.updated_at === 'string'
            ? raw.updated_at
            : undefined,
    };
  },

  // Smart Peer Connect (/api/v1/peer/*)
  async getPeerProfile(idToken?: string): Promise<PeerConnectProfile> {
    const res = await request<
      Record<string, unknown> | { profile: Record<string, unknown> }
    >('/peer/profile', { idToken });
    const raw =
      res && typeof res === 'object' && 'profile' in res && res.profile
        ? (res.profile as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerProfile(raw);
  },

  async updatePeerProfile(
    payload: UpsertPeerProfilePayload,
    idToken?: string
  ): Promise<PeerConnectProfile> {
    const res = await request<
      Record<string, unknown> | { profile: Record<string, unknown> }
    >('/peer/profile', {
      method: 'PUT',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'profile' in res && res.profile
        ? (res.profile as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerProfile(raw);
  },

  async createPeerLearningRequest(
    payload: CreatePeerRequestPayload,
    idToken?: string
  ): Promise<PeerLearningRequest> {
    const res = await request<
      Record<string, unknown> | { request: Record<string, unknown> }
    >('/peer/requests', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'request' in res && res.request
        ? (res.request as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerLearningRequest(raw);
  },

  async listPeerLearningRequests(idToken?: string): Promise<PeerLearningRequest[]> {
    const res = await request<
      | Record<string, unknown>[]
      | { requests?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >('/peer/requests', { idToken });
    const list = Array.isArray(res) ? res : res.requests ?? res.items ?? [];
    return list.map(mapRawPeerLearningRequest);
  },

  async closePeerLearningRequest(
    requestId: string,
    idToken?: string
  ): Promise<PeerLearningRequest> {
    const res = await request<
      Record<string, unknown> | { request: Record<string, unknown> }
    >(`/peer/requests/${encodeURIComponent(requestId)}`, {
      method: 'PATCH',
      body: { status: 'CLOSED' },
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'request' in res && res.request
        ? (res.request as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerLearningRequest(raw);
  },

  // Unified Learning Opportunities (/api/v1/learning-opportunities/*)
  async listSubjectTopics(
    subjectId?: string,
    idToken?: string
  ): Promise<SubjectTopicItem[]> {
    const qs = buildQuery({ subjectId });
    const res = await request<
      | Record<string, unknown>[]
      | { topics?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >(`/learning-opportunities/topics${qs}`, { idToken });
    const list = Array.isArray(res) ? res : res.topics ?? res.items ?? [];
    return list.map(mapRawSubjectTopic);
  },

  async listLearningOpportunities(
    query?: ListLearningOpportunitiesQuery,
    idToken?: string
  ): Promise<PaginatedOpportunitiesResponse> {
    const qs = buildQuery({
      type: query?.type,
      status: query?.status,
      mine: query?.mine,
      subjectId: query?.subjectId,
      topic: query?.topic,
      search: query?.search,
      page: query?.page,
      limit: query?.limit,
    });
    const res = await request<
      | Record<string, unknown>[]
      | {
          items?: Record<string, unknown>[];
          opportunities?: Record<string, unknown>[];
          pagination?: {
            page?: number;
            limit?: number;
            total?: number;
            totalPages?: number;
          };
        }
    >(`/learning-opportunities${qs}`, { idToken });

    if (Array.isArray(res)) {
      const items = res.map(mapRawLearningOpportunity);
      const limit = query?.limit ?? 20;
      const total = items.length;
      return {
        items,
        pagination: {
          page: query?.page ?? 1,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))),
        },
      };
    }

    const rawList = Array.isArray(res.items)
      ? res.items
      : Array.isArray(res.opportunities)
        ? res.opportunities
        : [];
    const items = rawList.map(mapRawLearningOpportunity);
    const page = Number(res.pagination?.page ?? query?.page ?? 1) || 1;
    const limit = Number(res.pagination?.limit ?? query?.limit ?? 20) || 20;
    const total = Number(res.pagination?.total ?? items.length);
    const totalPages =
      Number(
        res.pagination?.totalPages ??
          Math.max(1, Math.ceil(total / Math.max(1, limit)))
      ) || 1;

    return {
      items,
      pagination: { page, limit, total, totalPages },
    };
  },

  async getLearningOpportunity(
    id: string,
    idToken?: string
  ): Promise<LearningOpportunity> {
    const res = await request<
      Record<string, unknown> | { opportunity: Record<string, unknown> }
    >(`/learning-opportunities/${encodeURIComponent(id)}`, { idToken });
    const raw =
      res && typeof res === 'object' && 'opportunity' in res && res.opportunity
        ? (res.opportunity as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawLearningOpportunity(raw);
  },

  async createLearningOpportunity(
    payload: CreateLearningOpportunityPayload,
    idToken?: string
  ): Promise<{
    opportunity: LearningOpportunity;
    recommendations: PeerRecommendationItem[];
    directRecommendations: PeerRecommendationItem[];
    reciprocalRecommendations: PeerRecommendationItem[];
  }> {
    const res = await request<
      Record<string, unknown> & {
        opportunity?: Record<string, unknown>;
        recommendations?: Record<string, unknown>[];
        directRecommendations?: Record<string, unknown>[];
        reciprocalRecommendations?: Record<string, unknown>[];
      }
    >('/learning-opportunities', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const rawOpp =
      res && typeof res === 'object' && res.opportunity
        ? res.opportunity
        : res;
    const opportunity = mapRawLearningOpportunity(rawOpp);
    const bundle = mapRawRecommendationBundle(res, {
      opportunityId: opportunity.id,
    });
    return {
      opportunity,
      recommendations: bundle.recommendations,
      directRecommendations: bundle.directRecommendations,
      reciprocalRecommendations: bundle.reciprocalRecommendations,
    };
  },

  async updateLearningOpportunity(
    id: string,
    payload: UpdateLearningOpportunityPayload,
    idToken?: string
  ): Promise<LearningOpportunity> {
    const res = await request<
      Record<string, unknown> | { opportunity: Record<string, unknown> }
    >(`/learning-opportunities/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'opportunity' in res && res.opportunity
        ? (res.opportunity as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawLearningOpportunity(raw);
  },

  async updateLearningOpportunityStatus(
    id: string,
    status: OpportunityStatus,
    confirmed?: boolean,
    idToken?: string
  ): Promise<LearningOpportunity> {
    const body: { status: OpportunityStatus; confirmed?: boolean } = { status };
    if (confirmed !== undefined) {
      body.confirmed = confirmed;
    }
    const res = await request<
      Record<string, unknown> | { opportunity: Record<string, unknown> }
    >(`/learning-opportunities/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'opportunity' in res && res.opportunity
        ? (res.opportunity as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawLearningOpportunity(raw);
  },

  async getOpportunityRecommendations(
    opportunityId: string,
    idToken?: string
  ): Promise<RecommendationBundle> {
    const res = await request<
      | Record<string, unknown>[]
      | {
          opportunityId?: string;
          requestId?: string;
          directRecommendations?: Record<string, unknown>[];
          reciprocalRecommendations?: Record<string, unknown>[];
          recommendations?: Record<string, unknown>[];
          items?: Record<string, unknown>[];
        }
    >(`/learning-opportunities/${encodeURIComponent(opportunityId)}/recommendations`, {
      idToken,
    });
    return mapRawRecommendationBundle(res, { opportunityId });
  },

  async listTeachingOpportunities(
    idToken?: string
  ): Promise<TeachingOpportunityFeed> {
    const res = await request<{
      opportunities?: Record<string, unknown>[];
      myOpportunities?: Record<string, unknown>[];
      interestedStudents?: Record<string, unknown>[];
    }>('/peer/teaching-opportunities', { idToken });

    return {
      opportunities: Array.isArray(res.opportunities)
        ? res.opportunities.map(mapRawLearningOpportunity)
        : [],
      myOpportunities: Array.isArray(res.myOpportunities)
        ? res.myOpportunities.map(mapRawLearningOpportunity)
        : [],
      interestedStudents: Array.isArray(res.interestedStudents)
        ? res.interestedStudents.map(mapRawInterestedStudent)
        : [],
    };
  },

  async getPeerRecommendationsBundle(
    requestId: string,
    idToken?: string
  ): Promise<RecommendationBundle> {
    const res = await request<
      | Record<string, unknown>[]
      | {
          opportunityId?: string;
          requestId?: string;
          directRecommendations?: Record<string, unknown>[];
          reciprocalRecommendations?: Record<string, unknown>[];
          recommendations?: Record<string, unknown>[];
          items?: Record<string, unknown>[];
        }
    >(`/peer/recommendations/${encodeURIComponent(requestId)}`, { idToken });
    return mapRawRecommendationBundle(res, { requestId });
  },

  async getPeerRecommendations(
    requestId: string,
    idToken?: string
  ): Promise<PeerRecommendationItem[]> {
    const bundle = await this.getPeerRecommendationsBundle(requestId, idToken);
    return bundle.recommendations;
  },

  async getPublicPeerProfile(
    studentId: string,
    idToken?: string
  ): Promise<PublicPeerProfile> {
    const res = await request<
      Record<string, unknown> | { profile: Record<string, unknown> }
    >(`/peer/${encodeURIComponent(studentId)}`, { idToken });
    const raw =
      res && typeof res === 'object' && 'profile' in res && res.profile
        ? (res.profile as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPublicPeerProfile(raw);
  },

  async createPeerMatchRequest(
    payload: CreatePeerMatchPayload,
    idToken?: string
  ): Promise<PeerMatchRequest> {
    const body: Record<string, unknown> = {
      candidateId: payload.candidateId,
    };
    if (payload.opportunityId) {
      body.opportunityId = payload.opportunityId;
    }
    if (payload.targetOpportunityId) {
      body.targetOpportunityId = payload.targetOpportunityId;
    }
    if (payload.learningRequestId) {
      body.learningRequestId = payload.learningRequestId;
    }
    if (payload.note !== undefined) {
      body.note = payload.note;
    }

    const res = await request<
      Record<string, unknown> | { match: Record<string, unknown> }
    >('/peer/matches', {
      method: 'POST',
      body,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'match' in res && res.match
        ? (res.match as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerMatchRequest(raw);
  },

  async listPeerMatches(
    queryOrIdToken?: ListPeerMatchesQuery | string,
    idToken?: string
  ): Promise<PeerMatchesOverview> {
    const isQueryObject =
      queryOrIdToken !== undefined && typeof queryOrIdToken !== 'string';
    const resolvedIdToken =
      typeof queryOrIdToken === 'string' ? queryOrIdToken : idToken;
    const queryPath = isQueryObject
      ? `/peer-matches${buildQuery(
          queryOrIdToken as Record<string, string | number | boolean | undefined>
        )}`
      : '/peer/matches';
    const res = await request<
      | Record<string, unknown>[]
      | {
          incoming?: Record<string, unknown>[];
          received?: Record<string, unknown>[];
          outgoing?: Record<string, unknown>[];
          sent?: Record<string, unknown>[];
          activeCollaborations?: Record<string, unknown>[];
          active?: Record<string, unknown>[];
          matches?: Record<string, unknown>[];
          blockedPeerIds?: string[];
          blockedIds?: string[];
          blockedUserIds?: string[];
        }
    >(queryPath, { idToken: resolvedIdToken });

    if (Array.isArray(res)) {
      const mapped = res.map(mapRawPeerMatchRequest);
      return {
        incoming: mapped.filter((m) => m.direction === 'incoming'),
        outgoing: mapped.filter((m) => m.direction !== 'incoming'),
        activeCollaborations: mapped.filter((m) => m.status === 'Accepted'),
        blockedPeerIds: [],
      };
    }

    const incomingRaw = Array.isArray(res.incoming)
      ? res.incoming
      : Array.isArray(res.received)
        ? res.received
        : [];
    const outgoingRaw = Array.isArray(res.outgoing)
      ? res.outgoing
      : Array.isArray(res.sent)
        ? res.sent
        : [];
    const activeRaw = Array.isArray(res.activeCollaborations)
      ? res.activeCollaborations
      : Array.isArray(res.active)
        ? res.active
        : [];

    const hasGrouped =
      Array.isArray(res.incoming) ||
      Array.isArray(res.received) ||
      Array.isArray(res.outgoing) ||
      Array.isArray(res.sent);

    if (!hasGrouped && Array.isArray(res.matches)) {
      const mapped = res.matches.map(mapRawPeerMatchRequest);
      return {
        incoming: mapped.filter((m) => m.direction === 'incoming'),
        outgoing: mapped.filter((m) => m.direction !== 'incoming'),
        activeCollaborations: mapped.filter((m) => m.status === 'Accepted'),
        blockedPeerIds: Array.isArray(
          res.blockedPeerIds ?? res.blockedIds ?? res.blockedUserIds
        )
          ? (res.blockedPeerIds ?? res.blockedIds ?? res.blockedUserIds)
          : [],
      };
    }

    const incoming = incomingRaw.map((item) => ({
      ...mapRawPeerMatchRequest(item),
      direction: 'incoming' as const,
    }));
    const outgoing = outgoingRaw.map((item) => ({
      ...mapRawPeerMatchRequest(item),
      direction: 'outgoing' as const,
    }));
    const activeCollaborations =
      activeRaw.length > 0
        ? activeRaw.map(mapRawPeerMatchRequest)
        : [...incoming, ...outgoing].filter((m) => m.status === 'Accepted');

    return {
      incoming,
      outgoing,
      activeCollaborations,
      blockedPeerIds: Array.isArray(
        res.blockedPeerIds ?? res.blockedIds ?? res.blockedUserIds
      )
        ? (res.blockedPeerIds ?? res.blockedIds ?? res.blockedUserIds)
        : [],
    };
  },

  async createPeerMatch(
    payload: CreatePeerMatchPayload,
    idToken?: string
  ): Promise<PeerMatchRequest> {
    const body: Record<string, unknown> = {
      candidateId: payload.candidateId,
    };
    if (payload.opportunityId) {
      body.opportunityId = payload.opportunityId;
    }
    if (payload.targetOpportunityId) {
      body.targetOpportunityId = payload.targetOpportunityId;
    }
    if (payload.learningRequestId) {
      body.learningRequestId = payload.learningRequestId;
    }
    if (payload.note !== undefined) {
      body.note = payload.note;
    }

    const res = await request<
      Record<string, unknown> | { match?: Record<string, unknown> }
    >('/peer-matches', {
      method: 'POST',
      body,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'match' in res && res.match
        ? (res.match as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerMatchRequest(raw);
  },

  async getPeerMatchById(
    matchId: string,
    idToken?: string
  ): Promise<PeerMatchRequest> {
    const res = await request<
      Record<string, unknown> | { match?: Record<string, unknown> }
    >(`/peer-matches/${encodeURIComponent(matchId)}`, { idToken });
    const raw =
      res && typeof res === 'object' && 'match' in res && res.match
        ? (res.match as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerMatchRequest(raw);
  },

  async updatePeerMatchStatus(
    matchId: string,
    payload: UpdatePeerMatchStatusPayload,
    idToken?: string
  ): Promise<PeerMatchRequest> {
    const res = await request<
      Record<string, unknown> | { match?: Record<string, unknown> }
    >(`/peer-matches/${encodeURIComponent(matchId)}/status`, {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'match' in res && res.match
        ? (res.match as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerMatchRequest(raw);
  },

  async respondPeerMatch(
    matchId: string,
    action: 'Accept' | 'Decline' | 'Cancel',
    idToken?: string
  ): Promise<PeerMatchRequest> {
    const res = await request<
      Record<string, unknown> | { match: Record<string, unknown> }
    >(`/peer/matches/${encodeURIComponent(matchId)}`, {
      method: 'PATCH',
      body: { action },
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'match' in res && res.match
        ? (res.match as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerMatchRequest(raw);
  },

  async blockPeer(
    candidateId: string,
    reason?: string,
    idToken?: string
  ): Promise<void> {
    await request<unknown>('/peer/blocks', {
      method: 'POST',
      body: { candidateId, reason },
      idToken,
    });
  },

  async unblockPeer(candidateId: string, idToken?: string): Promise<void> {
    await request<unknown>(`/peer/blocks/${encodeURIComponent(candidateId)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  // Peer Collaborations, Sessions & Feedback (/api/v1/peer/collaborations, /api/v1/peer/sessions)
  async listPeerCollaborations(
    idToken?: string
  ): Promise<PeerCollaboration[]> {
    const res = await request<
      | Record<string, unknown>[]
      | {
          collaborations?: Record<string, unknown>[];
          items?: Record<string, unknown>[];
        }
    >('/peer/collaborations', { idToken });
    const list = Array.isArray(res)
      ? res
      : res.collaborations ?? res.items ?? [];
    return list.map(mapRawPeerCollaboration);
  },

  async getPeerCollaborationDetail(
    collaborationId: string,
    idToken?: string
  ): Promise<PeerCollaborationDetail> {
    const res = await request<{
      collaboration: Record<string, unknown>;
      sessions?: Record<string, unknown>[];
      feedback?: Record<string, unknown>[];
    }>(`/peer/collaborations/${encodeURIComponent(collaborationId)}`, {
      idToken,
    });
    return {
      collaboration: mapRawPeerCollaboration(res.collaboration ?? {}),
      sessions: Array.isArray(res.sessions)
        ? res.sessions.map(mapRawCollaborationSession)
        : [],
      feedback: Array.isArray(res.feedback)
        ? res.feedback.map(mapRawCollaborationFeedback)
        : [],
    };
  },

  async updatePeerCollaborationStatus(
    collaborationId: string,
    status: CollaborationStatus,
    idToken?: string
  ): Promise<PeerCollaboration> {
    const res = await request<
      Record<string, unknown> | { collaboration: Record<string, unknown> }
    >(`/peer/collaborations/${encodeURIComponent(collaborationId)}`, {
      method: 'PATCH',
      body: { status },
      idToken,
    });
    const raw =
      res &&
      typeof res === 'object' &&
      'collaboration' in res &&
      res.collaboration
        ? (res.collaboration as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawPeerCollaboration(raw);
  },

  async createCollaborationSession(
    collaborationId: string,
    payload: CreateCollaborationSessionPayload,
    idToken?: string
  ): Promise<CollaborationSession> {
    const res = await request<
      Record<string, unknown> | { session: Record<string, unknown> }
    >(
      `/peer/collaborations/${encodeURIComponent(collaborationId)}/sessions`,
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const raw =
      res && typeof res === 'object' && 'session' in res && res.session
        ? (res.session as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawCollaborationSession(raw);
  },

  async respondCollaborationSession(
    sessionId: string,
    payload: RespondCollaborationSessionPayload,
    idToken?: string
  ): Promise<CollaborationSession> {
    const res = await request<
      Record<string, unknown> | { session: Record<string, unknown> }
    >(`/peer/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'session' in res && res.session
        ? (res.session as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawCollaborationSession(raw);
  },

  async submitCollaborationFeedback(
    collaborationId: string,
    payload: SubmitCollaborationFeedbackPayload,
    idToken?: string
  ): Promise<CollaborationFeedback> {
    const res = await request<
      Record<string, unknown> | { feedback: Record<string, unknown> }
    >(
      `/peer/collaborations/${encodeURIComponent(collaborationId)}/feedback`,
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const raw =
      res && typeof res === 'object' && 'feedback' in res && res.feedback
        ? (res.feedback as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawCollaborationFeedback(raw);
  },

  // Student AI Chatbot (/api/v1/chat)
  async listChatSessions(idToken?: string): Promise<ChatSession[]> {
    const res = await request<
      Record<string, unknown>[] | { sessions?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >('/chat/sessions', { idToken });
    const list = Array.isArray(res) ? res : res.sessions ?? res.items ?? [];
    return list.map(mapRawChatSession);
  },

  async createChatSession(
    payload: CreateChatSessionPayload = {},
    idToken?: string
  ): Promise<ChatSession> {
    const res = await request<
      Record<string, unknown> | { session?: Record<string, unknown> }
    >('/chat/sessions', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'session' in res && res.session
        ? (res.session as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawChatSession(raw);
  },

  async updateChatSession(
    sessionId: string,
    payload: UpdateChatSessionPayload,
    idToken?: string
  ): Promise<ChatSession> {
    const res = await request<
      Record<string, unknown> | { session?: Record<string, unknown> }
    >(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'session' in res && res.session
        ? (res.session as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawChatSession(raw);
  },

  async deleteChatSession(sessionId: string, idToken?: string): Promise<void> {
    await request<unknown>(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      idToken,
    });
  },

  async listChatMessages(
    sessionId: string,
    idToken?: string
  ): Promise<ChatMessage[]> {
    const res = await request<
      Record<string, unknown>[] | { messages?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >(`/chat/sessions/${encodeURIComponent(sessionId)}/messages`, { idToken });
    const list = Array.isArray(res) ? res : res.messages ?? res.items ?? [];
    return list.map(mapRawChatMessage);
  },

  async sendChatMessage(
    sessionId: string,
    payload: SendChatMessagePayload | string,
    idToken?: string
  ): Promise<SendChatMessageResponse> {
    const body = typeof payload === 'string' ? { content: payload } : payload;
    const res = await request<Record<string, unknown>>(
      `/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body,
        idToken,
      }
    );
    const rawUser =
      (res.userMessage as Record<string, unknown> | undefined) ??
      (res.user_message as Record<string, unknown> | undefined) ??
      {};
    const rawAssistant =
      (res.assistantMessage as Record<string, unknown> | undefined) ??
      (res.assistant_message as Record<string, unknown> | undefined) ??
      {};
    return {
      session: res.session
        ? mapRawChatSession(res.session as Record<string, unknown>)
        : undefined,
      userMessage: mapRawChatMessage(rawUser),
      assistantMessage: mapRawChatMessage(rawAssistant),
    };
  },

  // Become a Tutor, Dynamic Assessment & Admin Review (/api/v1/tutor-onboarding)
  async getTutorOnboardingProfile(
    idToken?: string
  ): Promise<TutorOnboardingProfile> {
    const res = await request<Record<string, unknown>>(
      '/tutor-onboarding/profile',
      { idToken }
    );
    return mapRawTutorOnboardingProfile(res);
  },

  async saveTutorPreferences(
    payload: SaveTutorPreferencesPayload,
    idToken?: string
  ): Promise<TutorOnboardingProfile> {
    const res = await request<Record<string, unknown>>(
      '/tutor-onboarding/preferences',
      {
        method: 'PUT',
        body: payload,
        idToken,
      }
    );
    return mapRawTutorOnboardingProfile(res);
  },

  async generateTutorAssessment(
    payload: GenerateTutorAssessmentPayload,
    idToken?: string
  ): Promise<TutorAssessmentSession> {
    const res = await request<
      Record<string, unknown> | { assessment?: Record<string, unknown> }
    >('/tutor-onboarding/assessments/generate', {
      method: 'POST',
      body: payload,
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'assessment' in res && res.assessment
        ? {
            ...(res.assessment as Record<string, unknown>),
            ...('questions' in res && Array.isArray(res.questions)
              ? { questions: res.questions }
              : {}),
            ...('maxAttempts' in res && res.maxAttempts != null
              ? { maxAttempts: res.maxAttempts }
              : {}),
          }
        : (res as Record<string, unknown>);
    return mapRawTutorAssessmentSession(raw);
  },

  async submitTutorAssessment(
    assessmentId: string,
    payload: SubmitTutorAssessmentPayload,
    idToken?: string
  ): Promise<TutorAssessmentResult> {
    const res = await request<
      Record<string, unknown> | { result?: Record<string, unknown> }
    >(
      `/tutor-onboarding/assessments/${encodeURIComponent(assessmentId)}/submit`,
      {
        method: 'POST',
        body: payload,
        idToken,
      }
    );
    const raw =
      res && typeof res === 'object' && 'result' in res && res.result
        ? (res.result as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawTutorAssessmentResult(raw);
  },

  async getTutorAssessment(
    assessmentId: string,
    idToken?: string
  ): Promise<TutorAssessmentSession> {
    const res = await request<
      Record<string, unknown> | { assessment?: Record<string, unknown> }
    >(`/tutor-onboarding/assessments/${encodeURIComponent(assessmentId)}`, {
      idToken,
    });
    const raw =
      res && typeof res === 'object' && 'assessment' in res && res.assessment
        ? {
            ...(res.assessment as Record<string, unknown>),
            ...('questions' in res && Array.isArray(res.questions)
              ? { questions: res.questions }
              : {}),
            ...('maxAttempts' in res && res.maxAttempts != null
              ? { maxAttempts: res.maxAttempts }
              : {}),
          }
        : (res as Record<string, unknown>);
    return mapRawTutorAssessmentSession(raw);
  },

  async getTutorApplication(
    idToken?: string
  ): Promise<TutorApplicationRecord | null> {
    const res = await request<
      Record<string, unknown> | { application?: Record<string, unknown> | null }
    >('/tutor-onboarding/application', { idToken });
    if (!res) return null;
    if ('application' in res) {
      return res.application
        ? mapRawTutorApplicationRecord(
            res.application as Record<string, unknown>
          )
        : null;
    }
    const raw = res as Record<string, unknown>;
    if (!raw.id && !raw.studentId && !raw.student_id) return null;
    return mapRawTutorApplicationRecord(raw);
  },

  async listApprovedTutors(
    idToken?: string
  ): Promise<ApprovedTutorDirectoryEntry[]> {
    const res = await request<
      Record<string, unknown>[] | { tutors?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >('/tutor-onboarding/approved', { idToken });
    const list = Array.isArray(res) ? res : res.tutors ?? res.items ?? [];
    return list.map(mapRawApprovedTutorDirectoryEntry);
  },

  async listAdminTutorApplications(
    status?: TutorApplicationStatus | 'ALL',
    idToken?: string
  ): Promise<TutorApplicationRecord[]> {
    const query =
      status && status !== 'ALL'
        ? `?status=${encodeURIComponent(status)}`
        : '';
    const res = await request<
      Record<string, unknown>[] | { applications?: Record<string, unknown>[]; items?: Record<string, unknown>[] }
    >(`/tutor-onboarding/admin/applications${query}`, { idToken });
    const list = Array.isArray(res)
      ? res
      : res.applications ?? res.items ?? [];
    return list.map(mapRawTutorApplicationRecord);
  },

  async reviewTutorApplication(
    applicationId: string,
    payload: ReviewTutorApplicationPayload,
    idToken?: string
  ): Promise<TutorApplicationRecord> {
    const res = await request<
      Record<string, unknown> | { application?: Record<string, unknown> }
    >(
      `/tutor-onboarding/admin/applications/${encodeURIComponent(applicationId)}/review`,
      {
        method: 'PATCH',
        body: payload,
        idToken,
      }
    );
    const raw =
      res && typeof res === 'object' && 'application' in res && res.application
        ? (res.application as Record<string, unknown>)
        : (res as Record<string, unknown>);
    return mapRawTutorApplicationRecord(raw);
  },
};

function mapRawChatSession(raw: Record<string, unknown>): ChatSession {
  return {
    id: String(raw.id ?? ''),
    userId: String(raw.userId ?? raw.user_id ?? ''),
    title: String(raw.title ?? 'New Study Chat'),
    subjectContext:
      raw.subjectContext != null
        ? String(raw.subjectContext)
        : raw.subject_context != null
          ? String(raw.subject_context)
          : undefined,
    learningLevel:
      raw.learningLevel != null
        ? String(raw.learningLevel)
        : raw.learning_level != null
          ? String(raw.learning_level)
          : undefined,
    lastMessagePreview:
      raw.lastMessagePreview != null
        ? String(raw.lastMessagePreview)
        : raw.last_message_preview != null
          ? String(raw.last_message_preview)
          : undefined,
    messageCount:
      typeof (raw.messageCount ?? raw.message_count) === 'number'
        ? Number(raw.messageCount ?? raw.message_count)
        : undefined,
    lastMessageAt:
      raw.lastMessageAt != null
        ? String(raw.lastMessageAt)
        : raw.last_message_at != null
          ? String(raw.last_message_at)
          : undefined,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
    updatedAt:
      raw.updatedAt != null
        ? String(raw.updatedAt)
        : raw.updated_at != null
          ? String(raw.updated_at)
          : undefined,
  };
}

function mapRawChatMessage(raw: Record<string, unknown>): ChatMessage {
  const roleRaw = String(raw.role ?? 'assistant').toLowerCase();
  const role: ChatMessageRole =
    roleRaw === 'user' || roleRaw === 'system' ? roleRaw : 'assistant';
  return {
    id: String(raw.id ?? ''),
    sessionId: String(raw.sessionId ?? raw.session_id ?? ''),
    role,
    content: String(raw.content ?? ''),
    modelUsed:
      raw.modelUsed != null
        ? String(raw.modelUsed)
        : raw.model_used != null
          ? String(raw.model_used)
          : undefined,
    provider: raw.provider != null ? String(raw.provider) : undefined,
    tokenCount:
      typeof (raw.tokenCount ?? raw.token_count) === 'number'
        ? Number(raw.tokenCount ?? raw.token_count)
        : undefined,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
  };
}

function mapRawTutorSubject(raw: Record<string, unknown>): TutorSubjectInput {
  const topicsRaw = raw.topics;
  return {
    id: raw.id != null ? String(raw.id) : undefined,
    subjectId:
      raw.subjectId != null
        ? String(raw.subjectId)
        : raw.subject_id != null
          ? String(raw.subject_id)
          : undefined,
    subjectCode:
      raw.subjectCode != null
        ? String(raw.subjectCode)
        : raw.subject_code != null
          ? String(raw.subject_code)
          : undefined,
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    topics: Array.isArray(topicsRaw) ? topicsRaw.map(String) : [],
    academicLevel: String(
      raw.academicLevel ?? raw.academic_level ?? 'Undergraduate'
    ),
    isVerified:
      typeof (raw.isVerified ?? raw.is_verified) === 'boolean'
        ? Boolean(raw.isVerified ?? raw.is_verified)
        : undefined,
  };
}

function mapRawTutorTopicPerformance(
  raw: Record<string, unknown>
): TutorTopicPerformance {
  return {
    topic: String(raw.topic ?? 'General'),
    totalQuestions: Number(raw.totalQuestions ?? raw.total_questions ?? 0),
    correctCount: Number(raw.correctCount ?? raw.correct_count ?? 0),
    accuracyPercent: Number(
      raw.accuracyPercent ?? raw.accuracy_percent ?? 0
    ),
    status: raw.status != null ? String(raw.status) : undefined,
  };
}

function mapRawTutorAssessmentQuestion(
  raw: Record<string, unknown>,
  idx: number
): TutorAssessmentQuestion {
  const optionsRaw = raw.options;
  return {
    id: String(raw.id ?? ''),
    questionIndex: Number(raw.questionIndex ?? raw.question_index ?? idx),
    topic: String(raw.topic ?? 'General'),
    difficulty: raw.difficulty != null ? String(raw.difficulty) : undefined,
    questionText: String(raw.questionText ?? raw.question_text ?? ''),
    options: Array.isArray(optionsRaw) ? optionsRaw.map(String) : [],
  };
}

function mapRawTutorAssessmentQuestionReview(
  raw: Record<string, unknown>,
  idx: number
): TutorAssessmentQuestionReview {
  const optionsRaw = raw.options;
  const sel = raw.selectedOptionIndex ?? raw.selected_option_index;
  return {
    id: String(raw.id ?? ''),
    questionIndex: Number(raw.questionIndex ?? raw.question_index ?? idx),
    topic: String(raw.topic ?? 'General'),
    difficulty: raw.difficulty != null ? String(raw.difficulty) : undefined,
    questionText: String(raw.questionText ?? raw.question_text ?? ''),
    options: Array.isArray(optionsRaw) ? optionsRaw.map(String) : [],
    selectedOptionIndex: typeof sel === 'number' ? sel : null,
    correctOptionIndex: Number(
      raw.correctOptionIndex ?? raw.correct_option_index ?? 0
    ),
    isCorrect: Boolean(raw.isCorrect ?? raw.is_correct),
    explanation: String(raw.explanation ?? ''),
  };
}

function mapRawTutorAssessmentResult(
  raw: Record<string, unknown>
): TutorAssessmentResult {
  const perfRaw = raw.topicPerformance ?? raw.topic_performance;
  const questionsRaw = raw.questions;
  return {
    assessmentId: String(raw.assessmentId ?? raw.assessment_id ?? raw.id ?? ''),
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    academicLevel:
      raw.academicLevel != null
        ? String(raw.academicLevel)
        : raw.academic_level != null
          ? String(raw.academic_level)
          : undefined,
    status: String(raw.status ?? 'SUBMITTED'),
    attemptNumber: Number(raw.attemptNumber ?? raw.attempt_number ?? 1),
    maxAttempts:
      typeof (raw.maxAttempts ?? raw.max_attempts) === 'number'
        ? Number(raw.maxAttempts ?? raw.max_attempts)
        : undefined,
    totalQuestions: Number(raw.totalQuestions ?? raw.total_questions ?? 0),
    correctCount: Number(raw.correctCount ?? raw.correct_count ?? 0),
    scorePercent: Number(raw.scorePercent ?? raw.score_percent ?? 0),
    passingScore:
      typeof (raw.passingScore ?? raw.passing_score) === 'number'
        ? Number(raw.passingScore ?? raw.passing_score)
        : undefined,
    reviewScore:
      typeof (raw.reviewScore ?? raw.review_score) === 'number'
        ? Number(raw.reviewScore ?? raw.review_score)
        : undefined,
    passed: Boolean(raw.passed),
    eligibleForReview:
      typeof (raw.eligibleForReview ?? raw.eligible_for_review) === 'boolean'
        ? Boolean(raw.eligibleForReview ?? raw.eligible_for_review)
        : undefined,
    topicPerformance: Array.isArray(perfRaw)
      ? perfRaw.map((p) =>
          mapRawTutorTopicPerformance(p as Record<string, unknown>)
        )
      : [],
    questions: Array.isArray(questionsRaw)
      ? questionsRaw.map((q, i) =>
          mapRawTutorAssessmentQuestionReview(q as Record<string, unknown>, i)
        )
      : undefined,
    submittedAt:
      raw.submittedAt != null
        ? String(raw.submittedAt)
        : raw.submitted_at != null
          ? String(raw.submitted_at)
          : undefined,
    createdAt:
      raw.createdAt != null
        ? String(raw.createdAt)
        : raw.created_at != null
          ? String(raw.created_at)
          : undefined,
  };
}

function mapRawTutorAssessmentSession(
  raw: Record<string, unknown>
): TutorAssessmentSession {
  const topicsRaw = raw.topics;
  const questionsRaw = raw.questions;
  const resultRaw = raw.result;
  return {
    id: String(raw.id ?? raw.assessmentId ?? raw.assessment_id ?? ''),
    subjectName: String(raw.subjectName ?? raw.subject_name ?? ''),
    academicLevel:
      raw.academicLevel != null
        ? String(raw.academicLevel)
        : raw.academic_level != null
          ? String(raw.academic_level)
          : undefined,
    topics: Array.isArray(topicsRaw) ? topicsRaw.map(String) : [],
    status: String(raw.status ?? 'IN_PROGRESS'),
    attemptNumber: Number(raw.attemptNumber ?? raw.attempt_number ?? 1),
    maxAttempts:
      typeof (raw.maxAttempts ?? raw.max_attempts) === 'number'
        ? Number(raw.maxAttempts ?? raw.max_attempts)
        : undefined,
    totalQuestions: Number(
      raw.totalQuestions ??
        raw.total_questions ??
        (Array.isArray(questionsRaw) ? questionsRaw.length : 0)
    ),
    questions: Array.isArray(questionsRaw)
      ? questionsRaw.map((q, i) =>
          mapRawTutorAssessmentQuestion(q as Record<string, unknown>, i)
        )
      : [],
    result:
      resultRaw && typeof resultRaw === 'object'
        ? mapRawTutorAssessmentResult(resultRaw as Record<string, unknown>)
        : undefined,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
    submittedAt:
      raw.submittedAt != null
        ? String(raw.submittedAt)
        : raw.submitted_at != null
          ? String(raw.submitted_at)
          : null,
  };
}

function normalizeTutorApplicationStatus(raw?: unknown): TutorApplicationStatus {
  const upper = String(raw ?? 'PENDING_REVIEW').toUpperCase();
  if (
    upper === 'APPROVED' ||
    upper === 'REJECTED' ||
    upper === 'RETAKE_REQUIRED'
  ) {
    return upper;
  }
  return 'PENDING_REVIEW';
}

function mapRawTutorAssessmentSummary(
  raw: Record<string, unknown>
): TutorAssessmentSummary {
  const perfRaw = raw.topicPerformance ?? raw.topic_performance;
  return {
    scorePercent: Number(raw.scorePercent ?? raw.score_percent ?? 0),
    totalQuestions: Number(raw.totalQuestions ?? raw.total_questions ?? 0),
    correctCount: Number(raw.correctCount ?? raw.correct_count ?? 0),
    topicPerformance: Array.isArray(perfRaw)
      ? perfRaw.map((p) =>
          mapRawTutorTopicPerformance(p as Record<string, unknown>)
        )
      : [],
    attemptNumber: Number(raw.attemptNumber ?? raw.attempt_number ?? 1),
    submittedAt:
      raw.submittedAt != null
        ? String(raw.submittedAt)
        : raw.submitted_at != null
          ? String(raw.submitted_at)
          : undefined,
  };
}

function mapRawTutorApplicationRecord(
  raw: Record<string, unknown>
): TutorApplicationRecord {
  const subjectsRaw = raw.subjects;
  const summaryRaw = raw.assessmentSummary ?? raw.assessment_summary;
  const academicLevelsRaw = raw.academicLevels ?? raw.academic_levels;
  const languagesRaw = raw.preferredLanguages ?? raw.preferred_languages;
  return {
    id: String(raw.id ?? ''),
    studentId: String(raw.studentId ?? raw.student_id ?? ''),
    studentName:
      raw.studentName != null
        ? String(raw.studentName)
        : raw.student_name != null
          ? String(raw.student_name)
          : undefined,
    studentEmail:
      raw.studentEmail != null
        ? String(raw.studentEmail)
        : raw.student_email != null
          ? String(raw.student_email)
          : undefined,
    branch: raw.branch != null ? String(raw.branch) : undefined,
    semester:
      typeof raw.semester === 'number' ? raw.semester : undefined,
    qualification:
      raw.qualification != null ? String(raw.qualification) : undefined,
    experience: raw.experience != null ? String(raw.experience) : undefined,
    academicLevels: Array.isArray(academicLevelsRaw)
      ? academicLevelsRaw.map(String)
      : undefined,
    preferredLanguages: Array.isArray(languagesRaw)
      ? languagesRaw.map(String)
      : undefined,
    tutoringMode:
      raw.tutoringMode != null
        ? String(raw.tutoringMode)
        : raw.tutoring_mode != null
          ? String(raw.tutoring_mode)
          : undefined,
    bio: raw.bio != null ? String(raw.bio) : undefined,
    subjects: Array.isArray(subjectsRaw)
      ? subjectsRaw.map((s) => mapRawTutorSubject(s as Record<string, unknown>))
      : undefined,
    latestAssessmentId:
      raw.latestAssessmentId != null
        ? String(raw.latestAssessmentId)
        : raw.latest_assessment_id != null
          ? String(raw.latest_assessment_id)
          : undefined,
    latestScorePercent:
      typeof (raw.latestScorePercent ?? raw.latest_score_percent) === 'number'
        ? Number(raw.latestScorePercent ?? raw.latest_score_percent)
        : undefined,
    assessmentSummary:
      summaryRaw && typeof summaryRaw === 'object'
        ? mapRawTutorAssessmentSummary(summaryRaw as Record<string, unknown>)
        : undefined,
    approvalStatus: normalizeTutorApplicationStatus(
      raw.approvalStatus ?? raw.approval_status
    ),
    isDiscoverable: Boolean(raw.isDiscoverable ?? raw.is_discoverable),
    adminNotes:
      raw.adminNotes != null
        ? String(raw.adminNotes)
        : raw.admin_notes != null
          ? String(raw.admin_notes)
          : undefined,
    verifiedQualificationNotes:
      raw.verifiedQualificationNotes != null
        ? String(raw.verifiedQualificationNotes)
        : raw.verified_qualification_notes != null
          ? String(raw.verified_qualification_notes)
          : undefined,
    reviewedBy:
      raw.reviewedBy != null
        ? String(raw.reviewedBy)
        : raw.reviewed_by != null
          ? String(raw.reviewed_by)
          : undefined,
    reviewedAt:
      raw.reviewedAt != null
        ? String(raw.reviewedAt)
        : raw.reviewed_at != null
          ? String(raw.reviewed_at)
          : null,
    createdAt: String(
      raw.createdAt ?? raw.created_at ?? new Date().toISOString()
    ),
    updatedAt:
      raw.updatedAt != null
        ? String(raw.updatedAt)
        : raw.updated_at != null
          ? String(raw.updated_at)
          : undefined,
  };
}

function mapRawTutorOnboardingProfile(
  raw: Record<string, unknown>
): TutorOnboardingProfile {
  const profileRaw =
    raw.profile && typeof raw.profile === 'object'
      ? (raw.profile as Record<string, unknown>)
      : raw;
  const subjectsRaw = raw.subjects ?? profileRaw.subjects;
  const academicLevelsRaw =
    profileRaw.academicLevels ?? profileRaw.academic_levels;
  const languagesRaw =
    profileRaw.preferredLanguages ?? profileRaw.preferred_languages;
  const latestAssessmentRaw =
    raw.latestAssessment ?? raw.latest_assessment;
  const activeAssessmentRaw =
    raw.activeAssessment ?? raw.active_assessment;
  const applicationRaw = raw.application;

  return {
    studentId: String(profileRaw.studentId ?? profileRaw.student_id ?? ''),
    qualification: String(profileRaw.qualification ?? ''),
    experience: String(profileRaw.experience ?? ''),
    academicLevels: Array.isArray(academicLevelsRaw)
      ? academicLevelsRaw.map(String)
      : [],
    preferredLanguages: Array.isArray(languagesRaw)
      ? languagesRaw.map(String)
      : [],
    tutoringMode: String(
      profileRaw.tutoringMode ?? profileRaw.tutoring_mode ?? 'Hybrid'
    ),
    bio: String(profileRaw.bio ?? ''),
    subjects: Array.isArray(subjectsRaw)
      ? subjectsRaw.map((s) => mapRawTutorSubject(s as Record<string, unknown>))
      : [],
    latestAssessment:
      latestAssessmentRaw && typeof latestAssessmentRaw === 'object'
        ? mapRawTutorAssessmentResult(
            latestAssessmentRaw as Record<string, unknown>
          )
        : null,
    activeAssessment:
      activeAssessmentRaw && typeof activeAssessmentRaw === 'object'
        ? mapRawTutorAssessmentSession(
            activeAssessmentRaw as Record<string, unknown>
          )
        : null,
    application:
      applicationRaw && typeof applicationRaw === 'object'
        ? mapRawTutorApplicationRecord(
            applicationRaw as Record<string, unknown>
          )
        : null,
    attemptsUsed:
      typeof (raw.attemptsUsed ?? raw.attempts_used) === 'number'
        ? Number(raw.attemptsUsed ?? raw.attempts_used)
        : undefined,
    maxAttempts:
      typeof (raw.maxAttempts ?? raw.max_attempts) === 'number'
        ? Number(raw.maxAttempts ?? raw.max_attempts)
        : undefined,
    updatedAt:
      profileRaw.updatedAt != null
        ? String(profileRaw.updatedAt)
        : profileRaw.updated_at != null
          ? String(profileRaw.updated_at)
          : undefined,
  };
}

function mapRawApprovedTutorDirectoryEntry(
  raw: Record<string, unknown>
): ApprovedTutorDirectoryEntry {
  const name = String(raw.name ?? raw.studentName ?? raw.student_name ?? 'Tutor');
  const academicLevelsRaw = raw.academicLevels ?? raw.academic_levels;
  const languagesRaw = raw.preferredLanguages ?? raw.preferred_languages;
  const subjectsRaw = raw.subjects;
  const summaryRaw = raw.assessmentSummary ?? raw.assessment_summary;
  const assessmentScoreRaw =
    raw.assessmentScore !== undefined
      ? raw.assessmentScore
      : raw.assessment_score;
  const assessmentDateRaw =
    raw.assessmentDate !== undefined ? raw.assessmentDate : raw.assessment_date;
  const assessmentStatusRaw =
    raw.assessmentStatus !== undefined
      ? raw.assessmentStatus
      : raw.assessment_status;
  const verifiedFeedbackRaw = raw.verifiedFeedback ?? raw.verified_feedback;
  const averageRatingRaw =
    raw.averageRating !== undefined ? raw.averageRating : raw.average_rating;
  const feedbackCountRaw = raw.feedbackCount ?? raw.feedback_count;
  const scoreDisclaimerRaw = raw.scoreDisclaimer ?? raw.score_disclaimer;

  return {
    id: String(raw.id ?? raw.studentId ?? raw.student_id ?? ''),
    studentId: String(raw.studentId ?? raw.student_id ?? raw.id ?? ''),
    name,
    avatarInitials: String(
      raw.avatarInitials ?? raw.avatar_initials ?? getInitials(name)
    ),
    branch: raw.branch != null ? String(raw.branch) : undefined,
    semester: typeof raw.semester === 'number' ? raw.semester : undefined,
    qualification:
      raw.qualification != null ? String(raw.qualification) : undefined,
    experience: raw.experience != null ? String(raw.experience) : undefined,
    academicLevels: Array.isArray(academicLevelsRaw)
      ? academicLevelsRaw.map(String)
      : [],
    preferredLanguages: Array.isArray(languagesRaw)
      ? languagesRaw.map(String)
      : [],
    tutoringMode:
      raw.tutoringMode != null
        ? String(raw.tutoringMode)
        : raw.tutoring_mode != null
          ? String(raw.tutoring_mode)
          : undefined,
    bio: raw.bio != null ? String(raw.bio) : undefined,
    subjects: Array.isArray(subjectsRaw)
      ? subjectsRaw.map((s) => mapRawTutorSubject(s as Record<string, unknown>))
      : [],
    verifiedQualificationNotes:
      raw.verifiedQualificationNotes != null
        ? String(raw.verifiedQualificationNotes)
        : raw.verified_qualification_notes != null
          ? String(raw.verified_qualification_notes)
          : undefined,
    assessmentSummary:
      summaryRaw && typeof summaryRaw === 'object'
        ? mapRawTutorAssessmentSummary(summaryRaw as Record<string, unknown>)
        : undefined,
    assessmentScore:
      assessmentScoreRaw === null
        ? null
        : typeof assessmentScoreRaw === 'number'
          ? assessmentScoreRaw
          : assessmentScoreRaw != null && !Number.isNaN(Number(assessmentScoreRaw))
            ? Number(assessmentScoreRaw)
            : undefined,
    assessmentDate:
      assessmentDateRaw === null
        ? null
        : assessmentDateRaw != null
          ? String(assessmentDateRaw)
          : undefined,
    assessmentStatus:
      assessmentStatusRaw === null
        ? null
        : assessmentStatusRaw != null
          ? String(assessmentStatusRaw)
          : undefined,
    verifiedFeedback: Array.isArray(verifiedFeedbackRaw)
      ? verifiedFeedbackRaw.map((item) => {
          const rec = item as Record<string, unknown>;
          return {
            id: String(rec.id ?? ''),
            rating: Number(rec.rating ?? 0),
            comment: rec.comment != null ? String(rec.comment) : undefined,
            createdAt: String(rec.createdAt ?? rec.created_at ?? ''),
          };
        })
      : undefined,
    averageRating:
      averageRatingRaw === null
        ? null
        : typeof averageRatingRaw === 'number'
          ? averageRatingRaw
          : averageRatingRaw != null && !Number.isNaN(Number(averageRatingRaw))
            ? Number(averageRatingRaw)
            : undefined,
    feedbackCount:
      typeof feedbackCountRaw === 'number'
        ? feedbackCountRaw
        : feedbackCountRaw != null && !Number.isNaN(Number(feedbackCountRaw))
          ? Number(feedbackCountRaw)
          : undefined,
    scoreDisclaimer:
      scoreDisclaimerRaw != null ? String(scoreDisclaimerRaw) : undefined,
    approvalStatus: normalizeTutorApplicationStatus(
      raw.approvalStatus ?? raw.approval_status ?? 'APPROVED'
    ),
    isDiscoverable: Boolean(raw.isDiscoverable ?? raw.is_discoverable ?? true),
    approvedAt:
      raw.approvedAt != null
        ? String(raw.approvedAt)
        : raw.approved_at != null
          ? String(raw.approved_at)
          : undefined,
  };
}
