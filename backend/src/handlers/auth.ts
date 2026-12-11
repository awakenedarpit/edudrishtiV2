import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { writeAuditLog } from '../lib/audit';
import { requireAuth } from '../lib/authMiddleware';
import { docClient, ENV } from '../lib/awsClients';
import { badRequest, forbidden, notFound, ok, parseJsonBody, serverError } from '../lib/http';
import type { AuthorizedEvent, StudyMode } from '../types';

const RESTRICTED_PROFILE_FIELDS = [
  'role',
  'branch',
  'semester',
  'status',
  'permissions',
  'memberId',
  'studentId',
  'adminId',
  'email',
  'userId',
  'academicYear',
] as const;

const ALLOWED_STUDY_MODES: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];

interface SelfProfileUpdatePayload {
  bio?: string;
  studyMode?: StudyMode;
  availabilitySlots?: string[];
  subjects?: string[];
  skills?: string[];
  studyPreferences?: string[];
  isTutor?: boolean;
  notificationsEnabled?: boolean;
  emailDigestEnabled?: boolean;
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

    if (method === 'GET' && path.endsWith('/auth/me')) {
      const now = new Date().toISOString();
      await docClient.send(
        new UpdateCommand({
          TableName: ENV.usersTable,
          Key: { userId: auth.user.userId },
          UpdateExpression: 'SET lastLoginAt = :now',
          ExpressionAttributeValues: { ':now': now },
        })
      );

      return ok({
        user: {
          ...auth.user,
          lastLoginAt: now,
        },
      });
    }

    if ((method === 'PUT' || method === 'PATCH') && path.endsWith('/auth/profile')) {
      const rawBody = parseJsonBody<Record<string, unknown>>(event.body);
      if (!rawBody) {
        return badRequest('Invalid or empty JSON request body.');
      }

      // Reject any attempt to tamper with privileged or institution-managed fields
      const attemptedRestricted = RESTRICTED_PROFILE_FIELDS.filter(
        (field) => field in rawBody && rawBody[field] !== undefined
      );
      if (attemptedRestricted.length > 0) {
        return forbidden(
          `Users cannot self-modify institution-managed fields: ${attemptedRestricted.join(', ')}.`
        );
      }

      const payload = rawBody as SelfProfileUpdatePayload;

      if (payload.studyMode !== undefined && !ALLOWED_STUDY_MODES.includes(payload.studyMode)) {
        return badRequest(`studyMode must be one of: ${ALLOWED_STUDY_MODES.join(', ')}.`);
      }

      const updates: string[] = ['updatedAt = :updatedAt'];
      const values: Record<string, unknown> = {
        ':updatedAt': new Date().toISOString(),
      };

      const stringArrayFields: Array<keyof SelfProfileUpdatePayload> = [
        'availabilitySlots',
        'subjects',
        'skills',
        'studyPreferences',
      ];
      for (const field of stringArrayFields) {
        if (payload[field] !== undefined) {
          if (!Array.isArray(payload[field])) {
            return badRequest(`${field} must be an array of strings.`);
          }
          updates.push(`${field} = :${field}`);
          values[`:${field}`] = (payload[field] as unknown[]).map((v) => String(v).trim()).filter(Boolean);
        }
      }

      if (payload.bio !== undefined) {
        updates.push('bio = :bio');
        values[':bio'] = String(payload.bio).slice(0, 1000);
      }
      if (payload.studyMode !== undefined) {
        updates.push('studyMode = :studyMode');
        values[':studyMode'] = payload.studyMode;
      }
      if (payload.isTutor !== undefined) {
        updates.push('isTutor = :isTutor');
        values[':isTutor'] = Boolean(payload.isTutor);
      }
      if (payload.notificationsEnabled !== undefined) {
        updates.push('notificationsEnabled = :notificationsEnabled');
        values[':notificationsEnabled'] = Boolean(payload.notificationsEnabled);
      }
      if (payload.emailDigestEnabled !== undefined) {
        updates.push('emailDigestEnabled = :emailDigestEnabled');
        values[':emailDigestEnabled'] = Boolean(payload.emailDigestEnabled);
      }

      const res = await docClient.send(
        new UpdateCommand({
          TableName: ENV.usersTable,
          Key: { userId: auth.user.userId },
          UpdateExpression: `SET ${updates.join(', ')}`,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        })
      );

      await writeAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Updated personal profile preferences',
        target: auth.user.email,
        category: 'auth',
      });

      return ok({ user: res.Attributes });
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
