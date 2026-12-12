import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import type { AdminPermission, ExamType, ResourceType } from '../types';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { MAX_FILE_SIZE_BYTES } from '../validators/files';
import { formatFileSizeLabel, toIsoString, writeAuditLog } from './common';
import { confirmUpload, getFileDownloadUrl } from './filesService';
import {
  deleteS3Object,
  headS3Object,
  isAllowedMimeTypeForCategory,
  isS3Configured,
  normalizeMimeType,
  safeDeleteS3Object,
  type FileCategory,
} from './s3Service';

function buildVaultVisibilityConditions(
  viewer: AuthenticatedUser | undefined,
  requiredAdminPermission: AdminPermission,
  conditions: string[],
  values: unknown[]
): void {
  conditions.push(`d.upload_status = 'CONFIRMED'`);
  const isModerator =
    viewer?.role === 'SUPER_ADMIN' ||
    (viewer?.role === 'ADMIN' &&
      (viewer.permissions ?? []).includes(requiredAdminPermission));

  if (isModerator) {
    conditions.push(`d.approval_status IN ('APPROVED', 'PENDING')`);
  } else if (viewer) {
    values.push(viewer.id);
    conditions.push(
      `(d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $${values.length}))`
    );
  } else {
    conditions.push(`d.approval_status = 'APPROVED'`);
  }
}

async function verifyLegacyS3Object(
  category: FileCategory,
  objectKey: string
): Promise<{
  sizeBytes?: number;
  mimeType: string;
  checksumSha256: string | null;
  etag: string | null;
}> {
  if (!isS3Configured()) {
    return {
      mimeType: 'application/pdf',
      checksumSha256: null,
      etag: null,
    };
  }

  let head;
  try {
    head = await headS3Object({ objectKey });
  } catch (err) {
    if (err instanceof BadRequestError && err.code === 'S3_OBJECT_NOT_FOUND') {
      throw new BadRequestError(
        `S3 object '${objectKey}' was not found in bucket '${env.AWS_S3_BUCKET}'. Upload the file before publishing.`,
        'UPLOAD_NOT_FOUND'
      );
    }
    throw err;
  }

  const headMime = head.contentType ? normalizeMimeType(head.contentType) : '';
  if (head.contentLength <= 0 || head.contentLength > MAX_FILE_SIZE_BYTES) {
    await safeDeleteS3Object({ objectKey });
    throw new ValidationError(
      `Uploaded S3 object size (${head.contentLength} bytes) must be between 1 and ${MAX_FILE_SIZE_BYTES} bytes.`
    );
  }
  if (!headMime || !isAllowedMimeTypeForCategory(category, headMime)) {
    await safeDeleteS3Object({ objectKey });
    throw new ValidationError(
      `Uploaded S3 object MIME type '${head.contentType || 'unknown'}' is not allowed for '${category}'.`
    );
  }

  return {
    sizeBytes: head.contentLength,
    mimeType: headMime,
    checksumSha256: head.checksumSha256 ?? null,
    etag: head.etag ?? head.eTag ?? null,
  };
}

async function resolveOrConfirmDocumentId(
  client: PoolClient,
  actor: AuthenticatedUser,
  documentId: string,
  meta: {
    title?: string;
    description?: string;
    summary?: string;
    academicYear?: string;
    branch?: string;
    semester?: number;
    subject?: string;
    subjectId?: string;
    subjectCode?: string;
    examType?: ExamType;
    resourceType?: ResourceType;
    tags?: string[];
  }
): Promise<{ id: string; objectKey: string } | null> {
  const docRes = await client.query<{
    id: string;
    object_key: string;
    upload_status: string;
  }>(
    'SELECT id, object_key, upload_status FROM documents WHERE id = $1 FOR UPDATE',
    [documentId]
  );
  if (docRes.rows[0]) {
    if (docRes.rows[0].upload_status !== 'CONFIRMED') {
      throw new BadRequestError(
        'Referenced document upload has not been verified yet.',
        'UPLOAD_NOT_VERIFIED'
      );
    }
    return { id: docRes.rows[0].id, objectKey: docRes.rows[0].object_key };
  }

  const intentRes = await client.query<{ id: string }>(
    'SELECT id FROM pending_upload_intents WHERE id = $1 LIMIT 1',
    [documentId]
  );
  if (!intentRes.rows[0]) {
    throw new NotFoundError('Referenced documentId not found.');
  }

  const confirmed = await confirmUpload(actor, {
    intentId: documentId,
    ...meta,
  });
  return {
    id: confirmed.document.id,
    objectKey: confirmed.document.objectKey,
  };
}

export interface PyqDto {
  id: string;
  pyqId: string;
  documentId: string;
  title: string;
  academicYear: string;
  branch: string;
  semester: number;
  subjectId?: string;
  subject: string;
  subjectCode: string;
  examType: ExamType;
  s3Key: string;
  objectKey: string;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyResourceDto {
  id: string;
  resourceId: string;
  documentId: string;
  title: string;
  description: string;
  resourceType: ResourceType;
  branch: string;
  semester: number;
  subjectId?: string;
  subject: string;
  subjectCode: string;
  s3Key: string;
  objectKey: string;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotesPoolItemDto {
  id: string;
  noteId: string;
  documentId: string;
  title: string;
  summary: string;
  branch: string;
  semester: number;
  subjectId?: string;
  subject: string;
  subjectCode: string;
  tags: string[];
  upvotes: number;
  s3Key: string;
  objectKey: string;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  uploadDate: string;
  uploadedBy: string;
  uploadedById?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// PYQs
// ---------------------------------------------------------------------------

export async function listPyqs(
  filters: {
    year?: string;
    academicYear?: string;
    branch?: string;
    semester?: number;
    subject?: string;
    examType?: ExamType;
    search?: string;
    limit?: number;
    offset?: number;
  },
  viewer?: AuthenticatedUser
): Promise<PyqDto[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  buildVaultVisibilityConditions(viewer, 'manage_pyqs', conditions, values);

  const yearFilter = filters.academicYear || filters.year;
  if (yearFilter) {
    values.push(yearFilter);
    conditions.push(`pm.academic_year = $${values.length}`);
  }
  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(pm.branch) = LOWER($${values.length})`);
  }
  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`pm.semester = $${values.length}`);
  }
  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    const idx = values.length;
    conditions.push(`(pm.subject ILIKE $${idx} OR pm.subject_code ILIKE $${idx})`);
  }
  if (filters.examType) {
    values.push(filters.examType);
    conditions.push(`pm.exam_type = $${values.length}`);
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(pm.title ILIKE $${idx} OR pm.subject ILIKE $${idx} OR pm.subject_code ILIKE $${idx} OR pm.branch ILIKE $${idx})`
    );
  }

  const limit = Math.min(200, Math.max(1, Math.floor(filters.limit ?? 100)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  values.push(limit, offset);
  const limitIdx = values.length - 1;
  const offsetIdx = values.length;

  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    academic_year: string;
    branch: string;
    semester: number;
    subject: string;
    subject_code: string;
    exam_type: ExamType;
    subject_id: string | null;
    object_key: string;
    original_filename: string;
    file_size_bytes: string | number;
    approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
    uploaded_by: string | null;
    uploader_name: string | null;
    upload_timestamp: Date | string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT pm.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
            d.approval_status, d.uploaded_by, d.upload_timestamp, u.name AS uploader_name
     FROM pyq_metadata pm
     JOIN documents d ON d.id = pm.document_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY pm.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    values
  );

  return res.rows.map((r) => {
    const bytes = Number(r.file_size_bytes ?? 0);
    return {
      id: r.id,
      pyqId: r.id,
      documentId: r.document_id,
      title: r.title,
      academicYear: r.academic_year,
      branch: r.branch,
      semester: r.semester,
      subjectId: r.subject_id ?? undefined,
      subject: r.subject,
      subjectCode: r.subject_code,
      examType: r.exam_type,
      s3Key: r.object_key,
      objectKey: r.object_key,
      fileName: r.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: r.approval_status,
      uploadDate: toIsoString(r.upload_timestamp) ?? new Date().toISOString(),
      uploadedBy: r.uploader_name ?? 'Academic Administrator',
      uploadedById: r.uploaded_by ?? undefined,
      createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function createPyq(
  actor: AuthenticatedUser,
  payload: {
    title: string;
    academicYear: string;
    branch: string;
    semester: number;
    subject: string;
    subjectId?: string;
    subjectCode: string;
    examType: ExamType;
    s3Key?: string;
    objectKey?: string;
    documentId?: string;
    fileName: string;
    fileSizeBytes?: number;
  }
): Promise<PyqDto> {
  const objectKey = payload.objectKey || payload.s3Key;
  if (!objectKey && !payload.documentId) {
    throw new BadRequestError('s3Key (or documentId) is required.');
  }

  let preVerifiedDocId = payload.documentId;
  if (preVerifiedDocId) {
    const existingDoc = await query<{ id: string; upload_status: string }>(
      'SELECT id, upload_status FROM documents WHERE id = $1 LIMIT 1',
      [preVerifiedDocId]
    );
    if (!existingDoc.rows[0]) {
      const intentCheck = await query<{ id: string }>(
        'SELECT id FROM pending_upload_intents WHERE id = $1 LIMIT 1',
        [preVerifiedDocId]
      );
      if (!intentCheck.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      const confirmed = await confirmUpload(actor, {
        intentId: preVerifiedDocId,
        title: payload.title,
        academicYear: payload.academicYear,
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectId: payload.subjectId,
        subjectCode: payload.subjectCode,
        examType: payload.examType,
      });
      preVerifiedDocId = confirmed.document.id;
    } else if (existingDoc.rows[0].upload_status !== 'CONFIRMED') {
      throw new BadRequestError(
        'Referenced document upload has not been verified yet.',
        'UPLOAD_NOT_VERIFIED'
      );
    }
  }

  const s3Meta =
    !preVerifiedDocId && objectKey
      ? await verifyLegacyS3Object('pyqs', objectKey)
      : null;

  return withTransaction(async (client) => {
    let docId = preVerifiedDocId;
    let resolvedObjectKey = objectKey;

    if (docId) {
      const docRes = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM documents WHERE id = $1 FOR UPDATE',
        [docId]
      );
      if (!docRes.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      resolvedObjectKey = resolvedObjectKey || docRes.rows[0].object_key;
      await client.query(
        `UPDATE documents
         SET approval_status = 'APPROVED',
             file_size_bytes = CASE WHEN $1 > 0 THEN $1 ELSE file_size_bytes END,
             academic_year = $2,
             branch = $3,
             semester = $4,
             subject_id = COALESCE($5, subject_id),
             subject_name = $6,
             subject_code = $7,
             exam_type = $8
         WHERE id = $9`,
        [
          payload.fileSizeBytes ?? 0,
          payload.academicYear.trim(),
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
          payload.examType,
          docId,
        ]
      );
    } else {
      docId = `doc-${randomUUID()}`;
      const resolvedBytes = s3Meta?.sizeBytes ?? payload.fileSizeBytes ?? 0;
      const upsertDoc = await client.query<{ id: string; object_key: string }>(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, upload_status, checksum_sha256, etag, verified_at,
           academic_year, branch, semester, subject_id, subject_name, subject_code, exam_type
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'PYQ', 'APPROVED', 'CONFIRMED', $8, $9, NOW(), $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (object_key) DO UPDATE
           SET original_filename = EXCLUDED.original_filename,
               file_size_bytes = CASE WHEN EXCLUDED.file_size_bytes > 0 THEN EXCLUDED.file_size_bytes ELSE documents.file_size_bytes END,
               approval_status = 'APPROVED',
               upload_status = 'CONFIRMED',
               checksum_sha256 = COALESCE(EXCLUDED.checksum_sha256, documents.checksum_sha256),
               etag = COALESCE(EXCLUDED.etag, documents.etag),
               verified_at = COALESCE(documents.verified_at, NOW()),
               academic_year = EXCLUDED.academic_year,
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject_id = COALESCE(EXCLUDED.subject_id, documents.subject_id),
               subject_name = EXCLUDED.subject_name,
               subject_code = EXCLUDED.subject_code,
               exam_type = EXCLUDED.exam_type
         RETURNING id, object_key`,
        [
          docId,
          payload.fileName.trim(),
          resolvedObjectKey!,
          env.AWS_S3_BUCKET,
          resolvedBytes,
          s3Meta?.mimeType || 'application/pdf',
          actor.id,
          s3Meta?.checksumSha256 ?? null,
          s3Meta?.etag ?? null,
          payload.academicYear.trim(),
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
          payload.examType,
        ]
      );
      docId = upsertDoc.rows[0].id;
      resolvedObjectKey = upsertDoc.rows[0].object_key;
      await client.query(
        `UPDATE pending_upload_intents SET status = 'CONFIRMED' WHERE object_key = $1 AND status = 'PENDING'`,
        [resolvedObjectKey]
      );
    }

    const pyqId = `pyq-${randomUUID()}`;
    const inserted = await client.query<{
      id: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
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
       RETURNING id, created_at, updated_at`,
      [
        pyqId,
        docId,
        payload.title.trim(),
        payload.academicYear.trim(),
        payload.branch.trim(),
        payload.semester,
        payload.subject.trim(),
        payload.subjectCode.trim().toUpperCase(),
        payload.examType,
      ]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Published PYQ '${payload.title.trim()}'`,
        target: inserted.rows[0].id,
        category: 'pyq',
      },
      client
    );

    const bytes = payload.fileSizeBytes ?? 0;
    const nowIso = toIsoString(inserted.rows[0].created_at) ?? new Date().toISOString();
    return {
      id: inserted.rows[0].id,
      pyqId: inserted.rows[0].id,
      documentId: docId,
      title: payload.title.trim(),
      academicYear: payload.academicYear.trim(),
      branch: payload.branch.trim(),
      semester: payload.semester,
      subjectId: payload.subjectId,
      subject: payload.subject.trim(),
      subjectCode: payload.subjectCode.trim().toUpperCase(),
      examType: payload.examType,
      s3Key: resolvedObjectKey!,
      objectKey: resolvedObjectKey!,
      fileName: payload.fileName.trim(),
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: 'APPROVED',
      uploadDate: nowIso,
      uploadedBy: actor.name,
      uploadedById: actor.id,
      createdAt: nowIso,
      updatedAt: toIsoString(inserted.rows[0].updated_at) ?? nowIso,
    };
  });
}

export async function updatePyq(
  actor: AuthenticatedUser,
  pyqId: string,
  payload: {
    title?: string;
    academicYear?: string;
    branch?: string;
    semester?: number;
    subject?: string;
    subjectCode?: string;
    examType?: ExamType;
    approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  }
): Promise<PyqDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      document_id: string;
      title: string;
      academic_year: string;
      branch: string;
      semester: number;
      subject: string;
      subject_code: string;
      exam_type: ExamType;
      subject_id: string | null;
      object_key: string;
      original_filename: string;
      file_size_bytes: string | number;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      uploaded_by: string | null;
      upload_timestamp: Date | string;
    }>(
      `SELECT pm.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
              d.approval_status, d.uploaded_by, d.upload_timestamp
       FROM pyq_metadata pm
       JOIN documents d ON d.id = pm.document_id
       WHERE pm.id = $1
       FOR UPDATE`,
      [pyqId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('PYQ record not found.');
    }

    const nextTitle = payload.title?.trim() || existing.title;
    const nextYear = payload.academicYear?.trim() || existing.academic_year;
    const nextBranch = payload.branch?.trim() || existing.branch;
    const nextSem = payload.semester ?? existing.semester;
    const nextSub = payload.subject?.trim() || existing.subject;
    const nextCode = payload.subjectCode?.trim().toUpperCase() || existing.subject_code;
    const nextExam = payload.examType ?? existing.exam_type;
    const nextStatus = payload.approvalStatus ?? existing.approval_status;

    const updatedMeta = await client.query<{
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE pyq_metadata
       SET title = $1, academic_year = $2, branch = $3, semester = $4,
           subject = $5, subject_code = $6, exam_type = $7
       WHERE id = $8
       RETURNING created_at, updated_at`,
      [nextTitle, nextYear, nextBranch, nextSem, nextSub, nextCode, nextExam, pyqId]
    );

    await client.query(
      `UPDATE documents
       SET academic_year = $1, branch = $2, semester = $3, subject_name = $4,
           subject_code = $5, exam_type = $6, approval_status = $7
       WHERE id = $8`,
      [nextYear, nextBranch, nextSem, nextSub, nextCode, nextExam, nextStatus, existing.document_id]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated PYQ '${nextTitle}'`,
        target: pyqId,
        category: 'pyq',
      },
      client
    );

    const bytes = Number(existing.file_size_bytes ?? 0);
    return {
      id: existing.id,
      pyqId: existing.id,
      documentId: existing.document_id,
      title: nextTitle,
      academicYear: nextYear,
      branch: nextBranch,
      semester: nextSem,
      subjectId: existing.subject_id ?? undefined,
      subject: nextSub,
      subjectCode: nextCode,
      examType: nextExam,
      s3Key: existing.object_key,
      objectKey: existing.object_key,
      fileName: existing.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: nextStatus,
      uploadDate: toIsoString(existing.upload_timestamp) ?? new Date().toISOString(),
      uploadedBy: actor.name,
      uploadedById: existing.uploaded_by ?? undefined,
      createdAt: toIsoString(updatedMeta.rows[0].created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(updatedMeta.rows[0].updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function deletePyq(
  actor: AuthenticatedUser,
  pyqId: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    object_key: string;
    bucket_name: string;
  }>(
    `SELECT pm.id, pm.document_id, pm.title, d.object_key, d.bucket_name
     FROM pyq_metadata pm
     JOIN documents d ON d.id = pm.document_id
     WHERE pm.id = $1
     LIMIT 1`,
    [pyqId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('PYQ record not found.');
  }

  await deleteS3Object({ objectKey: row.object_key, bucketName: row.bucket_name });
  await query('DELETE FROM documents WHERE id = $1', [row.document_id]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted PYQ '${row.title}'`,
    target: pyqId,
    category: 'pyq',
  });

  return { deleted: true, id: pyqId };
}

export async function getPyqDownloadUrl(
  actor: AuthenticatedUser,
  pyqId: string
) {
  const res = await query<{ document_id: string }>(
    'SELECT document_id FROM pyq_metadata WHERE id = $1 LIMIT 1',
    [pyqId]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('PYQ record not found.');
  }
  return getFileDownloadUrl(actor, res.rows[0].document_id);
}

// ---------------------------------------------------------------------------
// Study Resources
// ---------------------------------------------------------------------------

export async function listResources(
  filters: {
    branch?: string;
    semester?: number;
    subject?: string;
    resourceType?: ResourceType;
    search?: string;
    limit?: number;
    offset?: number;
  },
  viewer?: AuthenticatedUser
): Promise<StudyResourceDto[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  buildVaultVisibilityConditions(viewer, 'manage_resources', conditions, values);

  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(rm.branch) = LOWER($${values.length})`);
  }
  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`rm.semester = $${values.length}`);
  }
  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    const idx = values.length;
    conditions.push(`(rm.subject ILIKE $${idx} OR rm.subject_code ILIKE $${idx})`);
  }
  if (filters.resourceType) {
    values.push(filters.resourceType);
    conditions.push(`rm.resource_type = $${values.length}`);
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(rm.title ILIKE $${idx} OR rm.description ILIKE $${idx} OR rm.subject ILIKE $${idx} OR rm.subject_code ILIKE $${idx})`
    );
  }

  const limit = Math.min(200, Math.max(1, Math.floor(filters.limit ?? 100)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  values.push(limit, offset);
  const limitIdx = values.length - 1;
  const offsetIdx = values.length;

  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    description: string;
    resource_type: ResourceType;
    branch: string;
    semester: number;
    subject: string;
    subject_code: string;
    subject_id: string | null;
    object_key: string;
    original_filename: string;
    file_size_bytes: string | number;
    approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
    uploaded_by: string | null;
    uploader_name: string | null;
    upload_timestamp: Date | string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT rm.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
            d.approval_status, d.uploaded_by, d.upload_timestamp, u.name AS uploader_name
     FROM study_resource_metadata rm
     JOIN documents d ON d.id = rm.document_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY rm.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    values
  );

  return res.rows.map((r) => {
    const bytes = Number(r.file_size_bytes ?? 0);
    return {
      id: r.id,
      resourceId: r.id,
      documentId: r.document_id,
      title: r.title,
      description: r.description,
      resourceType: r.resource_type,
      branch: r.branch,
      semester: r.semester,
      subjectId: r.subject_id ?? undefined,
      subject: r.subject,
      subjectCode: r.subject_code,
      s3Key: r.object_key,
      objectKey: r.object_key,
      fileName: r.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: r.approval_status,
      uploadDate: toIsoString(r.upload_timestamp) ?? new Date().toISOString(),
      uploadedBy: r.uploader_name ?? 'Academic Administrator',
      uploadedById: r.uploaded_by ?? undefined,
      createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function getResourceById(
  resourceId: string,
  viewer?: AuthenticatedUser
): Promise<
  StudyResourceDto & {
    document: {
      id: string;
      objectKey: string;
      fileName: string;
      fileSizeBytes: number;
      fileSizeLabel: string;
      approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
      uploadDate: string;
      uploadedBy: string;
      uploadedById?: string;
    };
  }
> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  buildVaultVisibilityConditions(viewer, 'manage_resources', conditions, values);
  values.push(resourceId);
  conditions.push(`rm.id = $${values.length}`);

  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    description: string;
    resource_type: ResourceType;
    branch: string;
    semester: number;
    subject: string;
    subject_code: string;
    subject_id: string | null;
    object_key: string;
    original_filename: string;
    file_size_bytes: string | number;
    approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
    uploaded_by: string | null;
    uploader_name: string | null;
    upload_timestamp: Date | string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT rm.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
            d.approval_status, d.uploaded_by, d.upload_timestamp, u.name AS uploader_name
     FROM study_resource_metadata rm
     JOIN documents d ON d.id = rm.document_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE ${conditions.join(' AND ')}
     LIMIT 1`,
    values
  );

  const r = res.rows[0];
  if (!r) {
    throw new NotFoundError('Study resource not found.');
  }

  const bytes = Number(r.file_size_bytes ?? 0);
  const fileSizeLabel = formatFileSizeLabel(bytes);
  const uploadDate = toIsoString(r.upload_timestamp) ?? new Date().toISOString();
  const uploadedBy = r.uploader_name ?? 'Academic Administrator';

  return {
    id: r.id,
    resourceId: r.id,
    documentId: r.document_id,
    title: r.title,
    description: r.description,
    resourceType: r.resource_type,
    branch: r.branch,
    semester: r.semester,
    subjectId: r.subject_id ?? undefined,
    subject: r.subject,
    subjectCode: r.subject_code,
    s3Key: r.object_key,
    objectKey: r.object_key,
    fileName: r.original_filename,
    fileSizeBytes: bytes,
    fileSizeLabel,
    approvalStatus: r.approval_status,
    uploadDate,
    uploadedBy,
    uploadedById: r.uploaded_by ?? undefined,
    createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
    document: {
      id: r.document_id,
      objectKey: r.object_key,
      fileName: r.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel,
      approvalStatus: r.approval_status,
      uploadDate,
      uploadedBy,
      uploadedById: r.uploaded_by ?? undefined,
    },
  };
}

export async function createResource(
  actor: AuthenticatedUser,
  payload: {
    title: string;
    description?: string;
    resourceType: ResourceType;
    branch: string;
    semester: number;
    subject: string;
    subjectId?: string;
    subjectCode: string;
    s3Key?: string;
    objectKey?: string;
    documentId?: string;
    fileName: string;
    fileSizeBytes?: number;
  }
): Promise<StudyResourceDto> {
  const objectKey = payload.objectKey || payload.s3Key;
  if (!objectKey && !payload.documentId) {
    throw new BadRequestError('s3Key (or documentId) is required.');
  }

  let preVerifiedDocId = payload.documentId;
  if (preVerifiedDocId) {
    const existingDoc = await query<{ id: string; upload_status: string }>(
      'SELECT id, upload_status FROM documents WHERE id = $1 LIMIT 1',
      [preVerifiedDocId]
    );
    if (!existingDoc.rows[0]) {
      const intentCheck = await query<{ id: string }>(
        'SELECT id FROM pending_upload_intents WHERE id = $1 LIMIT 1',
        [preVerifiedDocId]
      );
      if (!intentCheck.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      const confirmed = await confirmUpload(actor, {
        intentId: preVerifiedDocId,
        title: payload.title,
        description: payload.description,
        resourceType: payload.resourceType,
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectId: payload.subjectId,
        subjectCode: payload.subjectCode,
      });
      preVerifiedDocId = confirmed.document.id;
    } else if (existingDoc.rows[0].upload_status !== 'CONFIRMED') {
      throw new BadRequestError(
        'Referenced document upload has not been verified yet.',
        'UPLOAD_NOT_VERIFIED'
      );
    }
  }

  const s3Meta =
    !preVerifiedDocId && objectKey
      ? await verifyLegacyS3Object('study-resources', objectKey)
      : null;

  return withTransaction(async (client) => {
    let docId = preVerifiedDocId;
    let resolvedObjectKey = objectKey;

    if (docId) {
      const docRes = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM documents WHERE id = $1 FOR UPDATE',
        [docId]
      );
      if (!docRes.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      resolvedObjectKey = resolvedObjectKey || docRes.rows[0].object_key;
      await client.query(
        `UPDATE documents
         SET approval_status = 'APPROVED',
             file_size_bytes = CASE WHEN $1 > 0 THEN $1 ELSE file_size_bytes END,
             branch = $2,
             semester = $3,
             subject_id = COALESCE($4, subject_id),
             subject_name = $5,
             subject_code = $6
         WHERE id = $7`,
        [
          payload.fileSizeBytes ?? 0,
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
          docId,
        ]
      );
    } else {
      docId = `doc-${randomUUID()}`;
      const resolvedBytes = s3Meta?.sizeBytes ?? payload.fileSizeBytes ?? 0;
      const upsertDoc = await client.query<{ id: string; object_key: string }>(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, upload_status, checksum_sha256, etag, verified_at,
           branch, semester, subject_id, subject_name, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'STUDY_RESOURCE', 'APPROVED', 'CONFIRMED', $8, $9, NOW(), $10, $11, $12, $13, $14)
         ON CONFLICT (object_key) DO UPDATE
           SET original_filename = EXCLUDED.original_filename,
               file_size_bytes = CASE WHEN EXCLUDED.file_size_bytes > 0 THEN EXCLUDED.file_size_bytes ELSE documents.file_size_bytes END,
               approval_status = 'APPROVED',
               upload_status = 'CONFIRMED',
               checksum_sha256 = COALESCE(EXCLUDED.checksum_sha256, documents.checksum_sha256),
               etag = COALESCE(EXCLUDED.etag, documents.etag),
               verified_at = COALESCE(documents.verified_at, NOW()),
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject_id = COALESCE(EXCLUDED.subject_id, documents.subject_id),
               subject_name = EXCLUDED.subject_name,
               subject_code = EXCLUDED.subject_code
         RETURNING id, object_key`,
        [
          docId,
          payload.fileName.trim(),
          resolvedObjectKey!,
          env.AWS_S3_BUCKET,
          resolvedBytes,
          s3Meta?.mimeType || 'application/pdf',
          actor.id,
          s3Meta?.checksumSha256 ?? null,
          s3Meta?.etag ?? null,
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
        ]
      );
      docId = upsertDoc.rows[0].id;
      resolvedObjectKey = upsertDoc.rows[0].object_key;
      await client.query(
        `UPDATE pending_upload_intents SET status = 'CONFIRMED' WHERE object_key = $1 AND status = 'PENDING'`,
        [resolvedObjectKey]
      );
    }

    const resourceId = `res-${randomUUID()}`;
    const inserted = await client.query<{
      id: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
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
       RETURNING id, created_at, updated_at`,
      [
        resourceId,
        docId,
        payload.title.trim(),
        payload.description?.trim() ?? '',
        payload.resourceType,
        payload.branch.trim(),
        payload.semester,
        payload.subject.trim(),
        payload.subjectCode.trim().toUpperCase(),
      ]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Published study resource '${payload.title.trim()}'`,
        target: inserted.rows[0].id,
        category: 'resource',
      },
      client
    );

    const bytes = payload.fileSizeBytes ?? 0;
    const nowIso = toIsoString(inserted.rows[0].created_at) ?? new Date().toISOString();
    return {
      id: inserted.rows[0].id,
      resourceId: inserted.rows[0].id,
      documentId: docId,
      title: payload.title.trim(),
      description: payload.description?.trim() ?? '',
      resourceType: payload.resourceType,
      branch: payload.branch.trim(),
      semester: payload.semester,
      subjectId: payload.subjectId,
      subject: payload.subject.trim(),
      subjectCode: payload.subjectCode.trim().toUpperCase(),
      s3Key: resolvedObjectKey!,
      objectKey: resolvedObjectKey!,
      fileName: payload.fileName.trim(),
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: 'APPROVED',
      uploadDate: nowIso,
      uploadedBy: actor.name,
      uploadedById: actor.id,
      createdAt: nowIso,
      updatedAt: toIsoString(inserted.rows[0].updated_at) ?? nowIso,
    };
  });
}

export async function updateResource(
  actor: AuthenticatedUser,
  resourceId: string,
  payload: {
    title?: string;
    description?: string;
    resourceType?: ResourceType;
    branch?: string;
    semester?: number;
    subject?: string;
    subjectCode?: string;
    approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  }
): Promise<StudyResourceDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      document_id: string;
      title: string;
      description: string;
      resource_type: ResourceType;
      branch: string;
      semester: number;
      subject: string;
      subject_code: string;
      subject_id: string | null;
      object_key: string;
      original_filename: string;
      file_size_bytes: string | number;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      uploaded_by: string | null;
      upload_timestamp: Date | string;
    }>(
      `SELECT rm.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
              d.approval_status, d.uploaded_by, d.upload_timestamp
       FROM study_resource_metadata rm
       JOIN documents d ON d.id = rm.document_id
       WHERE rm.id = $1
       FOR UPDATE`,
      [resourceId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Study resource not found.');
    }

    const nextTitle = payload.title?.trim() || existing.title;
    const nextDesc =
      payload.description !== undefined ? payload.description.trim() : existing.description;
    const nextType = payload.resourceType ?? existing.resource_type;
    const nextBranch = payload.branch?.trim() || existing.branch;
    const nextSem = payload.semester ?? existing.semester;
    const nextSub = payload.subject?.trim() || existing.subject;
    const nextCode = payload.subjectCode?.trim().toUpperCase() || existing.subject_code;
    const nextStatus = payload.approvalStatus ?? existing.approval_status;

    const updatedMeta = await client.query<{
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE study_resource_metadata
       SET title = $1, description = $2, resource_type = $3, branch = $4,
           semester = $5, subject = $6, subject_code = $7
       WHERE id = $8
       RETURNING created_at, updated_at`,
      [nextTitle, nextDesc, nextType, nextBranch, nextSem, nextSub, nextCode, resourceId]
    );

    await client.query(
      `UPDATE documents
       SET branch = $1, semester = $2, subject_name = $3, subject_code = $4, approval_status = $5
       WHERE id = $6`,
      [nextBranch, nextSem, nextSub, nextCode, nextStatus, existing.document_id]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated study resource '${nextTitle}'`,
        target: resourceId,
        category: 'resource',
      },
      client
    );

    const bytes = Number(existing.file_size_bytes ?? 0);
    return {
      id: existing.id,
      resourceId: existing.id,
      documentId: existing.document_id,
      title: nextTitle,
      description: nextDesc,
      resourceType: nextType,
      branch: nextBranch,
      semester: nextSem,
      subjectId: existing.subject_id ?? undefined,
      subject: nextSub,
      subjectCode: nextCode,
      s3Key: existing.object_key,
      objectKey: existing.object_key,
      fileName: existing.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: nextStatus,
      uploadDate: toIsoString(existing.upload_timestamp) ?? new Date().toISOString(),
      uploadedBy: actor.name,
      uploadedById: existing.uploaded_by ?? undefined,
      createdAt: toIsoString(updatedMeta.rows[0].created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(updatedMeta.rows[0].updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function deleteResource(
  actor: AuthenticatedUser,
  resourceId: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    object_key: string;
    bucket_name: string;
  }>(
    `SELECT rm.id, rm.document_id, rm.title, d.object_key, d.bucket_name
     FROM study_resource_metadata rm
     JOIN documents d ON d.id = rm.document_id
     WHERE rm.id = $1
     LIMIT 1`,
    [resourceId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Study resource not found.');
  }

  await deleteS3Object({ objectKey: row.object_key, bucketName: row.bucket_name });
  await query('DELETE FROM documents WHERE id = $1', [row.document_id]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted study resource '${row.title}'`,
    target: resourceId,
    category: 'resource',
  });

  return { deleted: true, id: resourceId };
}

export async function getResourceDownloadUrl(
  actor: AuthenticatedUser,
  resourceId: string
) {
  const res = await query<{ document_id: string }>(
    'SELECT document_id FROM study_resource_metadata WHERE id = $1 LIMIT 1',
    [resourceId]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Study resource not found.');
  }
  return getFileDownloadUrl(actor, res.rows[0].document_id);
}

// ---------------------------------------------------------------------------
// Notes Pool
// ---------------------------------------------------------------------------

export async function listNotesPool(
  filters: {
    branch?: string;
    semester?: number;
    subject?: string;
    tag?: string;
    search?: string;
    limit?: number;
    offset?: number;
  },
  viewer?: AuthenticatedUser
): Promise<NotesPoolItemDto[]> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  buildVaultVisibilityConditions(viewer, 'manage_resources', conditions, values);

  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(np.branch) = LOWER($${values.length})`);
  }
  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`np.semester = $${values.length}`);
  }
  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    const idx = values.length;
    conditions.push(`(np.subject ILIKE $${idx} OR np.subject_code ILIKE $${idx})`);
  }
  if (filters.tag) {
    values.push(filters.tag);
    conditions.push(
      `EXISTS (SELECT 1 FROM UNNEST(np.tags) AS t WHERE LOWER(t) = LOWER($${values.length}))`
    );
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(np.title ILIKE $${idx} OR np.summary ILIKE $${idx} OR np.subject ILIKE $${idx} OR np.subject_code ILIKE $${idx})`
    );
  }

  const limit = Math.min(200, Math.max(1, Math.floor(filters.limit ?? 100)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  values.push(limit, offset);
  const limitIdx = values.length - 1;
  const offsetIdx = values.length;

  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    summary: string;
    branch: string;
    semester: number;
    subject: string;
    subject_code: string;
    tags: string[] | null;
    upvotes: number;
    subject_id: string | null;
    object_key: string;
    original_filename: string;
    file_size_bytes: string | number;
    approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
    uploaded_by: string | null;
    uploader_name: string | null;
    upload_timestamp: Date | string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT np.*, d.subject_id, d.object_key, d.original_filename, d.file_size_bytes,
            d.approval_status, d.uploaded_by, d.upload_timestamp, u.name AS uploader_name
     FROM notes_pool_items np
     JOIN documents d ON d.id = np.document_id
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE ${conditions.join(' AND ')}
     ORDER BY np.upvotes DESC, np.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    values
  );

  return res.rows.map((r) => {
    const bytes = Number(r.file_size_bytes ?? 0);
    return {
      id: r.id,
      noteId: r.id,
      documentId: r.document_id,
      title: r.title,
      summary: r.summary,
      branch: r.branch,
      semester: r.semester,
      subjectId: r.subject_id ?? undefined,
      subject: r.subject,
      subjectCode: r.subject_code,
      tags: r.tags ?? [],
      upvotes: r.upvotes,
      s3Key: r.object_key,
      objectKey: r.object_key,
      fileName: r.original_filename,
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: r.approval_status,
      uploadDate: toIsoString(r.upload_timestamp) ?? new Date().toISOString(),
      uploadedBy: r.uploader_name ?? 'Student Contributor',
      uploadedById: r.uploaded_by ?? undefined,
      createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function createNotePoolItem(
  actor: AuthenticatedUser,
  payload: {
    title: string;
    summary?: string;
    branch: string;
    semester: number;
    subject: string;
    subjectId?: string;
    subjectCode: string;
    tags?: string[];
    s3Key?: string;
    objectKey?: string;
    documentId?: string;
    fileName: string;
    fileSizeBytes?: number;
  }
): Promise<NotesPoolItemDto> {
  const objectKey = payload.objectKey || payload.s3Key;
  if (!objectKey && !payload.documentId) {
    throw new BadRequestError('s3Key (or documentId) is required.');
  }

  let preVerifiedDocId = payload.documentId;
  if (preVerifiedDocId) {
    const existingDoc = await query<{ id: string; upload_status: string }>(
      'SELECT id, upload_status FROM documents WHERE id = $1 LIMIT 1',
      [preVerifiedDocId]
    );
    if (!existingDoc.rows[0]) {
      const intentCheck = await query<{ id: string }>(
        'SELECT id FROM pending_upload_intents WHERE id = $1 LIMIT 1',
        [preVerifiedDocId]
      );
      if (!intentCheck.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      const confirmed = await confirmUpload(actor, {
        intentId: preVerifiedDocId,
        title: payload.title,
        summary: payload.summary,
        branch: payload.branch,
        semester: payload.semester,
        subject: payload.subject,
        subjectId: payload.subjectId,
        subjectCode: payload.subjectCode,
        tags: payload.tags,
      });
      preVerifiedDocId = confirmed.document.id;
    } else if (existingDoc.rows[0].upload_status !== 'CONFIRMED') {
      throw new BadRequestError(
        'Referenced document upload has not been verified yet.',
        'UPLOAD_NOT_VERIFIED'
      );
    }
  }

  const s3Meta =
    !preVerifiedDocId && objectKey
      ? await verifyLegacyS3Object('notes-pool', objectKey)
      : null;

  return withTransaction(async (client) => {
    let docId = preVerifiedDocId;
    let resolvedObjectKey = objectKey;

    if (docId) {
      const docRes = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM documents WHERE id = $1 FOR UPDATE',
        [docId]
      );
      if (!docRes.rows[0]) {
        throw new NotFoundError('Referenced documentId not found.');
      }
      resolvedObjectKey = resolvedObjectKey || docRes.rows[0].object_key;
      await client.query(
        `UPDATE documents
         SET approval_status = 'APPROVED',
             file_size_bytes = CASE WHEN $1 > 0 THEN $1 ELSE file_size_bytes END,
             branch = $2,
             semester = $3,
             subject_id = COALESCE($4, subject_id),
             subject_name = $5,
             subject_code = $6
         WHERE id = $7`,
        [
          payload.fileSizeBytes ?? 0,
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
          docId,
        ]
      );
    } else {
      docId = `doc-${randomUUID()}`;
      const resolvedBytes = s3Meta?.sizeBytes ?? payload.fileSizeBytes ?? 0;
      const upsertDoc = await client.query<{ id: string; object_key: string }>(
        `INSERT INTO documents (
           id, original_filename, object_key, bucket_name, file_size_bytes, mime_type,
           uploaded_by, category, approval_status, upload_status, checksum_sha256, etag, verified_at,
           branch, semester, subject_id, subject_name, subject_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'NOTES_POOL', 'APPROVED', 'CONFIRMED', $8, $9, NOW(), $10, $11, $12, $13, $14)
         ON CONFLICT (object_key) DO UPDATE
           SET original_filename = EXCLUDED.original_filename,
               file_size_bytes = CASE WHEN EXCLUDED.file_size_bytes > 0 THEN EXCLUDED.file_size_bytes ELSE documents.file_size_bytes END,
               approval_status = 'APPROVED',
               upload_status = 'CONFIRMED',
               checksum_sha256 = COALESCE(EXCLUDED.checksum_sha256, documents.checksum_sha256),
               etag = COALESCE(EXCLUDED.etag, documents.etag),
               verified_at = COALESCE(documents.verified_at, NOW()),
               branch = EXCLUDED.branch,
               semester = EXCLUDED.semester,
               subject_id = COALESCE(EXCLUDED.subject_id, documents.subject_id),
               subject_name = EXCLUDED.subject_name,
               subject_code = EXCLUDED.subject_code
         RETURNING id, object_key`,
        [
          docId,
          payload.fileName.trim(),
          resolvedObjectKey!,
          env.AWS_S3_BUCKET,
          resolvedBytes,
          s3Meta?.mimeType || 'application/pdf',
          actor.id,
          s3Meta?.checksumSha256 ?? null,
          s3Meta?.etag ?? null,
          payload.branch.trim(),
          payload.semester,
          payload.subjectId ?? null,
          payload.subject.trim(),
          payload.subjectCode.trim().toUpperCase(),
        ]
      );
      docId = upsertDoc.rows[0].id;
      resolvedObjectKey = upsertDoc.rows[0].object_key;
      await client.query(
        `UPDATE pending_upload_intents SET status = 'CONFIRMED' WHERE object_key = $1 AND status = 'PENDING'`,
        [resolvedObjectKey]
      );
    }

    const noteId = `note-${randomUUID()}`;
    const cleanTags = (payload.tags ?? []).map((t) => t.trim()).filter(Boolean);
    const inserted = await client.query<{
      id: string;
      upvotes: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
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
       RETURNING id, upvotes, created_at, updated_at`,
      [
        noteId,
        docId,
        payload.title.trim(),
        payload.summary?.trim() ?? '',
        payload.branch.trim(),
        payload.semester,
        payload.subject.trim(),
        payload.subjectCode.trim().toUpperCase(),
        cleanTags,
      ]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Published notes pool item '${payload.title.trim()}'`,
        target: inserted.rows[0].id,
        category: 'resource',
      },
      client
    );

    const bytes = payload.fileSizeBytes ?? 0;
    const nowIso = toIsoString(inserted.rows[0].created_at) ?? new Date().toISOString();
    return {
      id: inserted.rows[0].id,
      noteId: inserted.rows[0].id,
      documentId: docId,
      title: payload.title.trim(),
      summary: payload.summary?.trim() ?? '',
      branch: payload.branch.trim(),
      semester: payload.semester,
      subjectId: payload.subjectId,
      subject: payload.subject.trim(),
      subjectCode: payload.subjectCode.trim().toUpperCase(),
      tags: cleanTags,
      upvotes: inserted.rows[0].upvotes,
      s3Key: resolvedObjectKey!,
      objectKey: resolvedObjectKey!,
      fileName: payload.fileName.trim(),
      fileSizeBytes: bytes,
      fileSizeLabel: formatFileSizeLabel(bytes),
      approvalStatus: 'APPROVED',
      uploadDate: nowIso,
      uploadedBy: actor.name,
      uploadedById: actor.id,
      createdAt: nowIso,
      updatedAt: toIsoString(inserted.rows[0].updated_at) ?? nowIso,
    };
  });
}

export async function upvoteNotePoolItem(
  noteId: string
): Promise<{ id: string; upvotes: number }> {
  const res = await query<{ id: string; upvotes: number }>(
    `UPDATE notes_pool_items np
     SET upvotes = np.upvotes + 1
     FROM documents d
     WHERE np.id = $1
       AND d.id = np.document_id
       AND d.upload_status = 'CONFIRMED'
       AND d.approval_status = 'APPROVED'
     RETURNING np.id, np.upvotes`,
    [noteId]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Notes pool item not found.');
  }
  return res.rows[0];
}

export async function deleteNotePoolItem(
  actor: AuthenticatedUser,
  noteId: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{
    id: string;
    document_id: string;
    title: string;
    object_key: string;
    bucket_name: string;
    uploaded_by: string | null;
  }>(
    `SELECT np.id, np.document_id, np.title, d.object_key, d.bucket_name, d.uploaded_by
     FROM notes_pool_items np
     JOIN documents d ON d.id = np.document_id
     WHERE np.id = $1
     LIMIT 1`,
    [noteId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Notes pool item not found.');
  }

  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  const isResourceAdmin =
    actor.role === 'ADMIN' && (actor.permissions ?? []).includes('manage_resources');
  const isOwner = Boolean(row.uploaded_by && row.uploaded_by === actor.id);

  if (!isOwner && !isSuperAdmin && !isResourceAdmin) {
    throw new ForbiddenError(
      'Only the uploader or an authorized resource administrator can delete this note.'
    );
  }

  await deleteS3Object({ objectKey: row.object_key, bucketName: row.bucket_name });
  await query('DELETE FROM documents WHERE id = $1', [row.document_id]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted notes pool item '${row.title}'`,
    target: noteId,
    category: 'resource',
  });

  return { deleted: true, id: noteId };
}

export async function getNoteDownloadUrl(
  actor: AuthenticatedUser,
  noteId: string
) {
  const res = await query<{ document_id: string }>(
    'SELECT document_id FROM notes_pool_items WHERE id = $1 LIMIT 1',
    [noteId]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Notes pool item not found.');
  }
  return getFileDownloadUrl(actor, res.rows[0].document_id);
}
