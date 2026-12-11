import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import type { AccountStatus, AdminPermission, AuditCategory, StudyMode, UserRole } from '../types';

export type PortalType = 'super_admin' | 'admin' | 'student';

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

export const DEFAULT_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash?: string | null): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = scryptSync(password, salt, expectedBuf.length);
    if (actualBuf.length !== expectedBuf.length) return false;
    return timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function isStrongPassword(password: string): boolean {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

export function generateTemporaryPassword(): string {
  const randomPart = randomBytes(6).toString('base64url');
  return `Ed@${randomPart}9!`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ED';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isRoleAuthorizedForPortal(role: UserRole, portal: PortalType): boolean {
  if (portal === 'super_admin') return role === 'SUPER_ADMIN';
  if (portal === 'admin') return role === 'ADMIN';
  if (portal === 'student') return role === 'STUDENT';
  return false;
}

export function toIsoString(val: Date | string | null | undefined): string | undefined {
  if (!val) return undefined;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export function formatFileSizeLabel(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DbUserRow {
  id: string;
  cognito_sub: string | null;
  email: string;
  member_id: string;
  name: string;
  avatar_initials: string;
  role: UserRole;
  status: AccountStatus;
  permissions: string[] | null;
  branch: string | null;
  semester: number | null;
  academic_year: string | null;
  password_hash?: string | null;
  must_change_password: boolean;
  bio: string | null;
  study_mode: StudyMode | null;
  subjects: string[] | null;
  skills: string[] | null;
  study_preferences: string[] | null;
  availability_slots: string[] | null;
  is_tutor: boolean;
  notifications_enabled: boolean;
  email_digest_enabled: boolean;
  created_by: string | null;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export const PUBLIC_USER_COLUMNS = `
  id, cognito_sub, email, member_id, name, avatar_initials, role, status,
  permissions, branch, semester, academic_year, must_change_password, bio,
  study_mode, subjects, skills, study_preferences, availability_slots,
  is_tutor, notifications_enabled, email_digest_enabled, created_by,
  last_login_at, created_at, updated_at
`;

export const AUTH_USER_COLUMNS = `
  ${PUBLIC_USER_COLUMNS}, password_hash
`;

export function mapDbUserToPublic(row: DbUserRow): AuthenticatedUser {
  return {
    id: row.id,
    userId: row.id,
    cognitoSub: row.cognito_sub ?? undefined,
    email: row.email,
    memberId: row.member_id,
    name: row.name,
    avatarInitials: row.avatar_initials,
    role: row.role,
    status: row.status,
    permissions: (row.permissions ?? []) as AdminPermission[],
    branch: row.branch ?? undefined,
    semester: row.semester ?? undefined,
    academicYear: row.academic_year ?? undefined,
    mustChangePassword: Boolean(row.must_change_password),
    bio: row.bio ?? '',
    studyMode: row.study_mode ?? undefined,
    subjects: row.subjects ?? [],
    skills: row.skills ?? [],
    studyPreferences: row.study_preferences ?? [],
    availabilitySlots: row.availability_slots ?? [],
    isTutor: Boolean(row.is_tutor),
    notificationsEnabled: Boolean(row.notifications_enabled),
    emailDigestEnabled: Boolean(row.email_digest_enabled),
    createdBy: row.created_by ?? undefined,
    lastLoginAt: toIsoString(row.last_login_at),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function writeAuditLog(
  params: {
    actorId: string;
    actorName: string;
    actorRole: UserRole | 'SYSTEM';
    action: string;
    target: string;
    category: AuditCategory;
    metadata?: Record<string, unknown>;
  },
  client?: PoolClient
): Promise<string> {
  const id = randomUUID();
  const executor = client ? client.query.bind(client) : query;
  await executor(
    `INSERT INTO audit_logs (
       id, actor_id, actor_name, actor_role, action, target, category, metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      id,
      params.actorId,
      params.actorName,
      params.actorRole,
      params.action,
      params.target,
      params.category,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
  return id;
}

export type NotificationEventType =
  | 'MATCH_REQUEST_RECEIVED'
  | 'MATCH_REQUEST_ACCEPTED'
  | 'MATCH_REQUEST_DECLINED'
  | 'MATCH_REQUEST_CANCELLED'
  | 'MATCH_REQUEST_EXPIRED'
  | 'COLLABORATION_ACTIVATED'
  | 'SESSION_PROPOSED'
  | 'SESSION_CONFIRMED'
  | 'SESSION_RESCHEDULED'
  | 'SESSION_CANCELLED'
  | 'SESSION_COMPLETED'
  | 'FEEDBACK_RECEIVED'
  | 'GROUP_JOIN_REQUEST'
  | 'GROUP_JOIN_APPROVED'
  | 'GROUP_JOIN_REJECTED'
  | 'PEER_MATCH_REQUEST'
  | 'PEER_MATCH_ACCEPTED'
  | 'PEER_MATCH_CONNECTED'
  | 'TUTORING_REQUEST'
  | 'TUTORING_REQUEST_ACCEPTED'
  | 'TUTORING_REQUEST_DECLINED'
  | 'TUTORING_REQUEST_COMPLETED'
  | 'TUTORING_REQUEST_CANCELLED';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationEventType | (string & {});
  title: string;
  description?: string;
  message?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  dedupKey?: string;
  actionPath?: string;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_NOTIFICATION_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'idtoken',
  'id_token',
  'secret',
  'email',
  'privateemail',
  'private_email',
  'cognitosub',
  'cognito_sub',
]);

function sanitizeMetadataValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadataValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_NOTIFICATION_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = sanitizeMetadataValue(entry, depth + 1);
    }
    return out;
  }
  return value;
}

/** Strips sensitive credentials/emails from notification metadata before storage or serialization. */
export function sanitizeNotificationMetadata(
  metadata: unknown
): Record<string, unknown> | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return undefined;
  }
  return sanitizeMetadataValue(metadata) as Record<string, unknown>;
}

/** Creates a notification idempotently when `dedupKey` is supplied. */
export async function createNotification(
  params: CreateNotificationInput,
  client?: PoolClient
): Promise<string> {
  const id = randomUUID();
  const executor = client ? client.query.bind(client) : query;
  const description = params.description ?? params.message ?? '';
  const message = params.message ?? null;
  const dedupKey = params.dedupKey?.trim() ? params.dedupKey.trim() : null;
  const metadata = sanitizeNotificationMetadata(params.metadata) ?? {};

  const insertRes = await executor<{ id: string }>(
    `INSERT INTO notifications (
       id, user_id, type, title, description, message,
       related_entity_type, related_entity_id, dedup_key, action_path, metadata
     )
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, $5), $7, $8, $9, $10, $11::jsonb)
     ON CONFLICT (user_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      id,
      params.userId,
      params.type,
      params.title,
      description,
      message,
      params.relatedEntityType ?? null,
      params.relatedEntityId ?? null,
      dedupKey,
      params.actionPath ?? null,
      JSON.stringify(metadata),
    ]
  );

  if (insertRes.rows[0]?.id) {
    return insertRes.rows[0].id;
  }

  if (dedupKey) {
    const existingRes = await executor<{ id: string }>(
      `SELECT id
       FROM notifications
       WHERE user_id = $1 AND dedup_key = $2
       LIMIT 1`,
      [params.userId, dedupKey]
    );
    if (existingRes.rows[0]?.id) {
      return existingRes.rows[0].id;
    }
  }

  return id;
}
