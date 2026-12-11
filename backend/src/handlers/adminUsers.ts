import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
  DeliveryMediumType,
} from '@aws-sdk/client-cognito-identity-provider';
import { SendEmailCommand } from '@aws-sdk/client-ses';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { randomBytes } from 'node:crypto';
import { writeAuditLog } from '../lib/audit';
import { requireAuth, requirePermission, requireRole } from '../lib/authMiddleware';
import { cognitoClient, docClient, ENV, sesClient } from '../lib/awsClients';
import {
  badRequest,
  conflict,
  created,
  getInitials,
  notFound,
  ok,
  parseJsonBody,
  serverError,
} from '../lib/http';
import type {
  AccountStatus,
  AdminPermission,
  AuthorizedEvent,
  UserRecord,
  UserRole,
} from '../types';

const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

const DEFAULT_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

function generateTemporaryPassword(): string {
  // Meets Cognito complexity: upper, lower, digit, symbol, >= 12 chars
  const randomPart = randomBytes(6).toString('base64url');
  return `Ed@${randomPart}9!`;
}

function normalizeStatus(raw?: string): AccountStatus | undefined {
  if (!raw) return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'ACTIVE') return 'ACTIVE';
  if (upper === 'INACTIVE') return 'INACTIVE';
  return undefined;
}

async function queryUsersByRole(role: UserRole): Promise<UserRecord[]> {
  const res = await docClient.send(
    new QueryCommand({
      TableName: ENV.usersTable,
      IndexName: 'RoleIndex',
      KeyConditionExpression: '#r = :role',
      ExpressionAttributeNames: { '#r': 'role' },
      ExpressionAttributeValues: { ':role': role },
    })
  );
  return (res.Items || []) as UserRecord[];
}

async function findExistingByEmailOrMemberId(
  email: string,
  memberId: string
): Promise<string | null> {
  const [byEmail, byMember] = await Promise.all([
    docClient.send(
      new QueryCommand({
        TableName: ENV.usersTable,
        IndexName: 'EmailIndex',
        KeyConditionExpression: 'email = :email',
        ExpressionAttributeValues: { ':email': email },
        Limit: 1,
      })
    ),
    docClient.send(
      new QueryCommand({
        TableName: ENV.usersTable,
        IndexName: 'MemberIdIndex',
        KeyConditionExpression: 'memberId = :memberId',
        ExpressionAttributeValues: { ':memberId': memberId },
        Limit: 1,
      })
    ),
  ]);

  if ((byEmail.Items?.length || 0) > 0) {
    return `A user with email '${email}' already exists.`;
  }
  if ((byMember.Items?.length || 0) > 0) {
    return `A user with member ID '${memberId}' already exists.`;
  }
  return null;
}

async function sendStudentInvitationEmail(params: {
  recipientEmail: string;
  studentName: string;
  memberId: string;
  branch: string;
  semester: number;
  temporaryPassword: string;
}): Promise<{ sent: boolean; status: string }> {
  if (!ENV.sesSenderEmail) {
    return {
      sent: false,
      status: 'SES_SENDER_EMAIL is not configured; skipped invitation email.',
    };
  }

  const loginUrl = ENV.appLoginUrl || 'the EduDrishti Student Portal';
  const subject = 'Welcome to EduDrishti — Your Student Account Credentials';
  const textBody = [
    `Hello ${params.studentName},`,
    '',
    'Your institution administrator has provisioned your EduDrishti student account.',
    '',
    `Student ID: ${params.memberId}`,
    `Branch: ${params.branch} (Semester ${params.semester})`,
    `Login Email: ${params.recipientEmail}`,
    `Temporary Password: ${params.temporaryPassword}`,
    '',
    `Sign in at: ${loginUrl}`,
    'You will be required to set a permanent password on your first login.',
    '',
    '— EduDrishti Academic Administration',
  ].join('\n');

  try {
    await sesClient.send(
      new SendEmailCommand({
        Source: ENV.sesSenderEmail,
        Destination: { ToAddresses: [params.recipientEmail] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: {
            Text: { Data: textBody, Charset: 'UTF-8' },
          },
        },
      })
    );
    return { sent: true, status: 'Invitation email sent via Amazon SES.' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SES error';
    console.warn('SES invitation email failed (likely sandbox or unverified recipient):', message);
    return {
      sent: false,
      status: `Account created, but SES email delivery was not completed (${message}). Share temporary password securely.`,
    };
  }
}

async function countActiveSuperAdmins(): Promise<number> {
  const superAdmins = await queryUsersByRole('SUPER_ADMIN');
  return superAdmins.filter((u) => u.status === 'ACTIVE').length;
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
    const targetUserId = event.pathParameters?.userId;

    // -----------------------------------------------------------------------
    // STUDENT MANAGEMENT ROUTES (/admin/students)
    // -----------------------------------------------------------------------
    if (path.includes('/admin/students')) {
      const permErr = requirePermission(auth, 'manage_students');
      if (permErr) return permErr;

      if (method === 'GET' && !targetUserId) {
        const qs = event.queryStringParameters || {};
        let students = await queryUsersByRole('STUDENT');

        if (qs.branch) {
          students = students.filter(
            (s) => s.branch?.toLowerCase() === qs.branch?.toLowerCase()
          );
        }
        if (qs.semester) {
          const semNum = Number(qs.semester);
          students = students.filter((s) => s.semester === semNum);
        }
        if (qs.status) {
          const norm = normalizeStatus(qs.status);
          if (norm) students = students.filter((s) => s.status === norm);
        }
        if (qs.search) {
          const q = qs.search.toLowerCase();
          students = students.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              s.email.toLowerCase().includes(q) ||
              s.memberId.toLowerCase().includes(q)
          );
        }

        students.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return ok({ students, count: students.length });
      }

      if (method === 'POST' && !targetUserId) {
        const body = parseJsonBody<{
          name?: string;
          email?: string;
          memberId?: string;
          studentId?: string;
          branch?: string;
          semester?: number;
          academicYear?: string;
          temporaryPassword?: string;
          sendInviteEmail?: boolean;
        }>(event.body);

        if (!body) return badRequest('Invalid JSON body.');

        const name = body.name?.trim();
        const email = body.email?.trim().toLowerCase();
        const memberId = (body.memberId || body.studentId)?.trim();
        const branch = body.branch?.trim();
        const semester = Number(body.semester);
        const academicYear = body.academicYear?.trim() || `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`;

        if (!name || !email || !memberId || !branch || !Number.isFinite(semester)) {
          return badRequest(
            'name, email, memberId (or studentId), branch, and semester are required.'
          );
        }

        const dupErr = await findExistingByEmailOrMemberId(email, memberId);
        if (dupErr) return conflict(dupErr);

        const tempPassword = body.temporaryPassword?.trim() || generateTemporaryPassword();

        // Create user in Cognito (NO plaintext password stored in DynamoDB!)
        const cognitoRes = await cognitoClient.send(
          new AdminCreateUserCommand({
            UserPoolId: ENV.userPoolId,
            Username: email,
            TemporaryPassword: tempPassword,
            MessageAction: body.sendInviteEmail === false ? 'SUPPRESS' : undefined,
            DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
            UserAttributes: [
              { Name: 'email', Value: email },
              { Name: 'email_verified', Value: 'true' },
              { Name: 'name', Value: name },
              { Name: 'custom:role', Value: 'STUDENT' },
              { Name: 'custom:memberId', Value: memberId },
              { Name: 'custom:branch', Value: branch },
            ],
          })
        );

        const cognitoSub =
          cognitoRes.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
          cognitoRes.User?.Username ||
          email;

        await cognitoClient.send(
          new AdminAddUserToGroupCommand({
            UserPoolId: ENV.userPoolId,
            Username: email,
            GroupName: 'STUDENT',
          })
        );

        const now = new Date().toISOString();
        const studentRecord: UserRecord = {
          userId: cognitoSub,
          cognitoSub,
          email,
          name,
          avatarInitials: getInitials(name),
          role: 'STUDENT',
          status: 'ACTIVE',
          memberId,
          branch,
          semester,
          academicYear,
          bio: '',
          subjects: [],
          skills: [],
          studyPreferences: [],
          studyMode: 'Hybrid',
          availabilitySlots: [],
          isTutor: false,
          notificationsEnabled: true,
          emailDigestEnabled: true,
          createdAt: now,
          updatedAt: now,
          createdBy: auth.user.userId,
        };

        await docClient.send(
          new PutCommand({
            TableName: ENV.usersTable,
            Item: studentRecord,
          })
        );

        const emailDelivery =
          body.sendInviteEmail === false
            ? { sent: false, status: 'Email suppressed by administrator request.' }
            : await sendStudentInvitationEmail({
                recipientEmail: email,
                studentName: name,
                memberId,
                branch,
                semester,
                temporaryPassword: tempPassword,
              });

        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Provisioned student account (${memberId})`,
          target: email,
          category: 'student',
          metadata: { branch, semester, emailSent: emailDelivery.sent },
        });

        return created({
          student: studentRecord,
          emailDelivery,
        });
      }

      if ((method === 'PATCH' || method === 'PUT') && targetUserId) {
        const existingRes = await docClient.send(
          new GetCommand({
            TableName: ENV.usersTable,
            Key: { userId: targetUserId },
          })
        );
        const existing = existingRes.Item as UserRecord | undefined;
        if (!existing || existing.role !== 'STUDENT') {
          return notFound('Student account not found.');
        }

        const body = parseJsonBody<{
          name?: string;
          branch?: string;
          semester?: number;
          academicYear?: string;
          memberId?: string;
          status?: string;
        }>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const updates: string[] = ['updatedAt = :updatedAt'];
        const values: Record<string, unknown> = { ':updatedAt': new Date().toISOString() };
        const names: Record<string, string> = {};
        const cognitoAttrs: Array<{ Name: string; Value: string }> = [];

        if (body.name !== undefined) {
          const cleanName = body.name.trim();
          updates.push('#n = :name', 'avatarInitials = :initials');
          names['#n'] = 'name';
          values[':name'] = cleanName;
          values[':initials'] = getInitials(cleanName);
          cognitoAttrs.push({ Name: 'name', Value: cleanName });
        }
        if (body.branch !== undefined) {
          const cleanBranch = body.branch.trim();
          updates.push('branch = :branch');
          values[':branch'] = cleanBranch;
          cognitoAttrs.push({ Name: 'custom:branch', Value: cleanBranch });
        }
        if (body.semester !== undefined) {
          updates.push('semester = :semester');
          values[':semester'] = Number(body.semester);
        }
        if (body.academicYear !== undefined) {
          updates.push('academicYear = :academicYear');
          values[':academicYear'] = body.academicYear.trim();
        }
        if (body.memberId !== undefined) {
          const cleanMember = body.memberId.trim();
          updates.push('memberId = :memberId');
          values[':memberId'] = cleanMember;
          cognitoAttrs.push({ Name: 'custom:memberId', Value: cleanMember });
        }

        const nextStatus = normalizeStatus(body.status);
        if (body.status !== undefined && !nextStatus) {
          return badRequest('status must be ACTIVE or INACTIVE.');
        }
        if (nextStatus && nextStatus !== existing.status) {
          updates.push('#st = :status');
          names['#st'] = 'status';
          values[':status'] = nextStatus;

          if (nextStatus === 'ACTIVE') {
            await cognitoClient.send(
              new AdminEnableUserCommand({
                UserPoolId: ENV.userPoolId,
                Username: existing.email,
              })
            );
          } else {
            await cognitoClient.send(
              new AdminDisableUserCommand({
                UserPoolId: ENV.userPoolId,
                Username: existing.email,
              })
            );
          }
        }

        if (cognitoAttrs.length > 0) {
          await cognitoClient.send(
            new AdminUpdateUserAttributesCommand({
              UserPoolId: ENV.userPoolId,
              Username: existing.email,
              UserAttributes: cognitoAttrs,
            })
          );
        }

        const updatedRes = await docClient.send(
          new UpdateCommand({
            TableName: ENV.usersTable,
            Key: { userId: targetUserId },
            UpdateExpression: `SET ${updates.join(', ')}`,
            ExpressionAttributeValues: values,
            ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
            ReturnValues: 'ALL_NEW',
          })
        );

        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: nextStatus && nextStatus !== existing.status
            ? `Set student account status to ${nextStatus}`
            : 'Updated student account profile',
          target: existing.email,
          category: 'student',
        });

        return ok({ student: updatedRes.Attributes });
      }
    }

    // -----------------------------------------------------------------------
    // ADMIN MANAGEMENT ROUTES (/admin/admins) — SUPER_ADMIN ONLY
    // -----------------------------------------------------------------------
    if (path.includes('/admin/admins')) {
      const roleErr = requireRole(auth, ['SUPER_ADMIN']);
      if (roleErr) return roleErr;
      const permErr = requirePermission(auth, 'manage_admins');
      if (permErr) return permErr;

      if (method === 'GET' && !targetUserId) {
        const [superAdmins, admins] = await Promise.all([
          queryUsersByRole('SUPER_ADMIN'),
          queryUsersByRole('ADMIN'),
        ]);
        const combined = [...superAdmins, ...admins].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        return ok({ admins: combined, count: combined.length });
      }

      if (method === 'POST' && !targetUserId) {
        const body = parseJsonBody<{
          name?: string;
          email?: string;
          memberId?: string;
          adminId?: string;
          role?: 'ADMIN' | 'SUPER_ADMIN';
          permissions?: AdminPermission[];
          temporaryPassword?: string;
        }>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const name = body.name?.trim();
        const email = body.email?.trim().toLowerCase();
        const memberId = (body.memberId || body.adminId)?.trim();
        const role: 'ADMIN' | 'SUPER_ADMIN' =
          body.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
        const permissions =
          role === 'SUPER_ADMIN'
            ? ALL_ADMIN_PERMISSIONS
            : (body.permissions || DEFAULT_ADMIN_PERMISSIONS).filter((p) =>
                ALL_ADMIN_PERMISSIONS.includes(p)
              );

        if (!name || !email || !memberId) {
          return badRequest('name, email, and memberId (or adminId) are required.');
        }

        const dupErr = await findExistingByEmailOrMemberId(email, memberId);
        if (dupErr) return conflict(dupErr);

        const tempPassword = body.temporaryPassword?.trim() || generateTemporaryPassword();

        const cognitoRes = await cognitoClient.send(
          new AdminCreateUserCommand({
            UserPoolId: ENV.userPoolId,
            Username: email,
            TemporaryPassword: tempPassword,
            DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
            UserAttributes: [
              { Name: 'email', Value: email },
              { Name: 'email_verified', Value: 'true' },
              { Name: 'name', Value: name },
              { Name: 'custom:role', Value: role },
              { Name: 'custom:memberId', Value: memberId },
            ],
          })
        );

        const cognitoSub =
          cognitoRes.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
          cognitoRes.User?.Username ||
          email;

        await cognitoClient.send(
          new AdminAddUserToGroupCommand({
            UserPoolId: ENV.userPoolId,
            Username: email,
            GroupName: role,
          })
        );

        const now = new Date().toISOString();
        const adminRecord: UserRecord = {
          userId: cognitoSub,
          cognitoSub,
          email,
          name,
          avatarInitials: getInitials(name),
          role,
          status: 'ACTIVE',
          memberId,
          permissions,
          createdAt: now,
          updatedAt: now,
          createdBy: auth.user.userId,
        };

        await docClient.send(
          new PutCommand({
            TableName: ENV.usersTable,
            Item: adminRecord,
          })
        );

        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Provisioned ${role} account (${memberId})`,
          target: email,
          category: 'admin',
          metadata: { permissions },
        });

        return created({ admin: adminRecord });
      }

      if ((method === 'PATCH' || method === 'PUT') && targetUserId) {
        const existingRes = await docClient.send(
          new GetCommand({
            TableName: ENV.usersTable,
            Key: { userId: targetUserId },
          })
        );
        const existing = existingRes.Item as UserRecord | undefined;
        if (!existing || (existing.role !== 'ADMIN' && existing.role !== 'SUPER_ADMIN')) {
          return notFound('Administrator account not found.');
        }

        const body = parseJsonBody<{
          name?: string;
          role?: 'ADMIN' | 'SUPER_ADMIN';
          permissions?: AdminPermission[];
          status?: string;
        }>(event.body);
        if (!body) return badRequest('Invalid JSON body.');

        const nextStatus = normalizeStatus(body.status);
        if (body.status !== undefined && !nextStatus) {
          return badRequest('status must be ACTIVE or INACTIVE.');
        }

        const nextRole = body.role;
        if (nextRole !== undefined && nextRole !== 'ADMIN' && nextRole !== 'SUPER_ADMIN') {
          return badRequest('role must be ADMIN or SUPER_ADMIN.');
        }

        // Last-Super-Admin protection: never deactivate or demote the sole active SUPER_ADMIN
        const isDemotingSuperAdmin =
          existing.role === 'SUPER_ADMIN' && nextRole !== undefined && nextRole !== 'SUPER_ADMIN';
        const isDeactivatingSuperAdmin =
          existing.role === 'SUPER_ADMIN' &&
          existing.status === 'ACTIVE' &&
          nextStatus === 'INACTIVE';

        if (isDemotingSuperAdmin || isDeactivatingSuperAdmin) {
          const activeSuperCount = await countActiveSuperAdmins();
          if (activeSuperCount <= 1) {
            return conflict(
              'Last-Super-Admin Protection: Cannot deactivate or demote the only active SUPER_ADMIN.'
            );
          }
        }

        const updates: string[] = ['updatedAt = :updatedAt'];
        const values: Record<string, unknown> = { ':updatedAt': new Date().toISOString() };
        const names: Record<string, string> = {};
        const cognitoAttrs: Array<{ Name: string; Value: string }> = [];

        if (body.name !== undefined) {
          const cleanName = body.name.trim();
          updates.push('#n = :name', 'avatarInitials = :initials');
          names['#n'] = 'name';
          values[':name'] = cleanName;
          values[':initials'] = getInitials(cleanName);
          cognitoAttrs.push({ Name: 'name', Value: cleanName });
        }

        if (nextRole && nextRole !== existing.role) {
          updates.push('#r = :role');
          names['#r'] = 'role';
          values[':role'] = nextRole;
          cognitoAttrs.push({ Name: 'custom:role', Value: nextRole });

          await cognitoClient.send(
            new AdminRemoveUserFromGroupCommand({
              UserPoolId: ENV.userPoolId,
              Username: existing.email,
              GroupName: existing.role,
            })
          );
          await cognitoClient.send(
            new AdminAddUserToGroupCommand({
              UserPoolId: ENV.userPoolId,
              Username: existing.email,
              GroupName: nextRole,
            })
          );
        }

        const effectiveRole = nextRole || existing.role;
        if (body.permissions !== undefined || nextRole === 'SUPER_ADMIN') {
          const nextPerms =
            effectiveRole === 'SUPER_ADMIN'
              ? ALL_ADMIN_PERMISSIONS
              : (body.permissions || existing.permissions || DEFAULT_ADMIN_PERMISSIONS).filter((p) =>
                  ALL_ADMIN_PERMISSIONS.includes(p)
                );
          updates.push('permissions = :permissions');
          values[':permissions'] = nextPerms;
        }

        if (nextStatus && nextStatus !== existing.status) {
          updates.push('#st = :status');
          names['#st'] = 'status';
          values[':status'] = nextStatus;

          if (nextStatus === 'ACTIVE') {
            await cognitoClient.send(
              new AdminEnableUserCommand({
                UserPoolId: ENV.userPoolId,
                Username: existing.email,
              })
            );
          } else {
            await cognitoClient.send(
              new AdminDisableUserCommand({
                UserPoolId: ENV.userPoolId,
                Username: existing.email,
              })
            );
          }
        }

        if (cognitoAttrs.length > 0) {
          await cognitoClient.send(
            new AdminUpdateUserAttributesCommand({
              UserPoolId: ENV.userPoolId,
              Username: existing.email,
              UserAttributes: cognitoAttrs,
            })
          );
        }

        const updatedRes = await docClient.send(
          new UpdateCommand({
            TableName: ENV.usersTable,
            Key: { userId: targetUserId },
            UpdateExpression: `SET ${updates.join(', ')}`,
            ExpressionAttributeValues: values,
            ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
            ReturnValues: 'ALL_NEW',
          })
        );

        await writeAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: nextStatus && nextStatus !== existing.status
            ? `Set admin status to ${nextStatus}`
            : `Updated administrator account (${effectiveRole})`,
          target: existing.email,
          category: 'admin',
        });

        return ok({ admin: updatedRes.Attributes });
      }
    }

    return notFound(`Route ${method} ${path} not found.`);
  } catch (err) {
    return serverError(err);
  }
}
