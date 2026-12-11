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
import type { AuthorizedEvent, ResourceType, StudyResourceRecord } from '../types';

export async function handler(
  event: AuthorizedEvent
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const authResult = await requireAuth(event);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;

    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath || event.requestContext.http.path;
    const resourceId = event.pathParameters?.resourceId;

    // Presigned S3 PUT URL for admin resource upload
    if (method === 'POST' && path.endsWith('/resources/upload-url')) {
      const permErr = requirePermission(auth, 'manage_resources');
      if (permErr) return permErr;

      const body = parseJsonBody<{ fileName?: string; contentType?: string }>(event.body);
      if (!body?.fileName) {
        return badRequest('fileName is required.');
      }

      const presigned = await createPresignedUploadUrl({
        folder: 'resources',
        fileName: body.fileName,
        contentType: body.contentType || 'application/pdf',
      });
      return ok(presigned);
    }

    // Presigned S3 GET URL for authenticated student/admin PDF viewing & download
    if (method === 'GET' && resourceId && path.endsWith('/download-url')) {
      const res = await docClient.send(
        new GetCommand({ TableName: ENV.resourcesTable, Key: { resourceId } })
      );
      const item = res.Item as StudyResourceRecord | undefined;
      if (!item) return notFound('Study resource not found.');

      const signed = await createPresignedDownloadUrl(item.s3Key, item.fileName);
      return ok({ ...signed, resourceId: item.resourceId, fileName: item.fileName });
    }

    // List / filter resources (authenticated students & admins)
    if (method === 'GET' && !resourceId) {
      const qs = event.queryStringParameters || {};
      let items: StudyResourceRecord[] = [];

      if (qs.subjectId) {
        const queryRes = await docClient.send(
          new QueryCommand({
            TableName: ENV.resourcesTable,
            IndexName: 'SubjectCreatedIndex',
            KeyConditionExpression: 'subjectId = :sid',
            ExpressionAttributeValues: { ':sid': qs.subjectId },
            ScanIndexForward: false,
          })
        );
        items = (queryRes.Items || []) as StudyResourceRecord[];
      } else {
        const scanRes = await docClient.send(new ScanCommand({ TableName: ENV.resourcesTable }));
        items = (scanRes.Items || []) as StudyResourceRecord[];
      }

      if (qs.branch) {
        const b = qs.branch.toLowerCase();
        items = items.filter(
          (r) => r.branch.toLowerCase() === b || r.branchId.toLowerCase() === b
        );
      }
      if (qs.semester) {
        const semNum = Number(qs.semester);
        items = items.filter((r) => r.semester === semNum);
      }
      if (qs.subject) {
        const sub = qs.subject.toLowerCase();
        items = items.filter(
          (r) =>
            r.subject.toLowerCase().includes(sub) ||
            r.subjectCode.toLowerCase().includes(sub)
        );
      }
      if (qs.resourceType) {
        items = items.filter((r) => r.resourceType === qs.resourceType);
      }
      if (qs.search) {
        const q = qs.search.toLowerCase();
        items = items.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q) ||
            r.subject.toLowerCase().includes(q) ||
            r.subjectCode.toLowerCase().includes(q)
        );
      }

      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return ok({ resources: items, count: items.length });
    }

    // Admin mutations below
    const permErr = requirePermission(auth, 'manage_resources');
    if (permErr) return permErr;

    if (method === 'POST' && !resourceId) {
      const body = parseJsonBody<{
        title?: string;
        description?: string;
        resourceType?: ResourceType;
        branchId?: string;
        branch?: string;
        semester?: number;
        subjectId?: string;
        subject?: string;
        subjectCode?: string;
        s3Key?: string;
        fileName?: string;
        fileSizeBytes?: number;
        fileSizeLabel?: string;
      }>(event.body);

      if (
        !body?.title?.trim() ||
        !body?.branch?.trim() ||
        !Number.isFinite(Number(body?.semester)) ||
        !body?.subject?.trim() ||
        !body?.s3Key?.trim() ||
        !body?.fileName?.trim()
      ) {
        return badRequest(
          'title, branch, semester, subject, s3Key, and fileName are required.'
        );
      }

      const now = new Date().toISOString();
      const id = randomUUID();

      const record: StudyResourceRecord = {
        resourceId: id,
        id,
        title: body.title.trim(),
        description: body.description?.trim() || '',
        resourceType: body.resourceType || 'Notes',
        branchId: body.branchId?.trim() || body.branch.trim(),
        branch: body.branch.trim(),
        semester: Number(body.semester),
        subjectId: body.subjectId?.trim() || body.subjectCode?.trim() || body.subject.trim(),
        subject: body.subject.trim(),
        subjectCode: body.subjectCode?.trim() || '',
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

      await docClient.send(new PutCommand({ TableName: ENV.resourcesTable, Item: record }));
      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: `Published ${record.resourceType}`,
        target: `${record.subject} - ${record.title}`,
        category: 'resource',
        metadata: { resourceId: id, s3Key: record.s3Key },
      });

      return created({ resource: record });
    }

    if ((method === 'PATCH' || method === 'PUT') && resourceId) {
      const existingRes = await docClient.send(
        new GetCommand({ TableName: ENV.resourcesTable, Key: { resourceId } })
      );
      const existing = existingRes.Item as StudyResourceRecord | undefined;
      if (!existing) return notFound('Study resource not found.');

      const body = parseJsonBody<Partial<StudyResourceRecord>>(event.body);
      if (!body) return badRequest('Invalid JSON body.');

      const updated: StudyResourceRecord = {
        ...existing,
        title: body.title?.trim() || existing.title,
        description: body.description !== undefined ? body.description.trim() : existing.description,
        resourceType: body.resourceType || existing.resourceType,
        branchId: body.branchId?.trim() || existing.branchId,
        branch: body.branch?.trim() || existing.branch,
        semester: body.semester !== undefined ? Number(body.semester) : existing.semester,
        subjectId: body.subjectId?.trim() || existing.subjectId,
        subject: body.subject?.trim() || existing.subject,
        subjectCode: body.subjectCode?.trim() ?? existing.subjectCode,
        updatedAt: new Date().toISOString(),
      };

      await docClient.send(new PutCommand({ TableName: ENV.resourcesTable, Item: updated }));
      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Updated study resource metadata',
        target: updated.title,
        category: 'resource',
      });

      return ok({ resource: updated });
    }

    if (method === 'DELETE' && resourceId) {
      const existingRes = await docClient.send(
        new GetCommand({ TableName: ENV.resourcesTable, Key: { resourceId } })
      );
      const existing = existingRes.Item as StudyResourceRecord | undefined;
      if (!existing) return notFound('Study resource not found.');

      await deleteS3ObjectIfPresent(existing.s3Key);
      await docClient.send(
        new DeleteCommand({ TableName: ENV.resourcesTable, Key: { resourceId } })
      );

      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Deleted study resource & S3 object',
        target: existing.title,
        category: 'resource',
        metadata: { resourceId, s3Key: existing.s3Key },
      });

      return ok({ deleted: true, id: resourceId });
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
