import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  isPgError,
  NotFoundError,
} from '../utils/errors';
import { logger } from '../utils/logger';
import { createNotification, toIsoString, writeAuditLog } from './common';
import {
  mapDocumentRow,
  type DocumentDto,
  type RawDocumentRow,
} from './filesService';
import type { AvailabilitySlotInput } from './matchingEngine';
import { deleteS3ObjectsBatch, isS3Configured } from './s3Service';

export type CollaborationStatus = 'Active' | 'Paused' | 'Completed' | 'Cancelled';
export type CollaborationSessionStatus =
  | 'Proposed'
  | 'Confirmed'
  | 'Reschedule Requested'
  | 'Declined'
  | 'Cancelled'
  | 'Completed';
export type CollaborationSessionAction =
  | 'Confirm'
  | 'Decline'
  | 'Reschedule'
  | 'Cancel'
  | 'Complete';

export interface CollaborationPeerSummary {
  userId: string;
  displayName: string;
  avatarInitials: string;
  branch?: string;
  semester?: number;
  reliabilityScore: number | null;
  completedCollaborations: number;
}

export interface CollaborationSessionDto {
  id: string;
  collaborationId: string;
  proposedBy: string;
  title: string;
  subjectTopic: string;
  description: string;
  startAt: string;
  endAt: string;
  timezone: string;
  format: string;
  locationOrLink: string;
  status: CollaborationSessionStatus;
  respondedBy: string | null;
  respondedAt: string | null;
  rescheduleNote: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollaborationFeedbackDto {
  id: string;
  collaborationId: string;
  reviewerId: string;
  revieweeId: string;
  rating: number;
  attended: boolean;
  helpfulnessTags: string[];
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface PeerCollaborationDto {
  id: string;
  matchRequestId: string;
  learningRequestId: string | null;
  opportunityId?: string | null;
  targetOpportunityId?: string | null;
  collaborationMode?: 'DIRECT' | 'RECIPROCAL';
  requesterId: string;
  candidateId: string;
  subjectId: string | null;
  subjectName: string;
  topics: string[];
  learningGoal: string;
  status: CollaborationStatus;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  peer: CollaborationPeerSummary;
  sessionCount: number;
  nextSession: CollaborationSessionDto | null;
  hasSubmittedFeedback: boolean;
}

interface RawCollaborationRow {
  id: string;
  match_request_id: string;
  learning_request_id: string | null;
  opportunity_id?: string | null;
  target_opportunity_id?: string | null;
  collaboration_mode?: 'DIRECT' | 'RECIPROCAL';
  requester_id: string;
  candidate_id: string;
  subject_id: string | null;
  subject_name: string;
  topics: string[] | null;
  learning_goal: string | null;
  status: CollaborationStatus;
  started_at: Date | string;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  req_name?: string;
  req_initials?: string;
  req_branch?: string | null;
  req_semester?: number | null;
  req_reliability?: string | number | null;
  req_completed?: number | null;
  cand_name?: string;
  cand_initials?: string;
  cand_branch?: string | null;
  cand_semester?: number | null;
  cand_reliability?: string | number | null;
  cand_completed?: number | null;
}

interface RawSessionRow {
  id: string;
  collaboration_id: string;
  proposed_by: string;
  title: string;
  subject_topic: string | null;
  description: string | null;
  start_at: Date | string;
  end_at: Date | string;
  timezone: string;
  format: string;
  location_or_link: string | null;
  status: CollaborationSessionStatus;
  responded_by: string | null;
  responded_at: Date | string | null;
  reschedule_note: string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawFeedbackRow {
  id: string;
  collaboration_id: string;
  reviewer_id: string;
  reviewee_id: string;
  rating: number;
  attended: boolean;
  helpfulness_tags: string[] | null;
  comment: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawSlotRow {
  user_id: string;
  day_of_week: number;
  start_minute: number;
  end_minute: number;
  timezone: string;
}

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = dtfCache.get(timezone);
  if (cached) return cached;
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  dtfCache.set(timezone, fmt);
  return fmt;
}

function getLocalPartsAtUtcMs(
  timezone: string,
  utcMs: number
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = getDateTimeFormatter(timezone).formatToParts(new Date(utcMs));
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    const val = Number(part.value);
    if (part.type === 'year') year = val;
    else if (part.type === 'month') month = val;
    else if (part.type === 'day') day = val;
    else if (part.type === 'hour') hour = val === 24 ? 0 : val;
    else if (part.type === 'minute') minute = val;
    else if (part.type === 'second') second = val;
  }

  return { year, month, day, hour, minute, second };
}

function getTimezoneOffsetMinutesAtUtcMs(timezone: string, utcMs: number): number {
  const p = getLocalPartsAtUtcMs(timezone, utcMs);
  const tzAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((tzAsUtcMs - utcMs) / MS_PER_MINUTE);
}

/**
 * Converts a wall-clock local date + minute-of-day (0..1440) in `timezone` into
 * an exact UTC epoch timestamp, handling DST transitions accurately.
 */
function localDateMinuteToUtcMs(
  year: number,
  month: number,
  day: number,
  minuteOfDay: number,
  timezone: string
): number {
  const approxUtc = Date.UTC(year, month - 1, day, 0, minuteOfDay, 0);
  const offset1 = getTimezoneOffsetMinutesAtUtcMs(timezone, approxUtc);
  const guess = approxUtc - offset1 * MS_PER_MINUTE;
  const offset2 = getTimezoneOffsetMinutesAtUtcMs(timezone, guess);
  return approxUtc - offset2 * MS_PER_MINUTE;
}

function mergeEpochIntervals(
  intervals: ReadonlyArray<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number }> = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    if (curr.start <= last.end) {
      last.end = Math.max(last.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Checks whether a concrete UTC `[startMs, endMs]` window falls entirely inside the
 * participant's declared active `peer_availability_slots` (evaluating each slot in its
 * own IANA timezone around the session date). Returns true when no slots are declared.
 */
function doesWindowFitDeclaredSlots(
  startMs: number,
  endMs: number,
  slots: readonly AvailabilitySlotInput[]
): boolean {
  if (slots.length === 0) return true;

  const anchorMidMs = Math.floor((startMs + endMs) / 2);
  const concreteIntervals: Array<{ start: number; end: number }> = [];

  for (const slot of slots) {
    const tz = slot.timezone || 'UTC';
    const localAnchor = getLocalPartsAtUtcMs(tz, anchorMidMs);
    // Walk ±7 days around the anchor's local calendar date to catch all matching weekdays
    // across timezone offsets and midnight boundaries.
    const anchorDateUtc = Date.UTC(localAnchor.year, localAnchor.month - 1, localAnchor.day);
    for (let delta = -7; delta <= 7; delta += 1) {
      const candidateDate = new Date(anchorDateUtc + delta * MS_PER_DAY);
      if (candidateDate.getUTCDay() !== slot.dayOfWeek) continue;
      const y = candidateDate.getUTCFullYear();
      const m = candidateDate.getUTCMonth() + 1;
      const d = candidateDate.getUTCDate();
      const ivStart = localDateMinuteToUtcMs(y, m, d, slot.startMinute, tz);
      const ivEnd = localDateMinuteToUtcMs(y, m, d, slot.endMinute, tz);
      if (ivEnd > ivStart) {
        concreteIntervals.push({ start: ivStart, end: ivEnd });
      }
    }
  }

  const merged = mergeEpochIntervals(concreteIntervals);
  return merged.some((iv) => iv.start <= startMs && endMs <= iv.end);
}

function mapSessionRow(row: RawSessionRow): CollaborationSessionDto {
  return {
    id: row.id,
    collaborationId: row.collaboration_id,
    proposedBy: row.proposed_by,
    title: row.title,
    subjectTopic: row.subject_topic ?? '',
    description: row.description ?? '',
    startAt: toIsoString(row.start_at) ?? new Date().toISOString(),
    endAt: toIsoString(row.end_at) ?? new Date().toISOString(),
    timezone: row.timezone,
    format: row.format,
    locationOrLink: row.location_or_link ?? '',
    status: row.status,
    respondedBy: row.responded_by ?? null,
    respondedAt: row.responded_at ? toIsoString(row.responded_at) ?? null : null,
    rescheduleNote: row.reschedule_note ?? '',
    completedAt: row.completed_at ? toIsoString(row.completed_at) ?? null : null,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapFeedbackRow(row: RawFeedbackRow): CollaborationFeedbackDto {
  return {
    id: row.id,
    collaborationId: row.collaboration_id,
    reviewerId: row.reviewer_id,
    revieweeId: row.reviewee_id,
    rating: Number(row.rating),
    attended: Boolean(row.attended),
    helpfulnessTags: row.helpfulness_tags ?? [],
    comment: row.comment ?? '',
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapCollaborationRow(
  row: RawCollaborationRow,
  viewerId: string,
  meta: {
    sessionCount: number;
    nextSession: CollaborationSessionDto | null;
    hasSubmittedFeedback: boolean;
  }
): PeerCollaborationDto {
  const isRequester = row.requester_id === viewerId;
  const peerUserId = isRequester ? row.candidate_id : row.requester_id;
  const peerName = isRequester
    ? row.cand_name ?? 'Peer Student'
    : row.req_name ?? 'Peer Student';
  const peerInitials = isRequester
    ? row.cand_initials ?? 'PS'
    : row.req_initials ?? 'PS';
  const peerBranch = isRequester ? row.cand_branch : row.req_branch;
  const peerSemester = isRequester ? row.cand_semester : row.req_semester;
  const peerReliability = isRequester ? row.cand_reliability : row.req_reliability;
  const peerCompleted = isRequester ? row.cand_completed : row.req_completed;

  return {
    id: row.id,
    matchRequestId: row.match_request_id,
    learningRequestId: row.learning_request_id ?? null,
    ...(row.opportunity_id !== undefined ? { opportunityId: row.opportunity_id } : {}),
    ...(row.target_opportunity_id !== undefined
      ? { targetOpportunityId: row.target_opportunity_id }
      : {}),
    ...(row.collaboration_mode ? { collaborationMode: row.collaboration_mode } : {}),
    requesterId: row.requester_id,
    candidateId: row.candidate_id,
    subjectId: row.subject_id ?? null,
    subjectName: row.subject_name,
    topics: row.topics ?? [],
    learningGoal: row.learning_goal ?? '',
    status: row.status,
    startedAt: toIsoString(row.started_at) ?? new Date().toISOString(),
    completedAt: row.completed_at ? toIsoString(row.completed_at) ?? null : null,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
    peer: {
      userId: peerUserId,
      displayName: peerName,
      avatarInitials: peerInitials,
      ...(peerBranch ? { branch: peerBranch } : {}),
      ...(peerSemester != null ? { semester: Number(peerSemester) } : {}),
      reliabilityScore:
        peerReliability !== null && peerReliability !== undefined
          ? Number(peerReliability)
          : null,
      completedCollaborations: Number(peerCompleted ?? 0),
    },
    sessionCount: meta.sessionCount,
    nextSession: meta.nextSession,
    hasSubmittedFeedback: meta.hasSubmittedFeedback,
  };
}

function assertParticipant(
  collab: { requester_id: string; candidate_id: string },
  actorId: string
): { otherUserId: string } {
  if (collab.requester_id === actorId) {
    return { otherUserId: collab.candidate_id };
  }
  if (collab.candidate_id === actorId) {
    return { otherUserId: collab.requester_id };
  }
  throw new ForbiddenError(
    'Only collaboration participants can access or modify this resource.',
    'FORBIDDEN'
  );
}

async function fetchEnrichedCollaborationById(
  collaborationId: string,
  client?: PoolClient
): Promise<RawCollaborationRow | null> {
  const executor = client ? client.query.bind(client) : query;
  const res = await executor<RawCollaborationRow>(
    `SELECT c.*,
            req_u.name AS req_name, req_u.avatar_initials AS req_initials,
            req_u.branch AS req_branch, req_u.semester AS req_semester,
            req_p.reliability_score AS req_reliability, req_p.completed_collaborations AS req_completed,
            cand_u.name AS cand_name, cand_u.avatar_initials AS cand_initials,
            cand_u.branch AS cand_branch, cand_u.semester AS cand_semester,
            cand_p.reliability_score AS cand_reliability, cand_p.completed_collaborations AS cand_completed
     FROM peer_collaborations c
     JOIN users req_u ON req_u.id = c.requester_id
     LEFT JOIN peer_learning_profiles req_p ON req_p.user_id = c.requester_id
     JOIN users cand_u ON cand_u.id = c.candidate_id
     LEFT JOIN peer_learning_profiles cand_p ON cand_p.user_id = c.candidate_id
     WHERE c.id = $1
     LIMIT 1`,
    [collaborationId]
  );
  return res.rows[0] ?? null;
}

async function assertParticipantsActiveStudents(
  participantIds: readonly [string, string],
  client: PoolClient
): Promise<void> {
  const res = await client.query<{ id: string; role: string; status: string }>(
    `SELECT id, role, status
     FROM users
     WHERE id = ANY($1::text[])`,
    [participantIds]
  );
  if (res.rows.length !== 2) {
    throw new ConflictError(
      'One or more collaboration participants no longer exist.',
      'PARTICIPANT_INACTIVE'
    );
  }
  for (const user of res.rows) {
    if (user.role.toUpperCase() !== 'STUDENT' || user.status.toUpperCase() !== 'ACTIVE') {
      throw new ConflictError(
        'Cannot schedule or confirm sessions while a participant account is inactive.',
        'PARTICIPANT_INACTIVE'
      );
    }
  }
}

async function assertWindowFitsBothParticipantsAvailability(
  participantIds: readonly [string, string],
  startMs: number,
  endMs: number,
  client: PoolClient
): Promise<void> {
  const slotsRes = await client.query<RawSlotRow>(
    `SELECT user_id, day_of_week, start_minute, end_minute, timezone
     FROM peer_availability_slots
     WHERE user_id = ANY($1::text[]) AND is_active = TRUE
     ORDER BY day_of_week ASC, start_minute ASC`,
    [participantIds]
  );

  const byUser = new Map<string, AvailabilitySlotInput[]>();
  for (const row of slotsRes.rows) {
    const list = byUser.get(row.user_id) ?? [];
    list.push({
      dayOfWeek: Number(row.day_of_week),
      startMinute: Number(row.start_minute),
      endMinute: Number(row.end_minute),
      timezone: row.timezone,
    });
    byUser.set(row.user_id, list);
  }

  for (const userId of participantIds) {
    const userSlots = byUser.get(userId) ?? [];
    if (userSlots.length > 0 && !doesWindowFitDeclaredSlots(startMs, endMs, userSlots)) {
      // Never leak the other participant's weekly schedule in error details.
      throw new ConflictError(
        'Proposed session time falls outside declared participant availability windows.',
        'AVAILABILITY_MISMATCH'
      );
    }
  }
}

async function assertNoConfirmedSessionOverlap(
  participantIds: readonly [string, string],
  startIso: string,
  endIso: string,
  excludeSessionId: string | null,
  client: PoolClient
): Promise<void> {
  const conflictRes = await client.query<{ id: string }>(
    `SELECT s.id
     FROM peer_collaboration_sessions s
     JOIN peer_collaborations c ON c.id = s.collaboration_id
     WHERE s.status = 'Confirmed'
       AND c.status <> 'Cancelled'
       AND (c.requester_id = ANY($1::text[]) OR c.candidate_id = ANY($1::text[]))
       AND s.start_at < $2::timestamptz
       AND s.end_at > $3::timestamptz
       AND ($4::text IS NULL OR s.id <> $4)
     LIMIT 1`,
    [participantIds, endIso, startIso, excludeSessionId]
  );
  if ((conflictRes.rowCount ?? 0) > 0) {
    throw new ConflictError(
      'This time slot overlaps with an existing confirmed session for one of the participants.',
      'SESSION_OVERLAP_CONFLICT'
    );
  }
}

export async function listMyCollaborations(
  actor: AuthenticatedUser
): Promise<PeerCollaborationDto[]> {
  const collabRes = await query<RawCollaborationRow>(
    `SELECT c.*,
            req_u.name AS req_name, req_u.avatar_initials AS req_initials,
            req_u.branch AS req_branch, req_u.semester AS req_semester,
            req_p.reliability_score AS req_reliability, req_p.completed_collaborations AS req_completed,
            cand_u.name AS cand_name, cand_u.avatar_initials AS cand_initials,
            cand_u.branch AS cand_branch, cand_u.semester AS cand_semester,
            cand_p.reliability_score AS cand_reliability, cand_p.completed_collaborations AS cand_completed
     FROM peer_collaborations c
     JOIN users req_u ON req_u.id = c.requester_id
     LEFT JOIN peer_learning_profiles req_p ON req_p.user_id = c.requester_id
     JOIN users cand_u ON cand_u.id = c.candidate_id
     LEFT JOIN peer_learning_profiles cand_p ON cand_p.user_id = c.candidate_id
     WHERE c.requester_id = $1 OR c.candidate_id = $1
     ORDER BY CASE c.status WHEN 'Active' THEN 0 WHEN 'Paused' THEN 1 ELSE 2 END, c.updated_at DESC`,
    [actor.id]
  );

  if (collabRes.rows.length === 0) {
    return [];
  }

  const collabIds = collabRes.rows.map((r) => r.id);
  const [sessionsRes, feedbackRes] = await Promise.all([
    query<RawSessionRow>(
      `SELECT *
       FROM peer_collaboration_sessions
       WHERE collaboration_id = ANY($1::text[])
       ORDER BY start_at ASC`,
      [collabIds]
    ),
    query<{ collaboration_id: string }>(
      `SELECT collaboration_id
       FROM peer_collaboration_feedback
       WHERE collaboration_id = ANY($1::text[])
         AND reviewer_id = $2`,
      [collabIds, actor.id]
    ),
  ]);

  const nowMs = Date.now();
  const countByCollab = new Map<string, number>();
  const nextByCollab = new Map<string, CollaborationSessionDto>();

  for (const sRow of sessionsRes.rows) {
    countByCollab.set(
      sRow.collaboration_id,
      (countByCollab.get(sRow.collaboration_id) ?? 0) + 1
    );
    const isUpcomingOpen =
      (sRow.status === 'Confirmed' ||
        sRow.status === 'Proposed' ||
        sRow.status === 'Reschedule Requested') &&
      new Date(sRow.end_at).getTime() >= nowMs;
    if (!isUpcomingOpen) continue;

    const existingNext = nextByCollab.get(sRow.collaboration_id);
    const mapped = mapSessionRow(sRow);
    if (!existingNext) {
      nextByCollab.set(sRow.collaboration_id, mapped);
    } else if (existingNext.status !== 'Confirmed' && mapped.status === 'Confirmed') {
      nextByCollab.set(sRow.collaboration_id, mapped);
    }
  }

  const submittedFeedbackSet = new Set(feedbackRes.rows.map((r) => r.collaboration_id));

  return collabRes.rows.map((row) =>
    mapCollaborationRow(row, actor.id, {
      sessionCount: countByCollab.get(row.id) ?? 0,
      nextSession: nextByCollab.get(row.id) ?? null,
      hasSubmittedFeedback: submittedFeedbackSet.has(row.id),
    })
  );
}

export async function getCollaborationDetail(
  actor: AuthenticatedUser,
  collaborationId: string
): Promise<{
  collaboration: PeerCollaborationDto;
  sessions: CollaborationSessionDto[];
  feedback: CollaborationFeedbackDto[];
}> {
  const row = await fetchEnrichedCollaborationById(collaborationId);
  if (!row) {
    throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
  }
  assertParticipant(row, actor.id);

  const [sessionsRes, feedbackRes] = await Promise.all([
    query<RawSessionRow>(
      `SELECT *
       FROM peer_collaboration_sessions
       WHERE collaboration_id = $1
       ORDER BY start_at ASC`,
      [collaborationId]
    ),
    query<RawFeedbackRow>(
      `SELECT *
       FROM peer_collaboration_feedback
       WHERE collaboration_id = $1
       ORDER BY created_at DESC`,
      [collaborationId]
    ),
  ]);

  const sessions = sessionsRes.rows.map(mapSessionRow);
  const feedback = feedbackRes.rows.map(mapFeedbackRow);
  const nowMs = Date.now();
  const upcoming = sessions.filter(
    (s) =>
      (s.status === 'Confirmed' ||
        s.status === 'Proposed' ||
        s.status === 'Reschedule Requested') &&
      Date.parse(s.endAt) >= nowMs
  );
  const nextSession =
    upcoming.find((s) => s.status === 'Confirmed') ?? upcoming[0] ?? null;

  return {
    collaboration: mapCollaborationRow(row, actor.id, {
      sessionCount: sessions.length,
      nextSession,
      hasSubmittedFeedback: feedback.some((f) => f.reviewerId === actor.id),
    }),
    sessions,
    feedback,
  };
}

const VALID_COLLAB_TRANSITIONS: Record<CollaborationStatus, ReadonlySet<CollaborationStatus>> = {
  Active: new Set(['Paused', 'Completed', 'Cancelled']),
  Paused: new Set(['Active', 'Completed', 'Cancelled']),
  Completed: new Set(),
  Cancelled: new Set(),
};

async function cleanupS3ObjectsByBucket(
  objects: Array<{ object_key: string; bucket_name: string }>,
  collaborationId: string
): Promise<void> {
  if (objects.length === 0 || !isS3Configured()) {
    return;
  }

  const keysByBucket = new Map<string, string[]>();
  for (const obj of objects) {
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
        'COLLAB_S3_CLEANUP_FAILED',
        'Best-effort S3 cleanup failed for collaboration',
        {
          meta: {
            collaborationId,
            bucketName,
            count: objectKeys.length,
            error: err instanceof Error ? err.message : String(err),
          },
        }
      );
    }
  }
}

export async function listCollaborationFiles(
  actor: AuthenticatedUser,
  collaborationId: string
): Promise<DocumentDto[]> {
  const collabRes = await query<RawCollaborationRow>(
    'SELECT id, requester_id, candidate_id, status FROM peer_collaborations WHERE id = $1 LIMIT 1',
    [collaborationId]
  );
  const collab = collabRes.rows[0];
  if (!collab) {
    throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
  }
  assertParticipant(collab, actor.id);

  if (collab.status === 'Cancelled') {
    throw new ForbiddenError(
      'Cannot access files of a cancelled collaboration.',
      'COLLABORATION_CANCELLED'
    );
  }

  const docsRes = await query<RawDocumentRow>(
    `SELECT d.*, u.name AS uploaded_by_name
     FROM documents d
     LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.collaboration_id = $1
       AND d.category = 'COLLAB_FILE'
       AND d.upload_status = 'CONFIRMED'
       AND (d.approval_status = 'APPROVED' OR (d.approval_status = 'PENDING' AND d.uploaded_by = $2))
     ORDER BY d.created_at DESC`,
    [collaborationId, actor.id]
  );

  return docsRes.rows.map(mapDocumentRow);
}

export async function deleteCollaboration(
  actor: AuthenticatedUser,
  collaborationId: string
): Promise<{ deleted: true; id: string; cleanedFileCount: number }> {
  const { s3ObjectsToDelete, cleanedFileCount } = await withTransaction(
    async (client) => {
      const lockRes = await client.query<RawCollaborationRow>(
        'SELECT * FROM peer_collaborations WHERE id = $1 FOR UPDATE',
        [collaborationId]
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
      }
      if (actor.role !== 'SUPER_ADMIN') {
        assertParticipant(existing, actor.id);
      }

      const docsRes = await client.query<{
        object_key: string;
        bucket_name: string;
      }>(
        `SELECT object_key, bucket_name
         FROM documents
         WHERE collaboration_id = $1 AND category = 'COLLAB_FILE'`,
        [collaborationId]
      );

      const intentsRes = await client.query<{
        object_key: string;
        bucket_name: string;
      }>(
        `SELECT object_key, bucket_name
         FROM pending_upload_intents
         WHERE collaboration_id = $1`,
        [collaborationId]
      );

      await client.query(
        `DELETE FROM documents
         WHERE collaboration_id = $1 AND category = 'COLLAB_FILE'`,
        [collaborationId]
      );

      await client.query('DELETE FROM peer_collaborations WHERE id = $1', [
        collaborationId,
      ]);

      await writeAuditLog(
        {
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.role,
          action: `Deleted collaboration ${collaborationId}`,
          target: collaborationId,
          category: 'collaboration',
          metadata: {
            cleanedFileCount: docsRes.rows.length,
          },
        },
        client
      );

      return {
        s3ObjectsToDelete: [...docsRes.rows, ...intentsRes.rows],
        cleanedFileCount: docsRes.rows.length,
      };
    }
  );

  await cleanupS3ObjectsByBucket(s3ObjectsToDelete, collaborationId);

  return { deleted: true, id: collaborationId, cleanedFileCount };
}

export async function updateCollaborationStatus(
  actor: AuthenticatedUser,
  collaborationId: string,
  nextStatus: CollaborationStatus
): Promise<PeerCollaborationDto> {
  const cancelledPendingObjects = await withTransaction(async (client) => {
    const lockRes = await client.query<RawCollaborationRow>(
      `SELECT * FROM peer_collaborations WHERE id = $1 FOR UPDATE`,
      [collaborationId]
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
    }
    assertParticipant(existing, actor.id);

    if (!VALID_COLLAB_TRANSITIONS[existing.status].has(nextStatus)) {
      throw new ConflictError(
        `Collaboration cannot transition from '${existing.status}' to '${nextStatus}'.`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    await client.query(
      `UPDATE peer_collaborations
       SET status = $1,
           completed_at = CASE WHEN $1 = 'Completed' THEN COALESCE(completed_at, NOW()) ELSE completed_at END
       WHERE id = $2`,
      [nextStatus, collaborationId]
    );

    if (nextStatus === 'Completed') {
      const sortedUsers = [existing.requester_id, existing.candidate_id].sort();
      for (const userId of sortedUsers) {
        await client.query(
          `INSERT INTO peer_learning_profiles (id, user_id, completed_collaborations)
           VALUES ($1, $2, 1)
           ON CONFLICT (user_id) DO UPDATE
           SET completed_collaborations = peer_learning_profiles.completed_collaborations + 1`,
          [`peer-${randomUUID()}`, userId]
        );
      }
    } else if (nextStatus === 'Cancelled') {
      await client.query(
        `UPDATE peer_collaboration_sessions
         SET status = 'Cancelled',
             responded_by = $2,
             responded_at = NOW()
         WHERE collaboration_id = $1
           AND status IN ('Proposed', 'Confirmed', 'Reschedule Requested')`,
        [collaborationId, actor.id]
      );

      const expiredIntentsRes = await client.query<{
        object_key: string;
        bucket_name: string;
      }>(
        `UPDATE pending_upload_intents
         SET status = 'EXPIRED'
         WHERE collaboration_id = $1 AND status = 'PENDING'
         RETURNING object_key, bucket_name`,
        [collaborationId]
      );
      return expiredIntentsRes.rows;
    }

    return [];
  });

  await cleanupS3ObjectsByBucket(cancelledPendingObjects, collaborationId);

  const detail = await getCollaborationDetail(actor, collaborationId);
  return detail.collaboration;
}

export async function proposeCollaborationSession(
  actor: AuthenticatedUser,
  collaborationId: string,
  payload: {
    title: string;
    subjectTopic?: string;
    description?: string;
    startAt: string;
    endAt: string;
    timezone: string;
    format: string;
    locationOrLink?: string;
  }
): Promise<CollaborationSessionDto> {
  const startMs = Date.parse(payload.startAt);
  const endMs = Date.parse(payload.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    throw new BadRequestError('endAt must be strictly after startAt.', 'VALIDATION_ERROR');
  }

  return withTransaction(async (client) => {
    const collabRes = await client.query<RawCollaborationRow>(
      `SELECT * FROM peer_collaborations WHERE id = $1 FOR UPDATE`,
      [collaborationId]
    );
    const collab = collabRes.rows[0];
    if (!collab) {
      throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
    }
    const { otherUserId } = assertParticipant(collab, actor.id);

    if (collab.status !== 'Active') {
      throw new ConflictError(
        `Sessions can only be proposed for Active collaborations (current: '${collab.status}').`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const participantIds: [string, string] = [collab.requester_id, collab.candidate_id];
    const sortedParticipants = [...participantIds].sort() as [string, string];

    // Lock participant rows in deterministic order to serialize concurrent session scheduling.
    await client.query(
      `SELECT id FROM users WHERE id = ANY($1::text[]) ORDER BY id ASC FOR UPDATE`,
      [sortedParticipants]
    );

    await assertParticipantsActiveStudents(sortedParticipants, client);
    await assertWindowFitsBothParticipantsAvailability(
      sortedParticipants,
      startMs,
      endMs,
      client
    );
    await assertNoConfirmedSessionOverlap(
      sortedParticipants,
      payload.startAt,
      payload.endAt,
      null,
      client
    );

    const sessionId = `pcs-${randomUUID()}`;
    const insertRes = await client.query<RawSessionRow>(
      `INSERT INTO peer_collaboration_sessions (
         id, collaboration_id, proposed_by, title, subject_topic, description,
         start_at, end_at, timezone, format, location_or_link, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9, $10, $11, 'Proposed')
       RETURNING *`,
      [
        sessionId,
        collaborationId,
        actor.id,
        payload.title.trim(),
        (payload.subjectTopic ?? '').trim(),
        (payload.description ?? '').trim(),
        payload.startAt,
        payload.endAt,
        payload.timezone.trim(),
        payload.format.trim(),
        (payload.locationOrLink ?? '').trim(),
      ]
    );

    const session = mapSessionRow(insertRes.rows[0]);

    await createNotification(
      {
        userId: otherUserId,
        type: 'SESSION_PROPOSED',
        title: 'New Session Proposed',
        description: `${actor.name} proposed a session "${session.title}" for ${collab.subject_name}.`,
        message: `${actor.name} proposed a study session "${session.title}" for ${collab.subject_name}.`,
        relatedEntityType: 'session',
        relatedEntityId: session.id,
        dedupKey: `session-proposed:${session.id}`,
        actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collab.id}&sessionId=${session.id}`,
        metadata: {
          collaborationId: collab.id,
          sessionId: session.id,
          subjectName: collab.subject_name,
          startAt: session.startAt,
          endAt: session.endAt,
        },
      },
      client
    );

    return session;
  });
}

export async function respondToCollaborationSession(
  actor: AuthenticatedUser,
  sessionId: string,
  payload: {
    action: CollaborationSessionAction;
    startAt?: string;
    endAt?: string;
    timezone?: string;
    locationOrLink?: string;
    note?: string;
  }
): Promise<CollaborationSessionDto> {
  return withTransaction(async (client) => {
    const sessionLockRes = await client.query<RawSessionRow>(
      `SELECT * FROM peer_collaboration_sessions WHERE id = $1 FOR UPDATE`,
      [sessionId]
    );
    const existingSession = sessionLockRes.rows[0];
    if (!existingSession) {
      throw new NotFoundError('Collaboration session not found.', 'SESSION_NOT_FOUND');
    }

    const collabLookupRes = await client.query<RawCollaborationRow>(
      `SELECT * FROM peer_collaborations WHERE id = $1`,
      [existingSession.collaboration_id]
    );
    const collab = collabLookupRes.rows[0];
    if (!collab) {
      throw new NotFoundError('Parent collaboration not found.', 'COLLABORATION_NOT_FOUND');
    }

    const { otherUserId } = assertParticipant(collab, actor.id);
    const sortedParticipants = [collab.requester_id, collab.candidate_id].sort() as [
      string,
      string,
    ];

    // Lock all collaborations involving either participant in sorted id order (deadlock-free)
    // before checking or transitioning Confirmed session windows.
    await client.query(
      `SELECT id
       FROM peer_collaborations
       WHERE requester_id = ANY($1::text[]) OR candidate_id = ANY($1::text[])
       ORDER BY id ASC
       FOR UPDATE`,
      [sortedParticipants]
    );

    const versionStamp = new Date(existingSession.updated_at).getTime();

    if (payload.action === 'Confirm' || payload.action === 'Decline') {
      if (existingSession.proposed_by === actor.id) {
        throw new ForbiddenError(
          `You cannot ${payload.action.toLowerCase()} your own session proposal.`,
          'FORBIDDEN'
        );
      }
      if (
        existingSession.status !== 'Proposed' &&
        existingSession.status !== 'Reschedule Requested'
      ) {
        throw new ConflictError(
          `Session cannot be ${payload.action.toLowerCase()}ed from status '${existingSession.status}'.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      if (payload.action === 'Confirm') {
        if (collab.status !== 'Active') {
          throw new ConflictError(
            `Cannot confirm session when collaboration is '${collab.status}'.`,
            'INVALID_STATUS_TRANSITION'
          );
        }
        await assertParticipantsActiveStudents(sortedParticipants, client);

        const startIso = toIsoString(existingSession.start_at) ?? '';
        const endIso = toIsoString(existingSession.end_at) ?? '';
        await assertWindowFitsBothParticipantsAvailability(
          sortedParticipants,
          Date.parse(startIso),
          Date.parse(endIso),
          client
        );
        await assertNoConfirmedSessionOverlap(
          sortedParticipants,
          startIso,
          endIso,
          existingSession.id,
          client
        );

        const updateRes = await client.query<RawSessionRow>(
          `UPDATE peer_collaboration_sessions
           SET status = 'Confirmed',
               responded_by = $2,
               responded_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [sessionId, actor.id]
        );
        const updated = mapSessionRow(updateRes.rows[0]);

        await createNotification(
          {
            userId: existingSession.proposed_by,
            type: 'SESSION_CONFIRMED',
            title: 'Session Confirmed',
            description: `${actor.name} confirmed your session "${updated.title}" for ${collab.subject_name}.`,
            message: `${actor.name} confirmed your session "${updated.title}" for ${collab.subject_name}.`,
            relatedEntityType: 'session',
            relatedEntityId: updated.id,
            dedupKey: `session-confirmed:${updated.id}:${versionStamp}`,
            actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collab.id}&sessionId=${updated.id}`,
            metadata: {
              collaborationId: collab.id,
              sessionId: updated.id,
              subjectName: collab.subject_name,
              startAt: updated.startAt,
              endAt: updated.endAt,
            },
          },
          client
        );

        return updated;
      }

      // Decline
      const declineRes = await client.query<RawSessionRow>(
        `UPDATE peer_collaboration_sessions
         SET status = 'Declined',
             responded_by = $2,
             responded_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [sessionId, actor.id]
      );
      return mapSessionRow(declineRes.rows[0]);
    }

    if (payload.action === 'Reschedule') {
      if (collab.status !== 'Active') {
        throw new ConflictError(
          `Cannot reschedule session when collaboration is '${collab.status}'.`,
          'INVALID_STATUS_TRANSITION'
        );
      }
      if (
        existingSession.status !== 'Proposed' &&
        existingSession.status !== 'Confirmed' &&
        existingSession.status !== 'Reschedule Requested'
      ) {
        throw new ConflictError(
          `Session cannot be rescheduled from status '${existingSession.status}'.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const nextStartIso = payload.startAt ?? toIsoString(existingSession.start_at)!;
      const nextEndIso = payload.endAt ?? toIsoString(existingSession.end_at)!;
      const nextStartMs = Date.parse(nextStartIso);
      const nextEndMs = Date.parse(nextEndIso);
      if (Number.isNaN(nextStartMs) || Number.isNaN(nextEndMs) || nextEndMs <= nextStartMs) {
        throw new BadRequestError(
          'endAt must be strictly after startAt.',
          'VALIDATION_ERROR'
        );
      }

      const nextTimezone = payload.timezone?.trim() || existingSession.timezone;
      const nextLocation =
        payload.locationOrLink !== undefined
          ? payload.locationOrLink.trim()
          : existingSession.location_or_link ?? '';
      const nextNote =
        payload.note !== undefined
          ? payload.note.trim()
          : existingSession.reschedule_note ?? '';

      await assertParticipantsActiveStudents(sortedParticipants, client);
      await assertWindowFitsBothParticipantsAvailability(
        sortedParticipants,
        nextStartMs,
        nextEndMs,
        client
      );
      await assertNoConfirmedSessionOverlap(
        sortedParticipants,
        nextStartIso,
        nextEndIso,
        existingSession.id,
        client
      );

      const rescheduleRes = await client.query<RawSessionRow>(
        `UPDATE peer_collaboration_sessions
         SET proposed_by = $2,
             start_at = $3::timestamptz,
             end_at = $4::timestamptz,
             timezone = $5,
             location_or_link = $6,
             reschedule_note = $7,
             status = 'Reschedule Requested',
             responded_by = NULL,
             responded_at = NULL
         WHERE id = $1
         RETURNING *`,
        [
          sessionId,
          actor.id,
          nextStartIso,
          nextEndIso,
          nextTimezone,
          nextLocation,
          nextNote,
        ]
      );
      const updated = mapSessionRow(rescheduleRes.rows[0]);

      await createNotification(
        {
          userId: otherUserId,
          type: 'SESSION_RESCHEDULED',
          title: 'Session Reschedule Requested',
          description: `${actor.name} requested to reschedule "${updated.title}" for ${collab.subject_name}.`,
          message: `${actor.name} requested to reschedule "${updated.title}" for ${collab.subject_name}.`,
          relatedEntityType: 'session',
          relatedEntityId: updated.id,
          dedupKey: `session-rescheduled:${updated.id}:${versionStamp}`,
          actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collab.id}&sessionId=${updated.id}`,
          metadata: {
            collaborationId: collab.id,
            sessionId: updated.id,
            subjectName: collab.subject_name,
            startAt: updated.startAt,
            endAt: updated.endAt,
          },
        },
        client
      );

      return updated;
    }

    if (payload.action === 'Cancel') {
      if (
        existingSession.status !== 'Proposed' &&
        existingSession.status !== 'Confirmed' &&
        existingSession.status !== 'Reschedule Requested'
      ) {
        throw new ConflictError(
          `Session cannot be cancelled from status '${existingSession.status}'.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const cancelRes = await client.query<RawSessionRow>(
        `UPDATE peer_collaboration_sessions
         SET status = 'Cancelled',
             responded_by = $2,
             responded_at = NOW(),
             reschedule_note = COALESCE($3, reschedule_note)
         WHERE id = $1
         RETURNING *`,
        [sessionId, actor.id, payload.note !== undefined ? payload.note.trim() : null]
      );
      const updated = mapSessionRow(cancelRes.rows[0]);

      await createNotification(
        {
          userId: otherUserId,
          type: 'SESSION_CANCELLED',
          title: 'Session Cancelled',
          description: `${actor.name} cancelled the session "${updated.title}" for ${collab.subject_name}.`,
          message: `${actor.name} cancelled the session "${updated.title}" for ${collab.subject_name}.`,
          relatedEntityType: 'session',
          relatedEntityId: updated.id,
          dedupKey: `session-cancelled:${updated.id}`,
          actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collab.id}&sessionId=${updated.id}`,
          metadata: {
            collaborationId: collab.id,
            sessionId: updated.id,
            subjectName: collab.subject_name,
          },
        },
        client
      );

      return updated;
    }

    // Complete
    if (existingSession.status !== 'Confirmed') {
      throw new ConflictError(
        `Only Confirmed sessions can be completed (current: '${existingSession.status}').`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const completeRes = await client.query<RawSessionRow>(
      `UPDATE peer_collaboration_sessions
       SET status = 'Completed',
           completed_at = COALESCE(completed_at, NOW()),
           responded_by = $2,
           responded_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [sessionId, actor.id]
    );
    const updated = mapSessionRow(completeRes.rows[0]);

    await createNotification(
      {
        userId: otherUserId,
        type: 'SESSION_COMPLETED',
        title: 'Session Completed',
        description: `${actor.name} marked session "${updated.title}" for ${collab.subject_name} as completed.`,
        message: `${actor.name} marked session "${updated.title}" for ${collab.subject_name} as completed.`,
        relatedEntityType: 'session',
        relatedEntityId: updated.id,
        dedupKey: `session-completed:${updated.id}`,
        actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collab.id}&sessionId=${updated.id}`,
        metadata: {
          collaborationId: collab.id,
          sessionId: updated.id,
          subjectName: collab.subject_name,
        },
      },
      client
    );

    return updated;
  });
}

export async function submitCollaborationFeedback(
  actor: AuthenticatedUser,
  collaborationId: string,
  payload: {
    rating: number;
    attended: boolean;
    helpfulnessTags: string[];
    comment: string;
  }
): Promise<CollaborationFeedbackDto> {
  try {
    return await withTransaction(async (client) => {
      const collabRes = await client.query<RawCollaborationRow>(
        `SELECT * FROM peer_collaborations WHERE id = $1 FOR UPDATE`,
        [collaborationId]
      );
      const collab = collabRes.rows[0];
      if (!collab) {
        throw new NotFoundError('Collaboration not found.', 'COLLABORATION_NOT_FOUND');
      }
      const { otherUserId: revieweeId } = assertParticipant(collab, actor.id);

      if (collab.status !== 'Completed') {
        throw new ConflictError(
          'Feedback can only be submitted after the collaboration is marked Completed.',
          'COLLABORATION_NOT_COMPLETED'
        );
      }

      const dupRes = await client.query<{ id: string }>(
        `SELECT id
         FROM peer_collaboration_feedback
         WHERE collaboration_id = $1 AND reviewer_id = $2
         LIMIT 1`,
        [collaborationId, actor.id]
      );
      if ((dupRes.rowCount ?? 0) > 0) {
        throw new ConflictError(
          'You have already submitted feedback for this collaboration.',
          'DUPLICATE_FEEDBACK'
        );
      }

      const feedbackId = `pcf-${randomUUID()}`;
      const cleanTags = Array.from(
        new Set(payload.helpfulnessTags.map((t) => t.trim()).filter(Boolean))
      );

      const insertRes = await client.query<RawFeedbackRow>(
        `INSERT INTO peer_collaboration_feedback (
           id, collaboration_id, reviewer_id, reviewee_id,
           rating, attended, helpfulness_tags, comment
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          feedbackId,
          collaborationId,
          actor.id,
          revieweeId,
          payload.rating,
          payload.attended,
          cleanTags,
          payload.comment.trim(),
        ]
      );

      const avgRes = await client.query<{ avg_score: string | null }>(
        `SELECT ROUND(
                  AVG(
                    LEAST(
                      100,
                      GREATEST(0, (rating * 18) + (CASE WHEN attended THEN 10 ELSE 0 END))
                    )
                  ),
                  2
                )::TEXT AS avg_score
         FROM peer_collaboration_feedback
         WHERE reviewee_id = $1`,
        [revieweeId]
      );
      const reliabilityScore = Number(avgRes.rows[0]?.avg_score ?? 75);

      await client.query(
        `INSERT INTO peer_learning_profiles (id, user_id, reliability_score)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE
         SET reliability_score = EXCLUDED.reliability_score`,
        [`peer-${randomUUID()}`, revieweeId, reliabilityScore]
      );

      const feedback = mapFeedbackRow(insertRes.rows[0]);

      await createNotification(
        {
          userId: revieweeId,
          type: 'FEEDBACK_RECEIVED',
          title: 'Collaboration Feedback Received',
          description: `${actor.name} submitted feedback for your ${collab.subject_name} collaboration.`,
          message: `${actor.name} rated your ${collab.subject_name} collaboration ${feedback.rating}/5.`,
          relatedEntityType: 'collaboration',
          relatedEntityId: collaborationId,
          dedupKey: `feedback-received:${collaborationId}:${actor.id}`,
          actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collaborationId}`,
          metadata: {
            collaborationId,
            feedbackId: feedback.id,
            rating: feedback.rating,
            attended: feedback.attended,
            subjectName: collab.subject_name,
          },
        },
        client
      );

      return feedback;
    });
  } catch (err) {
    if (isPgError(err) && err.code === '23505') {
      throw new ConflictError(
        'You have already submitted feedback for this collaboration.',
        'DUPLICATE_FEEDBACK'
      );
    }
    throw err;
  }
}
