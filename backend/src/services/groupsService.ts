import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import type { GroupJoinPolicy, StudyGroupStatus, StudyMode } from '../types';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { logger } from '../utils/logger';
import { createNotification, toIsoString, writeAuditLog } from './common';
import { deleteS3ObjectsBatch, isS3Configured } from './s3Service';

export type GroupScope = 'all' | 'created' | 'joined' | 'my';
export type GroupStatusFilter = StudyGroupStatus | 'ALL';

export interface GroupMemberDto {
  id: string;
  userId: string;
  name: string;
  memberId: string;
  email: string;
  avatarInitials: string;
  branch?: string;
  semester?: number;
  memberRole: 'CREATOR' | 'MODERATOR' | 'MEMBER';
  membershipRole: 'CREATOR' | 'MODERATOR' | 'MEMBER';
  membershipStatus: 'ACTIVE';
  joinedAt: string;
}

export interface GroupJoinRequestDto {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userEmail: string;
  memberId: string;
  branch?: string;
  semester?: number;
  message: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyGroupDto {
  id: string;
  name: string;
  subjectId?: string;
  subject: string;
  subjectName: string;
  description: string;
  schedule: string;
  studyMode: StudyMode;
  locationOrLink: string;
  maxMembers: number;
  status: StudyGroupStatus;
  joinPolicy: GroupJoinPolicy;
  memberIds: string[];
  memberCount: number;
  branch?: string;
  semester?: number;
  tags: string[];
  nextSession: string;
  creatorId?: string;
  creatorName?: string;
  isMember?: boolean;
  myJoinRequestStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  members?: GroupMemberDto[];
  joinRequests?: GroupJoinRequestDto[];
  createdAt: string;
  updatedAt: string;
}

interface RawGroupRow {
  id: string;
  name: string;
  subject_id: string | null;
  subject_name: string;
  description: string | null;
  schedule: string | null;
  study_mode: StudyMode;
  location_or_link: string | null;
  max_members: number;
  status: StudyGroupStatus;
  join_policy: GroupJoinPolicy;
  branch: string | null;
  semester: number | null;
  tags: string[] | null;
  next_session: string | null;
  creator_id: string | null;
  creator_name: string | null;
  member_ids: string[] | null;
  my_join_request_status?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawJoinRequestRow {
  id: string;
  group_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  member_id: string;
  branch: string | null;
  semester: number | null;
  message: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewed_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapGroupRow(row: RawGroupRow, viewerId?: string): StudyGroupDto {
  const memberIds = (row.member_ids ?? []).filter(Boolean);
  return {
    id: row.id,
    name: row.name,
    subjectId: row.subject_id ?? undefined,
    subject: row.subject_name,
    subjectName: row.subject_name,
    description: row.description ?? '',
    schedule: row.schedule ?? '',
    studyMode: row.study_mode,
    locationOrLink: row.location_or_link ?? '',
    maxMembers: row.max_members,
    status: row.status ?? 'ACTIVE',
    joinPolicy: row.join_policy ?? 'OPEN',
    memberIds,
    memberCount: memberIds.length,
    branch: row.branch ?? undefined,
    semester: row.semester ?? undefined,
    tags: row.tags ?? [],
    nextSession: row.next_session ?? '',
    creatorId: row.creator_id ?? undefined,
    creatorName: row.creator_name ?? undefined,
    ...(viewerId ? { isMember: memberIds.includes(viewerId) } : {}),
    ...(row.my_join_request_status
      ? { myJoinRequestStatus: row.my_join_request_status }
      : {}),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapJoinRequestRow(r: RawJoinRequestRow): GroupJoinRequestDto {
  return {
    id: r.id,
    groupId: r.group_id,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email,
    memberId: r.member_id,
    branch: r.branch ?? undefined,
    semester: r.semester ?? undefined,
    message: r.message,
    status: r.status,
    reviewedBy: r.reviewed_by ?? undefined,
    createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
  };
}

function canManageGroup(actor: AuthenticatedUser, creatorId: string | null): boolean {
  if (actor.role === 'SUPER_ADMIN' || actor.role === 'ADMIN') return true;
  return Boolean(creatorId && creatorId === actor.id);
}

async function fetchGroupMembers(
  groupId: string,
  client?: PoolClient
): Promise<GroupMemberDto[]> {
  const exec = client ? client.query.bind(client) : query;
  const membersRes = await exec<{
    id: string;
    user_id: string;
    name: string;
    email: string;
    member_id: string;
    avatar_initials: string;
    branch: string | null;
    semester: number | null;
    member_role: 'CREATOR' | 'MODERATOR' | 'MEMBER';
    joined_at: Date | string;
  }>(
    `SELECT gm.id, gm.user_id, u.name, u.email, u.member_id, u.avatar_initials,
            u.branch, u.semester, gm.member_role, gm.joined_at
     FROM group_memberships gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id = $1
     ORDER BY gm.joined_at ASC`,
    [groupId]
  );

  return membersRes.rows.map((m) => ({
    id: m.id,
    userId: m.user_id,
    name: m.name,
    memberId: m.member_id,
    email: m.email,
    avatarInitials: m.avatar_initials,
    branch: m.branch ?? undefined,
    semester: m.semester ?? undefined,
    memberRole: m.member_role,
    membershipRole: m.member_role,
    membershipStatus: 'ACTIVE',
    joinedAt: toIsoString(m.joined_at) ?? new Date().toISOString(),
  }));
}

async function fetchJoinRequests(
  groupId: string,
  viewerUserId?: string,
  client?: PoolClient
): Promise<GroupJoinRequestDto[]> {
  const exec = client ? client.query.bind(client) : query;
  const params: unknown[] = [groupId];
  const userFilter = viewerUserId
    ? (() => {
        params.push(viewerUserId);
        return `AND gjr.user_id = $${params.length}`;
      })()
    : '';

  const res = await exec<RawJoinRequestRow>(
    `SELECT gjr.id, gjr.group_id, gjr.user_id, u.name AS user_name, u.email AS user_email,
            u.member_id, u.branch, u.semester, gjr.message, gjr.status, gjr.reviewed_by,
            gjr.created_at, gjr.updated_at
     FROM group_join_requests gjr
     JOIN users u ON u.id = gjr.user_id
     WHERE gjr.group_id = $1 ${userFilter}
     ORDER BY gjr.created_at DESC`,
    params
  );

  return res.rows.map(mapJoinRequestRow);
}

async function fetchGroupWithMembers(
  groupId: string,
  viewer?: AuthenticatedUser | string,
  client?: PoolClient
): Promise<StudyGroupDto | null> {
  const exec = client ? client.query.bind(client) : query;
  const viewerId = typeof viewer === 'string' ? viewer : viewer?.id;
  const viewerActor = typeof viewer === 'object' ? viewer : undefined;

  const res = await exec<RawGroupRow>(
    `SELECT sg.*,
            cu.name AS creator_name,
            COALESCE(
              ARRAY_AGG(gm.user_id ORDER BY gm.joined_at ASC)
                FILTER (WHERE gm.user_id IS NOT NULL),
              '{}'::TEXT[]
            ) AS member_ids,
            (
              SELECT gjr.status
              FROM group_join_requests gjr
              WHERE gjr.group_id = sg.id AND gjr.user_id = $2
              LIMIT 1
            ) AS my_join_request_status
     FROM study_groups sg
     LEFT JOIN users cu ON cu.id = sg.creator_id
     LEFT JOIN group_memberships gm ON gm.group_id = sg.id
     WHERE sg.id = $1
     GROUP BY sg.id, cu.name`,
    [groupId, viewerId ?? null]
  );

  const row = res.rows[0];
  if (!row) return null;

  const mapped = mapGroupRow(row, viewerId);
  const canSeeAllRequests = Boolean(
    viewerActor && canManageGroup(viewerActor, row.creator_id)
  );
  const [members, joinRequests] = await Promise.all([
    fetchGroupMembers(groupId, client),
    canSeeAllRequests
      ? fetchJoinRequests(groupId, undefined, client)
      : viewerId
        ? fetchJoinRequests(groupId, viewerId, client)
        : Promise.resolve([]),
  ]);

  mapped.members = members;
  mapped.joinRequests = joinRequests;

  return mapped;
}

export async function listGroups(
  filters: {
    scope?: GroupScope;
    status?: GroupStatusFilter;
    joinPolicy?: GroupJoinPolicy;
    branch?: string;
    semester?: number;
    subject?: string;
    studyMode?: StudyMode;
    search?: string;
    limit?: number;
    offset?: number;
  },
  viewerId: string
): Promise<StudyGroupDto[]> {
  const conditions: string[] = [];
  const values: unknown[] = [viewerId];

  if (filters.scope === 'created') {
    conditions.push('sg.creator_id = $1');
  } else if (filters.scope === 'joined' || filters.scope === 'my') {
    conditions.push(
      'EXISTS (SELECT 1 FROM group_memberships gm_me WHERE gm_me.group_id = sg.id AND gm_me.user_id = $1)'
    );
  }

  const effectiveStatus =
    filters.status ?? (filters.scope === 'created' ? 'ALL' : 'ACTIVE');
  if (effectiveStatus !== 'ALL') {
    values.push(effectiveStatus);
    conditions.push(`sg.status = $${values.length}`);
  }

  if (filters.joinPolicy) {
    values.push(filters.joinPolicy);
    conditions.push(`sg.join_policy = $${values.length}`);
  }

  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(
      `(sg.branch IS NULL OR LOWER(sg.branch) = LOWER($${values.length}))`
    );
  }
  if (filters.semester !== undefined) {
    values.push(filters.semester);
    conditions.push(`(sg.semester IS NULL OR sg.semester = $${values.length})`);
  }
  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    conditions.push(`sg.subject_name ILIKE $${values.length}`);
  }
  if (filters.studyMode) {
    values.push(filters.studyMode);
    conditions.push(`sg.study_mode = $${values.length}`);
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(sg.name ILIKE $${idx} OR sg.subject_name ILIKE $${idx} OR sg.description ILIKE $${idx})`
    );
  }

  const limit = Math.min(100, Math.max(1, Math.floor(filters.limit ?? 50)));
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  values.push(limit, offset);
  const limitIdx = values.length - 1;
  const offsetIdx = values.length;

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query<RawGroupRow>(
    `SELECT sg.*,
            cu.name AS creator_name,
            COALESCE(
              ARRAY_AGG(gm.user_id ORDER BY gm.joined_at ASC)
                FILTER (WHERE gm.user_id IS NOT NULL),
              '{}'::TEXT[]
            ) AS member_ids,
            (
              SELECT gjr.status
              FROM group_join_requests gjr
              WHERE gjr.group_id = sg.id AND gjr.user_id = $1
              LIMIT 1
            ) AS my_join_request_status
     FROM study_groups sg
     LEFT JOIN users cu ON cu.id = sg.creator_id
     LEFT JOIN group_memberships gm ON gm.group_id = sg.id
     ${whereSql}
     GROUP BY sg.id, cu.name
     ORDER BY sg.created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    values
  );

  return res.rows.map((row) => mapGroupRow(row, viewerId));
}

export async function getGroupById(
  groupId: string,
  viewer: AuthenticatedUser | string
): Promise<StudyGroupDto> {
  const group = await fetchGroupWithMembers(groupId, viewer);
  if (!group) {
    throw new NotFoundError('Study group not found.');
  }
  return group;
}

export async function listGroupMembers(groupId: string): Promise<GroupMemberDto[]> {
  const groupRes = await query<{ id: string }>(
    'SELECT id FROM study_groups WHERE id = $1 LIMIT 1',
    [groupId]
  );
  if (!groupRes.rows[0]) {
    throw new NotFoundError('Study group not found.');
  }
  return fetchGroupMembers(groupId);
}

export async function createGroup(
  actor: AuthenticatedUser,
  payload: {
    name: string;
    subject?: string;
    subjectName?: string;
    subjectId?: string;
    branch?: string;
    semester?: number;
    description?: string;
    schedule?: string;
    studyMode?: StudyMode;
    locationOrLink?: string;
    maxMembers?: number;
    joinPolicy?: GroupJoinPolicy;
    status?: StudyGroupStatus;
    tags?: string[];
    nextSession?: string;
  }
): Promise<StudyGroupDto> {
  const groupId = `grp-${randomUUID()}`;
  const membershipId = `gm-${randomUUID()}`;

  return withTransaction(async (client) => {
    let subjectName = (payload.subjectName || payload.subject || '').trim();
    if (!subjectName && payload.subjectId) {
      const subRes = await client.query<{ name: string }>(
        'SELECT name FROM subjects WHERE id = $1 LIMIT 1',
        [payload.subjectId]
      );
      if (!subRes.rows[0]) {
        throw new BadRequestError(
          `Referenced subject '${payload.subjectId}' does not exist.`,
          'SUBJECT_NOT_FOUND'
        );
      }
      subjectName = subRes.rows[0].name;
    }

    await client.query(
      `INSERT INTO study_groups (
         id, name, subject_id, subject_name, description, schedule, study_mode,
         location_or_link, max_members, status, join_policy, branch, semester,
         tags, next_session, creator_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        groupId,
        payload.name.trim(),
        payload.subjectId ?? null,
        subjectName,
        payload.description?.trim() ?? '',
        payload.schedule?.trim() || 'Flexible',
        payload.studyMode ?? 'Hybrid',
        payload.locationOrLink?.trim() || 'Campus / Online Link TBD',
        payload.maxMembers ?? 10,
        payload.status ?? 'ACTIVE',
        payload.joinPolicy ?? 'OPEN',
        payload.branch?.trim() || actor.branch || null,
        payload.semester ?? actor.semester ?? null,
        (payload.tags ?? []).map((t) => t.trim()).filter(Boolean),
        payload.nextSession?.trim() || 'Upcoming this week',
        actor.id,
      ]
    );

    await client.query(
      `INSERT INTO group_memberships (id, group_id, user_id, member_role)
       VALUES ($1, $2, $3, 'CREATOR')`,
      [membershipId, groupId, actor.id]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Created study group '${payload.name.trim()}'`,
        target: groupId,
        category: 'collaboration',
        metadata: {
          joinPolicy: payload.joinPolicy ?? 'OPEN',
          status: payload.status ?? 'ACTIVE',
        },
      },
      client
    );

    const created = await fetchGroupWithMembers(groupId, actor, client);
    return created!;
  });
}

export async function updateGroup(
  actor: AuthenticatedUser,
  groupId: string,
  payload: {
    name?: string;
    subject?: string;
    subjectName?: string;
    subjectId?: string | null;
    branch?: string | null;
    semester?: number | null;
    description?: string;
    schedule?: string;
    studyMode?: StudyMode;
    locationOrLink?: string;
    maxMembers?: number;
    joinPolicy?: GroupJoinPolicy;
    status?: StudyGroupStatus;
    tags?: string[];
    nextSession?: string;
  }
): Promise<StudyGroupDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      creator_id: string | null;
      name: string;
      subject_id: string | null;
      subject_name: string;
      branch: string | null;
      semester: number | null;
      description: string;
      schedule: string;
      study_mode: StudyMode;
      location_or_link: string;
      max_members: number;
      status: StudyGroupStatus;
      join_policy: GroupJoinPolicy;
      tags: string[];
      next_session: string;
    }>('SELECT * FROM study_groups WHERE id = $1 FOR UPDATE', [groupId]);

    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Study group not found.');
    }

    if (!canManageGroup(actor, existing.creator_id)) {
      throw new ForbiddenError(
        'Only the group creator or an administrator can update this study group.'
      );
    }

    if (payload.maxMembers !== undefined) {
      const countRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::TEXT AS count FROM group_memberships WHERE group_id = $1',
        [groupId]
      );
      const currentCount = Number.parseInt(countRes.rows[0]?.count || '0', 10);
      if (payload.maxMembers < currentCount) {
        throw new ValidationError(
          `Cannot reduce maxMembers (${payload.maxMembers}) below current active member count (${currentCount}).`,
          { maxMembers: payload.maxMembers, currentMemberCount: currentCount }
        );
      }
    }

    const nextSubjectName =
      payload.subjectName?.trim() ||
      payload.subject?.trim() ||
      existing.subject_name;

    await client.query(
      `UPDATE study_groups
       SET name = $1,
           subject_id = $2,
           subject_name = $3,
           branch = $4,
           semester = $5,
           description = $6,
           schedule = $7,
           study_mode = $8,
           location_or_link = $9,
           max_members = $10,
           status = $11,
           join_policy = $12,
           tags = $13,
           next_session = $14
       WHERE id = $15`,
      [
        payload.name?.trim() || existing.name,
        payload.subjectId === undefined ? existing.subject_id : payload.subjectId,
        nextSubjectName,
        payload.branch === undefined ? existing.branch : payload.branch,
        payload.semester === undefined ? existing.semester : payload.semester,
        payload.description !== undefined
          ? payload.description.trim()
          : existing.description,
        payload.schedule !== undefined ? payload.schedule.trim() : existing.schedule,
        payload.studyMode ?? existing.study_mode,
        payload.locationOrLink !== undefined
          ? payload.locationOrLink.trim()
          : existing.location_or_link,
        payload.maxMembers ?? existing.max_members,
        payload.status ?? existing.status,
        payload.joinPolicy ?? existing.join_policy,
        payload.tags !== undefined
          ? payload.tags.map((t) => t.trim()).filter(Boolean)
          : existing.tags,
        payload.nextSession !== undefined
          ? payload.nextSession.trim()
          : existing.next_session,
        groupId,
      ]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated study group '${payload.name?.trim() || existing.name}'`,
        target: groupId,
        category: 'collaboration',
      },
      client
    );

    const updated = await fetchGroupWithMembers(groupId, actor, client);
    return updated!;
  });
}

export async function archiveGroup(
  actor: AuthenticatedUser,
  groupId: string
): Promise<{ archived: true; id: string; group: StudyGroupDto }> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      name: string;
      creator_id: string | null;
      status: StudyGroupStatus;
    }>(
      'SELECT id, name, creator_id, status FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Study group not found.');
    }

    if (!canManageGroup(actor, existing.creator_id)) {
      throw new ForbiddenError(
        'Only the group creator or an administrator can archive this study group.'
      );
    }

    if (existing.status !== 'ARCHIVED') {
      await client.query(
        `UPDATE study_groups SET status = 'ARCHIVED' WHERE id = $1`,
        [groupId]
      );

      await writeAuditLog(
        {
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.role,
          action: `Archived study group '${existing.name}'`,
          target: groupId,
          category: 'collaboration',
        },
        client
      );
    }

    const updated = await fetchGroupWithMembers(groupId, actor, client);
    return { archived: true, id: groupId, group: updated! };
  });
}

export async function deleteGroup(
  actor: AuthenticatedUser,
  groupId: string,
  options?: { archive?: boolean }
): Promise<
  | { deleted: true; id: string }
  | { deleted: false; archived: true; id: string; group: StudyGroupDto }
> {
  if (options?.archive) {
    const result = await archiveGroup(actor, groupId);
    return {
      deleted: false,
      archived: true,
      id: groupId,
      group: result.group,
    };
  }

  const s3ObjectsToDelete = await withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      name: string;
      creator_id: string | null;
    }>(
      'SELECT id, name, creator_id FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Study group not found.');
    }

    if (!canManageGroup(actor, existing.creator_id)) {
      throw new ForbiddenError(
        'Only the group creator or an administrator can delete this study group.'
      );
    }

    const docsRes = await client.query<{
      object_key: string;
      bucket_name: string;
    }>(
      `SELECT object_key, bucket_name
       FROM documents
       WHERE group_id = $1 AND category = 'GROUP_FILE'`,
      [groupId]
    );

    const intentsRes = await client.query<{
      object_key: string;
      bucket_name: string;
    }>(
      `SELECT object_key, bucket_name
       FROM pending_upload_intents
       WHERE group_id = $1`,
      [groupId]
    );

    await client.query(
      `DELETE FROM documents WHERE group_id = $1 AND category = 'GROUP_FILE'`,
      [groupId]
    );

    await client.query('DELETE FROM study_groups WHERE id = $1', [groupId]);
    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Deleted study group '${existing.name}'`,
        target: groupId,
        category: 'collaboration',
        metadata: {
          deletedGroupDocumentsCount: docsRes.rows.length,
        },
      },
      client
    );

    return [...docsRes.rows, ...intentsRes.rows];
  });

  if (s3ObjectsToDelete.length > 0 && isS3Configured()) {
    const keysByBucket = new Map<string, string[]>();
    for (const obj of s3ObjectsToDelete) {
      const bucket = obj.bucket_name || env.AWS_S3_BUCKET;
      const list = keysByBucket.get(bucket) ?? [];
      list.push(obj.object_key);
      keysByBucket.set(bucket, list);
    }

    for (const [bucketName, objectKeys] of keysByBucket.entries()) {
      try {
        await deleteS3ObjectsBatch({ objectKeys, bucketName });
      } catch (err) {
        logger.warn(
          'GROUP_DELETE_S3_CLEANUP_FAILED',
          'Best-effort S3 cleanup failed after deleting study group',
          {
            meta: {
              groupId,
              bucketName,
              count: objectKeys.length,
              error: err instanceof Error ? err.message : String(err),
            },
          }
        );
      }
    }
  }

  return { deleted: true, id: groupId };
}

export async function joinGroup(
  actor: AuthenticatedUser,
  groupId: string
): Promise<{ group: StudyGroupDto; joined: true }> {
  return withTransaction(async (client) => {
    const groupRes = await client.query<{
      id: string;
      max_members: number;
      status: StudyGroupStatus;
      join_policy: GroupJoinPolicy;
    }>(
      'SELECT id, max_members, status, join_policy FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const groupRow = groupRes.rows[0];
    if (!groupRow) {
      throw new NotFoundError('Study group not found.');
    }

    if (groupRow.status !== 'ACTIVE') {
      throw new ConflictError(
        'Cannot join an archived study group.',
        'GROUP_ARCHIVED'
      );
    }

    if (groupRow.join_policy !== 'OPEN') {
      throw new ForbiddenError(
        `This study group is restricted. Submit a join request via POST /api/v1/study-groups/${groupId}/join-requests instead.`,
        'RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED'
      );
    }

    const existingMembership = await client.query<{ id: string }>(
      'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [groupId, actor.id]
    );

    if (!existingMembership.rows[0]) {
      const countRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::TEXT AS count FROM group_memberships WHERE group_id = $1',
        [groupId]
      );
      const currentCount = Number.parseInt(countRes.rows[0]?.count || '0', 10);
      if (currentCount >= groupRow.max_members) {
        throw new ConflictError(
          'Study group has reached its maximum member capacity.',
          'GROUP_CAPACITY_REACHED'
        );
      }

      await client.query(
        `INSERT INTO group_memberships (id, group_id, user_id, member_role)
         VALUES ($1, $2, $3, 'MEMBER')
         ON CONFLICT (group_id, user_id) DO NOTHING`,
        [`gm-${randomUUID()}`, groupId, actor.id]
      );

      await client.query(
        `UPDATE group_join_requests
         SET status = 'APPROVED', reviewed_by = $3
         WHERE group_id = $1 AND user_id = $2 AND status = 'PENDING'`,
        [groupId, actor.id, actor.id]
      );
    }

    const group = await fetchGroupWithMembers(groupId, actor, client);
    return { group: group!, joined: true };
  });
}

export async function leaveGroup(
  actor: AuthenticatedUser,
  groupId: string
): Promise<{ group: StudyGroupDto; left: true }> {
  return withTransaction(async (client) => {
    const groupRes = await client.query<{
      id: string;
      creator_id: string | null;
      status: StudyGroupStatus;
    }>(
      'SELECT id, creator_id, status FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const groupRow = groupRes.rows[0];
    if (!groupRow) {
      throw new NotFoundError('Study group not found.');
    }

    if (groupRow.creator_id === actor.id && groupRow.status === 'ACTIVE') {
      const othersRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::TEXT AS count FROM group_memberships WHERE group_id = $1 AND user_id <> $2',
        [groupId, actor.id]
      );
      const otherMembersCount = Number.parseInt(othersRes.rows[0]?.count || '0', 10);
      if (otherMembersCount > 0) {
        throw new BadRequestError(
          'Group creator cannot leave an active group while other active members exist.',
          'CREATOR_CANNOT_LEAVE'
        );
      }
    }

    await client.query(
      'DELETE FROM group_memberships WHERE group_id = $1 AND user_id = $2',
      [groupId, actor.id]
    );

    const group = await fetchGroupWithMembers(groupId, actor, client);
    return { group: group!, left: true };
  });
}

export async function removeGroupMember(
  actor: AuthenticatedUser,
  groupId: string,
  userId: string
): Promise<{
  removed: true;
  groupId: string;
  userId: string;
  group: StudyGroupDto;
}> {
  return withTransaction(async (client) => {
    const groupRes = await client.query<{
      id: string;
      name: string;
      creator_id: string | null;
    }>(
      'SELECT id, name, creator_id FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const groupRow = groupRes.rows[0];
    if (!groupRow) {
      throw new NotFoundError('Study group not found.');
    }

    if (!canManageGroup(actor, groupRow.creator_id)) {
      throw new ForbiddenError(
        'Only the group creator or an administrator can remove members from this study group.'
      );
    }

    if (groupRow.creator_id && groupRow.creator_id === userId) {
      throw new BadRequestError(
        'Cannot remove the group creator from the study group.',
        'CANNOT_REMOVE_CREATOR'
      );
    }

    const membershipRes = await client.query<{
      id: string;
      member_role: string;
    }>(
      'SELECT id, member_role FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [groupId, userId]
    );
    if (!membershipRes.rows[0]) {
      throw new NotFoundError('Member not found in this study group.');
    }

    await client.query(
      'DELETE FROM group_memberships WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Removed member ${userId} from study group '${groupRow.name}'`,
        target: `${groupId}:${userId}`,
        category: 'collaboration',
      },
      client
    );

    const group = await fetchGroupWithMembers(groupId, actor, client);
    return {
      removed: true,
      groupId,
      userId,
      group: group!,
    };
  });
}

export async function listJoinRequests(
  actor: AuthenticatedUser,
  groupId: string
): Promise<GroupJoinRequestDto[]> {
  const groupRes = await query<{ id: string; creator_id: string | null }>(
    'SELECT id, creator_id FROM study_groups WHERE id = $1 LIMIT 1',
    [groupId]
  );
  const group = groupRes.rows[0];
  if (!group) {
    throw new NotFoundError('Study group not found.');
  }
  if (!canManageGroup(actor, group.creator_id)) {
    throw new ForbiddenError(
      'Only the group creator or an administrator can view join requests.'
    );
  }

  return fetchJoinRequests(groupId);
}

export async function createJoinRequest(
  actor: AuthenticatedUser,
  groupId: string,
  message: string
): Promise<GroupJoinRequestDto> {
  return withTransaction(async (client) => {
    const groupRes = await client.query<{
      id: string;
      name: string;
      creator_id: string | null;
      status: StudyGroupStatus;
    }>(
      'SELECT id, name, creator_id, status FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new NotFoundError('Study group not found.');
    }

    if (group.status !== 'ACTIVE') {
      throw new ConflictError(
        'Cannot request to join an archived study group.',
        'GROUP_ARCHIVED'
      );
    }

    const memberCheck = await client.query<{ id: string }>(
      'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [groupId, actor.id]
    );
    if (memberCheck.rows[0]) {
      throw new ConflictError(
        'You are already a member of this study group.',
        'ALREADY_GROUP_MEMBER'
      );
    }

    const existingReqRes = await client.query<{
      id: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
    }>(
      'SELECT id, status FROM group_join_requests WHERE group_id = $1 AND user_id = $2 LIMIT 1',
      [groupId, actor.id]
    );
    if (existingReqRes.rows[0]?.status === 'PENDING') {
      throw new ConflictError(
        'You already have a pending join request for this study group.',
        'JOIN_REQUEST_ALREADY_PENDING'
      );
    }

    const reqId = `gjr-${randomUUID()}`;
    const upsertRes = await client.query<{
      id: string;
      group_id: string;
      user_id: string;
      message: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reviewed_by: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `INSERT INTO group_join_requests (id, group_id, user_id, message, status)
       VALUES ($1, $2, $3, $4, 'PENDING')
       ON CONFLICT (group_id, user_id) DO UPDATE
         SET message = EXCLUDED.message,
             status = 'PENDING',
             reviewed_by = NULL
       RETURNING id, group_id, user_id, message, status, reviewed_by, created_at, updated_at`,
      [reqId, groupId, actor.id, message.trim()]
    );

    if (group.creator_id && group.creator_id !== actor.id) {
      await createNotification(
        {
          userId: group.creator_id,
          type: 'GROUP_JOIN_REQUEST',
          title: `New join request for ${group.name}`,
          description: `${actor.name} requested to join your study group.`,
          actionPath: `/groups/${group.id}`,
        },
        client
      );
    }

    const row = upsertRes.rows[0];
    return {
      id: row.id,
      groupId: row.group_id,
      userId: row.user_id,
      userName: actor.name,
      userEmail: actor.email,
      memberId: actor.memberId,
      branch: actor.branch,
      semester: actor.semester,
      message: row.message,
      status: row.status,
      reviewedBy: row.reviewed_by ?? undefined,
      createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
      updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
    };
  });
}

export async function reviewJoinRequest(
  actor: AuthenticatedUser,
  groupId: string,
  requestId: string,
  status: 'APPROVED' | 'REJECTED'
): Promise<{ joinRequest: GroupJoinRequestDto; group: StudyGroupDto }> {
  return withTransaction(async (client) => {
    const groupRes = await client.query<{
      id: string;
      name: string;
      creator_id: string | null;
      max_members: number;
      status: StudyGroupStatus;
    }>(
      'SELECT id, name, creator_id, max_members, status FROM study_groups WHERE id = $1 FOR UPDATE',
      [groupId]
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new NotFoundError('Study group not found.');
    }
    if (!canManageGroup(actor, group.creator_id)) {
      throw new ForbiddenError(
        'Only the group creator or an administrator can review join requests.'
      );
    }

    const reqRes = await client.query<{
      id: string;
      group_id: string;
      user_id: string;
      message: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      created_at: Date | string;
    }>(
      'SELECT id, group_id, user_id, message, status, created_at FROM group_join_requests WHERE id = $1 AND group_id = $2 FOR UPDATE',
      [requestId, groupId]
    );
    const joinReq = reqRes.rows[0];
    if (!joinReq) {
      throw new NotFoundError('Join request not found.');
    }

    if (joinReq.status !== 'PENDING') {
      throw new ConflictError(
        `Join request has already been ${joinReq.status.toLowerCase()} and cannot be transitioned again.`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    if (status === 'APPROVED') {
      if (group.status !== 'ACTIVE') {
        throw new ConflictError(
          'Cannot approve a join request for an archived study group.',
          'GROUP_ARCHIVED'
        );
      }

      const existingMember = await client.query<{ id: string }>(
        'SELECT id FROM group_memberships WHERE group_id = $1 AND user_id = $2 LIMIT 1',
        [groupId, joinReq.user_id]
      );
      if (!existingMember.rows[0]) {
        const countRes = await client.query<{ count: string }>(
          'SELECT COUNT(*)::TEXT AS count FROM group_memberships WHERE group_id = $1',
          [groupId]
        );
        const currentCount = Number.parseInt(countRes.rows[0]?.count || '0', 10);
        if (currentCount >= group.max_members) {
          throw new ConflictError(
            'Study group has reached its maximum member capacity.',
            'GROUP_CAPACITY_REACHED'
          );
        }

        await client.query(
          `INSERT INTO group_memberships (id, group_id, user_id, member_role)
           VALUES ($1, $2, $3, 'MEMBER')
           ON CONFLICT (group_id, user_id) DO NOTHING`,
          [`gm-${randomUUID()}`, groupId, joinReq.user_id]
        );
      }
    }

    const updatedReqRes = await client.query<{
      id: string;
      group_id: string;
      user_id: string;
      message: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reviewed_by: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE group_join_requests
       SET status = $1, reviewed_by = $2
       WHERE id = $3
       RETURNING id, group_id, user_id, message, status, reviewed_by, created_at, updated_at`,
      [status, actor.id, requestId]
    );

    await createNotification(
      {
        userId: joinReq.user_id,
        type: status === 'APPROVED' ? 'GROUP_JOIN_APPROVED' : 'GROUP_JOIN_REJECTED',
        title:
          status === 'APPROVED'
            ? `Joined ${group.name}`
            : `Join request update for ${group.name}`,
        description:
          status === 'APPROVED'
            ? `Your request to join '${group.name}' has been approved.`
            : `Your request to join '${group.name}' was declined.`,
        actionPath: `/groups/${group.id}`,
      },
      client
    );

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `${status === 'APPROVED' ? 'Approved' : 'Rejected'} group join request`,
        target: `${group.id}:${joinReq.user_id}`,
        category: 'collaboration',
      },
      client
    );

    const applicantRes = await client.query<{
      name: string;
      email: string;
      member_id: string;
      branch: string | null;
      semester: number | null;
    }>('SELECT name, email, member_id, branch, semester FROM users WHERE id = $1 LIMIT 1', [
      joinReq.user_id,
    ]);
    const applicant = applicantRes.rows[0];
    const updatedRow = updatedReqRes.rows[0];
    const updatedGroup = await fetchGroupWithMembers(groupId, actor, client);

    return {
      joinRequest: {
        id: updatedRow.id,
        groupId: updatedRow.group_id,
        userId: updatedRow.user_id,
        userName: applicant?.name ?? 'Student',
        userEmail: applicant?.email ?? '',
        memberId: applicant?.member_id ?? '',
        branch: applicant?.branch ?? undefined,
        semester: applicant?.semester ?? undefined,
        message: updatedRow.message,
        status: updatedRow.status,
        reviewedBy: updatedRow.reviewed_by ?? undefined,
        createdAt: toIsoString(updatedRow.created_at) ?? new Date().toISOString(),
        updatedAt: toIsoString(updatedRow.updated_at) ?? new Date().toISOString(),
      },
      group: updatedGroup!,
    };
  });
}
