import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import type { AdminPermission } from '../types';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { logger } from '../utils/logger';
import { MAX_FILE_SIZE_BYTES } from '../validators/files';
import {
  formatFileSizeLabel,
  toIsoString,
  writeAuditLog,
} from './common';
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteS3Object,
  deleteS3ObjectsBatch,
  headS3Object,
  isAllowedMimeTypeForCategory,
  isS3Configured,
  normalizeMimeType,
  resolveAccessScopeForCategory,
  safeDeleteS3Object,
  type AccessScope,
  type DbDocumentCategory,
  type FileCategory,
} from './s3Service';

export type IntentCategory =
  | 'PYQ'
  | 'RESOURCE'
  | 'NOTES_POOL'
  | 'GROUP_FILE'
  | 'COLLAB_FILE';
export type UploadStatus = 'PENDING_UPLOAD' | 'CONFIRMED' | 'EXPIRED' | 'FAILED';

const FILE_TO_INTENT_CATEGORY: Record<FileCategory, IntentCategory> = {
  pyqs: 'PYQ',
  'study-resources': 'RESOURCE',
  'notes-pool': 'NOTES_POOL',
  'group-attachments': 'GROUP_FILE',
  collaborations: 'COLLAB_FILE',
};

const INTENT_TO_FILE_CATEGORY: Record<IntentCategory, FileCategory> = {
  PYQ: 'pyqs',
  RESOURCE: 'study-resources',
  NOTES_POOL: 'notes-pool',
  GROUP_FILE: 'group-attachments',
  COLLAB_FILE: 'collaborations',
};

const INTENT_TO_DOCUMENT_CATEGORY: Record<IntentCategory, DbDocumentCategory> = {
  PYQ: 'PYQ',
  RESOURCE: 'STUDY_RESOURCE',
  NOTES_POOL: 'NOTES_POOL',
  GROUP_FILE: 'GROUP_FILE',
  COLLAB_FILE: 'COLLAB_FILE',
};

const FILTER_TO_DB_CATEGORY: Record<string, DbDocumentCategory> = {
  pyqs: 'PYQ',
  PYQ: 'PYQ',
  'study-resources': 'STUDY_RESOURCE',
  STUDY_RESOURCE: 'STUDY_RESOURCE',
  'notes-pool': 'NOTES_POOL',
  NOTES_POOL: 'NOTES_POOL',
  'group-attachments': 'GROUP_FILE',
  GROUP_FILE: 'GROUP_FILE',
  collaborations: 'COLLAB_FILE',
  COLLAB_FILE: 'COLLAB_FILE',
};

export interface DocumentDto {
  id: string;
  documentId: string;
  originalFilename: string;
  objectKey: string;
  s3Key: string;
  bucketName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  mimeType: string;
  uploadedBy?: string;
  uploadedByName?: string;
  category: DbDocumentCategory | 'OTHER';
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  uploadStatus: UploadStatus;
  checksumSha256?: string;
  etag?: string;
  verifiedAt?: string;
  academicYear?: string;
  branch?: string;
  branchId?: string;
  semester?: number;
  semesterId?: string;
  subjectId?: string;
  subjectName?: string;
  subjectCode?: string;
  examType?: string;
  groupId?: string;
  collaborationId?: string;
  visibility?: AccessScope;
  accessScope?: AccessScope;
  uploadTimestamp: string;
  createdAt: string;
  updatedAt: string;
}

export interface RawDocumentRow {
  id: string;
  original_filename: string;
  object_key: string;
  bucket_name: string;
  file_size_bytes: string | number;
  mime_type: string;
  uploaded_by: string | null;
  uploaded_by_name?: string | null;
  category: DbDocumentCategory | 'OTHER';
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  upload_status: UploadStatus;
  checksum_sha256: string | null;
  etag: string | null;
  verified_at: Date | string | null;
  academic_year: string | null;
  branch: string | null;
  branch_id: string | null;
  semester: number | null;
  semester_id: string | null;
  subject_id: string | null;
  subject_name: string | null;
  subject_code: string | null;
  exam_type: string | null;
  group_id: string | null;
  collaboration_id: string | null;
  visibility?: AccessScope | null;
  access_scope?: AccessScope | null;
  upload_timestamp: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawPendingIntentRow {
  id: string;
  object_key: string;
  bucket_name: string;
  category: IntentCategory;
  original_filename: string;
  expected_mime_type: string;
  expected_size_bytes: string | number;
  checksum_sha256: string | null;
  uploaded_by: string | null;
  group_id: string | null;
  collaboration_id: string | null;
  access_scope?: AccessScope | null;
  academic_year: string | null;
  branch: string | null;
  semester: number | null;
  subject_name: string | null;
  subject_code: string | null;
  subject_id: string | null;
  exam_type: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED';
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

export function mapDocumentRow(row: RawDocumentRow): DocumentDto {
  const bytes = Number(row.file_size_bytes ?? 0);
  return {
    id: row.id,
    documentId: row.id,
    originalFilename: row.original_filename,
    objectKey: row.object_key,
    s3Key: row.object_key,
    bucketName: row.bucket_name,
    fileSizeBytes: bytes,
    fileSizeLabel: formatFileSizeLabel(bytes),
    mimeType: row.mime_type,
    uploadedBy: row.uploaded_by ?? undefined,
    uploadedByName: row.uploaded_by_name ?? undefined,
    category: row.category,
    approvalStatus: row.approval_status,
    uploadStatus: row.upload_status ?? 'CONFIRMED',
    checksumSha256: row.checksum_sha256 ?? undefined,
    etag: row.etag ?? undefined,
    verifiedAt: toIsoString(row.verified_at),
    academicYear: row.academic_year ?? undefined,
    branch: row.branch ?? undefined,
    branchId: row.branch_id ?? undefined,
    semester: row.semester ?? undefined,
    semesterId: row.semester_id ?? undefined,
    subjectId: row.subject_id ?? undefined,
    subjectName: row.subject_name ?? undefined,
    subjectCode: row.subject_code ?? undefined,
    examType: row.exam_type ?? undefined,
    groupId: row.group_id ?? undefined,
    collaborationId: row.collaboration_id ?? undefined,
    visibility: row.visibility ?? undefined,
    accessScope: row.access_scope ?? undefined,
    uploadTimestamp: toIsoString(row.upload_timestamp) ?? new Date().toISOString(),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function hasCategoryAdminPermission(
  actor: AuthenticatedUser,
  category: DbDocumentCategory | 'OTHER'
): boolean {
  if (actor.role === 'SUPER_ADMIN') return true;
  if (actor.role !== 'ADMIN') return false;
  const perms = actor.permissions ?? [];
  if (category === 'PYQ') return perms.includes('manage_pyqs');
  if (category === 'STUDY_RESOURCE' || category === 'NOTES_POOL') {
    return perms.includes('manage_resources');
  }
  return false;
}

function assertUploadPermissionForCategory(
  actor: AuthenticatedUser,
  category: FileCategory
): void {
  if (actor.role === 'SUPER_ADMIN') return;

  const requiredPermMap: Partial<Record<FileCategory, AdminPermission>> = {
    pyqs: 'manage_pyqs',
    'study-resources': 'manage_resources',
  };

  const requiredPerm = requiredPermMap[category];
  if (!requiredPerm) {
    // 'notes-pool', 'group-attachments', and 'collaborations' are checked separately
    return;
  }

  if (actor.role !== 'ADMIN') {
    throw new ForbiddenError(
      `Only authorized administrators can upload '${category}'.`,
      'FORBIDDEN_PERMISSION'
    );
  }

  if (!(actor.permissions ?? []).includes(requiredPerm)) {
    throw new ForbiddenError(
      `Missing required administrator permission: '${requiredPerm}'.`,
      'FORBIDDEN_PERMISSION'
    );
  }
}

async function assertCollaborationAccess(
  actor: AuthenticatedUser,
  collaborationId?: string,
  options: { requireUploadableStatus: boolean } = { requireUploadableStatus: false }
): Promise<string> {
  const trimmedCollabId = collaborationId?.trim();
  if (!trimmedCollabId) {
    throw new ValidationError(
      'collaborationId is required when category is collaborations.',
      { field: 'collaborationId' }
    );
  }

  const collabRes = await query<{
    id: string;
    requester_id: string;
    candidate_id: string;
    status: string;
  }>(
    `SELECT id, requester_id, candidate_id, status
     FROM peer_collaborations
     WHERE id = $1
     LIMIT 1`,
    [trimmedCollabId]
  );
  const collab = collabRes.rows[0];
  if (!collab) {
    throw new NotFoundError(
      'Referenced peer collaboration was not found.',
      'COLLABORATION_NOT_FOUND'
    );
  }

  const isParticipant =
    collab.requester_id === actor.id || collab.candidate_id === actor.id;
  if (!isParticipant) {
    throw new ForbiddenError(
      'Only collaboration participants can access or upload collaboration files.',
      'COLLABORATION_PARTICIPANT_REQUIRED'
    );
  }

  if (options.requireUploadableStatus) {
    if (collab.status !== 'Active' && collab.status !== 'Paused') {
      throw new ConflictError(
        `Cannot upload files to a collaboration with status '${collab.status}'.`,
        'COLLABORATION_NOT_ACTIVE'
      );
    }
  } else if (
    collab.status !== 'Active' &&
    collab.status !== 'Paused' &&
    collab.status !== 'Completed'
  ) {
    throw new ForbiddenError(
      'Cannot access files of a cancelled collaboration.',
      'COLLABORATION_CANCELLED'
    );
  }

  return trimmedCollabId;
}

async function assertGroupUploadAccess(
  actor: AuthenticatedUser,
  groupId?: string
): Promise<string> {
  const trimmedGroupId = groupId?.trim();
  if (!trimmedGroupId) {
    throw new ValidationError(
      'groupId is required when category is group-attachments.',
      { field: 'groupId' }
    );
  }

  const groupRes = await query<{ id: string; status: string }>(
    'SELECT id, status FROM study_groups WHERE id = $1 LIMIT 1',
    [trimmedGroupId]
  );
  const group = groupRes.rows[0];
  if (!group) {
    throw new NotFoundError('Referenced study group was not found.');
  }

  if (group.status !== 'ACTIVE') {
    throw new ConflictError(
      'Cannot upload attachments to an archived study group.',
      'GROUP_ARCHIVED'
    );
  }

  if (actor.role === 'STUDENT') {
    const memRes = await query<{ id: string }>(
      'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [trimmedGroupId, actor.id]
    );
    if (!memRes.rows[0]) {
      throw new ForbiddenError(
        'You must be an active member of the study group to upload group attachments.',
        'GROUP_MEMBERSHIP_REQUIRED'
      );
    }
  }

  return trimmedGroupId;
}

export async function assertCanViewFile(
  doc: RawDocumentRow,
  actor: AuthenticatedUser
): Promise<void> {
  if (doc.upload_status !== 'CONFIRMED') {
    throw new BadRequestError(
      'This document upload has not been verified yet.',
      'UPLOAD_NOT_VERIFIED'
    );
  }

  const isOwner = Boolean(doc.uploaded_by && doc.uploaded_by === actor.id);
  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  const hasAdminPerm = hasCategoryAdminPermission(actor, doc.category);

  if (doc.approval_status === 'REJECTED') {
    if (!isSuperAdmin && !hasAdminPerm) {
      throw new ForbiddenError(
        'This document has been rejected and cannot be accessed.',
        'DOCUMENT_REJECTED'
      );
    }
  } else if (doc.approval_status === 'PENDING') {
    if (!isSuperAdmin && !hasAdminPerm && !isOwner) {
      throw new ForbiddenError(
        'This document is pending moderator approval.',
        'DOCUMENT_PENDING_APPROVAL'
      );
    }
  }

  if (doc.category === 'GROUP_FILE' && doc.group_id && actor.role === 'STUDENT') {
    const memRes = await query<{ id: string }>(
      'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [doc.group_id, actor.id]
    );
    if (!memRes.rows[0]) {
      throw new ForbiddenError(
        'Only active group members can access private group attachments.',
        'GROUP_MEMBERSHIP_REQUIRED'
      );
    }
  }

  if (doc.category === 'COLLAB_FILE') {
    await assertCollaborationAccess(actor, doc.collaboration_id ?? undefined, {
      requireUploadableStatus: false,
    });
  }
}

export async function cleanupAbandonedUploads(options?: {
  maxRows?: number;
  actor?: AuthenticatedUser;
}): Promise<{ cleanedCount: number; s3DeletedCount: number }> {
  const maxRows = Math.min(Math.max(1, options?.maxRows ?? 25), 500);

  const expiredRows = await withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      object_key: string;
      bucket_name: string;
    }>(
      `UPDATE pending_upload_intents
       SET status = 'EXPIRED'
       WHERE id IN (
         SELECT id
         FROM pending_upload_intents
         WHERE status = 'PENDING' AND expires_at <= NOW()
         ORDER BY expires_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id, object_key, bucket_name`,
      [maxRows]
    );
    return res.rows;
  });

  if (expiredRows.length === 0) {
    return { cleanedCount: 0, s3DeletedCount: 0 };
  }

  let s3DeletedCount = 0;
  if (isS3Configured()) {
    const keysByBucket = new Map<string, string[]>();
    for (const row of expiredRows) {
      const bucket = row.bucket_name || env.AWS_S3_BUCKET;
      const list = keysByBucket.get(bucket) ?? [];
      list.push(row.object_key);
      keysByBucket.set(bucket, list);
    }

    for (const [bucketName, objectKeys] of keysByBucket.entries()) {
      try {
        const res = await deleteS3ObjectsBatch({ objectKeys, bucketName });
        s3DeletedCount += res.deletedCount;
      } catch (err) {
        logger.warn(
          'CLEANUP_ABANDONED_S3_ERROR',
          'Best-effort S3 cleanup failed for expired upload intents',
          {
            meta: {
              bucketName,
              count: objectKeys.length,
              error: err instanceof Error ? err.message : String(err),
            },
          }
        );
      }
    }
  }

  if (options?.actor) {
    await writeAuditLog({
      actorId: options.actor.id,
      actorName: options.actor.name,
      actorRole: options.actor.role,
      action: `Cleaned up ${expiredRows.length} abandoned upload intent(s)`,
      target: 'pending_upload_intents',
      category: 'resource',
      metadata: {
        cleanedCount: expiredRows.length,
        s3DeletedCount,
      },
    });
  }

  return {
    cleanedCount: expiredRows.length,
    s3DeletedCount,
  };
}

export async function requestUploadUrl(
  actor: AuthenticatedUser,
  payload: {
    category: FileCategory;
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
    examType?: string;
    groupId?: string;
    collaborationId?: string;
  }
): Promise<{
  intentId: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  objectKey: string;
  s3Key: string;
  bucketName: string;
  category: FileCategory;
  approvalStatus: 'APPROVED';
  expiresIn: number;
  expiresInSeconds: number;
  maxFileSizeBytes: number;
}> {
  assertUploadPermissionForCategory(actor, payload.category);

  let validatedGroupId: string | null = null;
  if (payload.category === 'group-attachments') {
    validatedGroupId = await assertGroupUploadAccess(actor, payload.groupId);
  }

  let validatedCollaborationId: string | null = null;
  if (payload.category === 'collaborations') {
    validatedCollaborationId = await assertCollaborationAccess(
      actor,
      payload.collaborationId,
      { requireUploadableStatus: true }
    );
  }

  const presigned = await createPresignedUploadUrl({
    category: payload.category,
    fileName: payload.fileName,
    contentType: payload.contentType,
    fileSizeBytes: payload.fileSizeBytes,
    academicYear: payload.academicYear,
    branch: payload.branch,
    groupId: validatedGroupId ?? undefined,
    collaborationId: validatedCollaborationId ?? undefined,
  });

  // Lazy best-effort cleanup of expired intents (non-blocking if S3 delete fails)
  await cleanupAbandonedUploads({ maxRows: 25 }).catch((err) => {
    logger.warn(
      'LAZY_CLEANUP_FAILED',
      'Lazy cleanup of abandoned uploads encountered an error',
      { meta: { error: err instanceof Error ? err.message : String(err) } }
    );
  });

  const intentId = `intent-${randomUUID()}`;
  const intentCategory = FILE_TO_INTENT_CATEGORY[payload.category];
  const accessScope = resolveAccessScopeForCategory(payload.category);
  const expectedSizeBytes =
    payload.fileSizeBytes && payload.fileSizeBytes > 0
      ? payload.fileSizeBytes
      : MAX_FILE_SIZE_BYTES;

  // Never insert into `documents` until `confirm-upload` verifies S3 existence + constraints.
  await query(
    `INSERT INTO pending_upload_intents (
       id, object_key, bucket_name, category, original_filename,
       expected_mime_type, expected_size_bytes, checksum_sha256,
       uploaded_by, group_id, collaboration_id, access_scope,
       academic_year, branch, semester,
       subject_name, subject_code, subject_id, exam_type, status, expires_at
     )
     VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8,
       $9, $10, $11, $12,
       $13, $14, $15,
       $16, $17, $18, $19, 'PENDING', NOW() + INTERVAL '15 minutes'
     )`,
    [
      intentId,
      presigned.objectKey,
      presigned.bucketName,
      intentCategory,
      payload.fileName.trim(),
      normalizeMimeType(payload.contentType),
      expectedSizeBytes,
      payload.checksumSha256?.trim() ?? null,
      actor.id,
      validatedGroupId,
      validatedCollaborationId,
      accessScope,
      payload.academicYear?.trim() ?? null,
      payload.branch?.trim() ?? null,
      payload.semester ?? null,
      payload.subjectName?.trim() ?? null,
      payload.subjectCode?.trim().toUpperCase() ?? null,
      payload.subjectId?.trim() ?? null,
      payload.examType ?? null,
    ]
  );

  return {
    intentId,
    uploadUrl: presigned.uploadUrl,
    uploadHeaders: presigned.uploadHeaders,
    objectKey: presigned.objectKey,
    s3Key: presigned.objectKey,
    bucketName: presigned.bucketName,
    category: payload.category,
    approvalStatus: 'APPROVED',
    expiresIn: presigned.expiresInSeconds,
    expiresInSeconds: presigned.expiresInSeconds,
    maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
  };
}

async function resolveBranchIdSafely(
  client: PoolClient,
  branchIdInput?: string | null,
  branchNameInput?: string | null
): Promise<string | null> {
  if (branchIdInput?.trim()) {
    const byId = await client.query<{ id: string }>(
      'SELECT id FROM branches WHERE id = $1 LIMIT 1',
      [branchIdInput.trim()]
    );
    if (byId.rows[0]) return byId.rows[0].id;
  }
  if (branchNameInput?.trim()) {
    const byName = await client.query<{ id: string }>(
      'SELECT id FROM branches WHERE LOWER(code) = LOWER($1) OR LOWER(name) = LOWER($1) LIMIT 1',
      [branchNameInput.trim()]
    );
    if (byName.rows[0]) return byName.rows[0].id;
  }
  return null;
}

async function resolveSemesterIdSafely(
  client: PoolClient,
  semesterIdInput?: string | null,
  semesterNumber?: number | null
): Promise<string | null> {
  if (semesterIdInput?.trim()) {
    const byId = await client.query<{ id: string }>(
      'SELECT id FROM semesters WHERE id = $1 LIMIT 1',
      [semesterIdInput.trim()]
    );
    if (byId.rows[0]) return byId.rows[0].id;
  }
  if (semesterNumber !== undefined && semesterNumber !== null) {
    const byNum = await client.query<{ id: string }>(
      'SELECT id FROM semesters WHERE number = $1 LIMIT 1',
      [semesterNumber]
    );
    if (byNum.rows[0]) return byNum.rows[0].id;
  }
  return null;
}

async function resolveSubjectIdSafely(
  client: PoolClient,
  subjectIdInput?: string | null
): Promise<string | null> {
  if (!subjectIdInput?.trim()) return null;
  const res = await client.query<{ id: string }>(
    'SELECT id FROM subjects WHERE id = $1 LIMIT 1',
    [subjectIdInput.trim()]
  );
  return res.rows[0]?.id ?? null;
}

export async function confirmUpload(
  actor: AuthenticatedUser,
  payload: {
    intentId?: string;
    documentId?: string;
    objectKey?: string;
    checksumSha256?: string;
    approvalStatus?: 'PENDING' | 'APPROVED';
    title?: string;
    description?: string;
    summary?: string;
    academicYear?: string;
    branch?: string;
    branchId?: string;
    semester?: number;
    semesterId?: string;
    subject?: string;
    subjectId?: string;
    subjectCode?: string;
    examType?: 'Mid-Semester' | 'End-Semester' | 'Supplementary' | 'Quiz';
    resourceType?: 'Notes' | 'PDF Guide' | 'Lab Manual' | 'Question Bank';
    tags?: string[];
    groupId?: string;
    collaborationId?: string;
  }
): Promise<{
  document: DocumentDto;
  metadataId?: string;
}> {
  const lookupIntentId = payload.intentId?.trim() || payload.documentId?.trim();
  const lookupObjectKey = payload.objectKey?.trim();

  if (!lookupIntentId && !lookupObjectKey) {
    throw new ValidationError('intentId or objectKey is required.');
  }

  const intentRes = lookupIntentId
    ? await query<RawPendingIntentRow>(
        'SELECT * FROM pending_upload_intents WHERE id = $1 LIMIT 1',
        [lookupIntentId]
      )
    : await query<RawPendingIntentRow>(
        'SELECT * FROM pending_upload_intents WHERE object_key = $1 LIMIT 1',
        [lookupObjectKey!]
      );

  const intent = intentRes.rows[0];
  if (!intent) {
    throw new NotFoundError(
      'Pending upload intent was not found.',
      'UPLOAD_INTENT_NOT_FOUND'
    );
  }

  if (intent.uploaded_by !== actor.id && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError('You are not authorized to confirm this upload.');
  }

  let resolvedCollaborationId: string | null = null;
  if (intent.category === 'COLLAB_FILE') {
    resolvedCollaborationId = await assertCollaborationAccess(
      actor,
      intent.collaboration_id || payload.collaborationId?.trim() || undefined,
      { requireUploadableStatus: true }
    );
  }

  if (intent.status !== 'PENDING') {
    throw new BadRequestError(
      `Upload intent has status '${intent.status}' and cannot be confirmed.`,
      'VALIDATION_ERROR'
    );
  }

  if (new Date(intent.expires_at).getTime() <= Date.now()) {
    await safeDeleteS3Object({
      objectKey: intent.object_key,
      bucketName: intent.bucket_name,
    });
    await query(
      "UPDATE pending_upload_intents SET status = 'EXPIRED' WHERE id = $1 AND status = 'PENDING'",
      [intent.id]
    );
    throw new BadRequestError(
      'Upload intent has expired. Please request a new upload URL.',
      'VALIDATION_ERROR'
    );
  }

  let head;
  try {
    head = await headS3Object({
      objectKey: intent.object_key,
      bucketName: intent.bucket_name,
    });
  } catch (err) {
    if (
      err instanceof BadRequestError &&
      err.code === 'S3_OBJECT_NOT_FOUND'
    ) {
      throw new BadRequestError(
        `S3 object '${intent.object_key}' was not found in bucket '${intent.bucket_name}'. Upload the file before confirming.`,
        'UPLOAD_NOT_FOUND'
      );
    }
    throw err;
  }

  const fileCategory = INTENT_TO_FILE_CATEGORY[intent.category];
  const headMime = head.contentType ? normalizeMimeType(head.contentType) : '';
  const expectedChecksum =
    payload.checksumSha256?.trim() || intent.checksum_sha256 || undefined;

  let verificationFailure: string | null = null;
  if (head.contentLength <= 0 || head.contentLength > MAX_FILE_SIZE_BYTES) {
    verificationFailure = `Uploaded S3 object size (${head.contentLength} bytes) must be between 1 and ${MAX_FILE_SIZE_BYTES} bytes.`;
  } else if (!headMime || !isAllowedMimeTypeForCategory(fileCategory, headMime)) {
    verificationFailure = `Uploaded S3 object MIME type '${head.contentType || 'unknown'}' is not allowed for '${fileCategory}'.`;
  } else if (
    intent.expected_mime_type &&
    headMime !== normalizeMimeType(intent.expected_mime_type)
  ) {
    verificationFailure = `Uploaded S3 object MIME type '${headMime}' does not match expected MIME type '${intent.expected_mime_type}'.`;
  } else if (
    expectedChecksum &&
    head.checksumSha256 &&
    expectedChecksum !== head.checksumSha256
  ) {
    verificationFailure = 'Uploaded S3 object SHA-256 checksum mismatch.';
  }

  if (verificationFailure) {
    await safeDeleteS3Object({
      objectKey: intent.object_key,
      bucketName: intent.bucket_name,
    });
    await query(
      "UPDATE pending_upload_intents SET status = 'FAILED' WHERE id = $1",
      [intent.id]
    );
    throw new ValidationError(verificationFailure);
  }

  const docCategory = INTENT_TO_DOCUMENT_CATEGORY[intent.category];
  const resolvedAccessScope = resolveAccessScopeForCategory(docCategory);
  const resolvedYear =
    payload.academicYear?.trim() || intent.academic_year || '2025-26';
  const resolvedBranch =
    payload.branch?.trim() || intent.branch || actor.branch || 'CSE';
  const resolvedSemester =
    payload.semester ?? intent.semester ?? actor.semester ?? 1;
  const resolvedSubject =
    payload.subject?.trim() || intent.subject_name || 'General';
  const resolvedSubjectCode =
    payload.subjectCode?.trim().toUpperCase() ||
    intent.subject_code ||
    'GEN101';
  const resolvedExamType =
    payload.examType || intent.exam_type || 'End-Semester';
  const resolvedGroupId = intent.group_id || payload.groupId?.trim() || null;
  const resolvedTitle = payload.title?.trim() || intent.original_filename;
  const resolvedApprovalStatus =
    payload.approvalStatus === 'PENDING' ? 'PENDING' : 'APPROVED';
  const resolvedChecksum = head.checksumSha256 || expectedChecksum || null;
  const resolvedEtag = head.etag || head.eTag || null;

  return withTransaction(async (client) => {
    const claimedIntent = await client.query<{ id: string }>(
      `UPDATE pending_upload_intents
       SET status = 'CONFIRMED'
       WHERE id = $1 AND status = 'PENDING'
       RETURNING id`,
      [intent.id]
    );
    if (!claimedIntent.rows[0]) {
      throw new ConflictError(
        'Upload intent has already been processed.',
        'UPLOAD_INTENT_CONFLICT'
      );
    }

    const branchId = await resolveBranchIdSafely(
      client,
      payload.branchId,
      resolvedBranch
    );
    const semesterId = await resolveSemesterIdSafely(
      client,
      payload.semesterId,
      resolvedSemester
    );
    const subjectId = await resolveSubjectIdSafely(
      client,
      payload.subjectId?.trim() || intent.subject_id
    );

    const documentId = `doc-${randomUUID()}`;
    const insertedDocRes = await client.query<RawDocumentRow>(
      `INSERT INTO documents (
         id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
         uploaded_by, category, approval_status, upload_status, checksum_sha256,
         etag, verified_at, academic_year, branch, branch_id, semester, semester_id,
         subject_id, subject_name, subject_code, exam_type, group_id,
         collaboration_id, visibility, access_scope
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, 'CONFIRMED', $10,
         $11, NOW(), $12, $13, $14, $15, $16,
         $17, $18, $19, $20, $21,
         $22, $23, $24
       )
       RETURNING *`,
      [
        documentId,
        intent.original_filename,
        intent.object_key,
        intent.bucket_name,
        head.contentLength,
        headMime,
        intent.uploaded_by ?? actor.id,
        docCategory,
        resolvedApprovalStatus,
        resolvedChecksum,
        resolvedEtag,
        resolvedYear,
        resolvedBranch,
        branchId,
        resolvedSemester,
        semesterId,
        subjectId,
        resolvedSubject,
        resolvedSubjectCode,
        docCategory === 'PYQ' ? resolvedExamType : intent.exam_type,
        resolvedGroupId,
        resolvedCollaborationId,
        resolvedAccessScope,
        resolvedAccessScope,
      ]
    );

    const doc = insertedDocRes.rows[0];
    let metadataId: string | undefined;

    if (docCategory === 'PYQ') {
      const pyqId = `pyq-${randomUUID()}`;
      const metaRes = await client.query<{ id: string }>(
        `INSERT INTO pyq_metadata (
           id, document_id, title, academic_year, branch, semester, subject, subject_code, exam_type
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (document_id) DO UPDATE
           SET title = EXCLUDED.title,
               academic_year = EXCLUDED.academic_year,
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject = EXCLUDED.subject,
               subject_code = EXCLUDED.subject_code,
               exam_type = EXCLUDED.exam_type
         RETURNING id`,
        [
          pyqId,
          doc.id,
          resolvedTitle,
          resolvedYear,
          resolvedBranch,
          resolvedSemester,
          resolvedSubject,
          resolvedSubjectCode,
          resolvedExamType,
        ]
      );
      metadataId = metaRes.rows[0]?.id;
    } else if (docCategory === 'STUDY_RESOURCE') {
      const resourceId = `res-${randomUUID()}`;
      const metaRes = await client.query<{ id: string }>(
        `INSERT INTO study_resource_metadata (
           id, document_id, title, description, resource_type, branch, semester, subject, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (document_id) DO UPDATE
           SET title = EXCLUDED.title,
               description = EXCLUDED.description,
               resource_type = EXCLUDED.resource_type,
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject = EXCLUDED.subject,
               subject_code = EXCLUDED.subject_code
         RETURNING id`,
        [
          resourceId,
          doc.id,
          resolvedTitle,
          payload.description?.trim() ?? '',
          payload.resourceType ?? 'Notes',
          resolvedBranch,
          resolvedSemester,
          resolvedSubject,
          resolvedSubjectCode,
        ]
      );
      metadataId = metaRes.rows[0]?.id;
    } else if (docCategory === 'NOTES_POOL') {
      const noteId = `note-${randomUUID()}`;
      const metaRes = await client.query<{ id: string }>(
        `INSERT INTO notes_pool_items (
           id, document_id, title, summary, branch, semester, subject, subject_code, tags
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (document_id) DO UPDATE
           SET title = EXCLUDED.title,
               summary = EXCLUDED.summary,
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject = EXCLUDED.subject,
               subject_code = EXCLUDED.subject_code,
               tags = EXCLUDED.tags
         RETURNING id`,
        [
          noteId,
          doc.id,
          resolvedTitle,
          payload.summary?.trim() || payload.description?.trim() || '',
          resolvedBranch,
          resolvedSemester,
          resolvedSubject,
          resolvedSubjectCode,
          (payload.tags ?? []).map((t) => t.trim()).filter(Boolean),
        ]
      );
      metadataId = metaRes.rows[0]?.id;
    }

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Confirmed S3 upload (${docCategory})`,
        target: doc.object_key,
        category:
          docCategory === 'PYQ'
            ? 'pyq'
            : docCategory === 'GROUP_FILE' || docCategory === 'COLLAB_FILE'
              ? 'collaboration'
              : 'resource',
        metadata: {
          intentId: intent.id,
          documentId: doc.id,
          fileSizeBytes: head.contentLength,
          approvalStatus: resolvedApprovalStatus,
          accessScope: resolvedAccessScope,
          collaborationId: resolvedCollaborationId ?? undefined,
          metadataId,
        },
      },
      client
    );

    return {
      document: mapDocumentRow({
        ...doc,
        uploaded_by_name: actor.name,
      }),
      ...(metadataId ? { metadataId } : {}),
    };
  });
}

export async function listFiles(
  actor: AuthenticatedUser,
  filters: {
    category?: string;
    groupId?: string;
    collaborationId?: string;
    uploadedBy?: string;
    branch?: string;
    semester?: number;
    subject?: string;
    subjectId?: string;
    subjectCode?: string;
    academicYear?: string;
    approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
    search?: string;
    page?: number;
    limit?: number;
  }
): Promise<{
  items: DocumentDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 20), 100);
  const offset = (page - 1) * limit;

  const conditions: string[] = [`d.upload_status = 'CONFIRMED'`];
  const values: unknown[] = [];

  if (filters.collaborationId) {
    await assertCollaborationAccess(actor, filters.collaborationId, {
      requireUploadableStatus: false,
    });
  }

  if (actor.role === 'STUDENT') {
    if (filters.groupId) {
      const memRes = await query<{ id: string }>(
        'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
        [filters.groupId, actor.id]
      );
      if (!memRes.rows[0]) {
        throw new ForbiddenError(
          'You must be an active member of this study group to view its files.',
          'GROUP_MEMBERSHIP_REQUIRED'
        );
      }
      values.push(actor.id);
      const actorIdx = values.length;
      conditions.push(
        `(d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $${actorIdx}))`
      );
    } else if (filters.collaborationId) {
      values.push(actor.id);
      const actorIdx = values.length;
      conditions.push(
        `(d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $${actorIdx}))`
      );
    } else {
      values.push(actor.id);
      const actorIdx = values.length;
      conditions.push(`(
        (
          d.category = 'GROUP_FILE'
          AND d.group_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM group_memberships gm
            WHERE gm.group_id = d.group_id AND gm.user_id = $${actorIdx}
          )
          AND (d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $${actorIdx}))
        )
        OR (
          d.category = 'COLLAB_FILE'
          AND d.collaboration_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM peer_collaborations pc
            WHERE pc.id = d.collaboration_id
              AND (pc.requester_id = $${actorIdx} OR pc.candidate_id = $${actorIdx})
              AND pc.status IN ('Active', 'Paused', 'Completed')
          )
          AND (d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $${actorIdx}))
        )
        OR (
          d.category IN ('PYQ', 'STUDY_RESOURCE', 'NOTES_POOL')
          AND (
            d.approval_status = 'APPROVED'
            OR (d.category = 'NOTES_POOL' AND d.uploaded_by = $${actorIdx})
          )
        )
      )`);
    }
  } else if (actor.role === 'ADMIN') {
    const perms = actor.permissions ?? [];
    const hasManagePyqs = perms.includes('manage_pyqs');
    const hasManageResources = perms.includes('manage_resources');

    values.push(actor.id);
    const actorIdx = values.length;
    const adminClauses: string[] = [
      `d.approval_status = 'APPROVED'`,
      `d.uploaded_by = $${actorIdx}`,
    ];
    if (hasManagePyqs) {
      adminClauses.push(`d.category = 'PYQ'`);
    }
    if (hasManageResources) {
      adminClauses.push(`d.category IN ('STUDY_RESOURCE', 'NOTES_POOL')`);
    }
    conditions.push(`(${adminClauses.join(' OR ')})`);
    conditions.push(
      `(d.category <> 'COLLAB_FILE' OR (d.collaboration_id IS NOT NULL AND EXISTS (SELECT 1 FROM peer_collaborations pc WHERE pc.id = d.collaboration_id AND (pc.requester_id = $${actorIdx} OR pc.candidate_id = $${actorIdx}) AND pc.status IN ('Active', 'Paused', 'Completed'))))`
    );
  } else {
    values.push(actor.id);
    const actorIdx = values.length;
    conditions.push(
      `(d.category <> 'COLLAB_FILE' OR (d.collaboration_id IS NOT NULL AND EXISTS (SELECT 1 FROM peer_collaborations pc WHERE pc.id = d.collaboration_id AND (pc.requester_id = $${actorIdx} OR pc.candidate_id = $${actorIdx}) AND pc.status IN ('Active', 'Paused', 'Completed'))))`
    );
  }

  if (filters.category) {
    const dbCategory = FILTER_TO_DB_CATEGORY[filters.category];
    if (dbCategory) {
      values.push(dbCategory);
      conditions.push(`d.category = $${values.length}`);
    }
  }

  if (filters.groupId) {
    values.push(filters.groupId);
    conditions.push(`d.group_id = $${values.length}`);
  }

  if (filters.collaborationId) {
    values.push(filters.collaborationId);
    conditions.push(`d.collaboration_id = $${values.length}`);
  }

  if (filters.uploadedBy) {
    values.push(filters.uploadedBy);
    conditions.push(`d.uploaded_by = $${values.length}`);
  }

  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(d.branch) = LOWER($${values.length})`);
  }

  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`d.semester = $${values.length}`);
  }

  if (filters.subjectId) {
    values.push(filters.subjectId);
    conditions.push(`d.subject_id = $${values.length}`);
  }

  if (filters.subjectCode) {
    values.push(filters.subjectCode);
    conditions.push(`LOWER(d.subject_code) = LOWER($${values.length})`);
  }

  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    const idx = values.length;
    conditions.push(
      `(d.subject_name ILIKE $${idx} OR d.subject_code ILIKE $${idx})`
    );
  }

  if (filters.academicYear) {
    values.push(filters.academicYear);
    conditions.push(`d.academic_year = $${values.length}`);
  }

  if (filters.approvalStatus) {
    values.push(filters.approvalStatus);
    conditions.push(`d.approval_status = $${values.length}`);
  }

  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(`(
      d.original_filename ILIKE $${idx}
      OR d.subject_name ILIKE $${idx}
      OR d.subject_code ILIKE $${idx}
      OR d.branch ILIKE $${idx}
      OR pm.title ILIKE $${idx}
      OR rm.title ILIKE $${idx}
      OR np.title ILIKE $${idx}
    )`);
  }

  const fromClause = `
    FROM documents d
    LEFT JOIN users u ON u.id = d.uploaded_by
    LEFT JOIN pyq_metadata pm ON pm.document_id = d.id
    LEFT JOIN study_resource_metadata rm ON rm.document_id = d.id
    LEFT JOIN notes_pool_items np ON np.document_id = d.id
  `;
  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::INT AS total ${fromClause} ${whereClause}`,
    values
  );
  const total = countRes.rows[0]?.total ?? 0;

  const listValues = [...values, limit, offset];
  const rowsRes = await query<RawDocumentRow>(
    `SELECT d.*, u.name AS uploaded_by_name
     ${fromClause}
     ${whereClause}
     ORDER BY d.created_at DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items: rowsRes.rows.map(mapDocumentRow),
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
  };
}

export async function getFileById(
  actor: AuthenticatedUser,
  documentId: string
): Promise<DocumentDto> {
  const res = await query<RawDocumentRow>(
    `SELECT d.*, u.name AS uploaded_by_name
     FROM documents d
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.id = $1
     LIMIT 1`,
    [documentId]
  );
  const doc = res.rows[0];
  if (!doc) {
    throw new NotFoundError('Document not found.');
  }

  await assertCanViewFile(doc, actor);
  return mapDocumentRow(doc);
}

export async function getFileDownloadUrl(
  actor: AuthenticatedUser,
  documentId: string
): Promise<{
  documentId: string;
  downloadUrl: string;
  objectKey: string;
  bucketName: string;
  fileName: string;
  expiresIn: number;
  expiresInSeconds: number;
}> {
  const res = await query<RawDocumentRow>(
    'SELECT * FROM documents WHERE id = $1 LIMIT 1',
    [documentId]
  );
  const doc = res.rows[0];
  if (!doc) {
    throw new NotFoundError('Document not found.');
  }

  await assertCanViewFile(doc, actor);

  if (!doc.object_key) {
    throw new BadRequestError('Document has no associated S3 object key.');
  }

  const presigned = await createPresignedDownloadUrl({
    objectKey: doc.object_key,
    bucketName: doc.bucket_name || env.AWS_S3_BUCKET,
    fileName: doc.original_filename,
  });

  return {
    documentId: doc.id,
    downloadUrl: presigned.downloadUrl,
    objectKey: presigned.objectKey,
    bucketName: presigned.bucketName,
    fileName: doc.original_filename,
    expiresIn: presigned.expiresInSeconds,
    expiresInSeconds: presigned.expiresInSeconds,
  };
}

export async function updateFileApproval(
  actor: AuthenticatedUser,
  documentId: string,
  approvalStatus: 'APPROVED' | 'REJECTED'
): Promise<DocumentDto> {
  return withTransaction(async (client) => {
    const res = await client.query<RawDocumentRow>(
      `SELECT d.*, u.name AS uploaded_by_name
       FROM documents d
       LEFT JOIN users u ON u.id = d.uploaded_by
       WHERE d.id = $1
       FOR UPDATE OF d`,
      [documentId]
    );
    const doc = res.rows[0];
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    if (doc.upload_status !== 'CONFIRMED') {
      throw new BadRequestError(
        'Cannot moderate an unverified upload.',
        'UPLOAD_NOT_VERIFIED'
      );
    }

    if (actor.role !== 'SUPER_ADMIN') {
      if (actor.role !== 'ADMIN') {
        throw new ForbiddenError(
          'Only authorized administrators can moderate document approval status.',
          'FORBIDDEN_ROLE'
        );
      }
      const perms = actor.permissions ?? [];
      const requiredPerm: AdminPermission =
        doc.category === 'PYQ' ? 'manage_pyqs' : 'manage_resources';
      if (!perms.includes(requiredPerm)) {
        throw new ForbiddenError(
          `Missing required administrator permission: '${requiredPerm}'.`,
          'FORBIDDEN_PERMISSION'
        );
      }
    }

    const updatedRes = await client.query<RawDocumentRow>(
      `UPDATE documents
       SET approval_status = $1
       WHERE id = $2
       RETURNING *`,
      [approvalStatus, documentId]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated document approval to ${approvalStatus}`,
        target: doc.id,
        category:
          doc.category === 'PYQ'
            ? 'pyq'
            : doc.category === 'GROUP_FILE' || doc.category === 'COLLAB_FILE'
              ? 'collaboration'
              : 'resource',
        metadata: {
          previousStatus: doc.approval_status,
          nextStatus: approvalStatus,
          objectKey: doc.object_key,
        },
      },
      client
    );

    return mapDocumentRow({
      ...updatedRes.rows[0],
      uploaded_by_name: doc.uploaded_by_name,
    });
  });
}

export async function deleteFileById(
  actor: AuthenticatedUser,
  documentId: string
): Promise<{ deleted: true; id: string; objectKey: string }> {
  return withTransaction(async (client) => {
    const res = await client.query<RawDocumentRow>(
      'SELECT * FROM documents WHERE id = $1 FOR UPDATE',
      [documentId]
    );
    const doc = res.rows[0];
    if (!doc) {
      throw new NotFoundError('Document not found.');
    }

    const isSuperAdmin = actor.role === 'SUPER_ADMIN';
    const isOwner = Boolean(doc.uploaded_by && doc.uploaded_by === actor.id);

    let allowed = false;
    if (isSuperAdmin) {
      allowed = true;
    } else if (
      isOwner &&
      (doc.category === 'NOTES_POOL' ||
        doc.category === 'GROUP_FILE' ||
        doc.category === 'COLLAB_FILE')
    ) {
      allowed = true;
    } else if (doc.category === 'COLLAB_FILE' && doc.collaboration_id) {
      const collabRes = await client.query<{
        requester_id: string;
        candidate_id: string;
      }>(
        `SELECT requester_id, candidate_id
         FROM peer_collaborations
         WHERE id = $1
         LIMIT 1`,
        [doc.collaboration_id]
      );
      const collab = collabRes.rows[0];
      if (
        collab &&
        (collab.requester_id === actor.id || collab.candidate_id === actor.id)
      ) {
        allowed = true;
      }
    } else if (doc.category === 'GROUP_FILE' && doc.group_id) {
      const grpRes = await client.query<{
        creator_id: string | null;
        status: string;
        member_role: string | null;
      }>(
        `SELECT sg.creator_id, sg.status, gm.member_role
         FROM study_groups sg
         LEFT JOIN group_memberships gm
           ON gm.group_id = sg.id AND gm.user_id = $2
         WHERE sg.id = $1
         LIMIT 1`,
        [doc.group_id, actor.id]
      );
      const grp = grpRes.rows[0];
      if (
        grp &&
        grp.status === 'ACTIVE' &&
        (grp.creator_id === actor.id || grp.member_role === 'CREATOR')
      ) {
        allowed = true;
      }
    } else if (actor.role === 'ADMIN') {
      allowed = hasCategoryAdminPermission(actor, doc.category);
    }

    if (!allowed) {
      throw new ForbiddenError(
        'You do not have permission to delete this document.',
        'FORBIDDEN_PERMISSION'
      );
    }

    const deletedRes = await client.query<{ id: string }>(
      'DELETE FROM documents WHERE id = $1 RETURNING id',
      [doc.id]
    );
    if (!deletedRes.rows[0]) {
      throw new NotFoundError('Document not found.');
    }

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Deleted file ${doc.original_filename}`,
        target: doc.object_key,
        category:
          doc.category === 'PYQ'
            ? 'pyq'
            : doc.category === 'GROUP_FILE' || doc.category === 'COLLAB_FILE'
              ? 'collaboration'
              : 'resource',
        metadata: {
          documentId: doc.id,
          collaborationId: doc.collaboration_id ?? undefined,
        },
      },
      client
    );

    // Execute S3 deletion inside the transaction right before COMMIT so:
    // - DB DELETE failure aborts before touching S3
    // - S3 deletion failure triggers ROLLBACK and preserves DB metadata
    await deleteS3Object({
      objectKey: doc.object_key,
      bucketName: doc.bucket_name || env.AWS_S3_BUCKET,
    });

    return { deleted: true, id: doc.id, objectKey: doc.object_key };
  });
}
