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

  if (options.isRead === 'true') {
    conditions.push('is_read = TRUE');
  } else if (options.isRead === 'false' || (options.isRead === undefined && options.unreadOnly === true)) {
    conditions.push('is_read = FALSE');
  }

  const normalizedType = options.type?.trim();
  if (normalizedType && normalizedType.toUpperCase() !== 'ALL') {
    values.push(normalizedType);
    conditions.push(`type = $${values.length}`);
  }

  const whereClause = conditions.join(' AND ');
  const limitParamIdx = values.length + 1;
  const offsetParamIdx = values.length + 2;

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
    query<{ count: string }>(
      'SELECT COUNT(*)::TEXT AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
      [actor.id]
    ),
  ]);

  const items = rowsRes.rows.map(mapNotificationRow);
  const total = Number.parseInt(totalRes.rows[0]?.count || '0', 10);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const unreadCount = Number.parseInt(unreadRes.rows[0]?.count || '0', 10);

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
