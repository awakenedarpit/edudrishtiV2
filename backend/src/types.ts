import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'STUDENT';

export type AdminPermission =
  | 'manage_students'
  | 'manage_admins'
  | 'manage_pyqs'
  | 'manage_resources'
  | 'manage_academics'
  | 'view_audit_logs';

export type AccountStatus = 'ACTIVE' | 'INACTIVE';

export type StudyGroupStatus = 'ACTIVE' | 'ARCHIVED';

export type GroupJoinPolicy = 'OPEN' | 'RESTRICTED';

export type StudyMode = 'Online' | 'In-Person' | 'Hybrid';

export type ExamType = 'Mid-Semester' | 'End-Semester' | 'Supplementary' | 'Quiz';

export type ResourceType = 'Notes' | 'PDF Guide' | 'Lab Manual' | 'Question Bank';

export type AuditCategory = 'auth' | 'student' | 'admin' | 'pyq' | 'resource' | 'academic' | 'collaboration';

export interface UserRecord {
  userId: string;
  cognitoSub?: string;
  email: string;
  name: string;
  avatarInitials: string;
  role: UserRole;
  status: AccountStatus;
  memberId: string;
  permissions?: AdminPermission[];
  branch?: string;
  semester?: number;
  academicYear?: string;
  bio?: string;
  subjects?: string[];
  skills?: string[];
  studyPreferences?: string[];
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  isTutor?: boolean;
  notificationsEnabled?: boolean;
  emailDigestEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  lastLoginAt?: string;
}

export interface BranchRecord {
  entityType: 'BRANCH';
  entityId: string;
  id: string;
  code: string;
  branchCode: string;
  name: string;
  departmentHead?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SemesterRecord {
  entityType: 'SEMESTER';
  entityId: string;
  id: string;
  number: number;
  label: string;
  academicYear: string;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectRecord {
  entityType: 'SUBJECT';
  entityId: string;
  id: string;
  code: string;
  branchCode: string;
  name: string;
  branchId: string;
  branchName: string;
  semesterNumber: number;
  credits: number;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PYQRecord {
  pyqId: string;
  id: string;
  title: string;
  academicYear: string;
  branchId: string;
  branch: string;
  semesterId: string;
  semester: number;
  branchSem: string; // `${branchId}#${semesterId}`
  subjectId: string;
  subject: string;
  subjectCode: string;
  examType: ExamType;
  s3Key: string;
  fileName: string;
  fileSizeBytes?: number;
  fileSizeLabel: string;
  uploadDate: string;
  uploadedBy: string;
  uploadedById: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyResourceRecord {
  resourceId: string;
  id: string;
  title: string;
  description: string;
  resourceType: ResourceType;
  branchId: string;
  branch: string;
  semester: number;
  subjectId: string;
  subject: string;
  subjectCode: string;
  s3Key: string;
  fileName: string;
  fileSizeBytes?: number;
  fileSizeLabel: string;
  uploadDate: string;
  uploadedBy: string;
  uploadedById: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyGroupRecord {
  itemType: 'GROUP';
  itemId: string;
  id: string;
  name: string;
  subject: string;
  branch?: string;
  semester?: number;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  memberIds: string[];
  creatorId: string;
  creatorName?: string;
  tags: string[];
  nextSession: string;
  createdAt: string;
  updatedAt: string;
}

export interface TutorProfileRecord {
  itemType: 'TUTOR';
  itemId: string;
  id: string;
  studentId: string;
  studentName: string;
  branch: string;
  semester: number;
  subjects: string[];
  expertise: string[];
  availability: string[];
  rating: number;
  sessionsCompleted: number;
  hourlyNote: string;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TutoringRequestRecord {
  itemType: 'TUTOR_REQUEST';
  itemId: string;
  id: string;
  tutorId: string;
  studentId: string;
  studentName: string;
  subject: string;
  topic: string;
  preferredTime: string;
  status: 'Pending' | 'Accepted' | 'Declined';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  logBucket: string; // 'AUDIT'
  createdAt: string; // `${isoTimestamp}#${logId}` for unique chronological SK
  logId: string;
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  target: string;
  category: AuditCategory;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface AuthContext {
  user: UserRecord;
  claims: Record<string, string | number | boolean | string[]>;
}

export type AuthorizedEvent = APIGatewayProxyEventV2WithJWTAuthorizer;
