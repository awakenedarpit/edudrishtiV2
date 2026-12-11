import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { writeAuditLog } from '../lib/audit';
import { requireAuth, requirePermission } from '../lib/authMiddleware';
import { docClient, ENV } from '../lib/awsClients';
import {
  badRequest,
  created,
  formatBytesLabel,
  notFound,
  ok,
  parseJsonBody,
  serverError,
} from '../lib/http';
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteS3ObjectIfPresent,
} from '../lib/s3Presign';
import type { AuthorizedEvent, ExamType, PYQRecord } from '../types';

export async function handler(
  event: AuthorizedEvent
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const authResult = await requireAuth(event);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;

    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath || event.requestContext.http.path;
    const pyqId = event.pathParameters?.pyqId;

    // Presigned S3 PUT URL for admin PYQ upload
    if (method === 'POST' && path.endsWith('/pyqs/upload-url')) {
      const permErr = requirePermission(auth, 'manage_pyqs');
      if (permErr) return permErr;

      const body = parseJsonBody<{ fileName?: string; contentType?: string }>(event.body);
      if (!body?.fileName) {
        return badRequest('fileName is required.');
      }
      const presigned = await createPresignedUploadUrl({
        folder: 'pyqs',
        fileName: body.fileName,
        contentType: body.contentType || 'application/pdf',
      });
      return ok(presigned);
    }

    // Presigned S3 GET URL for authenticated student/admin PDF viewing & download
    if (method === 'GET' && pyqId && path.endsWith('/download-url')) {
      const res = await docClient.send(
        new GetCommand({ TableName: ENV.pyqsTable, Key: { pyqId } })
      );
      const item = res.Item as PYQRecord | undefined;
      if (!item) return notFound('PYQ paper not found.');

      const signed = await createPresignedDownloadUrl(item.s3Key, item.fileName);
      return ok({ ...signed, pyqId: item.pyqId, fileName: item.fileName });
    }

    // List / filter PYQs (authenticated students & admins)
    if (method === 'GET' && !pyqId) {
      const qs = event.queryStringParameters || {};
      let items: PYQRecord[] = [];

      if (qs.branchId && qs.semesterId) {
        const branchSem = `${qs.branchId}#${qs.semesterId}`;
        const queryRes = await docClient.send(
          new QueryCommand({
            TableName: ENV.pyqsTable,
            IndexName: 'BranchSemYearIndex',
            KeyConditionExpression: qs.academicYear
              ? 'branchSem = :bs AND academicYear = :ay'
              : 'branchSem = :bs',
            ExpressionAttributeValues: {
              ':bs': branchSem,
              ...(qs.academicYear ? { ':ay': qs.academicYear } : {}),
            },
          })
        );
        items = (queryRes.Items || []) as PYQRecord[];
      } else {
        const scanRes = await docClient.send(new ScanCommand({ TableName: ENV.pyqsTable }));
        items = (scanRes.Items || []) as PYQRecord[];
      }

      if (qs.academicYear) {
        items = items.filter((p) => p.academicYear === qs.academicYear);
      }
      if (qs.branch) {
        const b = qs.branch.toLowerCase();
        items = items.filter(
          (p) => p.branch.toLowerCase() === b || p.branchId.toLowerCase() === b
        );
      }
      if (qs.semester) {
        const semNum = Number(qs.semester);
        items = items.filter((p) => p.semester === semNum);
      }
      if (qs.subject) {
        const sub = qs.subject.toLowerCase();
        items = items.filter(
          (p) =>
            p.subject.toLowerCase().includes(sub) ||
            p.subjectCode.toLowerCase().includes(sub) ||
            p.subjectId.toLowerCase() === sub
        );
      }
      if (qs.examType) {
        items = items.filter((p) => p.examType === qs.examType);
      }
      if (qs.search) {
        const q = qs.search.toLowerCase();
        items = items.filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.subject.toLowerCase().includes(q) ||
            p.subjectCode.toLowerCase().includes(q) ||
            p.fileName.toLowerCase().includes(q)
        );
      }

      items.sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
      return ok({ pyqs: items, count: items.length });
    }

    // Admin mutations below
    const permErr = requirePermission(auth, 'manage_pyqs');
    if (permErr) return permErr;

    if (method === 'POST' && !pyqId) {
      const body = parseJsonBody<{
        title?: string;
        academicYear?: string;
        branchId?: string;
        branch?: string;
        semesterId?: string;
        semester?: number;
        subjectId?: string;
        subject?: string;
        subjectCode?: string;
        examType?: ExamType;
        s3Key?: string;
        fileName?: string;
        fileSizeBytes?: number;
        fileSizeLabel?: string;
      }>(event.body);

      if (
        !body?.title?.trim() ||
        !body?.academicYear?.trim() ||
        !body?.branch?.trim() ||
        !Number.isFinite(Number(body?.semester)) ||
        !body?.subject?.trim() ||
        !body?.s3Key?.trim() ||
        !body?.fileName?.trim()
      ) {
        return badRequest(
          'title, academicYear, branch, semester, subject, s3Key, and fileName are required.'
        );
      }

      const now = new Date().toISOString();
      const id = randomUUID();
      const branchId = body.branchId?.trim() || body.branch.trim();
      const semester = Number(body.semester);
      const semesterId = body.semesterId?.trim() || String(semester);

      const record: PYQRecord = {
        pyqId: id,
        id,
        title: body.title.trim(),
        academicYear: body.academicYear.trim(),
        branchId,
        branch: body.branch.trim(),
        semesterId,
        semester,
        branchSem: `${branchId}#${semesterId}`,
        subjectId: body.subjectId?.trim() || body.subjectCode?.trim() || body.subject.trim(),
        subject: body.subject.trim(),
        subjectCode: body.subjectCode?.trim() || '',
        examType: body.examType || 'End-Semester',
        s3Key: body.s3Key.trim(),
        fileName: body.fileName.trim(),
        fileSizeBytes: body.fileSizeBytes,
        fileSizeLabel: body.fileSizeLabel || formatBytesLabel(body.fileSizeBytes),
        uploadDate: now,
        uploadedBy: auth.user.name,
        uploadedById: auth.user.userId,
        createdAt: now,
        updatedAt: now,
      };

      await docClient.send(new PutCommand({ TableName: ENV.pyqsTable, Item: record }));
      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: `Uploaded PYQ paper (${record.academicYear})`,
        target: `${record.subject} - ${record.title}`,
        category: 'pyq',
        metadata: { pyqId: id, s3Key: record.s3Key },
      });

      return created({ pyq: record });
    }

    if ((method === 'PATCH' || method === 'PUT') && pyqId) {
      const existingRes = await docClient.send(
        new GetCommand({ TableName: ENV.pyqsTable, Key: { pyqId } })
      );
      const existing = existingRes.Item as PYQRecord | undefined;
      if (!existing) return notFound('PYQ paper not found.');

      const body = parseJsonBody<Partial<PYQRecord>>(event.body);
      if (!body) return badRequest('Invalid JSON body.');

      const branchId = body.branchId?.trim() || existing.branchId;
      const semester = body.semester !== undefined ? Number(body.semester) : existing.semester;
      const semesterId = body.semesterId?.trim() || String(semester);

      const updated: PYQRecord = {
        ...existing,
        title: body.title?.trim() || existing.title,
        academicYear: body.academicYear?.trim() || existing.academicYear,
        branchId,
        branch: body.branch?.trim() || existing.branch,
        semesterId,
        semester,
        branchSem: `${branchId}#${semesterId}`,
        subjectId: body.subjectId?.trim() || existing.subjectId,
        subject: body.subject?.trim() || existing.subject,
        subjectCode: body.subjectCode?.trim() ?? existing.subjectCode,
        examType: body.examType || existing.examType,
        updatedAt: new Date().toISOString(),
      };

      await docClient.send(new PutCommand({ TableName: ENV.pyqsTable, Item: updated }));
      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Updated PYQ metadata',
        target: updated.title,
        category: 'pyq',
      });

      return ok({ pyq: updated });
    }

    if (method === 'DELETE' && pyqId) {
      const existingRes = await docClient.send(
        new GetCommand({ TableName: ENV.pyqsTable, Key: { pyqId } })
      );
      const existing = existingRes.Item as PYQRecord | undefined;
      if (!existing) return notFound('PYQ paper not found.');

      await deleteS3ObjectIfPresent(existing.s3Key);
      await docClient.send(new DeleteCommand({ TableName: ENV.pyqsTable, Key: { pyqId } }));

      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Deleted PYQ paper & S3 object',
        target: existing.title,
        category: 'pyq',
        metadata: { pyqId, s3Key: existing.s3Key },
      });

      return ok({ deleted: true, id: pyqId });
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
