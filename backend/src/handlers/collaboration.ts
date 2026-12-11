import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { writeAuditLog } from '../lib/audit';
import { requireAuth } from '../lib/authMiddleware';
import { docClient, ENV } from '../lib/awsClients';
import {
  badRequest,
  conflict,
  created,
  forbidden,
  notFound,
  ok,
  parseJsonBody,
  serverError,
} from '../lib/http';
import type {
  AuthorizedEvent,
  StudyGroupRecord,
  StudyMode,
  TutoringRequestRecord,
  TutorProfileRecord,
} from '../types';

type CollaborationItemType = 'GROUP' | 'TUTOR' | 'TUTOR_REQUEST';

async function queryByItemType<T>(itemType: CollaborationItemType): Promise<T[]> {
  const res = await docClient.send(
    new QueryCommand({
      TableName: ENV.collaborationTable,
      KeyConditionExpression: 'itemType = :it',
      ExpressionAttributeValues: { ':it': itemType },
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
    const groupId = event.pathParameters?.groupId;
    const requestId = event.pathParameters?.requestId;

    // -----------------------------------------------------------------------
    // STUDY GROUPS (/groups)
    // -----------------------------------------------------------------------
    if (path.includes('/groups')) {
      if (method === 'GET' && !groupId) {
        const qs = event.queryStringParameters || {};
        let groups = await queryByItemType<StudyGroupRecord>('GROUP');

        if (qs.subject) {
          const s = qs.subject.toLowerCase();
          groups = groups.filter((g) => g.subject.toLowerCase().includes(s));
        }
        if (qs.branch) {
          const b = qs.branch.toLowerCase();
          groups = groups.filter((g) => !g.branch || g.branch.toLowerCase() === b);
        }
        if (qs.search) {
          const q = qs.search.toLowerCase();
          groups = groups.filter(
            (g) =>
              g.name.toLowerCase().includes(q) ||
              g.subject.toLowerCase().includes(q) ||
              g.description.toLowerCase().includes(q)
          );
        }

        groups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return ok({ groups, count: groups.length });
      }

      if (method === 'POST' && !groupId) {
        const body = parseJsonBody<{
          name?: string;
          subject?: string;
          branch?: string;
          semester?: number;
          description?: string;
          schedule?: string;
          studyMode?: StudyMode;
          locationOrLink?: string;
          maxMembers?: number;
          tags?: string[];
          nextSession?: string;
        }>(event.body);

        if (!body?.name?.trim() || !body?.subject?.trim()) {
          return badRequest('Group name and subject are required.');
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const group: StudyGroupRecord = {
          itemType: 'GROUP',
          itemId: id,
          id,
          name: body.name.trim(),
          subject: body.subject.trim(),
          branch: body.branch?.trim() || auth.user.branch,
          semester: body.semester !== undefined ? Number(body.semester) : auth.user.semester,
          description: body.description?.trim() || '',
          schedule: body.schedule?.trim() || 'Flexible',
          studyMode: body.studyMode || 'Hybrid',
          locationOrLink: body.locationOrLink?.trim() || 'Campus / Online Link TBD',
          maxMembers: Math.max(2, Math.min(50, Number(body.maxMembers) || 8)),
          memberIds: [auth.user.userId],
          creatorId: auth.user.userId,
          creatorName: auth.user.name,
          tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
          nextSession: body.nextSession?.trim() || 'Upcoming this week',
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(
          new PutCommand({ TableName: ENV.collaborationTable, Item: group })
        );
        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: 'Created study group',
          target: group.name,
          category: 'collaboration',
        });

        return created({ group });
      }

      if (method === 'POST' && groupId && path.endsWith('/join')) {
        const res = await docClient.send(
          new GetCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'GROUP', itemId: groupId },
          })
        );
        const group = res.Item as StudyGroupRecord | undefined;
        if (!group) return notFound('Study group not found.');

        if (group.memberIds.includes(auth.user.userId)) {
          return ok({ group, joined: true });
        }
        if (group.memberIds.length >= group.maxMembers) {
          return conflict('Study group has reached its maximum member capacity.');
        }

        const nextMembers = [...group.memberIds, auth.user.userId];
        const updated = await docClient.send(
          new UpdateCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'GROUP', itemId: groupId },
            UpdateExpression: 'SET memberIds = :m, updatedAt = :u',
            ExpressionAttributeValues: {
              ':m': nextMembers,
              ':u': new Date().toISOString(),
            },
            ReturnValues: 'ALL_NEW',
          })
        );

        return ok({ group: updated.Attributes, joined: true });
      }

      if (method === 'POST' && groupId && path.endsWith('/leave')) {
        const res = await docClient.send(
          new GetCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'GROUP', itemId: groupId },
          })
        );
        const group = res.Item as StudyGroupRecord | undefined;
        if (!group) return notFound('Study group not found.');

        const nextMembers = group.memberIds.filter((id) => id !== auth.user.userId);
        const updated = await docClient.send(
          new UpdateCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'GROUP', itemId: groupId },
            UpdateExpression: 'SET memberIds = :m, updatedAt = :u',
            ExpressionAttributeValues: {
              ':m': nextMembers,
              ':u': new Date().toISOString(),
            },
            ReturnValues: 'ALL_NEW',
          })
        );

        return ok({ group: updated.Attributes, left: true });
      }
    }

    // -----------------------------------------------------------------------
    // PEER TUTORS & REQUESTS (/tutors)
    // -----------------------------------------------------------------------
    if (path.includes('/tutors/requests')) {
      if (method === 'GET' && !requestId) {
        const allRequests = await queryByItemType<TutoringRequestRecord>('TUTOR_REQUEST');
        const isAdmin = auth.user.role === 'ADMIN' || auth.user.role === 'SUPER_ADMIN';
        const visible = isAdmin
          ? allRequests
          : allRequests.filter(
              (r) => r.studentId === auth.user.userId || r.tutorId === auth.user.userId
            );
        visible.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return ok({ requests: visible, count: visible.length });
      }

      if (method === 'POST' && !requestId) {
        const body = parseJsonBody<{
          tutorId?: string;
          subject?: string;
          topic?: string;
          preferredTime?: string;
          note?: string;
        }>(event.body);

        if (!body?.tutorId?.trim() || !body?.subject?.trim() || !body?.topic?.trim()) {
          return badRequest('tutorId, subject, and topic are required.');
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const record: TutoringRequestRecord = {
          itemType: 'TUTOR_REQUEST',
          itemId: id,
          id,
          tutorId: body.tutorId.trim(),
          studentId: auth.user.userId,
          studentName: auth.user.name,
          subject: body.subject.trim(),
          topic: body.topic.trim(),
          preferredTime: body.preferredTime?.trim() || 'Flexible',
          status: 'Pending',
          note: body.note?.trim(),
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(
          new PutCommand({ TableName: ENV.collaborationTable, Item: record })
        );

        return created({ request: record });
      }

      if ((method === 'PATCH' || method === 'PUT') && requestId) {
        const res = await docClient.send(
          new GetCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'TUTOR_REQUEST', itemId: requestId },
          })
        );
        const existing = res.Item as TutoringRequestRecord | undefined;
        if (!existing) return notFound('Tutoring request not found.');

        const isAdmin = auth.user.role === 'ADMIN' || auth.user.role === 'SUPER_ADMIN';
        if (!isAdmin && existing.tutorId !== auth.user.userId) {
          return forbidden('Only the assigned tutor or an admin can respond to this request.');
        }

        const body = parseJsonBody<{ status?: 'Accepted' | 'Declined' }>(event.body);
        if (body?.status !== 'Accepted' && body?.status !== 'Declined') {
          return badRequest("status must be 'Accepted' or 'Declined'.");
        }

        const updated = await docClient.send(
          new UpdateCommand({
            TableName: ENV.collaborationTable,
            Key: { itemType: 'TUTOR_REQUEST', itemId: requestId },
            UpdateExpression: 'SET #st = :st, updatedAt = :u',
            ExpressionAttributeNames: { '#st': 'status' },
            ExpressionAttributeValues: {
              ':st': body.status,
              ':u': new Date().toISOString(),
            },
            ReturnValues: 'ALL_NEW',
          })
        );

        return ok({ request: updated.Attributes });
      }
    }

    if (path.includes('/tutors')) {
      if (method === 'GET') {
        const qs = event.queryStringParameters || {};
        let tutors = await queryByItemType<TutorProfileRecord>('TUTOR');
        if (qs.subject) {
          const s = qs.subject.toLowerCase();
          tutors = tutors.filter((t) =>
            t.subjects.some((sub) => sub.toLowerCase().includes(s))
          );
        }
        return ok({ tutors, count: tutors.length });
      }

      if (method === 'POST') {
        const body = parseJsonBody<{
          subjects?: string[];
          expertise?: string[];
          availability?: string[];
          hourlyNote?: string;
          isAvailable?: boolean;
        }>(event.body);

        const now = new Date().toISOString();
        const tutor: TutorProfileRecord = {
          itemType: 'TUTOR',
          itemId: auth.user.userId,
          id: auth.user.userId,
          studentId: auth.user.userId,
          studentName: auth.user.name,
          branch: auth.user.branch || 'General',
          semester: auth.user.semester || 1,
          subjects: body?.subjects || auth.user.subjects || [],
          expertise: body?.expertise || auth.user.skills || [],
          availability: body?.availability || auth.user.availabilitySlots || [],
          rating: 5.0,
          sessionsCompleted: 0,
          hourlyNote: body?.hourlyNote?.trim() || 'Peer-to-peer academic support',
          isAvailable: body?.isAvailable ?? true,
          createdAt: now,
          updatedAt: now,
        };

        await docClient.send(
          new PutCommand({ TableName: ENV.collaborationTable, Item: tutor })
        );
        return ok({ tutor });
      }
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
