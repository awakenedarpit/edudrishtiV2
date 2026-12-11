import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { BadRequestError, ServiceUnavailableError, ValidationError } from '../utils/errors';
import { logger } from '../utils/logger';
import { MAX_FILE_SIZE_BYTES } from '../validators/files';

export type FileCategory =
  | 'pyqs'
  | 'study-resources'
  | 'notes-pool'
  | 'group-attachments';

export type DbDocumentCategory =
  | 'PYQ'
  | 'STUDY_RESOURCE'
  | 'NOTES_POOL'
  | 'GROUP_FILE';

export const CATEGORY_PREFIX_MAP: Record<FileCategory, string> = {
  pyqs: 'pyqs/',
  'study-resources': 'study-resources/',
  'notes-pool': 'notes-pool/',
  'group-attachments': 'group-attachments/',
};

export const CATEGORY_DB_MAP: Record<FileCategory, DbDocumentCategory> = {
  pyqs: 'PYQ',
  'study-resources': 'STUDY_RESOURCE',
  'notes-pool': 'NOTES_POOL',
  'group-attachments': 'GROUP_FILE',
};

const GENERAL_ALLOWED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'image/png',
  'image/jpeg',
]);

const PYQ_ALLOWED_MIME_TYPES = new Set<string>(['application/pdf']);

export const PRESIGN_EXPIRY_SECONDS = 300;

let defaultS3Client: S3Client | null = null;
let injectedTestS3Client: S3Client | null = null;

export function setS3ClientForTests(client: S3Client | null): void {
  injectedTestS3Client = client;
}

export function getS3Client(): S3Client {
  if (injectedTestS3Client) {
    return injectedTestS3Client;
  }
  if (!defaultS3Client) {
    defaultS3Client = new S3Client({ region: env.AWS_REGION });
  }
  return defaultS3Client;
}

function isRealEnvValue(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !trimmed.startsWith('replace-with-');
}

export function hasAwsCredentials(): boolean {
  if (injectedTestS3Client) {
    return true;
  }

  const hasStaticKeys =
    isRealEnvValue(process.env.AWS_ACCESS_KEY_ID) &&
    isRealEnvValue(process.env.AWS_SECRET_ACCESS_KEY);

  const hasIamRoleEnvironment = Boolean(
    process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ||
      process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI ||
      process.env.AWS_WEB_IDENTITY_TOKEN_FILE ||
      process.env.ECS_CONTAINER_METADATA_URI ||
      process.env.ECS_CONTAINER_METADATA_URI_V4 ||
      process.env.AWS_EXECUTION_ENV
  );

  return hasStaticKeys || hasIamRoleEnvironment;
}

export function isS3Configured(): boolean {
  return Boolean(env.AWS_S3_BUCKET && hasAwsCredentials());
}

function assertS3Configured(): void {
  if (!env.AWS_S3_BUCKET || !hasAwsCredentials()) {
    throw new ServiceUnavailableError(
      'AWS S3 credentials are not configured. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (or attach an IAM role) and configure AWS_S3_BUCKET.',
      'S3_NOT_CONFIGURED'
    );
  }
}

export function sanitizeFileName(fileName: string): string {
  const cleaned = fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 120);
  return cleaned || 'document.pdf';
}

export function normalizeMimeType(contentType: string): string {
  return contentType.split(';')[0].trim().toLowerCase();
}

export function isAllowedMimeTypeForCategory(
  category: FileCategory,
  contentType: string
): boolean {
  const normalized = normalizeMimeType(contentType);
  const allowedSet =
    category === 'pyqs'
      ? PYQ_ALLOWED_MIME_TYPES
      : GENERAL_ALLOWED_MIME_TYPES;
  return allowedSet.has(normalized);
}

export function validateFileUploadConstraints(params: {
  category: FileCategory;
  contentType: string;
  fileSizeBytes?: number;
}): { normalizedContentType: string } {
  const normalizedContentType = normalizeMimeType(params.contentType);
  const allowedSet =
    params.category === 'pyqs'
      ? PYQ_ALLOWED_MIME_TYPES
      : GENERAL_ALLOWED_MIME_TYPES;

  if (!allowedSet.has(normalizedContentType)) {
    const allowedList = Array.from(allowedSet).join(', ');
    throw new BadRequestError(
      `Unsupported MIME type '${params.contentType}' for '${params.category}'. Allowed types: ${allowedList}.`,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  if (
    params.fileSizeBytes !== undefined &&
    (!Number.isFinite(params.fileSizeBytes) ||
      params.fileSizeBytes <= 0 ||
      params.fileSizeBytes > MAX_FILE_SIZE_BYTES)
  ) {
    throw new BadRequestError(
      `File size must be between 1 byte and ${MAX_FILE_SIZE_BYTES} bytes (25 MB).`,
      'FILE_TOO_LARGE'
    );
  }

  return { normalizedContentType };
}

export function buildObjectKey(params: {
  category: FileCategory;
  fileName: string;
  academicYear?: string;
  branch?: string;
  groupId?: string;
}): string {
  const safeName = sanitizeFileName(params.fileName);

  if (params.category === 'group-attachments') {
    const safeGroupId = params.groupId
      ?.trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 80);
    if (!safeGroupId) {
      throw new ValidationError(
        'groupId is required when category is group-attachments.',
        { field: 'groupId' }
      );
    }
    return `group-attachments/${safeGroupId}/${randomUUID()}-${safeName}`;
  }

  const prefix = CATEGORY_PREFIX_MAP[params.category];
  const yearSegment = (params.academicYear || String(new Date().getUTCFullYear()))
    .replace(/[^a-zA-Z0-9_-]+/g, '')
    .slice(0, 20);
  const branchSegment = params.branch
    ? params.branch
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]+/g, '')
        .slice(0, 24)
    : '';

  const segments = [
    prefix.replace(/\/+$/, ''),
    yearSegment || String(new Date().getUTCFullYear()),
    ...(branchSegment ? [branchSegment] : []),
    `${randomUUID()}-${safeName}`,
  ];
  return segments.join('/');
}

export async function createPresignedUploadUrl(params: {
  category: FileCategory;
  fileName: string;
  contentType: string;
  fileSizeBytes?: number;
  academicYear?: string;
  branch?: string;
  groupId?: string;
  objectKey?: string;
}): Promise<{
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  objectKey: string;
  bucketName: string;
  expiresInSeconds: number;
}> {
  assertS3Configured();
  const { normalizedContentType } = validateFileUploadConstraints({
    category: params.category,
    contentType: params.contentType,
    fileSizeBytes: params.fileSizeBytes,
  });

  const objectKey =
    params.objectKey ||
    buildObjectKey({
      category: params.category,
      fileName: params.fileName,
      academicYear: params.academicYear,
      branch: params.branch,
      groupId: params.groupId,
    });

  const command = new PutObjectCommand({
    Bucket: env.AWS_S3_BUCKET,
    Key: objectKey,
    ContentType: normalizedContentType,
    ServerSideEncryption: 'AES256',
  });

  const uploadUrl = await getSignedUrl(getS3Client(), command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  });

  return {
    uploadUrl,
    uploadHeaders: {
      'Content-Type': normalizedContentType,
      'x-amz-server-side-encryption': 'AES256',
    },
    objectKey,
    bucketName: env.AWS_S3_BUCKET,
    expiresInSeconds: PRESIGN_EXPIRY_SECONDS,
  };
}

export async function createPresignedDownloadUrl(params: {
  objectKey: string;
  bucketName?: string;
  fileName?: string;
}): Promise<{
  downloadUrl: string;
  bucketName: string;
  objectKey: string;
  expiresInSeconds: number;
}> {
  assertS3Configured();
  const bucketName = params.bucketName || env.AWS_S3_BUCKET;
  const safeDispositionName = sanitizeFileName(params.fileName || 'document.pdf');

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: params.objectKey,
    ResponseContentDisposition: `inline; filename="${safeDispositionName}"`,
  });

  const downloadUrl = await getSignedUrl(getS3Client(), command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  });

  return {
    downloadUrl,
    bucketName,
    objectKey: params.objectKey,
    expiresInSeconds: PRESIGN_EXPIRY_SECONDS,
  };
}

export interface HeadS3ObjectResult {
  contentLength: number;
  contentType?: string;
  etag?: string;
  eTag?: string;
  checksumSha256?: string;
  serverSideEncryption?: string;
}

export async function headS3Object(params: {
  objectKey: string;
  bucketName?: string;
}): Promise<HeadS3ObjectResult> {
  assertS3Configured();
  const bucketName = params.bucketName || env.AWS_S3_BUCKET;
  try {
    const res = await getS3Client().send(
      new HeadObjectCommand({
        Bucket: bucketName,
        Key: params.objectKey,
      })
    );

    const checksumSha256 =
      res.ChecksumSHA256 ||
      res.Metadata?.['checksum-sha256'] ||
      res.Metadata?.checksumsha256 ||
      res.Metadata?.sha256 ||
      undefined;

    return {
      contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : 0,
      contentType: res.ContentType,
      etag: res.ETag,
      eTag: res.ETag,
      checksumSha256,
      serverSideEncryption: res.ServerSideEncryption,
    };
  } catch (err) {
    const statusCode =
      (err as { $metadata?: { httpStatusCode?: number }; name?: string })?.$metadata
        ?.httpStatusCode;
    const errName = (err as { name?: string })?.name;
    if (statusCode === 404 || errName === 'NotFound' || errName === 'NoSuchKey') {
      throw new BadRequestError(
        `S3 object '${params.objectKey}' was not found in bucket '${bucketName}'. Upload the file to the presigned PUT URL before confirming.`,
        'S3_OBJECT_NOT_FOUND'
      );
    }
    throw err;
  }
}

export async function deleteS3Object(params: {
  objectKey: string;
  bucketName?: string;
}): Promise<void> {
  assertS3Configured();
  const bucketName = params.bucketName || env.AWS_S3_BUCKET;
  await getS3Client().send(
    new DeleteObjectCommand({
      Bucket: bucketName,
      Key: params.objectKey,
    })
  );
}

export async function safeDeleteS3Object(params: {
  objectKey: string;
  bucketName?: string;
}): Promise<boolean> {
  if (!params.objectKey || !isS3Configured()) {
    return false;
  }
  try {
    await deleteS3Object(params);
    return true;
  } catch (err) {
    logger.warn('S3_DELETE_BEST_EFFORT_FAILED', 'Best-effort S3 delete failed', {
      meta: {
        objectKey: params.objectKey,
        bucketName: params.bucketName || env.AWS_S3_BUCKET,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    return false;
  }
}

export async function deleteS3ObjectsBatch(params: {
  objectKeys: string[];
  bucketName?: string;
}): Promise<{ deletedCount: number; errors: Array<{ key: string; message: string }> }> {
  const uniqueKeys = Array.from(
    new Set(params.objectKeys.map((k) => k.trim()).filter(Boolean))
  );
  if (uniqueKeys.length === 0 || !isS3Configured()) {
    return { deletedCount: 0, errors: [] };
  }

  const bucketName = params.bucketName || env.AWS_S3_BUCKET;
  const errors: Array<{ key: string; message: string }> = [];
  let deletedCount = 0;

  // Single-key optimization uses DeleteObjectCommand cleanly
  if (uniqueKeys.length === 1) {
    const key = uniqueKeys[0];
    try {
      await deleteS3Object({ objectKey: key, bucketName });
      deletedCount = 1;
    } catch (err) {
      errors.push({
        key,
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return { deletedCount, errors };
  }

  const CHUNK_SIZE = 1000;
  for (let i = 0; i < uniqueKeys.length; i += CHUNK_SIZE) {
    const chunk = uniqueKeys.slice(i, i + CHUNK_SIZE);
    try {
      const res = await getS3Client().send(
        new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: {
            Objects: chunk.map((Key) => ({ Key })),
            Quiet: false,
          },
        })
      );
      const chunkErrors = res.Errors ?? [];
      for (const e of chunkErrors) {
        if (e.Key) {
          errors.push({ key: e.Key, message: e.Message || e.Code || 'Delete error' });
        }
      }
      if (Array.isArray(res.Deleted)) {
        deletedCount += res.Deleted.length;
      } else {
        deletedCount += chunk.length - chunkErrors.length;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const key of chunk) {
        errors.push({ key, message: msg });
      }
    }
  }

  return { deletedCount, errors };
}
