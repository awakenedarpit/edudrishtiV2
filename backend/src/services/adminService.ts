import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  DeliveryMediumType,
} from '@aws-sdk/client-cognito-identity-provider';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import { invalidateAuthUserCache, type AuthenticatedUser } from '../middleware/auth';
import type { AccountStatus, AdminPermission, UserRole } from '../types';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import { logger } from '../utils/logger';
import {
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_ADMIN_PERMISSIONS,
  PUBLIC_USER_COLUMNS,
  generateTemporaryPassword,
  getInitials,
  hashPassword,
  isStrongPassword,
  mapDbUserToPublic,
  toIsoString,
  writeAuditLog,
  type DbUserRow,
} from './common';

let cognitoClientInstance: CognitoIdentityProviderClient | null = null;
function getCognitoClient(): CognitoIdentityProviderClient {
  if (!cognitoClientInstance) {
    cognitoClientInstance = new CognitoIdentityProviderClient({
      region: env.COGNITO_REGION,
    });
  }
  return cognitoClientInstance;
}

async function syncCognitoUserCreate(params: {
  email: string;
  name: string;
  memberId: string;
  role: UserRole;
  tempPassword: string;
}): Promise<string | undefined> {
  if (!env.COGNITO_PROVISIONING_ENABLED) return undefined;

  const client = getCognitoClient();
  const created = await client.send(
    new AdminCreateUserCommand({
      UserPoolId: env.COGNITO_USER_POOL_ID,
      Username: params.email,
      TemporaryPassword: params.tempPassword,
      MessageAction: 'SUPPRESS',
      DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
      UserAttributes: [
        { Name: 'email', Value: params.email },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: params.name },
        { Name: 'custom:role', Value: params.role },
        { Name: 'custom:memberId', Value: params.memberId },
      ],
    })
  );

  await client.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: env.COGNITO_USER_POOL_ID,
      Username: params.email,
      GroupName: params.role,
    })
  );

  return (
    created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
    created.User?.Username
  );
}

async function syncCognitoStatusAndRole(params: {
  email: string;
  previousRole?: UserRole;
  nextRole?: UserRole;
  nextStatus?: AccountStatus;
}): Promise<void> {
  if (!env.COGNITO_PROVISIONING_ENABLED) return;
  const client = getCognitoClient();
  try {
    if (params.previousRole && params.nextRole && params.previousRole !== params.nextRole) {
      await client.send(
        new AdminRemoveUserFromGroupCommand({
          UserPoolId: env.COGNITO_USER_POOL_ID,
          Username: params.email,
          GroupName: params.previousRole,
        })
      );
      await client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: env.COGNITO_USER_POOL_ID,
          Username: params.email,
          GroupName: params.nextRole,
        })
      );
    }

    if (params.nextStatus === 'INACTIVE') {
      await client.send(
        new AdminDisableUserCommand({
          UserPoolId: env.COGNITO_USER_POOL_ID,
          Username: params.email,
        })
      );
    } else if (params.nextStatus === 'ACTIVE') {
      await client.send(
        new AdminEnableUserCommand({
          UserPoolId: env.COGNITO_USER_POOL_ID,
          Username: params.email,
        })
      );
    }
  } catch (err) {
    logger.warn('COGNITO_SYNC_WARN', 'Cognito sync warning during user update', {
      meta: { error: err instanceof Error ? err.message : String(err) },
    });
  }
}

export async function listUsers(
  actor: AuthenticatedUser,
  filters: {
    role?: UserRole;
    status?: AccountStatus;
    search?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ users: AuthenticatedUser[]; total: number }> {
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (actor.role === 'ADMIN') {
    // Portal Admin may only list student accounts
    if (filters.role && filters.role !== 'STUDENT') {
      return { users: [], total: 0 };
    }
    conditions.push(`role = 'STUDENT'`);
  } else if (filters.role) {
    values.push(filters.role);
    conditions.push(`role = $${values.length}`);
  }

  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }

  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(name ILIKE $${idx} OR email ILIKE $${idx} OR member_id ILIKE $${idx} OR COALESCE(branch, '') ILIKE $${idx})`
    );
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::TEXT AS count FROM users ${whereSql}`,
    values
  );
  const total = Number.parseInt(countRes.rows[0]?.count || '0', 10);

  const limit = filters.limit ?? 100;
  const offset = filters.offset ?? 0;
  const listValues = [...values, limit, offset];

  const rowsRes = await query<DbUserRow>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    users: rowsRes.rows.map(mapDbUserToPublic),
    total,
  };
}

export async function getUserById(
  actor: AuthenticatedUser,
  userId: string
): Promise<AuthenticatedUser> {
  const res = await query<DbUserRow>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('User account not found.', 'NOT_FOUND');
  }

  if (actor.role === 'SUPER_ADMIN') {
    return mapDbUserToPublic(row);
  }

  if (actor.role === 'ADMIN') {
    if (row.role === 'STUDENT' || row.id === actor.id) {
      return mapDbUserToPublic(row);
    }
    throw new ForbiddenError(
      'Portal administrators can only view student accounts or their own profile.',
      'FORBIDDEN'
    );
  }

  // STUDENT
  if (row.id === actor.id) {
    return mapDbUserToPublic(row);
  }
  throw new ForbiddenError(
    'You are only authorized to view your own user profile.',
    'FORBIDDEN'
  );
}

export async function updateUserStatus(
  actor: AuthenticatedUser,
  userId: string,
  status: AccountStatus
): Promise<{ user: AuthenticatedUser }> {
  const targetRes = await query<{ id: string; role: UserRole }>(
    `SELECT id, role FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const target = targetRes.rows[0];
  if (!target) {
    throw new NotFoundError('User account not found.', 'NOT_FOUND');
  }

  if (target.role === 'STUDENT') {
    const result = await updateStudent({
      actor,
      userId,
      payload: { status },
    });
    return { user: result.student };
  }

  // ADMIN or SUPER_ADMIN target
  if (actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError(
      'Only a SUPER_ADMIN can update administrator account status.',
      'FORBIDDEN'
    );
  }

  const result = await updateAdmin({
    actor,
    userId,
    payload: { status },
  });
  return { user: result.admin };
}

export async function listStudents(filters: {
  branch?: string;
  semester?: number;
  status?: AccountStatus;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ students: AuthenticatedUser[]; total: number }> {
  const conditions: string[] = [`role = 'STUDENT'`];
  const values: unknown[] = [];

  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(branch) = LOWER($${values.length})`);
  }
  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`semester = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(name ILIKE $${idx} OR email ILIKE $${idx} OR member_id ILIKE $${idx} OR COALESCE(branch, '') ILIKE $${idx})`
    );
  }

  const whereSql = conditions.join(' AND ');
  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::TEXT AS count FROM users WHERE ${whereSql}`,
    values
  );
  const total = Number.parseInt(countRes.rows[0]?.count || '0', 10);

  const limit = filters.limit ?? 100;
  const offset = filters.offset ?? 0;
  const listValues = [...values, limit, offset];

  const rowsRes = await query<DbUserRow>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues
  );

  return {
    students: rowsRes.rows.map(mapDbUserToPublic),
    total,
  };
}

export async function createStudent(params: {
  actor: AuthenticatedUser;
  payload: {
    name: string;
    email: string;
    memberId?: string;
    studentId?: string;
    branch: string;
    semester: number;
    academicYear?: string;
    status?: AccountStatus;
    tempPassword?: string;
    temporaryPassword?: string;
    role?: string;
  };
}): Promise<{ student: AuthenticatedUser; inviteSent: boolean; message: string }> {
  if (params.payload.role && params.payload.role.toUpperCase() !== 'STUDENT') {
    throw new ForbiddenError(
      'Cannot assign administrative roles through student provisioning.',
      'ROLE_ELEVATION_FORBIDDEN'
    );
  }

  const email = params.payload.email.trim().toLowerCase();
  const memberId = (params.payload.memberId || params.payload.studentId || '').trim();
  const rawTempPassword =
    params.payload.tempPassword ||
    params.payload.temporaryPassword ||
    generateTemporaryPassword();

  if (
    (params.payload.tempPassword || params.payload.temporaryPassword) &&
    !isStrongPassword(rawTempPassword)
  ) {
    throw new BadRequestError(
      'Temporary password must be at least 8 characters and include uppercase, lowercase, and a number.',
      'WEAK_PASSWORD'
    );
  }

  const duplicateCheck = await query<{ id: string; email: string; member_id: string }>(
    `SELECT id, email, member_id
     FROM users
     WHERE LOWER(email) = LOWER($1) OR UPPER(member_id) = UPPER($2)
     LIMIT 1`,
    [email, memberId]
  );

  if (duplicateCheck.rows[0]) {
    const existing = duplicateCheck.rows[0];
    if (existing.email.toLowerCase() === email) {
      throw new ConflictError(`A user with email '${email}' already exists.`, 'CONFLICT');
    }
    throw new ConflictError(
      `A user with member ID '${memberId}' already exists.`,
      'CONFLICT'
    );
  }

  const cognitoSub = await syncCognitoUserCreate({
    email,
    name: params.payload.name.trim(),
    memberId,
    role: 'STUDENT',
    tempPassword: rawTempPassword,
  });

  const userId = cognitoSub || randomUUID();
  const passwordHash = hashPassword(rawTempPassword);
  const status: AccountStatus = params.payload.status ?? 'ACTIVE';
  const academicYear = params.payload.academicYear?.trim() || '2025-26';

  const student = await withTransaction(async (client) => {
    const inserted = await client.query<DbUserRow>(
      `INSERT INTO users (
         id, cognito_sub, email, member_id, name, avatar_initials,
         role, status, permissions, branch, semester, academic_year,
         password_hash, must_change_password, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'STUDENT', $7, '{}'::TEXT[], $8, $9, $10, $11, TRUE, $12)
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [
        userId,
        cognitoSub ?? null,
        email,
        memberId,
        params.payload.name.trim(),
        getInitials(params.payload.name),
        status,
        params.payload.branch.trim(),
        params.payload.semester,
        academicYear,
        passwordHash,
        params.actor.id,
      ]
    );

    await writeAuditLog(
      {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: `Provisioned student ${memberId}`,
        target: email,
        category: 'student',
        metadata: {
          branch: params.payload.branch.trim(),
          semester: params.payload.semester,
          status,
        },
      },
      client
    );

    return mapDbUserToPublic(inserted.rows[0]);
  });

  return {
    student,
    inviteSent: false,
    message: `Student account ${memberId} provisioned successfully.`,
  };
}

export async function updateStudent(params: {
  actor: AuthenticatedUser;
  userId: string;
  payload: {
    name?: string;
    branch?: string;
    semester?: number;
    academicYear?: string;
    status?: AccountStatus;
    role?: string;
  };
}): Promise<{ student: AuthenticatedUser }> {
  if (params.payload.role && params.payload.role.toUpperCase() !== 'STUDENT') {
    throw new ForbiddenError(
      'Cannot elevate a student role via the student update endpoint.',
      'ROLE_ELEVATION_FORBIDDEN'
    );
  }

  const existingRes = await query<DbUserRow>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE id = $1 AND role = 'STUDENT'
     LIMIT 1`,
    [params.userId]
  );
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new NotFoundError('Student account not found.', 'NOT_FOUND');
  }

  const nextName = params.payload.name?.trim() || existing.name;
  const nextBranch =
    params.payload.branch !== undefined
      ? params.payload.branch.trim()
      : existing.branch;
  const nextSemester =
    params.payload.semester !== undefined
      ? params.payload.semester
      : existing.semester;
  const nextAcademicYear =
    params.payload.academicYear !== undefined
      ? params.payload.academicYear.trim()
      : existing.academic_year;
  const nextStatus = params.payload.status ?? existing.status;

  const updated = await withTransaction(async (client) => {
    const res = await client.query<DbUserRow>(
      `UPDATE users
       SET name = $1,
           avatar_initials = $2,
           branch = $3,
           semester = $4,
           academic_year = $5,
           status = $6
       WHERE id = $7
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [
        nextName,
        getInitials(nextName),
        nextBranch,
        nextSemester,
        nextAcademicYear,
        nextStatus,
        existing.id,
      ]
    );

    await writeAuditLog(
      {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: `Updated student ${existing.member_id}`,
        target: existing.email,
        category: 'student',
        metadata: {
          status: nextStatus,
          branch: nextBranch,
          semester: nextSemester,
        },
      },
      client
    );

    return mapDbUserToPublic(res.rows[0]);
  });

  if (params.payload.status && params.payload.status !== existing.status) {
    await syncCognitoStatusAndRole({
      email: existing.email,
      nextStatus,
    });
  }

  invalidateAuthUserCache(updated.id);
  return { student: updated };
}

export async function listAdmins(): Promise<{ admins: AuthenticatedUser[] }> {
  const res = await query<DbUserRow>(
    `SELECT ${PUBLIC_USER_COLUMNS}
     FROM users
     WHERE role IN ('ADMIN', 'SUPER_ADMIN')
     ORDER BY created_at DESC`
  );
  return { admins: res.rows.map(mapDbUserToPublic) };
}

function sanitizePermissionsForRole(
  role: 'ADMIN' | 'SUPER_ADMIN',
  requested?: AdminPermission[]
): AdminPermission[] {
  if (role === 'SUPER_ADMIN') {
    return [...ALL_ADMIN_PERMISSIONS];
  }
  const source = requested && requested.length > 0 ? requested : DEFAULT_ADMIN_PERMISSIONS;
  return Array.from(new Set(source.filter((perm) => perm !== 'manage_admins')));
}

export async function createAdmin(params: {
  actor: AuthenticatedUser;
  payload: {
    name: string;
    email: string;
    memberId?: string;
    adminId?: string;
    role?: 'ADMIN' | 'SUPER_ADMIN';
    permissions?: AdminPermission[];
    status?: AccountStatus;
    tempPassword?: string;
    temporaryPassword?: string;
  };
}): Promise<{ admin: AuthenticatedUser }> {
  const email = params.payload.email.trim().toLowerCase();
  const memberId = (params.payload.memberId || params.payload.adminId || '').trim();
  const role: 'ADMIN' | 'SUPER_ADMIN' = params.payload.role ?? 'ADMIN';
  const permissions = sanitizePermissionsForRole(role, params.payload.permissions);
  const status: AccountStatus = params.payload.status ?? 'ACTIVE';
  const rawTempPassword =
    params.payload.tempPassword ||
    params.payload.temporaryPassword ||
    generateTemporaryPassword();

  if (
    (params.payload.tempPassword || params.payload.temporaryPassword) &&
    !isStrongPassword(rawTempPassword)
  ) {
    throw new BadRequestError(
      'Temporary password must be at least 8 characters and include uppercase, lowercase, and a number.',
      'WEAK_PASSWORD'
    );
  }

  const duplicateCheck = await query<{ id: string; email: string; member_id: string }>(
    `SELECT id, email, member_id
     FROM users
     WHERE LOWER(email) = LOWER($1) OR UPPER(member_id) = UPPER($2)
     LIMIT 1`,
    [email, memberId]
  );

  if (duplicateCheck.rows[0]) {
    const existing = duplicateCheck.rows[0];
    if (existing.email.toLowerCase() === email) {
      throw new ConflictError(`A user with email '${email}' already exists.`, 'CONFLICT');
    }
    throw new ConflictError(
      `A user with member ID '${memberId}' already exists.`,
      'CONFLICT'
    );
  }

  const cognitoSub = await syncCognitoUserCreate({
    email,
    name: params.payload.name.trim(),
    memberId,
    role,
    tempPassword: rawTempPassword,
  });

  const userId = cognitoSub || randomUUID();
  const passwordHash = hashPassword(rawTempPassword);

  const admin = await withTransaction(async (client) => {
    const inserted = await client.query<DbUserRow>(
      `INSERT INTO users (
         id, cognito_sub, email, member_id, name, avatar_initials,
         role, status, permissions, password_hash, must_change_password, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11)
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [
        userId,
        cognitoSub ?? null,
        email,
        memberId,
        params.payload.name.trim(),
        getInitials(params.payload.name),
        role,
        status,
        permissions,
        passwordHash,
        params.actor.id,
      ]
    );

    await writeAuditLog(
      {
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: `Created ${role} account (${memberId})`,
        target: email,
        category: 'admin',
        metadata: { role, permissions, status },
      },
      client
    );

    return mapDbUserToPublic(inserted.rows[0]);
  });

  return { admin };
}

export async function updateAdmin(params: {
  actor: AuthenticatedUser;
  userId: string;
  payload: {
    name?: string;
    role?: 'ADMIN' | 'SUPER_ADMIN';
    permissions?: AdminPermission[];
    status?: AccountStatus;
  };
}): Promise<{ admin: AuthenticatedUser }> {
  const { updated, previousRole, existingEmail, nextRole, nextStatus } =
    await withTransaction(async (client) => {
      const targetRes = await client.query<DbUserRow>(
        `SELECT ${PUBLIC_USER_COLUMNS}
         FROM users
         WHERE id = $1 AND role IN ('ADMIN', 'SUPER_ADMIN')
         FOR UPDATE`,
        [params.userId]
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new NotFoundError('Administrator account not found.', 'NOT_FOUND');
      }

      const resolvedRole: 'ADMIN' | 'SUPER_ADMIN' =
        params.payload.role ?? (target.role as 'ADMIN' | 'SUPER_ADMIN');
      const resolvedStatus: AccountStatus = params.payload.status ?? target.status;

      // Last-Super-Admin protection inside transaction
      if (
        target.role === 'SUPER_ADMIN' &&
        target.status === 'ACTIVE' &&
        (resolvedRole !== 'SUPER_ADMIN' || resolvedStatus !== 'ACTIVE')
      ) {
        const superAdminsRes = await client.query<{ id: string }>(
          `SELECT id
           FROM users
           WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'
           FOR UPDATE`
        );
        if (superAdminsRes.rows.length <= 1) {
          throw new ConflictError(
            'Cannot deactivate or demote the last active SUPER_ADMIN.',
            'LAST_SUPER_ADMIN_PROTECTED'
          );
        }
      }

      const nextName = params.payload.name?.trim() || target.name;
      const nextPermissions = sanitizePermissionsForRole(
        resolvedRole,
        params.payload.permissions ??
          ((target.permissions ?? []) as AdminPermission[])
      );

      const res = await client.query<DbUserRow>(
        `UPDATE users
         SET name = $1,
             avatar_initials = $2,
             role = $3,
             permissions = $4,
             status = $5
         WHERE id = $6
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [
          nextName,
          getInitials(nextName),
          resolvedRole,
          nextPermissions,
          resolvedStatus,
          target.id,
        ]
      );

      await writeAuditLog(
        {
          actorId: params.actor.id,
          actorName: params.actor.name,
          actorRole: params.actor.role,
          action: `Updated admin ${target.member_id}`,
          target: target.email,
          category: 'admin',
          metadata: {
            previousRole: target.role,
            nextRole: resolvedRole,
            status: resolvedStatus,
          },
        },
        client
      );

      return {
        updated: mapDbUserToPublic(res.rows[0]),
        previousRole: target.role,
        existingEmail: target.email,
        nextRole: resolvedRole,
        nextStatus: resolvedStatus,
      };
    });

  await syncCognitoStatusAndRole({
    email: existingEmail,
    previousRole,
    nextRole,
    nextStatus,
  });

  invalidateAuthUserCache(updated.id);
  return { admin: updated };
}

export interface AuditLogItemDto {
  id: string;
  logId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  category: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  timestamp: string;
}

export async function listAuditLogs(params: {
  category?: string;
  limit: number;
  offset: number;
}): Promise<{ logs: AuditLogItemDto[]; total: number }> {
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (params.category) {
    values.push(params.category);
    conditions.push(`LOWER(category) = LOWER($${values.length})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::TEXT AS count FROM audit_logs ${whereClause}`,
    values
  );
  const total = Number.parseInt(countRes.rows[0]?.count || '0', 10);

  const queryValues = [...values, params.limit, params.offset];
  const rowsRes = await query<{
    id: string;
    actor_id: string;
    actor_name: string;
    actor_role: string;
    action: string;
    target: string;
    category: string;
    metadata: Record<string, unknown> | null;
    created_at: Date | string;
  }>(
    `SELECT id, actor_id, actor_name, actor_role, action, target, category, metadata, created_at
     FROM audit_logs
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`,
    queryValues
  );

  const logs: AuditLogItemDto[] = rowsRes.rows.map((row) => {
    const ts = toIsoString(row.created_at) ?? new Date().toISOString();
    return {
      id: row.id,
      logId: row.id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actorRole: row.actor_role,
      action: row.action,
      target: row.target,
      category: row.category,
      metadata: row.metadata ?? {},
      createdAt: ts,
      timestamp: ts,
    };
  });

  return { logs, total };
}
