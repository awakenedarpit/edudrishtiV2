import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { ENV, s3Client } from './awsClients';

const PRESIGN_EXPIRY_SECONDS = 300;

export function sanitizeFileName(fileName: string): string {
  return fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

export async function createPresignedUploadUrl(params: {
  folder: 'pyqs' | 'resources';
  fileName: string;
  contentType?: string;
}): Promise<{ uploadUrl: string; s3Key: string; expiresIn: number }> {
  const safeName = sanitizeFileName(params.fileName || 'document.pdf');
  const s3Key = `${params.folder}/${new Date().getUTCFullYear()}/${randomUUID()}-${safeName}`;
  const contentType = params.contentType || 'application/pdf';

  const command = new PutObjectCommand({
    Bucket: ENV.documentsBucket,
    Key: s3Key,
    ContentType: contentType,
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  });

  return { uploadUrl, s3Key, expiresIn: PRESIGN_EXPIRY_SECONDS };
}

export async function createPresignedDownloadUrl(
  s3Key: string,
  fileName?: string
): Promise<{ downloadUrl: string; expiresIn: number }> {
  const safeDispositionName = sanitizeFileName(fileName || 'document.pdf');
  const command = new GetObjectCommand({
    Bucket: ENV.documentsBucket,
    Key: s3Key,
    ResponseContentDisposition: `inline; filename="${safeDispositionName}"`,
  });

  const downloadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  });

  return { downloadUrl, expiresIn: PRESIGN_EXPIRY_SECONDS };
}

export async function deleteS3ObjectIfPresent(s3Key?: string): Promise<void> {
  if (!s3Key || !ENV.documentsBucket) return;
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: ENV.documentsBucket,
      Key: s3Key,
    })
  );
}
