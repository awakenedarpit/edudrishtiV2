import { query } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { sanitizeNotificationMetadata, toIsoString } from './common';

export interface NotificationDto {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  description: string;
  actionPath?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  readAt: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationPaginationDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListNotificationsResult {
  items: NotificationDto[];
  notifications: NotificationDto[];
  pagination: NotificationPaginationDto;
  unreadCount: number;
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  description: string;
  message: string | null;
  related_entity_type: string | null;
  related_entity_id: string | null;
  action_path: string | null;
  is_read: boolean;
  read_at: Date | string | null;
  metadata: Record<string, unknown> | null;
  created_at: Date | string;
}

const NOTIFICATION_SELECT_COLUMNS = `
  id,
  user_id,
  type,
  title,
  description,
  message,
  related_entity_type,
  related_entity_id,
  action_path,
  is_read,
  read_at,
  metadata,
  created_at
`;

function mapNotificationRow(row: NotificationRow): NotificationDto {
  const message = row.message ?? row.description ?? '';
  const description = row.description ?? message;
  const relatedEntityType = row.related_entity_type ?? undefined;
  const relatedEntityId = row.related_entity_id ?? undefined;

  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message,
    description,
    actionPath: row.action_path ?? undefined,
    relatedEntityType,
    relatedEntityId,
    entityType: relatedEntityType,
    entityId: relatedEntityId,
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? toIsoString(row.read_at) ?? null : null,
    metadata: sanitizeNotificationMetadata(row.metadata) ?? {},
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
  };
}

async function assertNotificationOwnership(
  notificationId: string
): Promise<never> {
  const ownerRes = await query<{ user_id: string }>(
    'SELECT user_id FROM notifications WHERE id = $1 LIMIT 1',
    [notificationId]
  );

  if (!ownerRes.rows[0]) {
    throw new NotFoundError('Notification not found.');
  }

  throw new ForbiddenError('You do not have permission to access this notification.');
}

/** Lists paginated notifications for the authenticated user with filters and unread count. */
export async function listNotifications(
  actor: AuthenticatedUser,
  options: {
    page?: number;
    limit?: number;
    isRead?: 'all' | 'true' | 'false';
    unreadOnly?: boolean;
    type?: string;
  }
): Promise<ListNotificationsResult> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const offset = (page - 1) * limit;

  const conditions = ['user_id = $1'];
  const values: unknown[] = [actor.id];

  const isUnreadOnlyFilter =
    options.isRead === 'false' ||
    (options.isRead === undefined && options.unreadOnly === true);

  if (options.isRead === 'true') {
    conditions.push('is_read = TRUE');
  } else if (isUnreadOnlyFilter) {
    conditions.push('is_read = FALSE');
  }

  const normalizedType = options.type?.trim();
  const hasTypeFilter = Boolean(normalizedType && normalizedType.toUpperCase() !== 'ALL');
  if (hasTypeFilter && normalizedType) {
    values.push(normalizedType);
    conditions.push(`type = $${values.length}`);
  }

  const whereClause = conditions.join(' AND ');
  const limitParamIdx = values.length + 1;
  const offsetParamIdx = values.length + 2;
  const skipDuplicateUnreadQuery = isUnreadOnlyFilter && !hasTypeFilter;

  const [rowsRes, totalRes, unreadRes] = await Promise.all([
    query<NotificationRow>(
      `SELECT ${NOTIFICATION_SELECT_COLUMNS}
       FROM notifications
       WHERE ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
      [...values, limit, offset]
    ),
    query<{ count: string }>(
      `SELECT COUNT(*)::TEXT AS count
       FROM notifications
       WHERE ${whereClause}`,
      values
    ),
    skipDuplicateUnreadQuery
      ? Promise.resolve(null)
      : query<{ count: string }>(
          'SELECT COUNT(*)::TEXT AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
          [actor.id]
        ),
  ]);

  const items = rowsRes.rows.map(mapNotificationRow);
  const total = Number.parseInt(totalRes.rows[0]?.count || '0', 10);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const unreadCount = skipDuplicateUnreadQuery
    ? total
    : Number.parseInt(unreadRes?.rows[0]?.count || '0', 10);

  return {
    items,
    notifications: items,
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
    unreadCount,
  };
}

/** Returns the unread notification count for the authenticated user. */
export async function getUnreadNotificationCount(
  actor: AuthenticatedUser
): Promise<{ unreadCount: number }> {
  const res = await query<{ count: string }>(
    'SELECT COUNT(*)::TEXT AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [actor.id]
  );

  return {
    unreadCount: Number.parseInt(res.rows[0]?.count || '0', 10),
  };
}

/** Marks a single owned notification as read, throwing 404 or 403 otherwise. */
export async function markNotificationRead(
  actor: AuthenticatedUser,
  notificationId: string
): Promise<NotificationDto> {
  const res = await query<NotificationRow>(
    `UPDATE notifications
     SET is_read = TRUE,
         read_at = COALESCE(read_at, NOW())
     WHERE id = $1 AND user_id = $2
     RETURNING ${NOTIFICATION_SELECT_COLUMNS}`,
    [notificationId, actor.id]
  );

  if (!res.rows[0]) {
    await assertNotificationOwnership(notificationId);
  }

  return mapNotificationRow(res.rows[0]);
}

/** Marks all unread notifications belonging to the authenticated user as read. */
export async function markAllNotificationsRead(
  actor: AuthenticatedUser
): Promise<{ updatedCount: number }> {
  const res = await query(
    `UPDATE notifications
     SET is_read = TRUE,
         read_at = COALESCE(read_at, NOW())
     WHERE user_id = $1 AND is_read = FALSE`,
    [actor.id]
  );

  return { updatedCount: res.rowCount ?? 0 };
}

/** Deletes a single owned notification, throwing 404 or 403 otherwise. */
export async function deleteNotification(
  actor: AuthenticatedUser,
  notificationId: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{ id: string }>(
    `DELETE FROM notifications
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [notificationId, actor.id]
  );

  if (!res.rows[0]) {
    await assertNotificationOwnership(notificationId);
  }

  return { deleted: true, id: res.rows[0].id };
}

export interface NotificationPreferencesDto {
  userId: string;
  peerMatchingEnabled: boolean;
  studyGroupsEnabled: boolean;
  tutoringEnabled: boolean;
  resourcesEnabled: boolean;
  emailEnabled: boolean;
  updatedAt: string;
}

export interface UpdateNotificationPreferencesPatch {
  peerMatchingEnabled?: boolean;
  studyGroupsEnabled?: boolean;
  tutoringEnabled?: boolean;
  resourcesEnabled?: boolean;
  emailEnabled?: boolean;
}

interface NotificationPreferencesRow {
  user_id: string;
  peer_matching_enabled: boolean;
  study_groups_enabled: boolean;
  tutoring_enabled: boolean;
  resources_enabled: boolean;
  email_enabled: boolean;
  updated_at: Date | string;
}

function defaultNotificationPreferences(userId: string): NotificationPreferencesDto {
  return {
    userId,
    peerMatchingEnabled: true,
    studyGroupsEnabled: true,
    tutoringEnabled: true,
    resourcesEnabled: true,
    emailEnabled: false,
    updatedAt: new Date().toISOString(),
  };
}

function mapPreferencesRow(row: NotificationPreferencesRow): NotificationPreferencesDto {
  return {
    userId: row.user_id,
    peerMatchingEnabled: Boolean(row.peer_matching_enabled),
    studyGroupsEnabled: Boolean(row.study_groups_enabled),
    tutoringEnabled: Boolean(row.tutoring_enabled),
    resourcesEnabled: Boolean(row.resources_enabled),
    emailEnabled: Boolean(row.email_enabled),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

/** Reads a user's notification preferences, falling back to safe defaults if no row exists yet. */
export async function getNotificationPreferencesByUserId(
  userId: string
): Promise<NotificationPreferencesDto> {
  const res = await query<NotificationPreferencesRow>(
    `SELECT user_id, peer_matching_enabled, study_groups_enabled, tutoring_enabled,
            resources_enabled, email_enabled, updated_at
     FROM notification_preferences
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );

  if (!res.rows[0]) {
    return defaultNotificationPreferences(userId);
  }

  return mapPreferencesRow(res.rows[0]);
}

/** Returns the authenticated user's notification preferences. */
export async function getNotificationPreferences(
  actor: AuthenticatedUser
): Promise<{ preferences: NotificationPreferencesDto }> {
  const preferences = await getNotificationPreferencesByUserId(actor.id);
  return { preferences };
}

/** Upserts partial notification preference changes and mirrors `email_digest_enabled` on `users`. */
export async function updateNotificationPreferences(
  actor: AuthenticatedUser,
  patch: UpdateNotificationPreferencesPatch
): Promise<{ preferences: NotificationPreferencesDto }> {
  const current = await getNotificationPreferencesByUserId(actor.id);

  const nextPeerMatching = patch.peerMatchingEnabled ?? current.peerMatchingEnabled;
  const nextStudyGroups = patch.studyGroupsEnabled ?? current.studyGroupsEnabled;
  const nextTutoring = patch.tutoringEnabled ?? current.tutoringEnabled;
  const nextResources = patch.resourcesEnabled ?? current.resourcesEnabled;
  const nextEmail = patch.emailEnabled ?? current.emailEnabled;

  const res = await query<NotificationPreferencesRow>(
    `INSERT INTO notification_preferences (
       user_id, peer_matching_enabled, study_groups_enabled, tutoring_enabled,
       resources_enabled, email_enabled, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       peer_matching_enabled = EXCLUDED.peer_matching_enabled,
       study_groups_enabled = EXCLUDED.study_groups_enabled,
       tutoring_enabled = EXCLUDED.tutoring_enabled,
       resources_enabled = EXCLUDED.resources_enabled,
       email_enabled = EXCLUDED.email_enabled,
       updated_at = NOW()
     RETURNING user_id, peer_matching_enabled, study_groups_enabled, tutoring_enabled,
               resources_enabled, email_enabled, updated_at`,
    [
      actor.id,
      nextPeerMatching,
      nextStudyGroups,
      nextTutoring,
      nextResources,
      nextEmail,
    ]
  );

  if (patch.emailEnabled !== undefined) {
    await query(
      `UPDATE users
       SET email_digest_enabled = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [actor.id, nextEmail]
    );
  }

  const preferences = res.rows[0]
    ? mapPreferencesRow(res.rows[0])
    : {
        userId: actor.id,
        peerMatchingEnabled: nextPeerMatching,
        studyGroupsEnabled: nextStudyGroups,
        tutoringEnabled: nextTutoring,
        resourcesEnabled: nextResources,
        emailEnabled: nextEmail,
        updatedAt: new Date().toISOString(),
      };

  return { preferences };
}
