import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditCategory,
  AuditLogRecord,
  BranchRecord,
  PYQRecord,
  SemesterRecord,
  StudyGroupRecord,
  StudyResourceRecord,
  SubjectRecord,
  TutoringRequestRecord,
  TutorProfileRecord,
  UserRecord,
  UserRole,
} from '../types';
import { resolveBackendRoot } from './logger';

export interface LocalUserRecord extends UserRecord {
  passwordHash?: string;
  mustChangePassword?: boolean;
}

export interface RevokedTokenRecord {
  tokenKey: string;
  expiresAt: number;
  revokedAt: string;
  userId?: string;
}

export interface UploadedFileMetadata {
  s3Key: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface LocalDatabaseData {
  version: number;
  users: LocalUserRecord[];
  branches: BranchRecord[];
  semesters: SemesterRecord[];
  subjects: SubjectRecord[];
  pyqs: PYQRecord[];
  resources: StudyResourceRecord[];
  groups: StudyGroupRecord[];
  tutors: TutorProfileRecord[];
  tutorRequests: TutoringRequestRecord[];
  auditLogs: AuditLogRecord[];
  revokedTokens: RevokedTokenRecord[];
  uploadedFiles: Record<string, UploadedFileMetadata>;
}

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = scryptSync(password, salt, expectedBuf.length);
    if (actualBuf.length !== expectedBuf.length) return false;
    return timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function sanitizeUser(user: LocalUserRecord): UserRecord {
  const { passwordHash: _ph, mustChangePassword: _mcp, ...safe } = user;
  return { ...safe };
}

function buildSeedAcademicData(): LocalDatabaseData {
  const now = '2026-01-15T09:00:00.000Z';

  const branches: BranchRecord[] = [
    {
      entityType: 'BRANCH',
      entityId: 'br-cse',
      id: 'br-cse',
      code: 'CSE',
      branchCode: 'CSE',
      name: 'Computer Science & Engineering',
      departmentHead: 'Dr. Kavita Deshpande',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'BRANCH',
      entityId: 'br-aiml',
      id: 'br-aiml',
      code: 'AI & ML',
      branchCode: 'AI & ML',
      name: 'Artificial Intelligence & Machine Learning',
      departmentHead: 'Dr. Vivek Krishnan',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'BRANCH',
      entityId: 'br-ece',
      id: 'br-ece',
      code: 'ECE',
      branchCode: 'ECE',
      name: 'Electronics & Communication Engineering',
      departmentHead: 'Prof. Arvind Subramanian',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'BRANCH',
      entityId: 'br-it',
      id: 'br-it',
      code: 'IT',
      branchCode: 'IT',
      name: 'Information Technology',
      departmentHead: 'Prof. Rajeshwar Nair',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'BRANCH',
      entityId: 'br-ds',
      id: 'br-ds',
      code: 'Data Science',
      branchCode: 'Data Science',
      name: 'Data Science & Engineering',
      departmentHead: 'Dr. Shalini Chatterjee',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'BRANCH',
      entityId: 'br-me',
      id: 'br-me',
      code: 'Mechanical',
      branchCode: 'Mechanical',
      name: 'Mechanical Engineering',
      departmentHead: 'Prof. Harish Gokhale',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const semesters: SemesterRecord[] = Array.from({ length: 8 }, (_, idx) => {
    const num = idx + 1;
    const id = `sem-${num}`;
    return {
      entityType: 'SEMESTER',
      entityId: id,
      id,
      number: num,
      label: `Semester ${num}`,
      academicYear: '2025-26',
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    };
  });

  const subjects: SubjectRecord[] = [
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs301',
      id: 'sub-cs301',
      code: 'CS301',
      branchCode: 'CSE',
      name: 'Data Structures & Algorithms',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 3,
      credits: 4,
      description: 'Trees, graphs, dynamic programming, greedy paradigms, and asymptotic complexity.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs401',
      id: 'sub-cs401',
      code: 'CS401',
      branchCode: 'CSE',
      name: 'Operating Systems',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 4,
      credits: 4,
      description: 'Process scheduling, concurrency, deadlocks, virtual memory, and file systems.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs402',
      id: 'sub-cs402',
      code: 'CS402',
      branchCode: 'CSE',
      name: 'DBMS',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 4,
      credits: 4,
      description: 'Relational algebra, normalization, B+ tree indexing, ACID transactions, and query optimization.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs502',
      id: 'sub-cs502',
      code: 'CS502',
      branchCode: 'CSE',
      name: 'Computer Networks',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 5,
      credits: 4,
      description: 'TCP/IP stack, routing protocols, congestion control, DNS, and TLS fundamentals.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs601',
      id: 'sub-cs601',
      code: 'CS601',
      branchCode: 'CSE',
      name: 'Cloud Computing',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 6,
      credits: 4,
      description: 'AWS serverless computing, IAM security, containers, object storage, and distributed scaling.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-cs602',
      id: 'sub-cs602',
      code: 'CS602',
      branchCode: 'CSE',
      name: 'System Design',
      branchId: 'br-cse',
      branchName: 'CSE',
      semesterNumber: 6,
      credits: 3,
      description: 'Load balancing, consistent hashing, distributed caching, queues, and fault tolerance.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-ai301',
      id: 'sub-ai301',
      code: 'AI301',
      branchCode: 'AI & ML',
      name: 'Linear Algebra',
      branchId: 'br-aiml',
      branchName: 'AI & ML',
      semesterNumber: 3,
      credits: 4,
      description: 'Vector spaces, eigenvalues, SVD, and matrix calculus for machine learning.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-ai601',
      id: 'sub-ai601',
      code: 'AI601',
      branchCode: 'AI & ML',
      name: 'Machine Learning',
      branchId: 'br-aiml',
      branchName: 'AI & ML',
      semesterNumber: 6,
      credits: 4,
      description: 'Supervised learning, gradient optimization, neural networks, and model evaluation.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-ec401',
      id: 'sub-ec401',
      code: 'EC401',
      branchCode: 'ECE',
      name: 'Digital Electronics',
      branchId: 'br-ece',
      branchName: 'ECE',
      semesterNumber: 4,
      credits: 4,
      description: 'Boolean logic minimization, combinational and sequential circuits, FSM design, and Verilog.',
      createdAt: now,
      updatedAt: now,
    },
    {
      entityType: 'SUBJECT',
      entityId: 'sub-it401',
      id: 'sub-it401',
      code: 'IT401',
      branchCode: 'IT',
      name: 'Web Engineering',
      branchId: 'br-it',
      branchName: 'IT',
      semesterNumber: 4,
      credits: 4,
      description: 'Modern React architecture, TypeScript APIs, web accessibility, and REST security.',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const pyqs: PYQRecord[] = [
    {
      pyqId: 'pyq-01',
      id: 'pyq-01',
      title: 'Cloud Computing End-Semester Examination 2025',
      academicYear: '2025',
      branchId: 'br-cse',
      branch: 'CSE',
      semesterId: 'sem-6',
      semester: 6,
      branchSem: 'br-cse#sem-6',
      subjectId: 'sub-cs601',
      subject: 'Cloud Computing',
      subjectCode: 'CS601',
      examType: 'End-Semester',
      s3Key: 'pyqs/CSE/sem-6/CS601-end-sem-2025.pdf',
      fileName: 'CS601-Cloud-Computing-EndSem-2025.pdf',
      fileSizeBytes: 1468006,
      fileSizeLabel: '1.40 MB',
      uploadDate: '2025-11-18',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      pyqId: 'pyq-02',
      id: 'pyq-02',
      title: 'System Design Mid-Semester Question Paper 2025',
      academicYear: '2025',
      branchId: 'br-cse',
      branch: 'CSE',
      semesterId: 'sem-6',
      semester: 6,
      branchSem: 'br-cse#sem-6',
      subjectId: 'sub-cs602',
      subject: 'System Design',
      subjectCode: 'CS602',
      examType: 'Mid-Semester',
      s3Key: 'pyqs/CSE/sem-6/CS602-mid-sem-2025.pdf',
      fileName: 'CS602-System-Design-MidSem-2025.pdf',
      fileSizeBytes: 1003520,
      fileSizeLabel: '980.0 KB',
      uploadDate: '2025-10-04',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      pyqId: 'pyq-03',
      id: 'pyq-03',
      title: 'Operating Systems End-Semester Paper 2024',
      academicYear: '2024',
      branchId: 'br-cse',
      branch: 'CSE',
      semesterId: 'sem-4',
      semester: 4,
      branchSem: 'br-cse#sem-4',
      subjectId: 'sub-cs401',
      subject: 'Operating Systems',
      subjectCode: 'CS401',
      examType: 'End-Semester',
      s3Key: 'pyqs/CSE/sem-4/CS401-end-sem-2024.pdf',
      fileName: 'CS401-Operating-Systems-EndSem-2024.pdf',
      fileSizeBytes: 1258291,
      fileSizeLabel: '1.20 MB',
      uploadDate: '2024-12-12',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      pyqId: 'pyq-04',
      id: 'pyq-04',
      title: 'Machine Learning End-Semester Paper 2025',
      academicYear: '2025',
      branchId: 'br-aiml',
      branch: 'AI & ML',
      semesterId: 'sem-6',
      semester: 6,
      branchSem: 'br-aiml#sem-6',
      subjectId: 'sub-ai601',
      subject: 'Machine Learning',
      subjectCode: 'AI601',
      examType: 'End-Semester',
      s3Key: 'pyqs/AIML/sem-6/AI601-end-sem-2025.pdf',
      fileName: 'AI601-Machine-Learning-EndSem-2025.pdf',
      fileSizeBytes: 1572864,
      fileSizeLabel: '1.50 MB',
      uploadDate: '2025-11-22',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const resources: StudyResourceRecord[] = [
    {
      resourceId: 'res-01',
      id: 'res-01',
      title: 'AWS Serverless & IAM Architecture Notes',
      description: 'Comprehensive unit notes covering Cognito JWT validation, API Gateway, Lambda, and DynamoDB patterns.',
      resourceType: 'Notes',
      branchId: 'br-cse',
      branch: 'CSE',
      semester: 6,
      subjectId: 'sub-cs601',
      subject: 'Cloud Computing',
      subjectCode: 'CS601',
      s3Key: 'resources/CSE/sem-6/CS601-serverless-iam-notes.pdf',
      fileName: 'CS601-Serverless-IAM-Notes.pdf',
      fileSizeBytes: 2202009,
      fileSizeLabel: '2.10 MB',
      uploadDate: '2025-11-10',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      resourceId: 'res-02',
      id: 'res-02',
      title: 'Distributed Caching & Sharding PDF Guide',
      description: 'Visual reference guide for consistent hashing, Redis clustering, and read replicas.',
      resourceType: 'PDF Guide',
      branchId: 'br-cse',
      branch: 'CSE',
      semester: 6,
      subjectId: 'sub-cs602',
      subject: 'System Design',
      subjectCode: 'CS602',
      s3Key: 'resources/CSE/sem-6/CS602-caching-sharding-guide.pdf',
      fileName: 'CS602-Caching-Sharding-Guide.pdf',
      fileSizeBytes: 1887436,
      fileSizeLabel: '1.80 MB',
      uploadDate: '2025-10-20',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      resourceId: 'res-03',
      id: 'res-03',
      title: 'Regularization, Backprop & Optimization Lecture Notes',
      description: 'Step-by-step derivations of gradient descent variants, L1/L2 regularization, and batch normalization.',
      resourceType: 'Notes',
      branchId: 'br-aiml',
      branch: 'AI & ML',
      semester: 6,
      subjectId: 'sub-ai601',
      subject: 'Machine Learning',
      subjectCode: 'AI601',
      s3Key: 'resources/AIML/sem-6/AI601-optimization-notes.pdf',
      fileName: 'AI601-Optimization-Notes.pdf',
      fileSizeBytes: 1677721,
      fileSizeLabel: '1.60 MB',
      uploadDate: '2025-11-05',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
    {
      resourceId: 'res-04',
      id: 'res-04',
      title: 'DBMS Transactions & Indexing Question Bank',
      description: 'Practice questions on B+ trees, serializability, two-phase locking, and MVCC.',
      resourceType: 'Question Bank',
      branchId: 'br-cse',
      branch: 'CSE',
      semester: 4,
      subjectId: 'sub-cs402',
      subject: 'DBMS',
      subjectCode: 'CS402',
      s3Key: 'resources/CSE/sem-4/CS402-dbms-question-bank.pdf',
      fileName: 'CS402-DBMS-Question-Bank.pdf',
      fileSizeBytes: 943718,
      fileSizeLabel: '921.6 KB',
      uploadDate: '2025-09-14',
      uploadedBy: 'Academic Archive',
      uploadedById: 'SYSTEM_SEED',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const groups: StudyGroupRecord[] = [
    {
      itemType: 'GROUP',
      itemId: 'grp-01',
      id: 'grp-01',
      name: 'Cloud & Distributed Systems Cohort',
      subject: 'Cloud Computing',
      branch: 'CSE',
      semester: 6,
      description: 'Weekly architecture walkthroughs, AWS hands-on labs, and CS601 PYQ problem-solving.',
      schedule: 'Wed & Sat, 6:30 PM',
      studyMode: 'Hybrid',
      locationOrLink: 'Innovation Lab 204 / Meet',
      maxMembers: 12,
      memberIds: [],
      creatorId: 'SYSTEM_SEED',
      creatorName: 'Department Study Circle',
      tags: ['AWS', 'Serverless', 'CS601'],
      nextSession: 'Saturday 6:30 PM',
      createdAt: now,
      updatedAt: now,
    },
    {
      itemType: 'GROUP',
      itemId: 'grp-02',
      id: 'grp-02',
      name: 'Algorithmic Problem Solving Circle',
      subject: 'Data Structures & Algorithms',
      branch: 'CSE',
      semester: 3,
      description: 'Peer-led graph theory, dynamic programming, and timed interview practice.',
      schedule: 'Tue & Thu, 7:00 PM',
      studyMode: 'Online',
      locationOrLink: 'EduDrishti Virtual Room B',
      maxMembers: 15,
      memberIds: [],
      creatorId: 'SYSTEM_SEED',
      creatorName: 'Department Study Circle',
      tags: ['DSA', 'Graphs', 'DP'],
      nextSession: 'Thursday 7:00 PM',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const tutors: TutorProfileRecord[] = [
    {
      itemType: 'TUTOR',
      itemId: 'tut-01',
      id: 'tut-01',
      studentId: 'PEER-MENTOR-01',
      studentName: 'Senior Peer Mentor (CSE)',
      branch: 'CSE',
      semester: 6,
      subjects: ['Cloud Computing', 'System Design', 'Operating Systems'],
      expertise: ['AWS IAM & Serverless', 'Process Scheduling', 'Caching'],
      availability: ['Wed 7–9 PM', 'Sat 10 AM–12 PM'],
      rating: 4.9,
      sessionsCompleted: 18,
      hourlyNote: 'Free peer mentoring for semester exam prep and lab reviews.',
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  // ZERO hardcoded Super Admin, Admin, or Student accounts or credentials!
  return {
    version: 1,
    users: [],
    branches,
    semesters,
    subjects,
    pyqs,
    resources,
    groups,
    tutors,
    tutorRequests: [],
    auditLogs: [],
    revokedTokens: [],
    uploadedFiles: {},
  };
}

export class LocalDb {
  public readonly dbPath: string;
  private data: LocalDatabaseData;
  private lastMtimeMs: number = 0;

  constructor(dbPath?: string) {
    this.dbPath =
      dbPath ||
      process.env.LOCAL_DB_PATH ||
      process.env.EDUDRISHTI_DB_PATH ||
      path.join(resolveBackendRoot(), 'data', 'edudrishti.db.json');
    this.data = this.loadOrInitialize();
  }

  private loadOrInitialize(): LocalDatabaseData {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    if (!fs.existsSync(this.dbPath)) {
      const seeded = buildSeedAcademicData();
      this.writeAtomically(seeded);
      return seeded;
    }

    const stat = fs.statSync(this.dbPath);
    const raw = fs.readFileSync(this.dbPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseData>;
    const seedDefaults = buildSeedAcademicData();
    const loaded: LocalDatabaseData = {
      version: parsed.version ?? 1,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      branches: Array.isArray(parsed.branches) ? parsed.branches : seedDefaults.branches,
      semesters: Array.isArray(parsed.semesters) ? parsed.semesters : seedDefaults.semesters,
      subjects: Array.isArray(parsed.subjects) ? parsed.subjects : seedDefaults.subjects,
      pyqs: Array.isArray(parsed.pyqs) ? parsed.pyqs : seedDefaults.pyqs,
      resources: Array.isArray(parsed.resources) ? parsed.resources : seedDefaults.resources,
      groups: Array.isArray(parsed.groups) ? parsed.groups : seedDefaults.groups,
      tutors: Array.isArray(parsed.tutors) ? parsed.tutors : seedDefaults.tutors,
      tutorRequests: Array.isArray(parsed.tutorRequests) ? parsed.tutorRequests : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      revokedTokens: Array.isArray(parsed.revokedTokens) ? parsed.revokedTokens : [],
      uploadedFiles:
        parsed.uploadedFiles && typeof parsed.uploadedFiles === 'object'
          ? parsed.uploadedFiles
          : {},
    };
    this.pruneExpiredRevocations(loaded);
    this.lastMtimeMs = stat.mtimeMs;
    return loaded;
  }

  private pruneExpiredRevocations(target: LocalDatabaseData): void {
    const now = Date.now();
    target.revokedTokens = target.revokedTokens.filter((entry) => entry.expiresAt > now);
  }

  private writeAtomically(snapshot: LocalDatabaseData): void {
    this.pruneExpiredRevocations(snapshot);
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(
      dir,
      `.${path.basename(this.dbPath)}.${process.pid}.${randomUUID()}.tmp`
    );
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
    this.lastMtimeMs = fs.statSync(this.dbPath).mtimeMs;
  }

  private syncIfChangedOnDisk(): void {
    try {
      const stat = fs.statSync(this.dbPath);
      if (stat.mtimeMs > this.lastMtimeMs) {
        this.reload();
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }

  public reload(): LocalDatabaseData {
    this.data = this.loadOrInitialize();
    return this.data;
  }

  public getSnapshot(): LocalDatabaseData {
    this.syncIfChangedOnDisk();
    return this.data;
  }

  public save(): void {
    this.writeAtomically(this.data);
  }

  public findUserById(userId: string): LocalUserRecord | undefined {
    this.syncIfChangedOnDisk();
    return this.data.users.find((u) => u.userId === userId || u.cognitoSub === userId);
  }

  public findUserByEmail(email: string): LocalUserRecord | undefined {
    this.syncIfChangedOnDisk();
    const clean = email.trim().toLowerCase();
    return this.data.users.find((u) => u.email.toLowerCase() === clean);
  }

  public findUserByMemberId(memberId: string): LocalUserRecord | undefined {
    this.syncIfChangedOnDisk();
    const clean = memberId.trim().toLowerCase();
    return this.data.users.find((u) => u.memberId.toLowerCase() === clean);
  }

  public findUserByIdentifier(identifier: string): LocalUserRecord | undefined {
    this.syncIfChangedOnDisk();
    const clean = identifier.trim().toLowerCase();
    if (!clean) return undefined;
    return this.data.users.find(
      (u) => u.email.toLowerCase() === clean || u.memberId.toLowerCase() === clean
    );
  }

  public countActiveSuperAdmins(): number {
    this.syncIfChangedOnDisk();
    return this.data.users.filter((u) => u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE').length;
  }

  public appendAuditLog(params: {
    actorId: string;
    actorName: string;
    actorRole: UserRole | 'SYSTEM';
    action: string;
    target: string;
    category: AuditCategory;
    metadata?: Record<string, unknown>;
  }): AuditLogRecord {
    this.syncIfChangedOnDisk();
    const timestamp = new Date().toISOString();
    const logId = randomUUID();
    const record: AuditLogRecord = {
      logBucket: 'AUDIT',
      createdAt: `${timestamp}#${logId}`,
      logId,
      id: logId,
      actorId: params.actorId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.action,
      target: params.target,
      category: params.category,
      metadata: params.metadata,
      timestamp,
    };
    this.data.auditLogs.unshift(record);
    if (this.data.auditLogs.length > 1000) {
      this.data.auditLogs = this.data.auditLogs.slice(0, 1000);
    }
    this.save();
    return record;
  }

  public revokeToken(tokenKey: string, expiresAtMs: number, userId?: string): void {
    this.syncIfChangedOnDisk();
    const existing = this.data.revokedTokens.find((t) => t.tokenKey === tokenKey);
    if (existing) return;
    this.data.revokedTokens.push({
      tokenKey,
      expiresAt: expiresAtMs,
      revokedAt: new Date().toISOString(),
      userId,
    });
    this.save();
  }

  public isTokenRevoked(tokenKey: string): boolean {
    this.syncIfChangedOnDisk();
    const now = Date.now();
    return this.data.revokedTokens.some(
      (entry) => entry.tokenKey === tokenKey && entry.expiresAt > now
    );
  }
}

export function createLocalDb(dbPath?: string): LocalDb {
  return new LocalDb(dbPath);
}
