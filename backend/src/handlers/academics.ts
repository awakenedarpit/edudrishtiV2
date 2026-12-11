import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { writeAuditLog } from '../lib/audit';
import { requireAuth, requirePermission } from '../lib/authMiddleware';
import { docClient, ENV } from '../lib/awsClients';
import { badRequest, created, notFound, ok, parseJsonBody, serverError } from '../lib/http';
import type {
  AuthorizedEvent,
  BranchRecord,
  SemesterRecord,
  SubjectRecord,
} from '../types';

type AcademicEntityType = 'BRANCH' | 'SEMESTER' | 'SUBJECT';

async function queryByEntityType<T>(entityType: AcademicEntityType): Promise<T[]> {
  const res = await docClient.send(
    new QueryCommand({
      TableName: ENV.academicsTable,
      KeyConditionExpression: 'entityType = :et',
      ExpressionAttributeValues: { ':et': entityType },
    })
  );
  return (res.Items || []) as T[];
}

export async function handler(
  event: AuthorizedEvent
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const authResult = await requireAuth(event);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;

    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath || event.requestContext.http.path;
    const entityId = event.pathParameters?.id;

    // -----------------------------------------------------------------------
    // BRANCHES
    // -----------------------------------------------------------------------
    if (path.includes('/academics/branches')) {
      if (method === 'GET') {
        const branches = await queryByEntityType<BranchRecord>('BRANCH');
        branches.sort((a, b) => a.code.localeCompare(b.code));
        return ok({ branches });
      }

      const permErr = requirePermission(auth, 'manage_academics');
      if (permErr) return permErr;

      if (method === 'POST' && !entityId) {
        const body = parseJsonBody<{
          code?: string;
          name?: string;
          departmentHead?: string;
          isActive?: boolean;
        }>(event.body);
        if (!body?.code?.trim() || !body?.name?.trim()) {
          return badRequest('Branch code and name are required.');
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const code = body.code.trim().toUpperCase();
        const record: BranchRecord = {
          entityType: 'BRANCH',
          entityId: id,
          id,
          code,
          branchCode: code,
          name: body.name.trim(),
          departmentHead: body.departmentHead?.trim(),
          isActive: body.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: record }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created branch ${code}`,
          target: record.name,
          category: 'academic',
        });

        return created({ branch: record });
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existingRes = await docClient.send(
          new GetCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'BRANCH', entityId },
          })
        );
        const existing = existingRes.Item as BranchRecord | undefined;
        if (!existing) return notFound('Branch not found.');

        const body = parseJsonBody<Partial<BranchRecord>>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const code = body.code ? body.code.trim().toUpperCase() : existing.code;
        const updated: BranchRecord = {
          ...existing,
          code,
          branchCode: code,
          name: body.name?.trim() || existing.name,
          departmentHead:
            body.departmentHead !== undefined ? body.departmentHead.trim() : existing.departmentHead,
          isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
          updatedAt: new Date().toISOString(),
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: updated }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated branch ${updated.code}`,
          target: updated.name,
          category: 'academic',
        });

        return ok({ branch: updated });
      }

      if (method === 'DELETE' && entityId) {
        await docClient.send(
          new DeleteCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'BRANCH', entityId },
          })
        );
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: 'Deleted branch',
          target: entityId,
          category: 'academic',
        });
        return ok({ deleted: true, id: entityId });
      }
    }

    // -----------------------------------------------------------------------
    // SEMESTERS
    // -----------------------------------------------------------------------
    if (path.includes('/academics/semesters')) {
      if (method === 'GET') {
        const semesters = await queryByEntityType<SemesterRecord>('SEMESTER');
        semesters.sort((a, b) => a.number - b.number);
        return ok({ semesters });
      }

      const permErr = requirePermission(auth, 'manage_academics');
      if (permErr) return permErr;

      if (method === 'POST' && !entityId) {
        const body = parseJsonBody<{
          number?: number;
          label?: string;
          academicYear?: string;
          isAvailable?: boolean;
        }>(event.body);
        const semNum = Number(body?.number);
        if (!Number.isFinite(semNum) || semNum < 1 || semNum > 12) {
          return badRequest('Valid semester number (1-12) is required.');
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const record: SemesterRecord = {
          entityType: 'SEMESTER',
          entityId: id,
          id,
          number: semNum,
          label: body?.label?.trim() || `Semester ${semNum}`,
          academicYear: body?.academicYear?.trim() || `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
          isAvailable: body?.isAvailable ?? true,
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: record }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created ${record.label}`,
          target: record.academicYear,
          category: 'academic',
        });

        return created({ semester: record });
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existingRes = await docClient.send(
          new GetCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'SEMESTER', entityId },
          })
        );
        const existing = existingRes.Item as SemesterRecord | undefined;
        if (!existing) return notFound('Semester not found.');

        const body = parseJsonBody<Partial<SemesterRecord>>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const updated: SemesterRecord = {
          ...existing,
          number: body.number !== undefined ? Number(body.number) : existing.number,
          label: body.label?.trim() || existing.label,
          academicYear: body.academicYear?.trim() || existing.academicYear,
          isAvailable:
            body.isAvailable !== undefined ? Boolean(body.isAvailable) : existing.isAvailable,
          updatedAt: new Date().toISOString(),
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: updated }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated ${updated.label}`,
          target: `isAvailable=${updated.isAvailable}`,
          category: 'academic',
        });

        return ok({ semester: updated });
      }

      if (method === 'DELETE' && entityId) {
        await docClient.send(
          new DeleteCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'SEMESTER', entityId },
          })
        );
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: 'Deleted semester',
          target: entityId,
          category: 'academic',
        });
        return ok({ deleted: true, id: entityId });
      }
    }

    // -----------------------------------------------------------------------
    // SUBJECTS
    // -----------------------------------------------------------------------
    if (path.includes('/academics/subjects')) {
      if (method === 'GET') {
        const qs = event.queryStringParameters || {};
        let subjects = await queryByEntityType<SubjectRecord>('SUBJECT');

        if (qs.branchId) {
          subjects = subjects.filter((s) => s.branchId === qs.branchId);
        }
        if (qs.branchCode || qs.branch) {
          const b = (qs.branchCode || qs.branch || '').toLowerCase();
          subjects = subjects.filter(
            (s) => s.branchCode.toLowerCase() === b || s.branchName.toLowerCase() === b
          );
        }
        if (qs.semester) {
          const semNum = Number(qs.semester);
          subjects = subjects.filter((s) => s.semesterNumber === semNum);
        }

        subjects.sort((a, b) => a.code.localeCompare(b.code));
        return ok({ subjects });
      }

      const permErr = requirePermission(auth, 'manage_academics');
      if (permErr) return permErr;

      if (method === 'POST' && !entityId) {
        const body = parseJsonBody<{
          code?: string;
          name?: string;
          branchId?: string;
          branchName?: string;
          branchCode?: string;
          semesterNumber?: number;
          credits?: number;
          description?: string;
        }>(event.body);

        if (
          !body?.code?.trim() ||
          !body?.name?.trim() ||
          !body?.branchId?.trim() ||
          !Number.isFinite(Number(body?.semesterNumber))
        ) {
          return badRequest('code, name, branchId, and semesterNumber are required.');
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const code = body.code.trim().toUpperCase();
        const branchCode = (body.branchCode || body.branchName || body.branchId).trim().toUpperCase();

        const record: SubjectRecord = {
          entityType: 'SUBJECT',
          entityId: id,
          id,
          code,
          branchCode,
          name: body.name.trim(),
          branchId: body.branchId.trim(),
          branchName: body.branchName?.trim() || branchCode,
          semesterNumber: Number(body.semesterNumber),
          credits: Number(body.credits) || 4,
          description: body.description?.trim(),
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: record }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created subject ${code}`,
          target: record.name,
          category: 'academic',
        });

        return created({ subject: record });
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existingRes = await docClient.send(
          new GetCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'SUBJECT', entityId },
          })
        );
        const existing = existingRes.Item as SubjectRecord | undefined;
        if (!existing) return notFound('Subject not found.');

        const body = parseJsonBody<Partial<SubjectRecord>>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const updated: SubjectRecord = {
          ...existing,
          code: body.code ? body.code.trim().toUpperCase() : existing.code,
          name: body.name?.trim() || existing.name,
          branchId: body.branchId?.trim() || existing.branchId,
          branchName: body.branchName?.trim() || existing.branchName,
          branchCode: body.branchCode
            ? body.branchCode.trim().toUpperCase()
            : existing.branchCode,
          semesterNumber:
            body.semesterNumber !== undefined
              ? Number(body.semesterNumber)
              : existing.semesterNumber,
          credits: body.credits !== undefined ? Number(body.credits) : existing.credits,
          description:
            body.description !== undefined ? body.description.trim() : existing.description,
          updatedAt: new Date().toISOString(),
        };

        await docClient.send(new PutCommand({ TableName: ENV.academicsTable, Item: updated }));
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated subject ${updated.code}`,
          target: updated.name,
          category: 'academic',
        });

        return ok({ subject: updated });
      }

      if (method === 'DELETE' && entityId) {
        await docClient.send(
          new DeleteCommand({
            TableName: ENV.academicsTable,
            Key: { entityType: 'SUBJECT', entityId },
          })
        );
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: 'Deleted subject',
          target: entityId,
          category: 'academic',
        });
        return ok({ deleted: true, id: entityId });
      }
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
