import { randomUUID } from 'node:crypto';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { createNotification, toIsoString } from './common';
import {
  ALGORITHM_VERSION,
  rankPeerCandidates,
  scoreReciprocalMatch,
  type AvailabilitySlotInput,
  type CandidateEligibilityProfile,
  type CompatibilityBand,
  type CriterionBreakdown,
  type DiscoverableOpportunityCandidate,
  type KnowledgeLevel,
  type MatchingRequestInput,
  type MatchRecommendationOutput,
  type OpportunityStatus,
  type OpportunityType,
  type RecommendationType,
  type TeachTopicEntry,
} from './matchingEngine';

export interface SubjectTopicDto {
  id: string;
  subjectId: string;
  slug: string;
  name: string;
  clusterKey?: string;
  aliases: string[];
}

export interface LearningOpportunityDto {
  id: string;
  studentId: string;
  studentDisplayName: string;
  branch?: string;
  semester?: number;
  opportunityType: OpportunityType;
  subjectId: string | null;
  subjectName: string;
  subjectCode: string | null;
  topicIds: string[];
  selectedTopics: string[];
  reverseSubjectId: string | null;
  reverseSubjectName: string | null;
  reverseSubjectCode: string | null;
  reverseTopicIds: string[];
  reverseTopics: string[];
  learningGoal: string;
  currentKnowledgeLevel: KnowledgeLevel;
  expertiseLevel: KnowledgeLevel | null;
  teachingCapabilities: string[];
  preferredLearningMethods: string[];
  languages: string[];
  learningFormat: string;
  mandatoryFormat: boolean;
  availabilitySlots?: AvailabilitySlotInput[];
  sessionDurationMinutes: number;
  description: string;
  discoverable: boolean;
  maxCollaborations: number | null;
  activeCollaborationsCount: number;
  status: OpportunityStatus;
  expiresAt: string | null;
  legacyLearningRequestId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedRecommendationCard {
  candidateId: string;
  displayName: string;
  branch?: string;
  semester?: number;
  relevantTopics: string[];
  score: number;
  band: CompatibilityBand;
  criterionScores: CriterionBreakdown;
  reasons: string[];
  limitations: string[];
  overlappingMinutes: number;
  overlapSummary: string;
  matchedTopics: string[];
  relatedTopicsMatched: string[];
  algorithmVersion: string;
  calculatedAt: string;
  existingMatchStatus: 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired' | null;
  existingMatchId: string | null;
  targetOpportunityId?: string;
  recommendationType: RecommendationType;
  forwardScore?: number;
  reverseScore?: number;
  reciprocalSummary?: {
    theyTeachYou: string[];
    youTeachThem: string[];
  };
  candidateCanTeach?: string[];
  candidateWantsToLearn?: string[];
}

export interface RecommendationBundleDto {
  opportunityId: string;
  directRecommendations: UnifiedRecommendationCard[];
  reciprocalRecommendations: UnifiedRecommendationCard[];
  recommendations: UnifiedRecommendationCard[];
}

export interface RawOpportunityRow {
  id: string;
  student_id: string;
  opportunity_type: OpportunityType;
  subject_id: string | null;
  subject_name: string;
  subject_code: string | null;
  topic_ids: string[] | null;
  selected_topics: string[] | null;
  reverse_subject_id: string | null;
  reverse_subject_name: string | null;
  reverse_subject_code: string | null;
  reverse_topic_ids: string[] | null;
  reverse_topics: string[] | null;
  learning_goal: string;
  current_knowledge_level: KnowledgeLevel;
  expertise_level: KnowledgeLevel | null;
  teaching_capabilities: string[] | null;
  preferred_learning_methods: string[] | null;
  languages: string[] | null;
  learning_format: string;
  mandatory_format: boolean;
  availability_slots: unknown;
  session_duration_minutes: number;
  description: string | null;
  discoverable: boolean;
  max_collaborations: number | null;
  status: OpportunityStatus;
  expires_at: Date | string | null;
  legacy_learning_request_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  student_name?: string;
  student_branch?: string | null;
  student_semester?: number | null;
  student_role?: string;
  student_status?: string;
  profile_discoverable?: boolean | null;
  profile_is_available?: boolean | null;
  active_collaborations_count?: number | string | null;
}

interface RawCandidateStudentRow {
  user_id: string;
  name: string;
  member_id: string;
  branch: string | null;
  semester: number | null;
  role: string;
  status: string;
  bio: string | null;
  user_subjects: string[] | null;
  user_skills: string[] | null;
  user_study_preferences: string[] | null;
  user_study_mode: string | null;
  profile_id: string | null;
  discoverable: boolean | null;
  is_available: boolean | null;
  learning_intro: string | null;
  teach_topics: unknown;
  learn_topics: string[] | null;
  learn_topics_structured: unknown;
  profile_subjects: string[] | null;
  current_knowledge_level: KnowledgeLevel | null;
  preferred_learning_methods: string[] | null;
  languages: string[] | null;
  preferred_formats: string[] | null;
  reliability_score: string | number | null;
  completed_collaborations: number | null;
  max_active_collaborations: number | null;
}

interface RawSlotRow {
  user_id: string;
  day_of_week: number;
  start_minute: number;
  end_minute: number;
  timezone: string;
}

function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<QueryResult<T>> {
  return client ? client.query<T>(text, params) : query<T>(text, params);
}

export function uniqueTrimmed(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function parseTeachTopics(raw: unknown): TeachTopicEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: TeachTopicEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const subjectName =
      typeof obj.subjectName === 'string'
        ? obj.subjectName.trim()
        : typeof obj.subject_name === 'string'
          ? obj.subject_name.trim()
          : '';
    if (!subjectName) continue;
    const rawTopicIds = obj.topicIds ?? obj.topic_ids;
    entries.push({
      ...(typeof obj.subjectId === 'string' && obj.subjectId.trim()
        ? { subjectId: obj.subjectId.trim() }
        : typeof obj.subject_id === 'string' && obj.subject_id.trim()
          ? { subjectId: obj.subject_id.trim() }
          : {}),
      ...(typeof obj.subjectCode === 'string' && obj.subjectCode.trim()
        ? { subjectCode: obj.subjectCode.trim() }
        : typeof obj.subject_code === 'string' && obj.subject_code.trim()
          ? { subjectCode: obj.subject_code.trim() }
          : {}),
      subjectName,
      ...(Array.isArray(rawTopicIds)
        ? { topicIds: rawTopicIds.map(String).filter(Boolean) }
        : {}),
      topics: Array.isArray(obj.topics) ? obj.topics.map(String) : [],
      relatedTopics: Array.isArray(obj.relatedTopics ?? obj.related_topics)
        ? ((obj.relatedTopics ?? obj.related_topics) as unknown[]).map(String)
        : [],
      ...(obj.maxTeachLevel === 'Beginner' ||
      obj.maxTeachLevel === 'Intermediate' ||
      obj.maxTeachLevel === 'Advanced'
        ? { maxTeachLevel: obj.maxTeachLevel }
        : {}),
      goals: Array.isArray(obj.goals) ? obj.goals.map(String) : [],
    });
  }
  return entries;
}

export function parseAvailabilityJson(raw: unknown): AvailabilitySlotInput[] {
  if (!Array.isArray(raw)) return [];
  const slots: AvailabilitySlotInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const dayOfWeek = Number(obj.dayOfWeek ?? obj.day_of_week);
    const startMinute = Number(obj.startMinute ?? obj.start_minute);
    const endMinute = Number(obj.endMinute ?? obj.end_minute);
    const timezone = String(obj.timezone ?? 'Asia/Kolkata').trim();
    if (
      Number.isInteger(dayOfWeek) &&
      dayOfWeek >= 0 &&
      dayOfWeek <= 6 &&
      Number.isInteger(startMinute) &&
      Number.isInteger(endMinute) &&
      startMinute >= 0 &&
      endMinute <= 1440 &&
      startMinute < endMinute &&
      timezone
    ) {
      slots.push({ dayOfWeek, startMinute, endMinute, timezone });
    }
  }
  return slots;
}

export function mapOpportunityRowForViewer(
  row: RawOpportunityRow,
  viewerId: string,
  activeCollaborationsCount = Number(row.active_collaborations_count ?? 0)
): LearningOpportunityDto {
  const isOwner = row.student_id === viewerId;
  const slots = isOwner ? parseAvailabilityJson(row.availability_slots) : undefined;

  return {
    id: row.id,
    studentId: row.student_id,
    studentDisplayName: row.student_name ?? 'Student',
    ...(row.student_branch ? { branch: row.student_branch } : {}),
    ...(row.student_semester != null ? { semester: Number(row.student_semester) } : {}),
    opportunityType: row.opportunity_type,
    subjectId: row.subject_id ?? null,
    subjectName: row.subject_name,
    subjectCode: row.subject_code ?? null,
    topicIds: row.topic_ids ?? [],
    selectedTopics: row.selected_topics ?? [],
    reverseSubjectId: row.reverse_subject_id ?? null,
    reverseSubjectName: row.reverse_subject_name ?? null,
    reverseSubjectCode: row.reverse_subject_code ?? null,
    reverseTopicIds: row.reverse_topic_ids ?? [],
    reverseTopics: row.reverse_topics ?? [],
    learningGoal: row.learning_goal,
    currentKnowledgeLevel: row.current_knowledge_level,
    expertiseLevel: row.expertise_level ?? null,
    teachingCapabilities: row.teaching_capabilities ?? [],
    preferredLearningMethods: row.preferred_learning_methods ?? [],
    languages: row.languages ?? ['English'],
    learningFormat: row.learning_format,
    mandatoryFormat: Boolean(row.mandatory_format),
    ...(isOwner ? { availabilitySlots: slots } : {}),
    sessionDurationMinutes: Number(row.session_duration_minutes),
    description: row.description ?? '',
    discoverable: Boolean(row.discoverable),
    maxCollaborations:
      row.max_collaborations !== null && row.max_collaborations !== undefined
        ? Number(row.max_collaborations)
        : null,
    activeCollaborationsCount: Number(activeCollaborationsCount || 0),
    status: row.status,
    expiresAt: row.expires_at ? toIsoString(row.expires_at) ?? null : null,
    legacyLearningRequestId: row.legacy_learning_request_id ?? null,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

export function opportunityRowToCandidateOpp(
  row: RawOpportunityRow,
  activeOpportunityCollaborations: number
): DiscoverableOpportunityCandidate {
  return {
    opportunityId: row.id,
    studentId: row.student_id,
    opportunityType: row.opportunity_type,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    topicIds: row.topic_ids ?? [],
    selectedTopics: row.selected_topics ?? [],
    reverseSubjectId: row.reverse_subject_id,
    reverseSubjectCode: row.reverse_subject_code,
    reverseSubjectName: row.reverse_subject_name,
    reverseTopicIds: row.reverse_topic_ids ?? [],
    reverseTopics: row.reverse_topics ?? [],
    learningGoal: row.learning_goal,
    knowledgeLevel: row.current_knowledge_level,
    expertiseLevel: row.expertise_level,
    teachingCapabilities: row.teaching_capabilities ?? [],
    preferredLearningMethods: row.preferred_learning_methods ?? [],
    languages: row.languages ?? ['English'],
    learningFormat: row.learning_format,
    mandatoryFormat: Boolean(row.mandatory_format),
    availabilitySlots: parseAvailabilityJson(row.availability_slots),
    sessionDurationMinutes: Number(row.session_duration_minutes),
    maxCollaborations:
      row.max_collaborations !== null && row.max_collaborations !== undefined
        ? Number(row.max_collaborations)
        : null,
    activeOpportunityCollaborations,
    status: row.status,
    expiresAt: row.expires_at,
    discoverable: Boolean(row.discoverable),
  };
}

const EXPIRE_STALE_COOLDOWN_MS = 60_000;
let lastExpireStaleAt = 0;
let inFlightExpireStale: Promise<string[]> | null = null;

export async function expireStaleOpportunities(
  client?: PoolClient,
  options?: { force?: boolean }
): Promise<string[]> {
  if (!options?.force && Date.now() - lastExpireStaleAt < EXPIRE_STALE_COOLDOWN_MS) {
    return [];
  }
  if (!client && !options?.force && inFlightExpireStale) {
    return inFlightExpireStale;
  }

  const run = async (tx: PoolClient): Promise<string[]> => {
    const expiredRes = await tx.query<{
      id: string;
      legacy_learning_request_id: string | null;
      subject_name: string;
    }>(
      `UPDATE learning_opportunities
       SET status = 'EXPIRED'
       WHERE status = 'ACTIVE'
         AND expires_at IS NOT NULL
         AND expires_at <= NOW()
       RETURNING id, legacy_learning_request_id, subject_name`
    );

    if (expiredRes.rows.length === 0) {
      return [];
    }

    const oppIds = expiredRes.rows.map((r) => r.id);
    const legacyIds = expiredRes.rows
      .map((r) => r.legacy_learning_request_id)
      .filter((id): id is string => Boolean(id));

    if (legacyIds.length > 0) {
      await tx.query(
        `UPDATE peer_learning_requests
         SET status = 'CLOSED'
         WHERE id = ANY($1::text[])
           AND status = 'OPEN'`,
        [legacyIds]
      );
    }

    const expiredMatchesRes = await tx.query<{
      id: string;
      requester_id: string;
      candidate_name: string;
      subject_name: string;
    }>(
      `UPDATE peer_match_requests pmr
       SET status = 'Expired',
           responded_at = NOW()
       FROM users cand_u,
            learning_opportunities lo
       WHERE (pmr.opportunity_id = ANY($1::text[]) OR pmr.target_opportunity_id = ANY($1::text[]))
         AND pmr.status = 'Pending'
         AND cand_u.id = pmr.candidate_id
         AND lo.id = COALESCE(pmr.opportunity_id, pmr.target_opportunity_id)
       RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, lo.subject_name`,
      [oppIds]
    );

    for (const row of expiredMatchesRes.rows) {
      await createNotification(
        {
          userId: row.requester_id,
          type: 'MATCH_REQUEST_EXPIRED',
          title: 'Peer Match Request Expired',
          description: `Your match request to ${row.candidate_name} for ${row.subject_name} expired because the opportunity expired.`,
          message: `Your match request to ${row.candidate_name} for ${row.subject_name} expired.`,
          relatedEntityType: 'match_request',
          relatedEntityId: row.id,
          dedupKey: `match-expired:${row.id}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${row.id}`,
          metadata: {
            matchRequestId: row.id,
            subjectName: row.subject_name,
          },
        },
        tx
      );
    }

    return oppIds;
  };

  const execPromise = (client ? run(client) : withTransaction(run)).then((ids) => {
    lastExpireStaleAt = Date.now();
    return ids;
  });

  if (!client) {
    inFlightExpireStale = execPromise.finally(() => {
      if (inFlightExpireStale === execPromise) {
        inFlightExpireStale = null;
      }
    });
    return inFlightExpireStale;
  }

  return execPromise;
}

export async function cancelOrExpirePendingMatchesForOpportunity(
  opportunityId: string,
  subjectName: string,
  client: PoolClient
): Promise<void> {
  // Outgoing match requests created FROM this opportunity -> Cancelled
  const cancelledOutgoing = await client.query<{
    id: string;
    candidate_id: string;
  }>(
    `UPDATE peer_match_requests
     SET status = 'Cancelled',
         responded_at = NOW()
     WHERE opportunity_id = $1
       AND status = 'Pending'
     RETURNING id, candidate_id`,
    [opportunityId]
  );

  for (const row of cancelledOutgoing.rows) {
    await createNotification(
      {
        userId: row.candidate_id,
        type: 'MATCH_REQUEST_CANCELLED',
        title: 'Peer Match Request Cancelled',
        description: `A match request for ${subjectName} was cancelled because the opportunity was paused or withdrawn.`,
        message: `Match request for ${subjectName} was cancelled.`,
        relatedEntityType: 'match_request',
        relatedEntityId: row.id,
        dedupKey: `match-cancelled:${row.id}`,
        actionPath: `/student/peer-connect?tab=requests&matchId=${row.id}`,
        metadata: {
          matchRequestId: row.id,
          opportunityId,
          subjectName,
        },
      },
      client
    );
  }

  // Incoming match requests targeting THIS opportunity -> Expired
  const expiredIncoming = await client.query<{
    id: string;
    requester_id: string;
    candidate_name: string;
  }>(
    `UPDATE peer_match_requests pmr
     SET status = 'Expired',
         responded_at = NOW()
     FROM users cand_u
     WHERE pmr.target_opportunity_id = $1
       AND pmr.status = 'Pending'
       AND cand_u.id = pmr.candidate_id
     RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name`,
    [opportunityId]
  );

  for (const row of expiredIncoming.rows) {
    await createNotification(
      {
        userId: row.requester_id,
        type: 'MATCH_REQUEST_EXPIRED',
        title: 'Peer Match Request Expired',
        description: `Your match request to ${row.candidate_name} for ${subjectName} expired because the target opportunity is no longer active.`,
        message: `Your match request to ${row.candidate_name} for ${subjectName} expired.`,
        relatedEntityType: 'match_request',
        relatedEntityId: row.id,
        dedupKey: `match-expired:${row.id}`,
        actionPath: `/student/peer-connect?tab=requests&matchId=${row.id}`,
        metadata: {
          matchRequestId: row.id,
          targetOpportunityId: opportunityId,
          subjectName,
        },
      },
      client
    );
  }
}

async function resolveSubjectFields(
  subjectId: string | null | undefined,
  subjectName: string | null | undefined,
  subjectCode: string | null | undefined,
  client: PoolClient
): Promise<{
  subjectId: string | null;
  subjectName: string;
  subjectCode: string | null;
}> {
  const cleanId = subjectId?.trim() || null;
  let resolvedName = (subjectName ?? '').trim();
  let resolvedCode = subjectCode?.trim() || null;

  if (cleanId) {
    const res = await client.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM subjects WHERE id = $1 LIMIT 1`,
      [cleanId]
    );
    if (!res.rows[0]) {
      throw new BadRequestError(
        `Referenced subject '${cleanId}' does not exist.`,
        'SUBJECT_NOT_FOUND'
      );
    }
    return {
      subjectId: res.rows[0].id,
      subjectName: res.rows[0].name,
      subjectCode: res.rows[0].code,
    };
  }

  return {
    subjectId: null,
    subjectName: resolvedName,
    subjectCode: resolvedCode,
  };
}

async function resolveTopicIdsAndNames(
  topicIds: readonly string[],
  selectedTopics: readonly string[],
  client: PoolClient
): Promise<{ topicIds: string[]; selectedTopics: string[] }> {
  const cleanIds = uniqueTrimmed(topicIds);
  const resolvedNames: string[] = [];

  if (cleanIds.length > 0) {
    const res = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM subject_topics WHERE id = ANY($1::text[])`,
      [cleanIds]
    );
    const byId = new Map(res.rows.map((r) => [r.id, r.name]));
    for (const id of cleanIds) {
      const name = byId.get(id);
      if (!name) {
        throw new ValidationError(`Referenced topic '${id}' does not exist.`);
      }
      resolvedNames.push(name);
    }
  }

  return {
    topicIds: cleanIds,
    selectedTopics: uniqueTrimmed([...resolvedNames, ...selectedTopics]),
  };
}

export async function listSubjectTopics(
  subjectId?: string
): Promise<SubjectTopicDto[]> {
  const cleanSubjectId = subjectId?.trim();
  const res = cleanSubjectId
    ? await query<{
        id: string;
        subject_id: string;
        slug: string;
        name: string;
        cluster_key: string | null;
        aliases: string[] | null;
      }>(
        `SELECT id, subject_id, slug, name, cluster_key, aliases
         FROM subject_topics
         WHERE subject_id = $1
         ORDER BY name ASC`,
        [cleanSubjectId]
      )
    : await query<{
        id: string;
        subject_id: string;
        slug: string;
        name: string;
        cluster_key: string | null;
        aliases: string[] | null;
      }>(
        `SELECT id, subject_id, slug, name, cluster_key, aliases
         FROM subject_topics
         ORDER BY subject_id ASC, name ASC`
      );

  return res.rows.map((row) => ({
    id: row.id,
    subjectId: row.subject_id,
    slug: row.slug,
    name: row.name,
    ...(row.cluster_key ? { clusterKey: row.cluster_key } : {}),
    aliases: row.aliases ?? [],
  }));
}

async function getActiveCollaborationCountsByOpportunity(
  opportunityIds: readonly string[],
  client?: PoolClient
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (opportunityIds.length === 0) return counts;

  const res = await dbQuery<{ opp_id: string; cnt: string }>(
    `SELECT opp_id, COUNT(*)::TEXT AS cnt
     FROM (
       SELECT opportunity_id AS opp_id
       FROM peer_collaborations
       WHERE status = 'Active' AND opportunity_id = ANY($1::text[])
       UNION ALL
       SELECT target_opportunity_id AS opp_id
       FROM peer_collaborations
       WHERE status = 'Active' AND target_opportunity_id = ANY($1::text[])
     ) sub
     GROUP BY opp_id`,
    [opportunityIds],
    client
  );

  for (const row of res.rows) {
    counts.set(row.opp_id, Number(row.cnt));
  }
  return counts;
}

export async function getActiveCollaborationCountsByUser(
  userIds: readonly string[],
  client?: PoolClient
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (userIds.length === 0) return counts;

  const res = await dbQuery<{ user_id: string; cnt: string }>(
    `SELECT user_id, COUNT(*)::TEXT AS cnt
     FROM (
       SELECT requester_id AS user_id
       FROM peer_collaborations
       WHERE status = 'Active' AND requester_id = ANY($1::text[])
       UNION ALL
       SELECT candidate_id AS user_id
       FROM peer_collaborations
       WHERE status = 'Active' AND candidate_id = ANY($1::text[])
     ) sub
     GROUP BY user_id`,
    [userIds],
    client
  );

  for (const row of res.rows) {
    counts.set(row.user_id, Number(row.cnt));
  }
  return counts;
}

export async function getBidirectionalBlockedIds(
  userId: string,
  client?: PoolClient
): Promise<Set<string>> {
  const res = await dbQuery<{ other_id: string }>(
    `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS other_id
     FROM peer_blocks
     WHERE blocker_id = $1 OR blocked_id = $1`,
    [userId],
    client
  );
  return new Set(res.rows.map((r) => r.other_id));
}

async function getUserAvailabilitySlots(
  userId: string,
  client?: PoolClient
): Promise<AvailabilitySlotInput[]> {
  const res = await dbQuery<RawSlotRow>(
    `SELECT user_id, day_of_week, start_minute, end_minute, timezone
     FROM peer_availability_slots
     WHERE user_id = $1 AND is_active = TRUE
     ORDER BY day_of_week ASC, start_minute ASC`,
    [userId],
    client
  );
  return res.rows.map((r) => ({
    dayOfWeek: Number(r.day_of_week),
    startMinute: Number(r.start_minute),
    endMinute: Number(r.end_minute),
    timezone: r.timezone,
  }));
}

function buildStudentBaseProfile(
  row: RawCandidateStudentRow,
  slots: AvailabilitySlotInput[],
  activeCollaborationsCount: number
): CandidateEligibilityProfile {
  const hasProfile = Boolean(row.profile_id);
  const teachTopics = parseTeachTopics(row.teach_topics);
  const learnTopicsStructured = parseTeachTopics(row.learn_topics_structured);
  const subjects = hasProfile
    ? row.profile_subjects ?? []
    : row.user_subjects ?? [];
  const preferredLearningMethods = hasProfile
    ? row.preferred_learning_methods ?? []
    : row.user_study_preferences ?? [];
  const languages = hasProfile ? row.languages ?? [] : [];
  const preferredFormats = hasProfile
    ? row.preferred_formats ?? []
    : row.user_study_mode
      ? [row.user_study_mode]
      : [];

  return {
    userId: row.user_id,
    displayName: row.name,
    memberId: row.member_id,
    branch: row.branch,
    semester: row.semester,
    role: row.role,
    status: row.status,
    discoverable: hasProfile
      ? Boolean(row.discoverable) && Boolean(row.is_available)
      : true,
    learningIntro: hasProfile ? row.learning_intro ?? '' : row.bio ?? '',
    teachTopics,
    subjects,
    skills: row.user_skills ?? [],
    currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
    preferredLearningMethods,
    languages,
    preferredFormats,
    reliabilityScore:
      row.reliability_score !== null && row.reliability_score !== undefined
        ? Number(row.reliability_score)
        : null,
    completedCollaborations: Number(row.completed_collaborations ?? 0),
    availabilitySlots: slots,
    maxActiveCollaborations:
      row.max_active_collaborations !== null &&
      row.max_active_collaborations !== undefined
        ? Number(row.max_active_collaborations)
        : null,
    activeCollaborationsCount,
    learnTopicsStructured,
    learnTopics: row.learn_topics ?? [],
  };
}

export async function loadSingleCandidateBaseProfile(
  userId: string,
  client?: PoolClient
): Promise<CandidateEligibilityProfile | null> {
  const res = await dbQuery<RawCandidateStudentRow>(
    `SELECT u.id AS user_id, u.name, u.member_id, u.branch, u.semester,
            u.role, u.status, u.bio, u.subjects AS user_subjects, u.skills AS user_skills,
            u.study_preferences AS user_study_preferences, u.study_mode AS user_study_mode,
            p.id AS profile_id, p.discoverable, p.is_available, p.learning_intro,
            p.teach_topics, p.learn_topics, p.learn_topics_structured,
            p.subjects AS profile_subjects, p.current_knowledge_level,
            p.preferred_learning_methods, p.languages, p.preferred_formats,
            p.reliability_score, p.completed_collaborations, p.max_active_collaborations
     FROM users u
     LEFT JOIN peer_learning_profiles p ON p.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [userId],
    client
  );
  const row = res.rows[0];
  if (!row) return null;

  const [slots, activeCollabCounts] = await Promise.all([
    getUserAvailabilitySlots(userId, client),
    getActiveCollaborationCountsByUser([userId], client),
  ]);

  return buildStudentBaseProfile(
    row,
    slots,
    activeCollabCounts.get(userId) ?? 0
  );
}

async function buildMatchingRequestFromOpportunity(
  oppRow: RawOpportunityRow,
  client: PoolClient
): Promise<MatchingRequestInput> {
  const explicitSlots = parseAvailabilityJson(oppRow.availability_slots);
  const requesterAvailability =
    explicitSlots.length > 0
      ? explicitSlots
      : await getUserAvailabilitySlots(oppRow.student_id, client);

  return {
    id: oppRow.id,
    requesterId: oppRow.student_id,
    subjectId: oppRow.subject_id,
    subjectName: oppRow.subject_name,
    subjectCode: oppRow.subject_code,
    topicIds: oppRow.topic_ids ?? [],
    selectedTopics: oppRow.selected_topics ?? [],
    learningGoal: oppRow.learning_goal,
    knowledgeLevel: oppRow.current_knowledge_level,
    preferredMethods: oppRow.preferred_learning_methods ?? [],
    preferredLanguage: (oppRow.languages && oppRow.languages[0]) || 'English',
    learningFormat: oppRow.learning_format,
    mandatoryFormat: Boolean(oppRow.mandatory_format),
    sessionDurationMinutes: Number(oppRow.session_duration_minutes),
    requesterAvailability,
    opportunityType: oppRow.opportunity_type,
    reverseSubjectId: oppRow.reverse_subject_id,
    reverseSubjectName: oppRow.reverse_subject_name,
    reverseSubjectCode: oppRow.reverse_subject_code,
    reverseTopicIds: oppRow.reverse_topic_ids ?? [],
    reverseTopics: oppRow.reverse_topics ?? [],
  };
}

function collectRelevantTopicsForCard(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
  rec: MatchRecommendationOutput
): string[] {
  if (rec.reciprocalSummary) {
    return uniqueTrimmed([
      ...rec.reciprocalSummary.theyTeachYou,
      ...rec.reciprocalSummary.youTeachThem,
    ]).slice(0, 12);
  }
  if (rec.candidateCanTeach && rec.candidateCanTeach.length > 0) {
    return uniqueTrimmed([...rec.matchedTopics, ...rec.candidateCanTeach]).slice(0, 12);
  }
  if (rec.candidateWantsToLearn && rec.candidateWantsToLearn.length > 0) {
    return uniqueTrimmed([...rec.matchedTopics, ...rec.candidateWantsToLearn]).slice(0, 12);
  }

  const reqSubLower = request.subjectName.trim().toLowerCase();
  const reqCodeLower = request.subjectCode?.trim().toLowerCase() ?? '';
  const matchingEntries = candidate.teachTopics.filter((entry) => {
    if (request.subjectId && entry.subjectId === request.subjectId) return true;
    if (
      reqCodeLower &&
      entry.subjectCode &&
      entry.subjectCode.trim().toLowerCase() === reqCodeLower
    ) {
      return true;
    }
    return entry.subjectName.trim().toLowerCase() === reqSubLower;
  });

  const pool =
    matchingEntries.length > 0
      ? matchingEntries.flatMap((e) => e.topics)
      : candidate.teachTopics.flatMap((e) => e.topics);

  return uniqueTrimmed([...rec.matchedTopics, ...pool]).slice(0, 12);
}

function sortRecommendationsDeterministically(
  items: MatchRecommendationOutput[],
  completedMap: Map<string, number>
): MatchRecommendationOutput[] {
  return [...items].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const subjA = a.criterionScores.subjectTopic ?? 0;
    const subjB = b.criterionScores.subjectTopic ?? 0;
    if (subjB !== subjA) return subjB - subjA;
    if (b.overlappingMinutes !== a.overlappingMinutes) {
      return b.overlappingMinutes - a.overlappingMinutes;
    }
    const compA = completedMap.get(a.candidateId) ?? 0;
    const compB = completedMap.get(b.candidateId) ?? 0;
    if (compB !== compA) return compB - compA;
    const idCmp = a.candidateId.localeCompare(b.candidateId);
    if (idCmp !== 0) return idCmp;
    return (a.targetOpportunityId ?? '').localeCompare(b.targetOpportunityId ?? '');
  });
}

function buildTeachEntriesFromOpportunities(
  opps: readonly RawOpportunityRow[],
  fallbackLevel: KnowledgeLevel
): TeachTopicEntry[] {
  const entries: TeachTopicEntry[] = [];
  for (const opp of opps) {
    if (opp.opportunity_type === 'AVAILABLE_TO_TEACH') {
      entries.push({
        ...(opp.subject_id ? { subjectId: opp.subject_id } : {}),
        ...(opp.subject_code ? { subjectCode: opp.subject_code } : {}),
        subjectName: opp.subject_name,
        ...(opp.topic_ids?.length ? { topicIds: [...opp.topic_ids] } : {}),
        topics: [...(opp.selected_topics ?? [])],
        maxTeachLevel: opp.expertise_level ?? opp.current_knowledge_level ?? fallbackLevel,
        goals: uniqueTrimmed([
          opp.learning_goal,
          ...(opp.teaching_capabilities ?? []),
        ]),
      });
    } else if (
      opp.opportunity_type === 'MUTUAL_LEARNING' &&
      (opp.reverse_subject_name?.trim() || opp.reverse_subject_id)
    ) {
      entries.push({
        ...(opp.reverse_subject_id ? { subjectId: opp.reverse_subject_id } : {}),
        ...(opp.reverse_subject_code ? { subjectCode: opp.reverse_subject_code } : {}),
        subjectName: opp.reverse_subject_name ?? '',
        ...(opp.reverse_topic_ids?.length ? { topicIds: [...opp.reverse_topic_ids] } : {}),
        topics: [...(opp.reverse_topics ?? [])],
        maxTeachLevel: opp.expertise_level ?? fallbackLevel,
        goals: uniqueTrimmed(opp.teaching_capabilities ?? []),
      });
    }
  }
  return entries;
}

export async function computeAndPersistOpportunityRecommendations(
  oppRow: RawOpportunityRow,
  client: PoolClient
): Promise<RecommendationBundleDto> {
  const [
    studentsRes,
    activeOppsRes,
    blockedIds,
    requesterProfile,
    matchingInput,
    existingMatchesRes,
  ] = await Promise.all([
    client.query<RawCandidateStudentRow>(
      `SELECT u.id AS user_id, u.name, u.member_id, u.branch, u.semester,
              u.role, u.status, u.bio, u.subjects AS user_subjects, u.skills AS user_skills,
              u.study_preferences AS user_study_preferences, u.study_mode AS user_study_mode,
              p.id AS profile_id, p.discoverable, p.is_available, p.learning_intro,
              p.teach_topics, p.learn_topics, p.learn_topics_structured,
              p.subjects AS profile_subjects, p.current_knowledge_level,
              p.preferred_learning_methods, p.languages, p.preferred_formats,
              p.reliability_score, p.completed_collaborations, p.max_active_collaborations
       FROM users u
       LEFT JOIN peer_learning_profiles p ON p.user_id = u.id
       WHERE u.id <> $1
         AND u.role = 'STUDENT'
         AND u.status = 'ACTIVE'
       ORDER BY u.updated_at DESC NULLS LAST, u.created_at DESC
       LIMIT 200`,
      [oppRow.student_id]
    ),
    client.query<RawOpportunityRow>(
      `SELECT lo.*
       FROM learning_opportunities lo
       JOIN users u ON u.id = lo.student_id
       LEFT JOIN peer_learning_profiles p ON p.user_id = lo.student_id
       WHERE lo.status = 'ACTIVE'
         AND lo.discoverable = TRUE
         AND (lo.expires_at IS NULL OR lo.expires_at > NOW())
         AND u.role = 'STUDENT'
         AND u.status = 'ACTIVE'
         AND COALESCE(p.discoverable, TRUE) = TRUE
         AND COALESCE(p.is_available, TRUE) = TRUE
       ORDER BY lo.updated_at DESC, lo.created_at DESC
       LIMIT 200`,
      []
    ),
    getBidirectionalBlockedIds(oppRow.student_id, client),
    loadSingleCandidateBaseProfile(oppRow.student_id, client),
    buildMatchingRequestFromOpportunity(oppRow, client),
    client.query<{
      id: string;
      requester_id: string;
      candidate_id: string;
      target_opportunity_id: string | null;
      status: 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired';
    }>(
      `SELECT id, requester_id, candidate_id, target_opportunity_id, status
       FROM peer_match_requests
       WHERE opportunity_id = $1
       ORDER BY created_at DESC`,
      [oppRow.id]
    ),
  ]);

  const studentIds = studentsRes.rows.map((r) => r.user_id);
  const allActiveOppIds = activeOppsRes.rows.map((o) => o.id);

  const [slotsRes, userCollabCounts, oppCollabCounts] = await Promise.all([
    studentIds.length > 0
      ? client.query<RawSlotRow>(
          `SELECT user_id, day_of_week, start_minute, end_minute, timezone
           FROM peer_availability_slots
           WHERE user_id = ANY($1::text[]) AND is_active = TRUE
           ORDER BY day_of_week ASC, start_minute ASC`,
          [studentIds]
        )
      : Promise.resolve({ rows: [] as RawSlotRow[] }),
    getActiveCollaborationCountsByUser(studentIds, client),
    getActiveCollaborationCountsByOpportunity(allActiveOppIds, client),
  ]);

  const slotsByUser = new Map<string, AvailabilitySlotInput[]>();
  for (const s of slotsRes.rows) {
    const list = slotsByUser.get(s.user_id) ?? [];
    list.push({
      dayOfWeek: Number(s.day_of_week),
      startMinute: Number(s.start_minute),
      endMinute: Number(s.end_minute),
      timezone: s.timezone,
    });
    slotsByUser.set(s.user_id, list);
  }

  const oppsByStudent = new Map<string, RawOpportunityRow[]>();
  const requesterActiveOpps: RawOpportunityRow[] = [];
  for (const o of activeOppsRes.rows) {
    if (o.student_id === oppRow.student_id) {
      if (o.id !== oppRow.id) requesterActiveOpps.push(o);
      continue;
    }
    const list = oppsByStudent.get(o.student_id) ?? [];
    list.push(o);
    oppsByStudent.set(o.student_id, list);
  }

  const baseProfiles = new Map<string, CandidateEligibilityProfile>();
  const completedByUser = new Map<string, number>();
  for (const row of studentsRes.rows) {
    const profile = buildStudentBaseProfile(
      row,
      slotsByUser.get(row.user_id) ?? [],
      userCollabCounts.get(row.user_id) ?? 0
    );
    baseProfiles.set(row.user_id, profile);
    completedByUser.set(row.user_id, profile.completedCollaborations);
  }

  let directOutputs: MatchRecommendationOutput[] = [];
  let reciprocalOutputs: MatchRecommendationOutput[] = [];

  if (oppRow.opportunity_type === 'LOOKING_TO_LEARN') {
    const candidateEntries: CandidateEligibilityProfile[] = [];
    for (const [studentId, baseProfile] of baseProfiles.entries()) {
      const studentOpps = (oppsByStudent.get(studentId) ?? []).filter(
        (o) =>
          o.opportunity_type === 'AVAILABLE_TO_TEACH' ||
          o.opportunity_type === 'MUTUAL_LEARNING'
      );
      if (studentOpps.length > 0) {
        for (const o of studentOpps) {
          candidateEntries.push({
            ...baseProfile,
            targetOpportunity: opportunityRowToCandidateOpp(
              o,
              oppCollabCounts.get(o.id) ?? 0
            ),
          });
        }
      } else {
        candidateEntries.push(baseProfile);
      }
    }

    const { recommendations } = rankPeerCandidates(
      matchingInput,
      candidateEntries,
      blockedIds
    );
    directOutputs = recommendations.map((r) => ({
      ...r,
      recommendationType: 'DIRECT',
    }));
  } else if (oppRow.opportunity_type === 'AVAILABLE_TO_TEACH') {
    const candidateEntries: CandidateEligibilityProfile[] = [];
    for (const [studentId, baseProfile] of baseProfiles.entries()) {
      const studentOpps = (oppsByStudent.get(studentId) ?? []).filter(
        (o) =>
          o.opportunity_type === 'LOOKING_TO_LEARN' ||
          o.opportunity_type === 'MUTUAL_LEARNING'
      );
      if (studentOpps.length > 0) {
        for (const o of studentOpps) {
          candidateEntries.push({
            ...baseProfile,
            targetOpportunity: opportunityRowToCandidateOpp(
              o,
              oppCollabCounts.get(o.id) ?? 0
            ),
          });
        }
      } else if (
        (baseProfile.learnTopicsStructured?.length ?? 0) > 0 ||
        (baseProfile.learnTopics?.length ?? 0) > 0
      ) {
        candidateEntries.push(baseProfile);
      }
    }

    const { recommendations } = rankPeerCandidates(
      matchingInput,
      candidateEntries,
      blockedIds
    );
    directOutputs = recommendations.map((r) => ({
      ...r,
      recommendationType: 'DIRECT',
    }));
  } else {
    // MUTUAL_LEARNING: evaluate reciprocal pairs first, then direct-only forward teachers
    const requesterTeachTopics = buildTeachEntriesFromOpportunities(
      requesterActiveOpps,
      requesterProfile?.currentKnowledgeLevel ?? oppRow.current_knowledge_level
    );
    const reciprocalOpts = {
      requesterProfile: requesterProfile ?? undefined,
      requesterTeachTopics,
      requesterTeachLevel:
        oppRow.expertise_level ??
        requesterProfile?.currentKnowledgeLevel ??
        oppRow.current_knowledge_level,
      blockedIds,
    };

    const bestReciprocalByKey = new Map<string, MatchRecommendationOutput>();
    const nonReciprocalDirectPool: CandidateEligibilityProfile[] = [];

    for (const [studentId, baseProfile] of baseProfiles.entries()) {
      const allStudentOpps = oppsByStudent.get(studentId) ?? [];
      const mutualOpps = allStudentOpps.filter(
        (o) => o.opportunity_type === 'MUTUAL_LEARNING'
      );
      const teachOpps = allStudentOpps.filter(
        (o) => o.opportunity_type === 'AVAILABLE_TO_TEACH'
      );
      const learnOpps = allStudentOpps.filter(
        (o) => o.opportunity_type === 'LOOKING_TO_LEARN'
      );

      let foundReciprocalForTeachOpp = new Set<string>();

      for (const mOpp of mutualOpps) {
        const candOpp = opportunityRowToCandidateOpp(
          mOpp,
          oppCollabCounts.get(mOpp.id) ?? 0
        );
        const rec = scoreReciprocalMatch(
          matchingInput,
          { ...baseProfile, targetOpportunity: candOpp },
          reciprocalOpts
        );
        if (rec) {
          const key = `${studentId}::${mOpp.id}`;
          const prev = bestReciprocalByKey.get(key);
          if (!prev || rec.score > prev.score) {
            bestReciprocalByKey.set(key, rec);
          }
          foundReciprocalForTeachOpp.add(mOpp.id);
        } else {
          nonReciprocalDirectPool.push({
            ...baseProfile,
            targetOpportunity: candOpp,
          });
        }
      }

      for (const tOpp of teachOpps) {
        const candTeach = opportunityRowToCandidateOpp(
          tOpp,
          oppCollabCounts.get(tOpp.id) ?? 0
        );
        let matchedThisTeachOpp = false;

        if (learnOpps.length > 0) {
          for (const lOpp of learnOpps) {
            const candLearn = opportunityRowToCandidateOpp(
              lOpp,
              oppCollabCounts.get(lOpp.id) ?? 0
            );
            const rec = scoreReciprocalMatch(
              matchingInput,
              { ...baseProfile, targetOpportunity: candTeach },
              {
                ...reciprocalOpts,
                candidateTeachOpportunity: candTeach,
                candidateLearnOpportunity: candLearn,
              }
            );
            if (rec) {
              const key = `${studentId}::${tOpp.id}`;
              const prev = bestReciprocalByKey.get(key);
              if (!prev || rec.score > prev.score) {
                bestReciprocalByKey.set(key, rec);
              }
              matchedThisTeachOpp = true;
            }
          }
        } else if (
          (baseProfile.learnTopicsStructured?.length ?? 0) > 0 ||
          (baseProfile.learnTopics?.length ?? 0) > 0
        ) {
          const rec = scoreReciprocalMatch(
            matchingInput,
            { ...baseProfile, targetOpportunity: candTeach },
            {
              ...reciprocalOpts,
              candidateTeachOpportunity: candTeach,
            }
          );
          if (rec) {
            const key = `${studentId}::${tOpp.id}`;
            const prev = bestReciprocalByKey.get(key);
            if (!prev || rec.score > prev.score) {
              bestReciprocalByKey.set(key, rec);
            }
            matchedThisTeachOpp = true;
          }
        }

        if (!matchedThisTeachOpp && !foundReciprocalForTeachOpp.has(tOpp.id)) {
          nonReciprocalDirectPool.push({
            ...baseProfile,
            targetOpportunity: candTeach,
          });
        }
      }

      if (teachOpps.length === 0 && mutualOpps.length === 0) {
        let matchedProfileReciprocal = false;
        if (learnOpps.length > 0 && baseProfile.teachTopics.length > 0) {
          for (const lOpp of learnOpps) {
            const candLearn = opportunityRowToCandidateOpp(
              lOpp,
              oppCollabCounts.get(lOpp.id) ?? 0
            );
            const rec = scoreReciprocalMatch(matchingInput, baseProfile, {
              ...reciprocalOpts,
              candidateLearnOpportunity: candLearn,
            });
            if (rec) {
              const key = `${studentId}::${lOpp.id}`;
              const prev = bestReciprocalByKey.get(key);
              if (!prev || rec.score > prev.score) {
                bestReciprocalByKey.set(key, rec);
              }
              matchedProfileReciprocal = true;
            }
          }
        } else if (
          baseProfile.teachTopics.length > 0 &&
          ((baseProfile.learnTopicsStructured?.length ?? 0) > 0 ||
            (baseProfile.learnTopics?.length ?? 0) > 0)
        ) {
          const rec = scoreReciprocalMatch(
            matchingInput,
            baseProfile,
            reciprocalOpts
          );
          if (rec) {
            const key = `${studentId}::`;
            bestReciprocalByKey.set(key, rec);
            matchedProfileReciprocal = true;
          }
        }

        if (!matchedProfileReciprocal && baseProfile.teachTopics.length > 0) {
          nonReciprocalDirectPool.push(baseProfile);
        }
      }
    }

    reciprocalOutputs = sortRecommendationsDeterministically(
      Array.from(bestReciprocalByKey.values()),
      completedByUser
    );

    if (nonReciprocalDirectPool.length > 0) {
      const directReq: MatchingRequestInput = {
        ...matchingInput,
        opportunityType: 'LOOKING_TO_LEARN',
      };
      const { recommendations: directOnly } = rankPeerCandidates(
        directReq,
        nonReciprocalDirectPool,
        blockedIds
      );
      directOutputs = directOnly.map((r) => ({
        ...r,
        recommendationType: 'DIRECT',
      }));
    }
  }

  const allRecommendations = sortRecommendationsDeterministically(
    [...reciprocalOutputs, ...directOutputs],
    completedByUser
  );

  // Clean previous matching_results snapshot for this opportunity (and linked legacy request if any)
  if (oppRow.legacy_learning_request_id) {
    await client.query(
      `DELETE FROM matching_results
       WHERE opportunity_id = $1 OR learning_request_id = $2`,
      [oppRow.id, oppRow.legacy_learning_request_id]
    );
  } else {
    await client.query(
      `DELETE FROM matching_results WHERE opportunity_id = $1`,
      [oppRow.id]
    );
  }

  const calculatedAt = new Date().toISOString();
  const seenLegacyCandidateIds = new Set<string>();
  const persistedKeys = new Set<string>();
  const seenInsertKeys = new Set<string>();

  const rowsToInsert: Array<{
    id: string;
    studentId: string;
    candidateId: string;
    legacyRequestId: string | null;
    opportunityId: string;
    targetOpportunityId: string | null;
    recType: RecommendationType;
    reciprocalScore: number | null;
    score: number;
    subjectOverlapScore: number;
    availabilityOverlapScore: number;
    sharedSubjects: string[];
    matchingAvailability: string[];
    matchReason: string;
    criterionScoresJson: string;
    reasons: string[];
    limitations: string[];
    band: string;
    algorithmVersion: string;
    calculatedAt: string;
  }> = [];

  for (const rec of allRecommendations) {
    const dedupPairKey = `${rec.candidateId}::${rec.targetOpportunityId ?? ''}`;
    if (seenInsertKeys.has(dedupPairKey)) continue;
    seenInsertKeys.add(dedupPairKey);

    let legacyRequestIdToStore: string | null = null;
    if (
      oppRow.legacy_learning_request_id &&
      !seenLegacyCandidateIds.has(rec.candidateId)
    ) {
      legacyRequestIdToStore = oppRow.legacy_learning_request_id;
      seenLegacyCandidateIds.add(rec.candidateId);
    }

    const recType: RecommendationType =
      rec.recommendationType === 'RECIPROCAL' ? 'RECIPROCAL' : 'DIRECT';

    rowsToInsert.push({
      id: `mr-${randomUUID()}`,
      studentId: oppRow.student_id,
      candidateId: rec.candidateId,
      legacyRequestId: legacyRequestIdToStore,
      opportunityId: oppRow.id,
      targetOpportunityId: rec.targetOpportunityId ?? null,
      recType,
      reciprocalScore: recType === 'RECIPROCAL' ? rec.score : null,
      score: rec.score,
      subjectOverlapScore: rec.criterionScores.subjectTopic ?? 0,
      availabilityOverlapScore: rec.criterionScores.availability ?? 0,
      sharedSubjects: uniqueTrimmed([oppRow.subject_name, ...rec.matchedTopics]),
      matchingAvailability: [rec.overlapSummary],
      matchReason: rec.reasons.join('; '),
      criterionScoresJson: JSON.stringify(rec.criterionScores),
      reasons: rec.reasons,
      limitations: rec.limitations,
      band: rec.band,
      algorithmVersion: rec.algorithmVersion || ALGORITHM_VERSION,
      calculatedAt,
    });
  }

  if (rowsToInsert.length > 0) {
    const batchParams: unknown[] = [];
    const valueTuples: string[] = [];
    const COLS_PER_ROW = 20;

    for (let i = 0; i < rowsToInsert.length; i++) {
      const r = rowsToInsert[i];
      const base = i * COLS_PER_ROW;
      batchParams.push(
        r.id,
        r.studentId,
        r.candidateId,
        r.legacyRequestId,
        r.opportunityId,
        r.targetOpportunityId,
        r.recType,
        r.reciprocalScore,
        r.score,
        r.subjectOverlapScore,
        r.availabilityOverlapScore,
        r.sharedSubjects,
        r.matchingAvailability,
        r.matchReason,
        r.criterionScoresJson,
        r.reasons,
        r.limitations,
        r.band,
        r.algorithmVersion,
        r.calculatedAt
      );
      valueTuples.push(
        `($${base + 1}::text, $${base + 2}::text, $${base + 3}::text, $${base + 4}::text, ` +
          `$${base + 5}::text, $${base + 6}::text, $${base + 7}::text, $${base + 8}::numeric, ` +
          `$${base + 9}::numeric, $${base + 10}::numeric, $${base + 11}::numeric, ` +
          `$${base + 12}::text[], $${base + 13}::text[], $${base + 14}::text, ` +
          `$${base + 15}::jsonb, $${base + 16}::text[], $${base + 17}::text[], ` +
          `$${base + 18}::text, $${base + 19}::text, $${base + 20}::timestamptz)`
      );
    }

    const insertResult = await client.query<{
      matched_student_id: string;
      target_opportunity_id: string | null;
    }>(
      `INSERT INTO matching_results (
         id, student_id, matched_student_id, learning_request_id,
         opportunity_id, target_opportunity_id, recommendation_type, reciprocal_score,
         compatibility_score, subject_overlap_score, availability_overlap_score,
         shared_subjects, matching_availability, match_reason,
         status, is_sample_data,
         criterion_scores, explanation_reasons, limitation_notes,
         compatibility_band, algorithm_version, calculated_at
       )
       SELECT
         v.id, v.student_id, u.id, v.learning_request_id,
         v.opportunity_id, v.target_opportunity_id, v.recommendation_type, v.reciprocal_score,
         v.compatibility_score, v.subject_overlap_score, v.availability_overlap_score,
         v.shared_subjects, v.matching_availability, v.match_reason,
         'SUGGESTED', FALSE,
         v.criterion_scores, v.explanation_reasons, v.limitation_notes,
         v.compatibility_band, v.algorithm_version, v.calculated_at
       FROM (VALUES ${valueTuples.join(', ')}) AS v(
         id, student_id, matched_student_id, learning_request_id,
         opportunity_id, target_opportunity_id, recommendation_type, reciprocal_score,
         compatibility_score, subject_overlap_score, availability_overlap_score,
         shared_subjects, matching_availability, match_reason,
         criterion_scores, explanation_reasons, limitation_notes,
         compatibility_band, algorithm_version, calculated_at
       )
       JOIN users u ON u.id = v.matched_student_id AND u.status = 'ACTIVE'
       ON CONFLICT (opportunity_id, matched_student_id, COALESCE(target_opportunity_id, ''))
       WHERE opportunity_id IS NOT NULL
       DO UPDATE SET
         learning_request_id = EXCLUDED.learning_request_id,
         recommendation_type = EXCLUDED.recommendation_type,
         reciprocal_score = EXCLUDED.reciprocal_score,
         compatibility_score = EXCLUDED.compatibility_score,
         subject_overlap_score = EXCLUDED.subject_overlap_score,
         availability_overlap_score = EXCLUDED.availability_overlap_score,
         shared_subjects = EXCLUDED.shared_subjects,
         matching_availability = EXCLUDED.matching_availability,
         match_reason = EXCLUDED.match_reason,
         criterion_scores = EXCLUDED.criterion_scores,
         explanation_reasons = EXCLUDED.explanation_reasons,
         limitation_notes = EXCLUDED.limitation_notes,
         compatibility_band = EXCLUDED.compatibility_band,
         algorithm_version = EXCLUDED.algorithm_version,
         calculated_at = EXCLUDED.calculated_at
       RETURNING matched_student_id, target_opportunity_id`,
      batchParams
    );

    for (const row of insertResult.rows) {
      persistedKeys.add(
        `${row.matched_student_id}::${row.target_opportunity_id ?? ''}`
      );
    }
  }

  const matchByPairKey = new Map<
    string,
    { id: string; status: 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired' }
  >();
  for (const m of existingMatchesRes.rows) {
    const exactKey = `${m.candidate_id}::${m.target_opportunity_id ?? ''}`;
    if (!matchByPairKey.has(exactKey)) {
      matchByPairKey.set(exactKey, { id: m.id, status: m.status });
    }
    const fallbackKey = `${m.candidate_id}::`;
    if (!matchByPairKey.has(fallbackKey)) {
      matchByPairKey.set(fallbackKey, { id: m.id, status: m.status });
    }
  }

  const toCard = (rec: MatchRecommendationOutput): UnifiedRecommendationCard => {
    const candidate = baseProfiles.get(rec.candidateId);
    const exactMatch =
      matchByPairKey.get(`${rec.candidateId}::${rec.targetOpportunityId ?? ''}`) ??
      matchByPairKey.get(`${rec.candidateId}::`);

    return {
      candidateId: rec.candidateId,
      displayName: rec.displayName,
      ...(rec.branch ? { branch: rec.branch } : {}),
      ...(rec.semester != null ? { semester: rec.semester } : {}),
      relevantTopics: candidate
        ? collectRelevantTopicsForCard(matchingInput, candidate, rec)
        : rec.matchedTopics,
      score: rec.score,
      band: rec.band,
      criterionScores: rec.criterionScores,
      reasons: rec.reasons,
      limitations: rec.limitations,
      overlappingMinutes: rec.overlappingMinutes,
      overlapSummary: rec.overlapSummary,
      matchedTopics: rec.matchedTopics,
      relatedTopicsMatched: rec.relatedTopicsMatched,
      algorithmVersion: rec.algorithmVersion || ALGORITHM_VERSION,
      calculatedAt,
      existingMatchStatus: exactMatch?.status ?? null,
      existingMatchId: exactMatch?.id ?? null,
      ...(rec.targetOpportunityId ? { targetOpportunityId: rec.targetOpportunityId } : {}),
      recommendationType:
        rec.recommendationType === 'RECIPROCAL' ? 'RECIPROCAL' : 'DIRECT',
      ...(rec.forwardScore != null ? { forwardScore: rec.forwardScore } : {}),
      ...(rec.reverseScore != null ? { reverseScore: rec.reverseScore } : {}),
      ...(rec.reciprocalSummary ? { reciprocalSummary: rec.reciprocalSummary } : {}),
      ...(rec.candidateCanTeach ? { candidateCanTeach: rec.candidateCanTeach } : {}),
      ...(rec.candidateWantsToLearn
        ? { candidateWantsToLearn: rec.candidateWantsToLearn }
        : {}),
    };
  };

  const keepPersisted = (rec: MatchRecommendationOutput): boolean =>
    persistedKeys.has(`${rec.candidateId}::${rec.targetOpportunityId ?? ''}`);

  const directCards = directOutputs.filter(keepPersisted).map(toCard);
  const reciprocalCards = reciprocalOutputs.filter(keepPersisted).map(toCard);
  const allCards = allRecommendations.filter(keepPersisted).map(toCard);

  return {
    opportunityId: oppRow.id,
    directRecommendations: directCards,
    reciprocalRecommendations: reciprocalCards,
    recommendations: allCards,
  };
}

export async function listLearningOpportunities(
  actor: AuthenticatedUser,
  filters: {
    type?: OpportunityType;
    status?: OpportunityStatus;
    mine?: boolean;
    subjectId?: string;
    topic?: string;
    search?: string;
    page?: number;
    limit?: number;
    skipExpire?: boolean;
  }
): Promise<{
  items: LearningOpportunityDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}> {
  if (!filters.skipExpire) {
    await expireStaleOpportunities();
  }

  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: unknown[] = [actor.id];

  const nonOwnerVisibleSql = `(
    lo.status = 'ACTIVE'
    AND lo.discoverable = TRUE
    AND (lo.expires_at IS NULL OR lo.expires_at > NOW())
    AND u.status = 'ACTIVE'
    AND u.role = 'STUDENT'
    AND COALESCE(p.discoverable, TRUE) = TRUE
    AND COALESCE(p.is_available, TRUE) = TRUE
    AND NOT EXISTS (
      SELECT 1 FROM peer_blocks pb
      WHERE (pb.blocker_id = $1 AND pb.blocked_id = lo.student_id)
         OR (pb.blocker_id = lo.student_id AND pb.blocked_id = $1)
    )
  )`;

  if (filters.mine === true) {
    conditions.push(`lo.student_id = $1`);
  } else if (filters.mine === false) {
    conditions.push(`lo.student_id <> $1`);
    conditions.push(nonOwnerVisibleSql);
  } else {
    conditions.push(`(lo.student_id = $1 OR ${nonOwnerVisibleSql})`);
  }

  if (filters.type) {
    params.push(filters.type);
    conditions.push(`lo.opportunity_type = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`lo.status = $${params.length}`);
  }
  if (filters.subjectId) {
    params.push(filters.subjectId);
    conditions.push(`lo.subject_id = $${params.length}`);
  }
  if (filters.topic) {
    params.push(`%${filters.topic.trim()}%`);
    const pIdx = params.length;
    conditions.push(`(
      EXISTS (SELECT 1 FROM UNNEST(lo.selected_topics) t WHERE t ILIKE $${pIdx})
      OR EXISTS (SELECT 1 FROM UNNEST(lo.reverse_topics) rt WHERE rt ILIKE $${pIdx})
      OR EXISTS (SELECT 1 FROM UNNEST(lo.topic_ids) tid WHERE tid ILIKE $${pIdx})
    )`);
  }
  if (filters.search) {
    params.push(`%${filters.search.trim()}%`);
    const pIdx = params.length;
    conditions.push(`(
      lo.subject_name ILIKE $${pIdx}
      OR COALESCE(lo.subject_code, '') ILIKE $${pIdx}
      OR COALESCE(lo.reverse_subject_name, '') ILIKE $${pIdx}
      OR lo.description ILIKE $${pIdx}
      OR u.name ILIKE $${pIdx}
      OR EXISTS (SELECT 1 FROM UNNEST(lo.selected_topics) t WHERE t ILIKE $${pIdx})
      OR EXISTS (SELECT 1 FROM UNNEST(lo.reverse_topics) rt WHERE rt ILIKE $${pIdx})
    )`);
  }

  const whereSql = conditions.join(' AND ');

  const countRes = await query<{ total: string }>(
    `SELECT COUNT(*)::TEXT AS total
     FROM learning_opportunities lo
     JOIN users u ON u.id = lo.student_id
     LEFT JOIN peer_learning_profiles p ON p.user_id = lo.student_id
     WHERE ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const listParams = [...params, limit, offset];
  const rowsRes = await query<RawOpportunityRow>(
    `SELECT lo.*,
            u.name AS student_name,
            u.branch AS student_branch,
            u.semester AS student_semester
     FROM learning_opportunities lo
     JOIN users u ON u.id = lo.student_id
     LEFT JOIN peer_learning_profiles p ON p.user_id = lo.student_id
     WHERE ${whereSql}
     ORDER BY
       CASE lo.status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'PAUSED' THEN 2 ELSE 3 END,
       lo.updated_at DESC,
       lo.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const oppIds = rowsRes.rows.map((r) => r.id);
  const activeCounts = await getActiveCollaborationCountsByOpportunity(oppIds);

  return {
    items: rowsRes.rows.map((row) =>
      mapOpportunityRowForViewer(row, actor.id, activeCounts.get(row.id) ?? 0)
    ),
    pagination: {
      page,
      limit,
      total,
      totalPages,
    },
  };
}

export async function getLearningOpportunityById(
  actor: AuthenticatedUser,
  opportunityId: string
): Promise<LearningOpportunityDto> {
  await expireStaleOpportunities();

  const res = await query<RawOpportunityRow>(
    `SELECT lo.*,
            u.name AS student_name,
            u.branch AS student_branch,
            u.semester AS student_semester,
            u.role AS student_role,
            u.status AS student_status,
            p.discoverable AS profile_discoverable,
            p.is_available AS profile_is_available
     FROM learning_opportunities lo
     JOIN users u ON u.id = lo.student_id
     LEFT JOIN peer_learning_profiles p ON p.user_id = lo.student_id
     WHERE lo.id = $1
     LIMIT 1`,
    [opportunityId]
  );

  let row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Learning opportunity not found.', 'OPPORTUNITY_NOT_FOUND');
  }

  if (
    row.status === 'ACTIVE' &&
    row.expires_at !== null &&
    row.expires_at !== undefined &&
    new Date(row.expires_at).getTime() <= Date.now()
  ) {
    await expireStaleOpportunities(undefined, { force: true });
    const refreshedRes = await query<RawOpportunityRow>(
      `SELECT lo.*,
              u.name AS student_name,
              u.branch AS student_branch,
              u.semester AS student_semester,
              u.role AS student_role,
              u.status AS student_status,
              p.discoverable AS profile_discoverable,
              p.is_available AS profile_is_available
       FROM learning_opportunities lo
       JOIN users u ON u.id = lo.student_id
       LEFT JOIN peer_learning_profiles p ON p.user_id = lo.student_id
       WHERE lo.id = $1
       LIMIT 1`,
      [opportunityId]
    );
    if (refreshedRes.rows[0]) {
      row = refreshedRes.rows[0];
    }
  }

  if (row.student_id !== actor.id) {
    if (
      row.student_role?.toUpperCase() !== 'STUDENT' ||
      row.student_status?.toUpperCase() !== 'ACTIVE'
    ) {
      throw new ForbiddenError(
        'This learning opportunity is not available.',
        'OPPORTUNITY_FORBIDDEN'
      );
    }

    const blockedIds = await getBidirectionalBlockedIds(actor.id);
    if (blockedIds.has(row.student_id)) {
      throw new ForbiddenError(
        'This learning opportunity is not accessible due to block restrictions.',
        'PEER_BLOCKED'
      );
    }

    const profileVisible =
      row.profile_discoverable !== null && row.profile_discoverable !== undefined
        ? Boolean(row.profile_discoverable) && Boolean(row.profile_is_available ?? true)
        : true;
    const isExpired =
      row.expires_at != null && new Date(row.expires_at).getTime() <= Date.now();

    if (
      row.status !== 'ACTIVE' ||
      !row.discoverable ||
      !profileVisible ||
      isExpired
    ) {
      throw new ForbiddenError(
        'This learning opportunity is not publicly discoverable.',
        'OPPORTUNITY_NOT_ACCESSIBLE'
      );
    }
  }

  const activeCounts = await getActiveCollaborationCountsByOpportunity([row.id]);
  return mapOpportunityRowForViewer(row, actor.id, activeCounts.get(row.id) ?? 0);
}

async function mirrorOpportunityToLegacyRequest(
  oppRow: RawOpportunityRow,
  client: PoolClient
): Promise<string> {
  if (oppRow.legacy_learning_request_id) {
    const legacyStatus =
      oppRow.status === 'ACTIVE'
        ? 'OPEN'
        : oppRow.status === 'FULFILLED'
          ? 'MATCHED'
          : oppRow.status === 'CANCELLED'
            ? 'CANCELLED'
            : 'CLOSED';

    await client.query(
      `UPDATE peer_learning_requests
       SET subject_id = $2,
           subject_name = $3,
           subject_code = $4,
           selected_topics = $5,
           learning_goal = $6,
           knowledge_level = $7,
           preferred_methods = $8,
           preferred_language = $9,
           learning_format = $10,
           mandatory_format = $11,
           session_duration_minutes = $12,
           availability_preferences = $13::jsonb,
           description = $14,
           status = $15
       WHERE id = $1`,
      [
        oppRow.legacy_learning_request_id,
        oppRow.subject_id,
        oppRow.subject_name,
        oppRow.subject_code,
        oppRow.selected_topics ?? [],
        oppRow.learning_goal,
        oppRow.current_knowledge_level,
        oppRow.preferred_learning_methods ?? [],
        (oppRow.languages && oppRow.languages[0]) || 'English',
        oppRow.learning_format,
        oppRow.mandatory_format,
        oppRow.session_duration_minutes,
        JSON.stringify(parseAvailabilityJson(oppRow.availability_slots)),
        oppRow.description ?? '',
        legacyStatus,
      ]
    );
    return oppRow.legacy_learning_request_id;
  }

  const legacyId = `plr-${randomUUID()}`;
  await client.query(
    `INSERT INTO peer_learning_requests (
       id, requester_id, subject_id, subject_name, subject_code,
       selected_topics, learning_goal, knowledge_level,
       preferred_methods, preferred_language, learning_format,
       mandatory_format, session_duration_minutes, availability_preferences,
       description, status
     )
     VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8,
       $9, $10, $11,
       $12, $13, $14::jsonb,
       $15, 'OPEN'
     )`,
    [
      legacyId,
      oppRow.student_id,
      oppRow.subject_id,
      oppRow.subject_name,
      oppRow.subject_code,
      oppRow.selected_topics ?? [],
      oppRow.learning_goal,
      oppRow.current_knowledge_level,
      oppRow.preferred_learning_methods ?? [],
      (oppRow.languages && oppRow.languages[0]) || 'English',
      oppRow.learning_format,
      oppRow.mandatory_format,
      oppRow.session_duration_minutes,
      JSON.stringify(parseAvailabilityJson(oppRow.availability_slots)),
      oppRow.description ?? '',
    ]
  );

  await client.query(
    `UPDATE learning_opportunities
     SET legacy_learning_request_id = $1
     WHERE id = $2`,
    [legacyId, oppRow.id]
  );
  oppRow.legacy_learning_request_id = legacyId;
  return legacyId;
}

export async function createLearningOpportunity(
  actor: AuthenticatedUser,
  payload: {
    opportunityType?: OpportunityType;
    subjectId?: string | null;
    subjectName?: string;
    subjectCode?: string | null;
    topicIds?: string[];
    selectedTopics?: string[];
    reverseSubjectId?: string | null;
    reverseSubjectName?: string | null;
    reverseSubjectCode?: string | null;
    reverseTopicIds?: string[];
    reverseTopics?: string[];
    learningGoal?: string;
    currentKnowledgeLevel?: KnowledgeLevel;
    expertiseLevel?: KnowledgeLevel | null;
    teachingCapabilities?: string[];
    preferredLearningMethods?: string[];
    languages?: string[];
    learningFormat?: string;
    mandatoryFormat?: boolean;
    availabilitySlots?: AvailabilitySlotInput[];
    sessionDurationMinutes?: number;
    description?: string;
    discoverable?: boolean;
    maxCollaborations?: number | null;
    status?: 'DRAFT' | 'ACTIVE';
    confirmed?: boolean;
    expiresAt?: string | null;
  }
): Promise<{
  opportunity: LearningOpportunityDto;
  directRecommendations: UnifiedRecommendationCard[];
  reciprocalRecommendations: UnifiedRecommendationCard[];
  recommendations: UnifiedRecommendationCard[];
}> {
  if (payload.status === 'ACTIVE' && payload.confirmed !== true) {
    throw new ValidationError(
      'Explicit confirmation (confirmed: true) is required to publish an active learning opportunity.'
    );
  }

  const targetStatus: OpportunityStatus =
    payload.status ?? (payload.confirmed === true ? 'ACTIVE' : 'DRAFT');

  if (targetStatus === 'ACTIVE' && payload.expiresAt) {
    if (Date.parse(payload.expiresAt) <= Date.now()) {
      throw new ValidationError(
        'expiresAt must be in the future when publishing an active opportunity.'
      );
    }
  }

  return withTransaction(async (client) => {
    const oppType: OpportunityType = payload.opportunityType ?? 'LOOKING_TO_LEARN';

    const resolvedPrimary = await resolveSubjectFields(
      payload.subjectId,
      payload.subjectName,
      payload.subjectCode,
      client
    );
    if (!resolvedPrimary.subjectName) {
      throw new ValidationError('Subject name is required.');
    }

    const resolvedTopics = await resolveTopicIdsAndNames(
      payload.topicIds ?? [],
      payload.selectedTopics ?? [],
      client
    );

    const hasReverseInput = Boolean(
      payload.reverseSubjectId?.trim() ||
        payload.reverseSubjectName?.trim() ||
        (payload.reverseTopicIds?.length ?? 0) > 0 ||
        (payload.reverseTopics?.length ?? 0) > 0
    );

    const resolvedReverse = hasReverseInput
      ? await resolveSubjectFields(
          payload.reverseSubjectId,
          payload.reverseSubjectName,
          payload.reverseSubjectCode,
          client
        )
      : { subjectId: null, subjectName: '', subjectCode: null };

    const resolvedReverseTopics = await resolveTopicIdsAndNames(
      payload.reverseTopicIds ?? [],
      payload.reverseTopics ?? [],
      client
    );

    const maxCollaborations =
      payload.maxCollaborations !== undefined
        ? payload.maxCollaborations
        : oppType === 'LOOKING_TO_LEARN'
          ? 1
          : null;

    const oppId = `opp-${randomUUID()}`;
    const insertRes = await client.query<RawOpportunityRow>(
      `INSERT INTO learning_opportunities (
         id, student_id, opportunity_type,
         subject_id, subject_name, subject_code, topic_ids, selected_topics,
         reverse_subject_id, reverse_subject_name, reverse_subject_code, reverse_topic_ids, reverse_topics,
         learning_goal, current_knowledge_level, expertise_level, teaching_capabilities,
         preferred_learning_methods, languages, learning_format, mandatory_format,
         availability_slots, session_duration_minutes, description, discoverable,
         max_collaborations, status, expires_at
       )
       VALUES (
         $1, $2, $3,
         $4, $5, $6, $7, $8,
         $9, $10, $11, $12, $13,
         $14, $15, $16, $17,
         $18, $19, $20, $21,
         $22::jsonb, $23, $24, $25,
         $26, $27, $28::timestamptz
       )
       RETURNING *`,
      [
        oppId,
        actor.id,
        oppType,
        resolvedPrimary.subjectId,
        resolvedPrimary.subjectName,
        resolvedPrimary.subjectCode,
        resolvedTopics.topicIds,
        resolvedTopics.selectedTopics,
        resolvedReverse.subjectId,
        resolvedReverse.subjectName || null,
        resolvedReverse.subjectCode,
        resolvedReverseTopics.topicIds,
        resolvedReverseTopics.selectedTopics,
        (payload.learningGoal ?? 'Conceptual understanding').trim(),
        payload.currentKnowledgeLevel ?? 'Intermediate',
        payload.expertiseLevel ?? null,
        uniqueTrimmed(payload.teachingCapabilities ?? []),
        uniqueTrimmed(payload.preferredLearningMethods ?? []),
        uniqueTrimmed(
          payload.languages && payload.languages.length > 0
            ? payload.languages
            : ['English']
        ),
        (payload.learningFormat ?? 'Online').trim(),
        payload.mandatoryFormat ?? true,
        JSON.stringify(payload.availabilitySlots ?? []),
        payload.sessionDurationMinutes ?? 60,
        (payload.description ?? '').trim(),
        payload.discoverable ?? true,
        maxCollaborations,
        targetStatus,
        payload.expiresAt ?? null,
      ]
    );

    const oppRow = insertRes.rows[0];
    oppRow.student_name = actor.name;
    oppRow.student_branch = actor.branch ?? null;
    oppRow.student_semester = actor.semester ?? null;

    if (oppType === 'LOOKING_TO_LEARN' && targetStatus === 'ACTIVE') {
      await mirrorOpportunityToLegacyRequest(oppRow, client);
    }

    const bundle =
      targetStatus === 'ACTIVE'
        ? await computeAndPersistOpportunityRecommendations(oppRow, client)
        : {
            opportunityId: oppRow.id,
            directRecommendations: [],
            reciprocalRecommendations: [],
            recommendations: [],
          };

    return {
      opportunity: mapOpportunityRowForViewer(oppRow, actor.id, 0),
      directRecommendations: bundle.directRecommendations,
      reciprocalRecommendations: bundle.reciprocalRecommendations,
      recommendations: bundle.recommendations,
    };
  });
}

export async function updateLearningOpportunity(
  actor: AuthenticatedUser,
  opportunityId: string,
  payload: {
    subjectId?: string | null;
    subjectName?: string;
    subjectCode?: string | null;
    topicIds?: string[];
    selectedTopics?: string[];
    reverseSubjectId?: string | null;
    reverseSubjectName?: string | null;
    reverseSubjectCode?: string | null;
    reverseTopicIds?: string[];
    reverseTopics?: string[];
    learningGoal?: string;
    currentKnowledgeLevel?: KnowledgeLevel;
    expertiseLevel?: KnowledgeLevel | null;
    teachingCapabilities?: string[];
    preferredLearningMethods?: string[];
    languages?: string[];
    learningFormat?: string;
    mandatoryFormat?: boolean;
    availabilitySlots?: AvailabilitySlotInput[];
    sessionDurationMinutes?: number;
    description?: string;
    discoverable?: boolean;
    maxCollaborations?: number | null;
    status?: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'CANCELLED';
    confirmed?: boolean;
    expiresAt?: string | null;
  }
): Promise<LearningOpportunityDto> {
  return withTransaction(async (client) => {
    await expireStaleOpportunities(client);

    const lockRes = await client.query<RawOpportunityRow>(
      `SELECT * FROM learning_opportunities WHERE id = $1 FOR UPDATE`,
      [opportunityId]
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Learning opportunity not found.', 'OPPORTUNITY_NOT_FOUND');
    }
    if (existing.student_id !== actor.id) {
      throw new ForbiddenError(
        'You can only modify your own learning opportunities.',
        'FORBIDDEN'
      );
    }

    if (existing.status === 'FULFILLED' || existing.status === 'CANCELLED') {
      throw new ConflictError(
        `Cannot modify an opportunity in '${existing.status}' status.`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const nextStatus: OpportunityStatus = payload.status ?? existing.status;

    if (existing.status === 'EXPIRED') {
      const hasFreshExpiry =
        payload.expiresAt !== undefined &&
        payload.expiresAt !== null &&
        Date.parse(payload.expiresAt) > Date.now();
      if (nextStatus === 'ACTIVE' && !hasFreshExpiry) {
        throw new ConflictError(
          'Cannot reactivate an expired opportunity without a fresh future expiresAt timestamp.',
          'INVALID_STATUS_TRANSITION'
        );
      }
      if (payload.status === undefined) {
        throw new ConflictError(
          'Cannot edit an expired opportunity unless reactivating with a fresh future expiresAt.',
          'INVALID_STATUS_TRANSITION'
        );
      }
    }

    if (existing.status !== 'ACTIVE' && nextStatus === 'ACTIVE' && payload.confirmed !== true) {
      throw new ValidationError(
        'Explicit confirmation (confirmed: true) is required to publish an opportunity.'
      );
    }

    const nextExpiresAt =
      payload.expiresAt !== undefined
        ? payload.expiresAt
        : existing.expires_at
          ? toIsoString(existing.expires_at) ?? null
          : null;

    if (nextStatus === 'ACTIVE' && nextExpiresAt && Date.parse(nextExpiresAt) <= Date.now()) {
      throw new ValidationError(
        'expiresAt must be in the future when an opportunity is ACTIVE.'
      );
    }

    const resolvedPrimary =
      payload.subjectId !== undefined ||
      payload.subjectName !== undefined ||
      payload.subjectCode !== undefined
        ? await resolveSubjectFields(
            payload.subjectId !== undefined ? payload.subjectId : existing.subject_id,
            payload.subjectName !== undefined ? payload.subjectName : existing.subject_name,
            payload.subjectCode !== undefined ? payload.subjectCode : existing.subject_code,
            client
          )
        : {
            subjectId: existing.subject_id,
            subjectName: existing.subject_name,
            subjectCode: existing.subject_code,
          };

    if (!resolvedPrimary.subjectName) {
      throw new ValidationError('Subject name is required.');
    }

    const resolvedTopics =
      payload.topicIds !== undefined || payload.selectedTopics !== undefined
        ? await resolveTopicIdsAndNames(
            payload.topicIds ?? existing.topic_ids ?? [],
            payload.selectedTopics ?? existing.selected_topics ?? [],
            client
          )
        : {
            topicIds: existing.topic_ids ?? [],
            selectedTopics: existing.selected_topics ?? [],
          };

    const resolvedReverse =
      payload.reverseSubjectId !== undefined ||
      payload.reverseSubjectName !== undefined ||
      payload.reverseSubjectCode !== undefined
        ? await resolveSubjectFields(
            payload.reverseSubjectId !== undefined
              ? payload.reverseSubjectId
              : existing.reverse_subject_id,
            payload.reverseSubjectName !== undefined
              ? payload.reverseSubjectName
              : existing.reverse_subject_name,
            payload.reverseSubjectCode !== undefined
              ? payload.reverseSubjectCode
              : existing.reverse_subject_code,
            client
          )
        : {
            subjectId: existing.reverse_subject_id,
            subjectName: existing.reverse_subject_name ?? '',
            subjectCode: existing.reverse_subject_code,
          };

    const resolvedReverseTopics =
      payload.reverseTopicIds !== undefined || payload.reverseTopics !== undefined
        ? await resolveTopicIdsAndNames(
            payload.reverseTopicIds ?? existing.reverse_topic_ids ?? [],
            payload.reverseTopics ?? existing.reverse_topics ?? [],
            client
          )
        : {
            topicIds: existing.reverse_topic_ids ?? [],
            selectedTopics: existing.reverse_topics ?? [],
          };

    const updatedRes = await client.query<RawOpportunityRow>(
      `UPDATE learning_opportunities
       SET subject_id = $2,
           subject_name = $3,
           subject_code = $4,
           topic_ids = $5,
           selected_topics = $6,
           reverse_subject_id = $7,
           reverse_subject_name = $8,
           reverse_subject_code = $9,
           reverse_topic_ids = $10,
           reverse_topics = $11,
           learning_goal = $12,
           current_knowledge_level = $13,
           expertise_level = $14,
           teaching_capabilities = $15,
           preferred_learning_methods = $16,
           languages = $17,
           learning_format = $18,
           mandatory_format = $19,
           availability_slots = $20::jsonb,
           session_duration_minutes = $21,
           description = $22,
           discoverable = $23,
           max_collaborations = $24,
           status = $25,
           expires_at = $26::timestamptz
       WHERE id = $1
       RETURNING *`,
      [
        opportunityId,
        resolvedPrimary.subjectId,
        resolvedPrimary.subjectName,
        resolvedPrimary.subjectCode,
        resolvedTopics.topicIds,
        resolvedTopics.selectedTopics,
        resolvedReverse.subjectId,
        resolvedReverse.subjectName || null,
        resolvedReverse.subjectCode,
        resolvedReverseTopics.topicIds,
        resolvedReverseTopics.selectedTopics,
        payload.learningGoal?.trim() ?? existing.learning_goal,
        payload.currentKnowledgeLevel ?? existing.current_knowledge_level,
        payload.expertiseLevel !== undefined
          ? payload.expertiseLevel
          : existing.expertise_level,
        payload.teachingCapabilities !== undefined
          ? uniqueTrimmed(payload.teachingCapabilities)
          : existing.teaching_capabilities ?? [],
        payload.preferredLearningMethods !== undefined
          ? uniqueTrimmed(payload.preferredLearningMethods)
          : existing.preferred_learning_methods ?? [],
        payload.languages !== undefined
          ? uniqueTrimmed(payload.languages)
          : existing.languages ?? ['English'],
        payload.learningFormat?.trim() ?? existing.learning_format,
        payload.mandatoryFormat !== undefined
          ? payload.mandatoryFormat
          : existing.mandatory_format,
        JSON.stringify(
          payload.availabilitySlots !== undefined
            ? payload.availabilitySlots
            : parseAvailabilityJson(existing.availability_slots)
        ),
        payload.sessionDurationMinutes ?? existing.session_duration_minutes,
        payload.description !== undefined
          ? payload.description.trim()
          : existing.description ?? '',
        payload.discoverable !== undefined
          ? payload.discoverable
          : existing.discoverable,
        payload.maxCollaborations !== undefined
          ? payload.maxCollaborations
          : existing.max_collaborations,
        nextStatus,
        nextExpiresAt,
      ]
    );

    const updated = updatedRes.rows[0];
    updated.student_name = actor.name;
    updated.student_branch = actor.branch ?? null;
    updated.student_semester = actor.semester ?? null;

    if (nextStatus === 'PAUSED' || nextStatus === 'CANCELLED') {
      await cancelOrExpirePendingMatchesForOpportunity(
        updated.id,
        updated.subject_name,
        client
      );
    }

    if (
      updated.opportunity_type === 'LOOKING_TO_LEARN' &&
      (updated.legacy_learning_request_id || nextStatus === 'ACTIVE')
    ) {
      await mirrorOpportunityToLegacyRequest(updated, client);
    }

    const activeCounts = await getActiveCollaborationCountsByOpportunity(
      [updated.id],
      client
    );
    return mapOpportunityRowForViewer(
      updated,
      actor.id,
      activeCounts.get(updated.id) ?? 0
    );
  });
}

export async function updateLearningOpportunityStatus(
  actor: AuthenticatedUser,
  opportunityId: string,
  payload: {
    status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'CANCELLED';
    confirmed?: boolean;
    expiresAt?: string | null;
  }
): Promise<LearningOpportunityDto> {
  return withTransaction(async (client) => {
    await expireStaleOpportunities(client);

    const lockRes = await client.query<RawOpportunityRow>(
      `SELECT * FROM learning_opportunities WHERE id = $1 FOR UPDATE`,
      [opportunityId]
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Learning opportunity not found.', 'OPPORTUNITY_NOT_FOUND');
    }
    if (existing.student_id !== actor.id) {
      throw new ForbiddenError(
        'You can only update your own learning opportunities.',
        'FORBIDDEN'
      );
    }

    if (existing.status === 'FULFILLED' || existing.status === 'CANCELLED') {
      throw new ConflictError(
        `Cannot transition opportunity from '${existing.status}' to '${payload.status}'.`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    if (existing.status === 'EXPIRED' && payload.status === 'ACTIVE') {
      const hasFreshExpiry =
        payload.expiresAt !== undefined &&
        payload.expiresAt !== null &&
        Date.parse(payload.expiresAt) > Date.now();
      if (!hasFreshExpiry) {
        throw new ConflictError(
          'Cannot reactivate an expired opportunity without a fresh future expiresAt timestamp.',
          'INVALID_STATUS_TRANSITION'
        );
      }
    }

    if (existing.status !== 'ACTIVE' && payload.status === 'ACTIVE' && payload.confirmed !== true) {
      throw new ValidationError(
        'Explicit confirmation (confirmed: true) is required to publish an opportunity.'
      );
    }

    const nextExpiresAt =
      payload.expiresAt !== undefined
        ? payload.expiresAt
        : existing.expires_at
          ? toIsoString(existing.expires_at) ?? null
          : null;

    if (payload.status === 'ACTIVE' && nextExpiresAt && Date.parse(nextExpiresAt) <= Date.now()) {
      throw new ValidationError(
        'expiresAt must be in the future when activating an opportunity.'
      );
    }

    const updatedRes = await client.query<RawOpportunityRow>(
      `UPDATE learning_opportunities
       SET status = $2,
           expires_at = $3::timestamptz
       WHERE id = $1
       RETURNING *`,
      [opportunityId, payload.status, nextExpiresAt]
    );

    const updated = updatedRes.rows[0];
    updated.student_name = actor.name;
    updated.student_branch = actor.branch ?? null;
    updated.student_semester = actor.semester ?? null;

    if (payload.status === 'PAUSED' || payload.status === 'CANCELLED') {
      await cancelOrExpirePendingMatchesForOpportunity(
        updated.id,
        updated.subject_name,
        client
      );
    }

    if (
      updated.opportunity_type === 'LOOKING_TO_LEARN' &&
      (updated.legacy_learning_request_id || payload.status === 'ACTIVE')
    ) {
      await mirrorOpportunityToLegacyRequest(updated, client);
    }

    const activeCounts = await getActiveCollaborationCountsByOpportunity(
      [updated.id],
      client
    );
    return mapOpportunityRowForViewer(
      updated,
      actor.id,
      activeCounts.get(updated.id) ?? 0
    );
  });
}

export async function getRecommendationsForOpportunity(
  actor: AuthenticatedUser,
  opportunityId: string
): Promise<RecommendationBundleDto> {
  return withTransaction(async (client) => {
    await expireStaleOpportunities(client);

    const oppRes = await client.query<RawOpportunityRow>(
      `SELECT lo.*,
              u.name AS student_name,
              u.branch AS student_branch,
              u.semester AS student_semester
       FROM learning_opportunities lo
       JOIN users u ON u.id = lo.student_id
       WHERE lo.id = $1
       LIMIT 1`,
      [opportunityId]
    );
    const oppRow = oppRes.rows[0];
    if (!oppRow) {
      throw new NotFoundError('Learning opportunity not found.', 'OPPORTUNITY_NOT_FOUND');
    }
    if (oppRow.student_id !== actor.id) {
      throw new ForbiddenError(
        'You are not authorized to view recommendations for this learning opportunity.',
        'FORBIDDEN'
      );
    }

    return computeAndPersistOpportunityRecommendations(oppRow, client);
  });
}
