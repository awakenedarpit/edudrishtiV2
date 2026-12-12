import { randomUUID } from 'node:crypto';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import {
  checkCandidateEligibility,
  scoreCandidateMatch,
  scoreReciprocalMatch,
  type AvailabilitySlotInput,
  type CandidateEligibilityProfile,
  type CompatibilityBand,
  type CriterionBreakdown,
  type KnowledgeLevel,
  type MatchRecommendationOutput,
  type MatchingRequestInput,
  type OpportunityType,
  type TeachTopicEntry,
} from './matchingEngine';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  isPgError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { createNotification, toIsoString } from './common';
import {
  cancelOrExpirePendingMatchesForOpportunity,
  computeAndPersistOpportunityRecommendations,
  expireStaleOpportunities,
  getActiveCollaborationCountsByUser,
  getBidirectionalBlockedIds,
  listLearningOpportunities,
  loadSingleCandidateBaseProfile,
  mapOpportunityRowForViewer,
  opportunityRowToCandidateOpp,
  parseTeachTopics as parseUnifiedTeachTopics,
  type LearningOpportunityDto,
  type RawOpportunityRow,
  type UnifiedRecommendationCard,
} from './learningOpportunitiesService';

export type PeerLearningRequestStatus = 'OPEN' | 'MATCHED' | 'CLOSED' | 'CANCELLED';
export type PeerMatchStatus = 'Pending' | 'Accepted' | 'Declined' | 'Cancelled' | 'Expired';
export type PeerMatchAction = 'Accept' | 'Decline' | 'Cancel';

export interface PeerAvailabilitySlotDto extends AvailabilitySlotInput {
  id: string;
  isActive: boolean;
}

export interface PeerConnectProfileDto {
  id?: string;
  userId: string;
  displayName: string;
  branch?: string;
  semester?: number;
  discoverable: boolean;
  isAvailable: boolean;
  learningIntro: string;
  hourlyNote: string;
  teachTopics: TeachTopicEntry[];
  learnTopics: string[];
  learnTopicsStructured: TeachTopicEntry[];
  subjects: string[];
  skills: string[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots: PeerAvailabilitySlotDto[];
  maxActiveCollaborations: number | null;
  activeCollaborationsCount: number;
  blockedUserIds: string[];
  reliabilityScore: number | null;
  completedCollaborations: number;
  updatedAt?: string;
}

export interface PublicPeerProfileDto {
  studentId: string;
  displayName: string;
  avatarInitials: string;
  branch?: string;
  semester?: number;
  learningIntro: string;
  teachTopics: TeachTopicEntry[];
  learnTopics: string[];
  subjects: string[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots?: PeerAvailabilitySlotDto[];
  completedCollaborations: number;
  discoverable: boolean;
  hasAcceptedCollaboration: boolean;
}

export interface PeerLearningRequestDto {
  id: string;
  requesterId: string;
  opportunityId?: string;
  subjectId: string | null;
  subjectName: string;
  subjectCode: string | null;
  selectedTopics: string[];
  learningGoal: string;
  knowledgeLevel: KnowledgeLevel;
  preferredMethods: string[];
  preferredLanguage: string;
  learningFormat: string;
  mandatoryFormat: boolean;
  sessionDurationMinutes: number;
  availabilityPreferences: AvailabilitySlotInput[];
  description: string;
  status: PeerLearningRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export type SanitizedRecommendationCard = UnifiedRecommendationCard;

export interface PeerMatchRequestDto {
  id: string;
  requesterId: string;
  candidateId: string;
  learningRequestId: string | null;
  opportunityId?: string | null;
  targetOpportunityId?: string | null;
  direction?: 'incoming' | 'outgoing';
  peerId?: string;
  peerDisplayName: string;
  peerBranch?: string;
  peerSemester?: number;
  subjectName?: string;
  subjectCode?: string | null;
  selectedTopics?: string[];
  learningGoal?: string;
  learningFormat?: string;
  compatibilityScore: number;
  compatibilityBand: CompatibilityBand;
  criterionScores: Partial<CriterionBreakdown>;
  explanationReasons: string[];
  status: PeerMatchStatus;
  note: string;
  expiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PeerMatchesOverviewDto {
  sent: PeerMatchRequestDto[];
  received: PeerMatchRequestDto[];
  outgoing: PeerMatchRequestDto[];
  incoming: PeerMatchRequestDto[];
  activeCollaborations: PeerMatchRequestDto[];
  blockedPeerIds: string[];
}

interface RawProfileRow {
  id: string;
  user_id: string;
  subjects: string[] | null;
  discoverable: boolean;
  is_available: boolean;
  learning_intro: string | null;
  hourly_note: string | null;
  teach_topics: unknown;
  learn_topics: string[] | null;
  learn_topics_structured: unknown;
  current_knowledge_level: KnowledgeLevel | null;
  preferred_learning_methods: string[] | null;
  languages: string[] | null;
  preferred_formats: string[] | null;
  max_active_collaborations: number | null;
  reliability_score: string | number | null;
  completed_collaborations: number | null;
  updated_at: Date | string;
}

interface RawSlotRow {
  id: string;
  user_id: string;
  day_of_week: number;
  start_minute: number;
  end_minute: number;
  timezone: string;
  is_active: boolean;
}

interface RawLearningRequestRow {
  id: string;
  requester_id: string;
  subject_id: string | null;
  subject_name: string;
  subject_code: string | null;
  selected_topics: string[] | null;
  learning_goal: string;
  knowledge_level: KnowledgeLevel;
  preferred_methods: string[] | null;
  preferred_language: string;
  learning_format: string;
  mandatory_format: boolean;
  session_duration_minutes: number;
  availability_preferences: unknown;
  description: string | null;
  status: PeerLearningRequestStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawMatchRequestRow {
  id: string;
  requester_id: string;
  candidate_id: string;
  learning_request_id: string | null;
  opportunity_id: string | null;
  target_opportunity_id: string | null;
  compatibility_score: number;
  compatibility_band: CompatibilityBand;
  criterion_scores: unknown;
  explanation_reasons: string[] | null;
  status: PeerMatchStatus;
  note: string | null;
  expires_at: Date | string;
  is_expired?: boolean;
  responded_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  requester_name?: string;
  requester_branch?: string | null;
  requester_semester?: number | null;
  candidate_name?: string;
  candidate_branch?: string | null;
  candidate_semester?: number | null;
  subject_name?: string;
  subject_code?: string | null;
  selected_topics?: string[] | null;
  learning_goal?: string;
  learning_format?: string;
}

interface RawCandidateJoinRow {
  user_id: string;
  name: string;
  avatar_initials: string;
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
  profile_subjects: string[] | null;
  current_knowledge_level: KnowledgeLevel | null;
  preferred_learning_methods: string[] | null;
  languages: string[] | null;
  preferred_formats: string[] | null;
  reliability_score: string | number | null;
  completed_collaborations: number | null;
}

function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<QueryResult<T>> {
  return client ? client.query<T>(text, params) : query<T>(text, params);
}

function uniqueTrimmed(values: readonly string[]): string[] {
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

function parseTeachTopics(raw: unknown): TeachTopicEntry[] {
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

function parseAvailabilityJson(raw: unknown): AvailabilitySlotInput[] {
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

function mapSlotRow(row: RawSlotRow): PeerAvailabilitySlotDto {
  return {
    id: row.id,
    dayOfWeek: Number(row.day_of_week),
    startMinute: Number(row.start_minute),
    endMinute: Number(row.end_minute),
    timezone: row.timezone,
    isActive: Boolean(row.is_active),
  };
}

function mapLearningRequestRow(row: RawLearningRequestRow): PeerLearningRequestDto {
  return {
    id: row.id,
    requesterId: row.requester_id,
    subjectId: row.subject_id ?? null,
    subjectName: row.subject_name,
    subjectCode: row.subject_code ?? null,
    selectedTopics: row.selected_topics ?? [],
    learningGoal: row.learning_goal,
    knowledgeLevel: row.knowledge_level,
    preferredMethods: row.preferred_methods ?? [],
    preferredLanguage: row.preferred_language,
    learningFormat: row.learning_format,
    mandatoryFormat: Boolean(row.mandatory_format),
    sessionDurationMinutes: Number(row.session_duration_minutes),
    availabilityPreferences: parseAvailabilityJson(row.availability_preferences),
    description: row.description ?? '',
    status: row.status,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapMatchRequestRow(
  row: RawMatchRequestRow,
  viewerId: string
): PeerMatchRequestDto {
  const isOutgoing = row.requester_id === viewerId;
  const peerId = isOutgoing ? row.candidate_id : row.requester_id;
  const peerDisplayName = isOutgoing
    ? row.candidate_name ?? 'Peer Student'
    : row.requester_name ?? 'Peer Student';
  const peerBranch = isOutgoing
    ? row.candidate_branch ?? undefined
    : row.requester_branch ?? undefined;
  const peerSemester = isOutgoing
    ? row.candidate_semester ?? undefined
    : row.requester_semester ?? undefined;

  const criterionObj =
    row.criterion_scores && typeof row.criterion_scores === 'object'
      ? (row.criterion_scores as Partial<CriterionBreakdown>)
      : {};

  return {
    id: row.id,
    requesterId: row.requester_id,
    candidateId: row.candidate_id,
    learningRequestId: row.learning_request_id ?? null,
    opportunityId: row.opportunity_id ?? null,
    targetOpportunityId: row.target_opportunity_id ?? null,
    direction: isOutgoing ? 'outgoing' : 'incoming',
    peerId,
    peerDisplayName,
    ...(peerBranch ? { peerBranch } : {}),
    ...(peerSemester != null ? { peerSemester } : {}),
    ...(row.subject_name ? { subjectName: row.subject_name } : {}),
    ...(row.subject_code !== undefined ? { subjectCode: row.subject_code } : {}),
    ...(row.selected_topics ? { selectedTopics: row.selected_topics } : {}),
    ...(row.learning_goal ? { learningGoal: row.learning_goal } : {}),
    ...(row.learning_format ? { learningFormat: row.learning_format } : {}),
    compatibilityScore: Number(row.compatibility_score),
    compatibilityBand: row.compatibility_band,
    criterionScores: criterionObj,
    explanationReasons: row.explanation_reasons ?? [],
    status: row.status,
    note: row.note ?? '',
    expiresAt: toIsoString(row.expires_at) ?? new Date().toISOString(),
    respondedAt: row.responded_at ? toIsoString(row.responded_at) ?? null : null,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

async function getUserAvailabilitySlots(
  userId: string,
  client?: PoolClient
): Promise<PeerAvailabilitySlotDto[]> {
  const res = await dbQuery<RawSlotRow>(
    `SELECT id, user_id, day_of_week, start_minute, end_minute, timezone, is_active
     FROM peer_availability_slots
     WHERE user_id = $1 AND is_active = TRUE
     ORDER BY day_of_week ASC, start_minute ASC`,
    [userId],
    client
  );
  return res.rows.map(mapSlotRow);
}

export async function getMyPeerProfile(
  actor: AuthenticatedUser
): Promise<PeerConnectProfileDto> {
  const [profileRes, slots, blocksRes, activeCounts] = await Promise.all([
    query<RawProfileRow>(
      `SELECT id, user_id, subjects, discoverable, is_available, learning_intro,
              hourly_note, teach_topics, learn_topics, learn_topics_structured,
              current_knowledge_level, preferred_learning_methods, languages,
              preferred_formats, max_active_collaborations,
              reliability_score, completed_collaborations, updated_at
       FROM peer_learning_profiles
       WHERE user_id = $1
       LIMIT 1`,
      [actor.id]
    ),
    getUserAvailabilitySlots(actor.id),
    query<{ blocked_id: string }>(
      `SELECT blocked_id FROM peer_blocks WHERE blocker_id = $1 ORDER BY created_at DESC`,
      [actor.id]
    ),
    getActiveCollaborationCountsByUser([actor.id]),
  ]);

  const row = profileRes.rows[0];
  const blockedUserIds = blocksRes.rows.map((r) => r.blocked_id);
  const activeCollaborationsCount = activeCounts.get(actor.id) ?? 0;

  if (!row) {
    return {
      userId: actor.id,
      displayName: actor.name,
      ...(actor.branch ? { branch: actor.branch } : {}),
      ...(actor.semester != null ? { semester: actor.semester } : {}),
      discoverable: true,
      isAvailable: true,
      learningIntro: actor.bio ?? '',
      hourlyNote: '',
      teachTopics: [],
      learnTopics: [],
      learnTopicsStructured: [],
      subjects: actor.subjects ?? [],
      skills: actor.skills ?? [],
      currentKnowledgeLevel: 'Intermediate',
      preferredLearningMethods: actor.studyPreferences ?? [],
      languages: ['English'],
      preferredFormats: actor.studyMode ? [actor.studyMode] : ['Online'],
      availabilitySlots: slots,
      maxActiveCollaborations: null,
      activeCollaborationsCount,
      blockedUserIds,
      reliabilityScore: null,
      completedCollaborations: 0,
    };
  }

  return {
    id: row.id,
    userId: row.user_id,
    displayName: actor.name,
    ...(actor.branch ? { branch: actor.branch } : {}),
    ...(actor.semester != null ? { semester: actor.semester } : {}),
    discoverable: Boolean(row.discoverable),
    isAvailable: Boolean(row.is_available),
    learningIntro: row.learning_intro ?? '',
    hourlyNote: row.hourly_note ?? '',
    teachTopics: parseUnifiedTeachTopics(row.teach_topics),
    learnTopics: row.learn_topics ?? [],
    learnTopicsStructured: parseUnifiedTeachTopics(row.learn_topics_structured),
    subjects: row.subjects ?? [],
    skills: actor.skills ?? [],
    currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
    preferredLearningMethods: row.preferred_learning_methods ?? [],
    languages: row.languages ?? [],
    preferredFormats: row.preferred_formats ?? [],
    availabilitySlots: slots,
    maxActiveCollaborations:
      row.max_active_collaborations !== null &&
      row.max_active_collaborations !== undefined
        ? Number(row.max_active_collaborations)
        : null,
    activeCollaborationsCount,
    blockedUserIds,
    reliabilityScore:
      row.reliability_score !== null && row.reliability_score !== undefined
        ? Number(row.reliability_score)
        : null,
    completedCollaborations: Number(row.completed_collaborations ?? 0),
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function upsertMyPeerProfile(
  actor: AuthenticatedUser,
  payload: {
    discoverable: boolean;
    isAvailable: boolean;
    learningIntro: string;
    hourlyNote?: string;
    teachTopics: TeachTopicEntry[];
    learnTopics: string[];
    learnTopicsStructured?: TeachTopicEntry[];
    subjects?: string[];
    currentKnowledgeLevel: KnowledgeLevel;
    preferredLearningMethods: string[];
    languages: string[];
    preferredFormats: string[];
    availabilitySlots: AvailabilitySlotInput[];
    maxActiveCollaborations?: number | null;
  }
): Promise<PeerConnectProfileDto> {
  return withTransaction(async (client) => {
    const derivedSubjects =
      payload.subjects !== undefined
        ? uniqueTrimmed(payload.subjects)
        : uniqueTrimmed(payload.teachTopics.map((t) => t.subjectName));

    const existingProfileRes = await client.query<{
      hourly_note: string | null;
      learn_topics_structured: unknown;
      max_active_collaborations: number | null;
    }>(
      `SELECT hourly_note, learn_topics_structured, max_active_collaborations
       FROM peer_learning_profiles
       WHERE user_id = $1
       LIMIT 1`,
      [actor.id]
    );
    const existingProfile = existingProfileRes.rows[0];

    const resolvedHourlyNote =
      payload.hourlyNote !== undefined
        ? payload.hourlyNote.trim()
        : existingProfile?.hourly_note ?? '';
    const resolvedLearnStructured =
      payload.learnTopicsStructured !== undefined
        ? payload.learnTopicsStructured
        : parseUnifiedTeachTopics(existingProfile?.learn_topics_structured);
    const resolvedMaxActive =
      payload.maxActiveCollaborations !== undefined
        ? payload.maxActiveCollaborations
        : existingProfile?.max_active_collaborations ?? null;

    const mergedLearnTopics = uniqueTrimmed([
      ...payload.learnTopics,
      ...resolvedLearnStructured.flatMap((entry) =>
        entry.topics.length > 0 ? entry.topics : [entry.subjectName]
      ),
    ]);

    const profileId = `peer-${randomUUID()}`;
    const upsertRes = await client.query<RawProfileRow>(
      `INSERT INTO peer_learning_profiles (
         id, user_id, discoverable, is_available, learning_intro, hourly_note,
         teach_topics, learn_topics, learn_topics_structured, current_knowledge_level,
         preferred_learning_methods, languages, preferred_formats, subjects,
         max_active_collaborations
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::jsonb, $8, $9::jsonb, $10,
         $11, $12, $13, $14,
         $15
       )
       ON CONFLICT (user_id) DO UPDATE SET
         discoverable = EXCLUDED.discoverable,
         is_available = EXCLUDED.is_available,
         learning_intro = EXCLUDED.learning_intro,
         hourly_note = EXCLUDED.hourly_note,
         teach_topics = EXCLUDED.teach_topics,
         learn_topics = EXCLUDED.learn_topics,
         learn_topics_structured = EXCLUDED.learn_topics_structured,
         current_knowledge_level = EXCLUDED.current_knowledge_level,
         preferred_learning_methods = EXCLUDED.preferred_learning_methods,
         languages = EXCLUDED.languages,
         preferred_formats = EXCLUDED.preferred_formats,
         subjects = EXCLUDED.subjects,
         max_active_collaborations = EXCLUDED.max_active_collaborations
       RETURNING id, user_id, subjects, discoverable, is_available, learning_intro,
                 hourly_note, teach_topics, learn_topics, learn_topics_structured,
                 current_knowledge_level, preferred_learning_methods, languages,
                 preferred_formats, max_active_collaborations,
                 reliability_score, completed_collaborations, updated_at`,
      [
        profileId,
        actor.id,
        payload.discoverable,
        payload.isAvailable,
        payload.learningIntro.trim(),
        resolvedHourlyNote,
        JSON.stringify(payload.teachTopics),
        mergedLearnTopics,
        JSON.stringify(resolvedLearnStructured),
        payload.currentKnowledgeLevel,
        uniqueTrimmed(payload.preferredLearningMethods),
        uniqueTrimmed(payload.languages),
        uniqueTrimmed(payload.preferredFormats),
        derivedSubjects,
        resolvedMaxActive,
      ]
    );

    await client.query(`UPDATE users SET is_tutor = $1 WHERE id = $2`, [
      payload.isAvailable,
      actor.id,
    ]);

    await client.query(`DELETE FROM peer_availability_slots WHERE user_id = $1`, [
      actor.id,
    ]);

    const insertedSlots: PeerAvailabilitySlotDto[] = [];
    for (const slot of payload.availabilitySlots) {
      const slotRes = await client.query<RawSlotRow>(
        `INSERT INTO peer_availability_slots (
           id, user_id, day_of_week, start_minute, end_minute, timezone, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id, user_id, day_of_week, start_minute, end_minute, timezone, is_active`,
        [
          `slot-${randomUUID()}`,
          actor.id,
          slot.dayOfWeek,
          slot.startMinute,
          slot.endMinute,
          slot.timezone.trim(),
        ]
      );
      insertedSlots.push(mapSlotRow(slotRes.rows[0]));
    }

    const [blocksRes, activeCounts] = await Promise.all([
      client.query<{ blocked_id: string }>(
        `SELECT blocked_id FROM peer_blocks WHERE blocker_id = $1 ORDER BY created_at DESC`,
        [actor.id]
      ),
      getActiveCollaborationCountsByUser([actor.id], client),
    ]);

    const row = upsertRes.rows[0];
    return {
      id: row.id,
      userId: row.user_id,
      displayName: actor.name,
      ...(actor.branch ? { branch: actor.branch } : {}),
      ...(actor.semester != null ? { semester: actor.semester } : {}),
      discoverable: Boolean(row.discoverable),
      isAvailable: Boolean(row.is_available),
      learningIntro: row.learning_intro ?? '',
      hourlyNote: row.hourly_note ?? '',
      teachTopics: parseUnifiedTeachTopics(row.teach_topics),
      learnTopics: row.learn_topics ?? [],
      learnTopicsStructured: parseUnifiedTeachTopics(row.learn_topics_structured),
      subjects: row.subjects ?? [],
      skills: actor.skills ?? [],
      currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
      preferredLearningMethods: row.preferred_learning_methods ?? [],
      languages: row.languages ?? [],
      preferredFormats: row.preferred_formats ?? [],
      availabilitySlots: insertedSlots,
      maxActiveCollaborations:
        row.max_active_collaborations !== null &&
        row.max_active_collaborations !== undefined
          ? Number(row.max_active_collaborations)
          : null,
      activeCollaborationsCount: activeCounts.get(actor.id) ?? 0,
      blockedUserIds: blocksRes.rows.map((r) => r.blocked_id),
      reliabilityScore:
        row.reliability_score !== null && row.reliability_score !== undefined
          ? Number(row.reliability_score)
          : null,
      completedCollaborations: Number(row.completed_collaborations ?? 0),
      updatedAt: toIsoString(row.updated_at),
    };
  });
}

export async function blockPeerUser(
  actor: AuthenticatedUser,
  blockedUserId: string,
  reason = ''
): Promise<{
  block: { id: string; blockerId: string; blockedUserId: string; reason: string; createdAt: string };
  cancelledMatchRequestIds: string[];
}> {
  if (blockedUserId === actor.id) {
    throw new BadRequestError('You cannot block yourself.', 'CANNOT_BLOCK_SELF');
  }

  return withTransaction(async (client) => {
    const userRes = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE id = $1 LIMIT 1`,
      [blockedUserId]
    );
    if (!userRes.rows[0]) {
      throw new NotFoundError('Target user was not found.', 'USER_NOT_FOUND');
    }

    const blockRes = await client.query<{
      id: string;
      blocker_id: string;
      blocked_id: string;
      reason: string;
      created_at: Date | string;
    }>(
      `INSERT INTO peer_blocks (id, blocker_id, blocked_id, reason)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (blocker_id, blocked_id) DO UPDATE
         SET reason = EXCLUDED.reason
       RETURNING id, blocker_id, blocked_id, reason, created_at`,
      [`blk-${randomUUID()}`, actor.id, blockedUserId, reason.trim()]
    );

    const cancelledRes = await client.query<{ id: string }>(
      `UPDATE peer_match_requests
       SET status = 'Cancelled',
           responded_at = NOW()
       WHERE status = 'Pending'
         AND (
           (requester_id = $1 AND candidate_id = $2)
           OR (requester_id = $2 AND candidate_id = $1)
         )
       RETURNING id`,
      [actor.id, blockedUserId]
    );

    const row = blockRes.rows[0];
    return {
      block: {
        id: row.id,
        blockerId: row.blocker_id,
        blockedUserId: row.blocked_id,
        reason: row.reason,
        createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
      },
      cancelledMatchRequestIds: cancelledRes.rows.map((r) => r.id),
    };
  });
}

export async function unblockPeerUser(
  actor: AuthenticatedUser,
  blockedUserId: string
): Promise<{ unblockedUserId: string; removed: boolean }> {
  const res = await query<{ id: string }>(
    `DELETE FROM peer_blocks
     WHERE blocker_id = $1 AND blocked_id = $2
     RETURNING id`,
    [actor.id, blockedUserId]
  );

  return {
    unblockedUserId: blockedUserId,
    removed: (res.rowCount ?? 0) > 0,
  };
}

async function ensureOpportunityForLegacyRequest(
  requestRow: RawLearningRequestRow,
  client: PoolClient
): Promise<RawOpportunityRow> {
  const existingRes = await client.query<RawOpportunityRow>(
    `SELECT lo.*, u.name AS student_name, u.branch AS student_branch, u.semester AS student_semester
     FROM learning_opportunities lo
     JOIN users u ON u.id = lo.student_id
     WHERE lo.legacy_learning_request_id = $1
     LIMIT 1`,
    [requestRow.id]
  );
  if (existingRes.rows[0]) {
    return existingRes.rows[0];
  }

  const oppStatus =
    requestRow.status === 'OPEN'
      ? 'ACTIVE'
      : requestRow.status === 'MATCHED'
        ? 'FULFILLED'
        : 'CANCELLED';
  const oppId = `opp-${requestRow.id}`;
  const insertedRes = await client.query<RawOpportunityRow>(
    `INSERT INTO learning_opportunities (
       id, student_id, opportunity_type,
       subject_id, subject_name, subject_code, selected_topics,
       learning_goal, current_knowledge_level, preferred_learning_methods,
       languages, learning_format, mandatory_format, availability_slots,
       session_duration_minutes, description, discoverable, max_collaborations,
       status, legacy_learning_request_id
     )
     VALUES (
       $1, $2, 'LOOKING_TO_LEARN',
       $3, $4, $5, $6,
       $7, $8, $9,
       $10, $11, $12, $13::jsonb,
       $14, $15, TRUE, 1,
       $16, $17
     )
     ON CONFLICT (legacy_learning_request_id) DO UPDATE
       SET subject_name = EXCLUDED.subject_name
     RETURNING *`,
    [
      oppId,
      requestRow.requester_id,
      requestRow.subject_id,
      requestRow.subject_name,
      requestRow.subject_code,
      requestRow.selected_topics ?? [],
      requestRow.learning_goal,
      requestRow.knowledge_level,
      requestRow.preferred_methods ?? [],
      [requestRow.preferred_language || 'English'],
      requestRow.learning_format || 'Online',
      Boolean(requestRow.mandatory_format),
      JSON.stringify(parseAvailabilityJson(requestRow.availability_preferences)),
      requestRow.session_duration_minutes,
      requestRow.description ?? '',
      oppStatus,
      requestRow.id,
    ]
  );

  return insertedRes.rows[0];
}

export async function createPeerLearningRequest(
  actor: AuthenticatedUser,
  payload: {
    subjectId?: string | null;
    subjectName: string;
    subjectCode?: string | null;
    topicIds?: string[];
    selectedTopics: string[];
    learningGoal: string;
    knowledgeLevel: KnowledgeLevel;
    preferredMethods: string[];
    preferredLanguage: string;
    learningFormat: string;
    mandatoryFormat: boolean;
    sessionDurationMinutes: number;
    availabilityPreferences?: AvailabilitySlotInput[];
    description: string;
    confirmed?: boolean;
    maxCollaborations?: number | null;
  }
): Promise<{
  request: PeerLearningRequestDto;
  opportunity: LearningOpportunityDto;
  opportunityId: string;
  directRecommendations: SanitizedRecommendationCard[];
  reciprocalRecommendations: SanitizedRecommendationCard[];
  recommendations: SanitizedRecommendationCard[];
}> {
  if (payload.confirmed === false) {
    throw new ValidationError(
      'Explicit confirmation is required to publish a learning request.'
    );
  }

  return withTransaction(async (client) => {
    await expireStaleOpportunities(client);

    let resolvedSubjectId: string | null = payload.subjectId?.trim() || null;
    let resolvedSubjectName = payload.subjectName.trim();
    let resolvedSubjectCode: string | null = payload.subjectCode?.trim() || null;

    if (resolvedSubjectId) {
      const subRes = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name FROM subjects WHERE id = $1 LIMIT 1`,
        [resolvedSubjectId]
      );
      if (!subRes.rows[0]) {
        throw new BadRequestError(
          `Referenced subject '${resolvedSubjectId}' does not exist.`,
          'SUBJECT_NOT_FOUND'
        );
      }
      resolvedSubjectId = subRes.rows[0].id;
      resolvedSubjectName = subRes.rows[0].name;
      resolvedSubjectCode = subRes.rows[0].code;
    }

    if (!resolvedSubjectName) {
      throw new BadRequestError('Subject name is required.', 'VALIDATION_ERROR');
    }

    const cleanTopicIds = uniqueTrimmed(payload.topicIds ?? []);
    const resolvedTopicNames: string[] = [];
    if (cleanTopicIds.length > 0) {
      const topicRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM subject_topics WHERE id = ANY($1::text[])`,
        [cleanTopicIds]
      );
      const byId = new Map(topicRes.rows.map((r) => [r.id, r.name]));
      for (const tid of cleanTopicIds) {
        const name = byId.get(tid);
        if (!name) {
          throw new ValidationError(`Referenced topic '${tid}' does not exist.`);
        }
        resolvedTopicNames.push(name);
      }
    }
    const finalTopics = uniqueTrimmed([
      ...resolvedTopicNames,
      ...payload.selectedTopics,
    ]);

    const reqId = `plr-${randomUUID()}`;
    const insertRes = await client.query<RawLearningRequestRow>(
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
       )
       RETURNING *`,
      [
        reqId,
        actor.id,
        resolvedSubjectId,
        resolvedSubjectName,
        resolvedSubjectCode,
        finalTopics,
        payload.learningGoal.trim(),
        payload.knowledgeLevel,
        uniqueTrimmed(payload.preferredMethods),
        payload.preferredLanguage.trim(),
        payload.learningFormat.trim(),
        payload.mandatoryFormat,
        payload.sessionDurationMinutes,
        JSON.stringify(payload.availabilityPreferences ?? []),
        payload.description.trim(),
      ]
    );

    const requestRow = insertRes.rows[0];
    const oppId = `opp-${randomUUID()}`;
    const maxCollaborations =
      payload.maxCollaborations !== undefined ? payload.maxCollaborations : 1;

    const oppRes = await client.query<RawOpportunityRow>(
      `INSERT INTO learning_opportunities (
         id, student_id, opportunity_type,
         subject_id, subject_name, subject_code, topic_ids, selected_topics,
         learning_goal, current_knowledge_level, preferred_learning_methods,
         languages, learning_format, mandatory_format, availability_slots,
         session_duration_minutes, description, discoverable, max_collaborations,
         status, legacy_learning_request_id
       )
       VALUES (
         $1, $2, 'LOOKING_TO_LEARN',
         $3, $4, $5, $6, $7,
         $8, $9, $10,
         $11, $12, $13, $14::jsonb,
         $15, $16, TRUE, $17,
         'ACTIVE', $18
       )
       RETURNING *`,
      [
        oppId,
        actor.id,
        resolvedSubjectId,
        resolvedSubjectName,
        resolvedSubjectCode,
        cleanTopicIds,
        finalTopics,
        payload.learningGoal.trim(),
        payload.knowledgeLevel,
        uniqueTrimmed(payload.preferredMethods),
        [payload.preferredLanguage.trim() || 'English'],
        payload.learningFormat.trim(),
        payload.mandatoryFormat,
        JSON.stringify(payload.availabilityPreferences ?? []),
        payload.sessionDurationMinutes,
        payload.description.trim(),
        maxCollaborations,
        reqId,
      ]
    );

    const oppRow = oppRes.rows[0];
    oppRow.student_name = actor.name;
    oppRow.student_branch = actor.branch ?? null;
    oppRow.student_semester = actor.semester ?? null;

    const bundle = await computeAndPersistOpportunityRecommendations(
      oppRow,
      client
    );

    return {
      request: {
        ...mapLearningRequestRow(requestRow),
        opportunityId: oppRow.id,
      },
      opportunity: mapOpportunityRowForViewer(oppRow, actor.id, 0),
      opportunityId: oppRow.id,
      directRecommendations: bundle.directRecommendations,
      reciprocalRecommendations: bundle.reciprocalRecommendations,
      recommendations: bundle.recommendations,
    };
  });
}

export async function listMyPeerLearningRequests(
  actor: AuthenticatedUser
): Promise<PeerLearningRequestDto[]> {
  const res = await query<RawLearningRequestRow & { opportunity_id?: string | null }>(
    `SELECT plr.*, lo.id AS opportunity_id
     FROM peer_learning_requests plr
     LEFT JOIN learning_opportunities lo ON lo.legacy_learning_request_id = plr.id
     WHERE plr.requester_id = $1
     ORDER BY plr.created_at DESC`,
    [actor.id]
  );
  return res.rows.map((row) => ({
    ...mapLearningRequestRow(row),
    ...(row.opportunity_id ? { opportunityId: row.opportunity_id } : {}),
  }));
}

export async function updatePeerLearningRequestStatus(
  actor: AuthenticatedUser,
  requestId: string,
  status: 'CLOSED' | 'CANCELLED'
): Promise<PeerLearningRequestDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<RawLearningRequestRow>(
      `SELECT * FROM peer_learning_requests WHERE id = $1 FOR UPDATE`,
      [requestId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Peer learning request not found.', 'REQUEST_NOT_FOUND');
    }
    if (existing.requester_id !== actor.id) {
      throw new ForbiddenError(
        'You can only update your own peer learning requests.',
        'FORBIDDEN'
      );
    }

    const updatedRes = await client.query<RawLearningRequestRow>(
      `UPDATE peer_learning_requests
       SET status = $1
       WHERE id = $2
       RETURNING *`,
      [status, requestId]
    );

    const oppRes = await client.query<{ id: string; subject_name: string }>(
      `UPDATE learning_opportunities
       SET status = 'CANCELLED'
       WHERE legacy_learning_request_id = $1
       RETURNING id, subject_name`,
      [requestId]
    );

    await client.query(
      `UPDATE peer_match_requests
       SET status = 'Cancelled',
           responded_at = NOW()
       WHERE learning_request_id = $1
         AND status = 'Pending'`,
      [requestId]
    );

    if (oppRes.rows[0]) {
      await cancelOrExpirePendingMatchesForOpportunity(
        oppRes.rows[0].id,
        oppRes.rows[0].subject_name,
        client
      );
    }

    return {
      ...mapLearningRequestRow(updatedRes.rows[0]),
      ...(oppRes.rows[0]?.id ? { opportunityId: oppRes.rows[0].id } : {}),
    };
  });
}

export async function getRecommendationsForRequest(
  actor: AuthenticatedUser,
  requestId: string
): Promise<{
  request: PeerLearningRequestDto;
  requestId: string;
  opportunityId: string;
  directRecommendations: SanitizedRecommendationCard[];
  reciprocalRecommendations: SanitizedRecommendationCard[];
  recommendations: SanitizedRecommendationCard[];
}> {
  return withTransaction(async (client) => {
    await expireStaleOpportunities(client);

    const reqRes = await client.query<RawLearningRequestRow>(
      `SELECT * FROM peer_learning_requests WHERE id = $1 LIMIT 1`,
      [requestId]
    );
    const requestRow = reqRes.rows[0];
    if (!requestRow) {
      throw new NotFoundError('Peer learning request not found.', 'REQUEST_NOT_FOUND');
    }
    if (requestRow.requester_id !== actor.id) {
      throw new ForbiddenError(
        'You are not authorized to view recommendations for this learning request.',
        'FORBIDDEN'
      );
    }

    const oppRow = await ensureOpportunityForLegacyRequest(requestRow, client);
    const bundle = await computeAndPersistOpportunityRecommendations(
      oppRow,
      client
    );

    return {
      request: {
        ...mapLearningRequestRow(requestRow),
        opportunityId: oppRow.id,
      },
      requestId: requestRow.id,
      opportunityId: oppRow.id,
      directRecommendations: bundle.directRecommendations,
      reciprocalRecommendations: bundle.reciprocalRecommendations,
      recommendations: bundle.recommendations,
    };
  });
}

export async function listTeachingOpportunitiesFeed(
  actor: AuthenticatedUser
): Promise<{
  opportunities: LearningOpportunityDto[];
  myOpportunities: LearningOpportunityDto[];
  interestedStudents: Array<Record<string, unknown>>;
}> {
  await expireStaleOpportunities();

  const [discoverableTeachRes, discoverableMutualRes, myTeachRes, myMutualRes, incomingMatchesRes] =
    await Promise.all([
      listLearningOpportunities(actor, {
        type: 'AVAILABLE_TO_TEACH',
        mine: false,
        limit: 50,
        skipExpire: true,
      }),
      listLearningOpportunities(actor, {
        type: 'MUTUAL_LEARNING',
        mine: false,
        limit: 50,
        skipExpire: true,
      }),
      listLearningOpportunities(actor, {
        type: 'AVAILABLE_TO_TEACH',
        mine: true,
        limit: 50,
        skipExpire: true,
      }),
      listLearningOpportunities(actor, {
        type: 'MUTUAL_LEARNING',
        mine: true,
        limit: 50,
        skipExpire: true,
      }),
      query<{
        id: string;
        requester_id: string;
        requester_name: string;
        requester_branch: string | null;
        requester_semester: number | null;
        opportunity_id: string | null;
        target_opportunity_id: string | null;
        learning_request_id: string | null;
        compatibility_score: number;
        compatibility_band: CompatibilityBand;
        explanation_reasons: string[] | null;
        status: PeerMatchStatus;
        subject_id: string | null;
        subject_name: string | null;
        subject_code: string | null;
        selected_topics: string[] | null;
        topic_ids: string[] | null;
        learning_goal: string | null;
        learning_format: string | null;
        opportunity_type: OpportunityType | null;
      }>(
        `SELECT pmr.id, pmr.requester_id,
                req_u.name AS requester_name, req_u.branch AS requester_branch,
                req_u.semester AS requester_semester,
                pmr.opportunity_id, pmr.target_opportunity_id, pmr.learning_request_id,
                pmr.compatibility_score, pmr.compatibility_band, pmr.explanation_reasons,
                pmr.status,
                COALESCE(src_opp.subject_id, plr.subject_id, tgt_opp.subject_id) AS subject_id,
                COALESCE(src_opp.subject_name, plr.subject_name, tgt_opp.subject_name) AS subject_name,
                COALESCE(src_opp.subject_code, plr.subject_code, tgt_opp.subject_code) AS subject_code,
                COALESCE(src_opp.selected_topics, plr.selected_topics, tgt_opp.selected_topics) AS selected_topics,
                COALESCE(src_opp.topic_ids, ARRAY[]::TEXT[]) AS topic_ids,
                COALESCE(src_opp.learning_goal, plr.learning_goal, tgt_opp.learning_goal) AS learning_goal,
                COALESCE(src_opp.learning_format, plr.learning_format, tgt_opp.learning_format) AS learning_format,
                src_opp.opportunity_type
         FROM peer_match_requests pmr
         JOIN users req_u ON req_u.id = pmr.requester_id
         LEFT JOIN learning_opportunities src_opp ON src_opp.id = pmr.opportunity_id
         LEFT JOIN learning_opportunities tgt_opp ON tgt_opp.id = pmr.target_opportunity_id
         LEFT JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
         WHERE pmr.candidate_id = $1
           AND pmr.status = 'Pending'
           AND (pmr.target_opportunity_id IS NOT NULL OR tgt_opp.id IS NULL)
         ORDER BY pmr.created_at DESC`,
        [actor.id]
      ),
    ]);

  const opportunities = [...discoverableTeachRes.items, ...discoverableMutualRes.items].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
  const myOpportunities = [...myTeachRes.items, ...myMutualRes.items].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );

  const interestedStudents: Array<Record<string, unknown>> = [];
  const seenKeys = new Set<string>();

  for (const row of incomingMatchesRes.rows) {
    const key = `${row.requester_id}::${row.target_opportunity_id ?? row.opportunity_id ?? ''}`;
    seenKeys.add(key);
    interestedStudents.push({
      id: row.id,
      studentId: row.requester_id,
      displayName: row.requester_name,
      ...(row.requester_branch ? { branch: row.requester_branch } : {}),
      ...(row.requester_semester != null
        ? { semester: Number(row.requester_semester) }
        : {}),
      opportunityId: row.opportunity_id ?? row.learning_request_id ?? undefined,
      targetOpportunityId: row.target_opportunity_id ?? undefined,
      opportunityType: row.opportunity_type ?? 'LOOKING_TO_LEARN',
      subjectId: row.subject_id ?? null,
      subjectName: row.subject_name ?? undefined,
      subjectCode: row.subject_code ?? null,
      selectedTopics: row.selected_topics ?? [],
      topicIds: row.topic_ids ?? [],
      learningGoal: row.learning_goal ?? undefined,
      learningFormat: row.learning_format ?? undefined,
      score: Number(row.compatibility_score),
      band: row.compatibility_band,
      reasons: row.explanation_reasons ?? [],
      matchedTopics: row.selected_topics ?? [],
      matchId: row.id,
      matchStatus: row.status,
    });
  }

  const myActiveTeachIds = myOpportunities
    .filter((o) => o.status === 'ACTIVE')
    .map((o) => o.id);

  if (myActiveTeachIds.length > 0) {
    const myOppById = new Map(myOpportunities.map((o) => [o.id, o]));
    const cachedRes = await query<{
      opportunity_id: string;
      matched_student_id: string;
      target_opportunity_id: string | null;
      compatibility_score: number;
      compatibility_band: CompatibilityBand;
      explanation_reasons: string[] | null;
      shared_subjects: string[] | null;
      candidate_name: string;
      candidate_branch: string | null;
      candidate_semester: number | null;
      existing_match_id: string | null;
      existing_match_status: PeerMatchStatus | null;
    }>(
      `SELECT mr.opportunity_id,
              mr.matched_student_id,
              mr.target_opportunity_id,
              mr.compatibility_score,
              mr.compatibility_band,
              mr.explanation_reasons,
              mr.shared_subjects,
              u.name AS candidate_name,
              u.branch AS candidate_branch,
              u.semester AS candidate_semester,
              pmr.id AS existing_match_id,
              pmr.status AS existing_match_status
       FROM matching_results mr
       JOIN users u ON u.id = mr.matched_student_id AND u.status = 'ACTIVE'
       LEFT JOIN LATERAL (
         SELECT id, status
         FROM peer_match_requests
         WHERE opportunity_id = mr.opportunity_id
           AND candidate_id = mr.matched_student_id
           AND (target_opportunity_id IS NOT DISTINCT FROM mr.target_opportunity_id OR target_opportunity_id IS NULL)
         ORDER BY created_at DESC
         LIMIT 1
       ) pmr ON TRUE
       WHERE mr.opportunity_id = ANY($1::text[])
       ORDER BY mr.compatibility_score DESC`,
      [myActiveTeachIds]
    );

    const cachedOppIds = new Set<string>();
    for (const row of cachedRes.rows) {
      cachedOppIds.add(row.opportunity_id);
      const myOpp = myOppById.get(row.opportunity_id);
      if (!myOpp) continue;
      const key = `${row.matched_student_id}::${row.opportunity_id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const sharedTopics = row.shared_subjects ?? [];
      interestedStudents.push({
        id: `${row.opportunity_id}-${row.matched_student_id}`,
        studentId: row.matched_student_id,
        displayName: row.candidate_name,
        ...(row.candidate_branch ? { branch: row.candidate_branch } : {}),
        ...(row.candidate_semester != null
          ? { semester: Number(row.candidate_semester) }
          : {}),
        opportunityId: row.opportunity_id,
        targetOpportunityId: row.target_opportunity_id ?? undefined,
        opportunityType: myOpp.opportunityType,
        subjectId: myOpp.subjectId ?? null,
        subjectName: myOpp.subjectName,
        subjectCode: myOpp.subjectCode ?? null,
        selectedTopics:
          sharedTopics.length > 0 ? sharedTopics : myOpp.selectedTopics,
        learningGoal: myOpp.learningGoal,
        learningFormat: myOpp.learningFormat,
        score: Number(row.compatibility_score),
        band: row.compatibility_band,
        reasons: row.explanation_reasons ?? [],
        matchedTopics: sharedTopics,
        ...(row.existing_match_id ? { matchId: row.existing_match_id } : {}),
        ...(row.existing_match_status
          ? { matchStatus: row.existing_match_status }
          : {}),
      });
    }

    const missingOppIds = myActiveTeachIds.filter((id) => !cachedOppIds.has(id));
    if (missingOppIds.length > 0) {
      const oppRowsRes = await query<RawOpportunityRow>(
        `SELECT lo.*, u.name AS student_name, u.branch AS student_branch, u.semester AS student_semester
         FROM learning_opportunities lo
         JOIN users u ON u.id = lo.student_id
         WHERE lo.id = ANY($1::text[])`,
        [missingOppIds]
      );
      const CONCURRENCY = 3;
      for (let i = 0; i < oppRowsRes.rows.length; i += CONCURRENCY) {
        const batch = oppRowsRes.rows.slice(i, i + CONCURRENCY);
        const bundles = await Promise.all(
          batch.map((myOppRow) =>
            withTransaction((client) =>
              computeAndPersistOpportunityRecommendations(myOppRow, client)
            ).then((bundle) => ({ myOppRow, bundle }))
          )
        );
        for (const { myOppRow, bundle } of bundles) {
          for (const rec of bundle.recommendations) {
            const key = `${rec.candidateId}::${myOppRow.id}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            interestedStudents.push({
              id: `${myOppRow.id}-${rec.candidateId}`,
              studentId: rec.candidateId,
              displayName: rec.displayName,
              ...(rec.branch ? { branch: rec.branch } : {}),
              ...(rec.semester != null ? { semester: rec.semester } : {}),
              opportunityId: myOppRow.id,
              targetOpportunityId: rec.targetOpportunityId ?? undefined,
              opportunityType: myOppRow.opportunity_type,
              subjectId: myOppRow.subject_id ?? null,
              subjectName: myOppRow.subject_name,
              subjectCode: myOppRow.subject_code ?? null,
              selectedTopics: rec.relevantTopics,
              learningGoal: myOppRow.learning_goal,
              learningFormat: myOppRow.learning_format,
              score: rec.score,
              band: rec.band,
              reasons: rec.reasons,
              matchedTopics: rec.matchedTopics,
              ...(rec.existingMatchId ? { matchId: rec.existingMatchId } : {}),
              ...(rec.existingMatchStatus
                ? { matchStatus: rec.existingMatchStatus }
                : {}),
            });
          }
        }
      }
    }
  }

  return {
    opportunities,
    myOpportunities,
    interestedStudents,
  };
}

export async function getPublicPeerProfile(
  actor: AuthenticatedUser,
  studentId: string
): Promise<PublicPeerProfileDto> {
  const userRes = await query<RawCandidateJoinRow>(
    `SELECT u.id AS user_id, u.name, u.avatar_initials, u.member_id, u.branch, u.semester,
            u.role, u.status, u.bio, u.subjects AS user_subjects, u.skills AS user_skills,
            u.study_preferences AS user_study_preferences, u.study_mode AS user_study_mode,
            p.id AS profile_id, p.discoverable, p.is_available, p.learning_intro,
            p.teach_topics, p.learn_topics, p.subjects AS profile_subjects,
            p.current_knowledge_level, p.preferred_learning_methods, p.languages,
            p.preferred_formats, p.reliability_score, p.completed_collaborations
     FROM users u
     LEFT JOIN peer_learning_profiles p ON p.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [studentId]
  );

  const row = userRes.rows[0];
  if (!row) {
    throw new NotFoundError('Student profile not found.', 'PEER_NOT_FOUND');
  }

  if (row.role !== 'STUDENT' || row.status !== 'ACTIVE') {
    throw new ForbiddenError(
      'This profile is not available for peer viewing.',
      'PEER_PROFILE_FORBIDDEN'
    );
  }

  const isSelf = actor.id === studentId;
  if (!isSelf) {
    const blockRes = await query<{ id: string }>(
      `SELECT id
       FROM peer_blocks
       WHERE (blocker_id = $1 AND blocked_id = $2)
          OR (blocker_id = $2 AND blocked_id = $1)
       LIMIT 1`,
      [actor.id, studentId]
    );
    if ((blockRes.rowCount ?? 0) > 0) {
      throw new ForbiddenError(
        'This peer profile is not accessible due to block restrictions.',
        'PEER_BLOCKED'
      );
    }

    const discoverable = row.profile_id
      ? Boolean(row.discoverable) && Boolean(row.is_available)
      : true;
    if (!discoverable) {
      throw new ForbiddenError(
        'This student has opted out of peer discovery.',
        'PEER_NOT_DISCOVERABLE'
      );
    }
  }

  const acceptedRes = isSelf
    ? null
    : await query<{ id: string }>(
        `SELECT id
         FROM peer_match_requests
         WHERE status = 'Accepted'
           AND (
             (requester_id = $1 AND candidate_id = $2)
             OR (requester_id = $2 AND candidate_id = $1)
           )
         LIMIT 1`,
        [actor.id, studentId]
      );
  const hasAcceptedCollaboration = isSelf || (acceptedRes?.rowCount ?? 0) > 0;

  const hasProfile = Boolean(row.profile_id);
  const teachTopics = parseTeachTopics(row.teach_topics);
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

  const dto: PublicPeerProfileDto = {
    studentId: row.user_id,
    displayName: row.name,
    avatarInitials: row.avatar_initials,
    ...(row.branch ? { branch: row.branch } : {}),
    ...(row.semester != null ? { semester: row.semester } : {}),
    learningIntro: hasProfile ? row.learning_intro ?? '' : row.bio ?? '',
    teachTopics,
    learnTopics: row.learn_topics ?? [],
    subjects,
    currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
    preferredLearningMethods,
    languages,
    preferredFormats,
    completedCollaborations: Number(row.completed_collaborations ?? 0),
    discoverable: row.profile_id
      ? Boolean(row.discoverable) && Boolean(row.is_available)
      : true,
    hasAcceptedCollaboration,
  };

  if (hasAcceptedCollaboration) {
    dto.availabilitySlots = await getUserAvailabilitySlots(studentId);
  }

  return dto;
}

interface ExpiredMatchNotificationRow {
  id: string;
  requester_id: string;
  candidate_name: string;
  subject_name: string;
}

async function emitExpiredMatchNotifications(
  rows: readonly ExpiredMatchNotificationRow[],
  client: PoolClient
): Promise<void> {
  for (const row of rows) {
    await createNotification(
      {
        userId: row.requester_id,
        type: 'MATCH_REQUEST_EXPIRED',
        title: 'Peer Match Request Expired',
        description: `Your match request to ${row.candidate_name} for ${row.subject_name} has expired.`,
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
      client
    );
  }
}

/**
 * Atomically marks stale Pending match requests (`expires_at <= NOW()`) as Expired
 * and emits idempotent MATCH_REQUEST_EXPIRED notifications to each requester.
 */
export async function expireStalePendingMatchRequests(
  client?: PoolClient,
  targetUserIds?: string[]
): Promise<string[]> {
  const run = async (txClient: PoolClient): Promise<string[]> => {
    const cleanTargets = (targetUserIds ?? []).filter((id) => Boolean(id && id.trim()));
    const hasTargets = cleanTargets.length > 0;
    const sql = hasTargets
      ? `UPDATE peer_match_requests pmr
         SET status = 'Expired',
             responded_at = NOW()
         FROM users cand_u
         LEFT JOIN learning_opportunities lo ON TRUE
         LEFT JOIN peer_learning_requests plr ON TRUE
         WHERE cand_u.id = pmr.candidate_id
           AND (lo.id IS NOT DISTINCT FROM pmr.opportunity_id)
           AND (plr.id IS NOT DISTINCT FROM pmr.learning_request_id)
           AND pmr.status = 'Pending'
           AND pmr.expires_at <= NOW()
           AND (pmr.requester_id = ANY($1::text[]) OR pmr.candidate_id = ANY($1::text[]))
         RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name,
                   COALESCE(lo.subject_name, plr.subject_name, 'Peer Study') AS subject_name`
      : `UPDATE peer_match_requests pmr
         SET status = 'Expired',
             responded_at = NOW()
         FROM users cand_u
         LEFT JOIN learning_opportunities lo ON TRUE
         LEFT JOIN peer_learning_requests plr ON TRUE
         WHERE cand_u.id = pmr.candidate_id
           AND (lo.id IS NOT DISTINCT FROM pmr.opportunity_id)
           AND (plr.id IS NOT DISTINCT FROM pmr.learning_request_id)
           AND pmr.status = 'Pending'
           AND pmr.expires_at <= NOW()
         RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name,
                   COALESCE(lo.subject_name, plr.subject_name, 'Peer Study') AS subject_name`;

    const res = await txClient.query<ExpiredMatchNotificationRow>(
      sql,
      hasTargets ? [cleanTargets] : []
    );

    if (res.rows.length > 0) {
      await emitExpiredMatchNotifications(res.rows, txClient);
    }
    return res.rows.map((r) => r.id);
  };

  return client ? run(client) : withTransaction(run);
}

async function countActiveCollaborationsForOpportunity(
  opportunityId: string,
  client: PoolClient
): Promise<number> {
  const res = await client.query<{ cnt: string }>(
    `SELECT COUNT(*)::TEXT AS cnt
     FROM peer_collaborations
     WHERE status = 'Active'
       AND (opportunity_id = $1 OR target_opportunity_id = $1)`,
    [opportunityId]
  );
  return Number(res.rows[0]?.cnt ?? 0);
}

function getEffectiveOpportunityLimit(opp: RawOpportunityRow): number | null {
  if (opp.max_collaborations !== null && opp.max_collaborations !== undefined) {
    return Number(opp.max_collaborations);
  }
  return opp.opportunity_type === 'LOOKING_TO_LEARN' ? 1 : null;
}

async function buildMatchingInputFromOppRow(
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

async function resolveSourceOpportunityForMatch(
  payload: { learningRequestId?: string; opportunityId?: string },
  client: PoolClient,
  lockMode: 'FOR SHARE' | 'FOR UPDATE' = 'FOR SHARE'
): Promise<RawOpportunityRow> {
  if (payload.opportunityId?.trim()) {
    const oppRes = await client.query<RawOpportunityRow>(
      `SELECT * FROM learning_opportunities WHERE id = $1 ${lockMode}`,
      [payload.opportunityId.trim()]
    );
    const opp = oppRes.rows[0];
    if (!opp) {
      throw new NotFoundError('Learning opportunity not found.', 'OPPORTUNITY_NOT_FOUND');
    }
    return opp;
  }

  if (payload.learningRequestId?.trim()) {
    const reqRes = await client.query<RawLearningRequestRow>(
      `SELECT * FROM peer_learning_requests WHERE id = $1 ${lockMode}`,
      [payload.learningRequestId.trim()]
    );
    const reqRow = reqRes.rows[0];
    if (!reqRow) {
      throw new NotFoundError('Peer learning request not found.', 'REQUEST_NOT_FOUND');
    }
    const existingOppRes = await client.query<RawOpportunityRow>(
      `SELECT * FROM learning_opportunities WHERE legacy_learning_request_id = $1 ${lockMode}`,
      [reqRow.id]
    );
    if (existingOppRes.rows[0]) {
      return existingOppRes.rows[0];
    }
    return ensureOpportunityForLegacyRequest(reqRow, client);
  }

  throw new BadRequestError(
    'Either learningRequestId or opportunityId is required.',
    'VALIDATION_ERROR'
  );
}

async function evaluateCandidateMatchForOpportunity(
  sourceOpp: RawOpportunityRow,
  matchingInput: MatchingRequestInput,
  candidateProfile: CandidateEligibilityProfile,
  blockedIds: ReadonlySet<string>,
  client: PoolClient
): Promise<{
  eligible: boolean;
  reason?: string;
  recommendation?: MatchRecommendationOutput;
  collaborationMode: 'DIRECT' | 'RECIPROCAL';
}> {
  if (sourceOpp.opportunity_type === 'MUTUAL_LEARNING') {
    const baseElig = checkCandidateEligibility(
      matchingInput,
      candidateProfile,
      blockedIds
    );
    const requesterProfile = await loadSingleCandidateBaseProfile(
      sourceOpp.student_id,
      client
    );
    const rec = scoreReciprocalMatch(matchingInput, candidateProfile, {
      requesterProfile: requesterProfile ?? undefined,
      requesterTeachLevel:
        sourceOpp.expertise_level ??
        requesterProfile?.currentKnowledgeLevel ??
        sourceOpp.current_knowledge_level,
      blockedIds,
    });
    if (rec) {
      return {
        eligible: true,
        recommendation: rec,
        collaborationMode: 'RECIPROCAL',
      };
    }

    if (
      candidateProfile.targetOpportunity?.opportunityType === 'AVAILABLE_TO_TEACH' ||
      !candidateProfile.targetOpportunity
    ) {
      const directInput: MatchingRequestInput = {
        ...matchingInput,
        opportunityType: 'LOOKING_TO_LEARN',
      };
      const directElig = checkCandidateEligibility(
        directInput,
        candidateProfile,
        blockedIds
      );
      if (directElig.eligible) {
        return {
          eligible: true,
          recommendation: scoreCandidateMatch(directInput, candidateProfile),
          collaborationMode: 'DIRECT',
        };
      }
      return {
        eligible: false,
        reason: baseElig.eligible
          ? 'No reciprocal or direct subject/topic compatibility'
          : baseElig.reason,
        collaborationMode: 'DIRECT',
      };
    }

    return {
      eligible: false,
      reason: baseElig.eligible
        ? 'No reciprocal subject or topic compatibility'
        : baseElig.reason,
      collaborationMode: 'RECIPROCAL',
    };
  }

  const eligibility = checkCandidateEligibility(
    matchingInput,
    candidateProfile,
    blockedIds
  );
  if (!eligibility.eligible) {
    return {
      eligible: false,
      reason: eligibility.reason,
      collaborationMode: 'DIRECT',
    };
  }

  return {
    eligible: true,
    recommendation: scoreCandidateMatch(matchingInput, candidateProfile),
    collaborationMode: 'DIRECT',
  };
}

async function assertRequesterEligibleForMatch(
  requesterId: string,
  client: PoolClient
): Promise<{ id: string; name: string }> {
  const res = await client.query<{
    id: string;
    name: string;
    role: string;
    status: string;
    profile_id: string | null;
    discoverable: boolean | null;
    is_available: boolean | null;
  }>(
    `SELECT u.id, u.name, u.role, u.status,
            p.id AS profile_id, p.discoverable, p.is_available
     FROM users u
     LEFT JOIN peer_learning_profiles p ON p.user_id = u.id
     WHERE u.id = $1
     LIMIT 1`,
    [requesterId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new ConflictError('Requester account no longer exists.', 'STALE_RECOMMENDATION');
  }
  if (row.role.toUpperCase() !== 'STUDENT' || row.status.toUpperCase() !== 'ACTIVE') {
    throw new ConflictError(
      'Requester account is no longer an active student.',
      'STALE_RECOMMENDATION'
    );
  }
  const isDiscoverable = row.profile_id
    ? Boolean(row.discoverable) && Boolean(row.is_available)
    : true;
  if (!isDiscoverable) {
    throw new ConflictError(
      'Requester has opted out of peer discovery.',
      'STALE_RECOMMENDATION'
    );
  }
  return { id: row.id, name: row.name };
}

export async function createPeerMatchRequest(
  actor: AuthenticatedUser,
  payload: {
    learningRequestId?: string;
    opportunityId?: string;
    targetOpportunityId?: string;
    candidateId: string;
    note?: string;
  }
): Promise<PeerMatchRequestDto> {
  if (payload.candidateId === actor.id) {
    throw new BadRequestError(
      'You cannot send a match request to yourself.',
      'SELF_MATCH_NOT_ALLOWED'
    );
  }

  try {
    return await withTransaction(async (client) => {
      await expireStaleOpportunities(client);
      await expireStalePendingMatchRequests(client, [actor.id, payload.candidateId]);

      const sourceOpp = await resolveSourceOpportunityForMatch(
        payload,
        client,
        'FOR SHARE'
      );
      if (sourceOpp.student_id !== actor.id) {
        throw new ForbiddenError(
          'You can only send match requests for your own learning requests or opportunities.',
          'FORBIDDEN'
        );
      }
      if (sourceOpp.status !== 'ACTIVE') {
        throw new ConflictError(
          'This learning opportunity is no longer active for new matches.',
          'REQUEST_NOT_OPEN'
        );
      }
      if (
        sourceOpp.expires_at != null &&
        new Date(sourceOpp.expires_at).getTime() <= Date.now()
      ) {
        throw new ConflictError(
          'This learning opportunity has expired.',
          'REQUEST_NOT_OPEN'
        );
      }

      const [requesterBaseProfile, candidateBaseProfile] = await Promise.all([
        loadSingleCandidateBaseProfile(actor.id, client),
        loadSingleCandidateBaseProfile(payload.candidateId, client),
      ]);
      if (!candidateBaseProfile) {
        throw new NotFoundError('Candidate student was not found.', 'CANDIDATE_NOT_FOUND');
      }

      if (
        requesterBaseProfile?.maxActiveCollaborations != null &&
        (requesterBaseProfile.activeCollaborationsCount ?? 0) >=
          requesterBaseProfile.maxActiveCollaborations
      ) {
        throw new ConflictError(
          'You have reached your maximum active collaborations limit.',
          'CAPACITY_REACHED'
        );
      }

      const sourceLimit = getEffectiveOpportunityLimit(sourceOpp);
      if (sourceLimit != null) {
        const activeForSource = await countActiveCollaborationsForOpportunity(
          sourceOpp.id,
          client
        );
        if (activeForSource >= sourceLimit) {
          throw new ConflictError(
            'This opportunity has reached its maximum collaboration capacity.',
            'CONFLICTING_ACTIVE_MATCH'
          );
        }
      }

      let targetOppRow: RawOpportunityRow | null = null;
      if (payload.targetOpportunityId?.trim()) {
        const targetRes = await client.query<RawOpportunityRow>(
          `SELECT * FROM learning_opportunities WHERE id = $1 FOR SHARE`,
          [payload.targetOpportunityId.trim()]
        );
        targetOppRow = targetRes.rows[0] ?? null;
        if (!targetOppRow) {
          throw new ConflictError(
            'Target opportunity is no longer available.',
            'STALE_RECOMMENDATION'
          );
        }
        if (targetOppRow.student_id !== payload.candidateId) {
          throw new BadRequestError(
            'targetOpportunityId does not belong to the specified candidateId.',
            'VALIDATION_ERROR'
          );
        }
      }

      const targetActiveCount = targetOppRow
        ? await countActiveCollaborationsForOpportunity(targetOppRow.id, client)
        : 0;

      const candidateProfile: CandidateEligibilityProfile = targetOppRow
        ? {
            ...candidateBaseProfile,
            targetOpportunity: opportunityRowToCandidateOpp(
              targetOppRow,
              targetActiveCount
            ),
          }
        : candidateBaseProfile;

      const matchingInput = await buildMatchingInputFromOppRow(sourceOpp, client);
      const blockedIds = await getBidirectionalBlockedIds(actor.id, client);

      const evaluation = await evaluateCandidateMatchForOpportunity(
        sourceOpp,
        matchingInput,
        candidateProfile,
        blockedIds,
        client
      );
      if (!evaluation.eligible || !evaluation.recommendation) {
        throw new ConflictError(
          evaluation.reason ?? 'Candidate is no longer eligible for this match.',
          'STALE_RECOMMENDATION'
        );
      }

      const dupRes = await client.query<{ id: string }>(
        `SELECT id
         FROM peer_match_requests
         WHERE requester_id = $1
           AND candidate_id = $2
           AND opportunity_id = $3
           AND COALESCE(target_opportunity_id, '') = COALESCE($4, '')
           AND status = 'Pending'
         LIMIT 1`,
        [actor.id, payload.candidateId, sourceOpp.id, targetOppRow?.id ?? null]
      );
      if ((dupRes.rowCount ?? 0) > 0) {
        throw new ConflictError(
          'A pending match request already exists for this candidate and opportunity.',
          'DUPLICATE_MATCH_REQUEST'
        );
      }

      const rec = evaluation.recommendation;
      const matchId = `pmr-${randomUUID()}`;
      const insertRes = await client.query<RawMatchRequestRow>(
        `INSERT INTO peer_match_requests (
           id, requester_id, candidate_id, learning_request_id,
           opportunity_id, target_opportunity_id,
           compatibility_score, compatibility_band, criterion_scores,
           explanation_reasons, status, note, expires_at
         )
         VALUES (
           $1, $2, $3, $4,
           $5, $6,
           $7, $8, $9::jsonb,
           $10, 'Pending', $11, NOW() + INTERVAL '7 days'
         )
         RETURNING *`,
        [
          matchId,
          actor.id,
          payload.candidateId,
          sourceOpp.legacy_learning_request_id ?? null,
          sourceOpp.id,
          targetOppRow?.id ?? null,
          rec.score,
          rec.band,
          JSON.stringify(rec.criterionScores),
          rec.reasons,
          (payload.note ?? '').trim(),
        ]
      );

      await createNotification(
        {
          userId: payload.candidateId,
          type: 'MATCH_REQUEST_RECEIVED',
          title: 'New Peer Match Request',
          description: `${actor.name} invited you to collaborate on ${sourceOpp.subject_name}.`,
          message: `${actor.name} invited you to collaborate on ${sourceOpp.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-received:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: sourceOpp.legacy_learning_request_id ?? undefined,
            opportunityId: sourceOpp.id,
            targetOpportunityId: targetOppRow?.id ?? undefined,
            subjectName: sourceOpp.subject_name,
          },
        },
        client
      );

      return mapMatchRequestRow(
        {
          ...insertRes.rows[0],
          requester_name: actor.name,
          requester_branch: actor.branch ?? null,
          requester_semester: actor.semester ?? null,
          candidate_name: candidateBaseProfile.displayName,
          candidate_branch: candidateBaseProfile.branch ?? null,
          candidate_semester: candidateBaseProfile.semester ?? null,
          subject_name: sourceOpp.subject_name,
          subject_code: sourceOpp.subject_code,
          selected_topics: sourceOpp.selected_topics,
          learning_goal: sourceOpp.learning_goal,
          learning_format: sourceOpp.learning_format,
        },
        actor.id
      );
    });
  } catch (err) {
    if (
      isPgError(err) &&
      err.code === '23505' &&
      (err.constraint === 'idx_peer_match_unique_pending' ||
        err.constraint === 'idx_peer_match_unique_pending_opp')
    ) {
      throw new ConflictError(
        'A pending match request already exists for this candidate and opportunity.',
        'DUPLICATE_MATCH_REQUEST'
      );
    }
    throw err;
  }
}

export async function listMyPeerMatches(
  actor: AuthenticatedUser
): Promise<PeerMatchesOverviewDto> {
  await expireStaleOpportunities();
  await expireStalePendingMatchRequests(undefined, [actor.id]);

  const [matchesRes, blocksRes] = await Promise.all([
    query<RawMatchRequestRow>(
      `SELECT pmr.*,
              req_u.name AS requester_name, req_u.branch AS requester_branch, req_u.semester AS requester_semester,
              cand_u.name AS candidate_name, cand_u.branch AS candidate_branch, cand_u.semester AS candidate_semester,
              COALESCE(lo.subject_name, plr.subject_name) AS subject_name,
              COALESCE(lo.subject_code, plr.subject_code) AS subject_code,
              COALESCE(lo.selected_topics, plr.selected_topics) AS selected_topics,
              COALESCE(lo.learning_goal, plr.learning_goal) AS learning_goal,
              COALESCE(lo.learning_format, plr.learning_format) AS learning_format
       FROM peer_match_requests pmr
       JOIN users req_u ON req_u.id = pmr.requester_id
       JOIN users cand_u ON cand_u.id = pmr.candidate_id
       LEFT JOIN learning_opportunities lo ON lo.id = pmr.opportunity_id
       LEFT JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
       WHERE pmr.requester_id = $1 OR pmr.candidate_id = $1
       ORDER BY pmr.created_at DESC`,
      [actor.id]
    ),
    query<{ blocked_id: string }>(
      `SELECT blocked_id FROM peer_blocks WHERE blocker_id = $1 ORDER BY created_at DESC`,
      [actor.id]
    ),
  ]);

  const mapped = matchesRes.rows.map((row) => mapMatchRequestRow(row, actor.id));
  const sent = mapped.filter((m) => m.requesterId === actor.id);
  const received = mapped.filter((m) => m.candidateId === actor.id);
  const activeCollaborations = mapped.filter((m) => m.status === 'Accepted');

  return {
    sent,
    received,
    outgoing: sent,
    incoming: received,
    activeCollaborations,
    blockedPeerIds: blocksRes.rows.map((r) => r.blocked_id),
  };
}

export async function getPeerMatchById(
  actor: AuthenticatedUser,
  matchId: string
): Promise<PeerMatchRequestDto> {
  const res = await query<RawMatchRequestRow>(
    `SELECT pmr.*,
            req_u.name AS requester_name, req_u.branch AS requester_branch, req_u.semester AS requester_semester,
            cand_u.name AS candidate_name, cand_u.branch AS candidate_branch, cand_u.semester AS candidate_semester,
            COALESCE(lo.subject_name, plr.subject_name) AS subject_name,
            COALESCE(lo.subject_code, plr.subject_code) AS subject_code,
            COALESCE(lo.selected_topics, plr.selected_topics) AS selected_topics,
            COALESCE(lo.learning_goal, plr.learning_goal) AS learning_goal,
            COALESCE(lo.learning_format, plr.learning_format) AS learning_format
     FROM peer_match_requests pmr
     JOIN users req_u ON req_u.id = pmr.requester_id
     JOIN users cand_u ON cand_u.id = pmr.candidate_id
     LEFT JOIN learning_opportunities lo ON lo.id = pmr.opportunity_id
     LEFT JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
     WHERE pmr.id = $1
     LIMIT 1`,
    [matchId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Match request not found.', 'MATCH_REQUEST_NOT_FOUND');
  }

  const isParticipant =
    row.requester_id === actor.id || row.candidate_id === actor.id;
  if (!isParticipant && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError(
      'You are not authorized to view this match request.',
      'FORBIDDEN'
    );
  }

  return mapMatchRequestRow(row, actor.id);
}

export async function respondToPeerMatch(
  actor: AuthenticatedUser,
  matchId: string,
  action: PeerMatchAction
): Promise<PeerMatchRequestDto> {
  const outcome = await withTransaction<
    { expired: true } | { expired: false; match: PeerMatchRequestDto }
  >(async (client) => {
    const lookupRes = await client.query<{
      id: string;
      learning_request_id: string | null;
      opportunity_id: string | null;
      target_opportunity_id: string | null;
      requester_id: string;
      candidate_id: string;
    }>(
      `SELECT id, learning_request_id, opportunity_id, target_opportunity_id,
              requester_id, candidate_id
       FROM peer_match_requests
       WHERE id = $1`,
      [matchId]
    );
    const lookup = lookupRes.rows[0];
    if (!lookup) {
      throw new NotFoundError('Match request not found.', 'MATCH_REQUEST_NOT_FOUND');
    }

    // Lock opportunities & parent learning request in deterministic ID order to serialize competing Accepts cleanly.
    const oppIdsToLock = [lookup.opportunity_id, lookup.target_opportunity_id]
      .filter((id): id is string => Boolean(id))
      .sort();
    if (oppIdsToLock.length > 0) {
      await client.query(
        `SELECT id FROM learning_opportunities WHERE id = ANY($1::text[]) ORDER BY id ASC FOR UPDATE`,
        [oppIdsToLock]
      );
    }
    if (lookup.learning_request_id) {
      await client.query(
        `SELECT id FROM peer_learning_requests WHERE id = $1 FOR UPDATE`,
        [lookup.learning_request_id]
      );
    }

    const sortedUsers = [lookup.requester_id, lookup.candidate_id].sort();
    await client.query(
      `SELECT id FROM users WHERE id = ANY($1::text[]) ORDER BY id ASC FOR UPDATE`,
      [sortedUsers]
    );

    const matchLockRes = await client.query<RawMatchRequestRow>(
      `SELECT *, (expires_at <= NOW()) AS is_expired
       FROM peer_match_requests
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );
    const matchRow = matchLockRes.rows[0];
    if (!matchRow) {
      throw new NotFoundError('Match request not found.', 'MATCH_REQUEST_NOT_FOUND');
    }

    if (action === 'Accept' || action === 'Decline') {
      if (matchRow.candidate_id !== actor.id) {
        throw new ForbiddenError(
          `Only the invited candidate can ${action.toLowerCase()} this match request.`,
          'FORBIDDEN'
        );
      }
    } else if (action === 'Cancel') {
      if (matchRow.requester_id !== actor.id) {
        throw new ForbiddenError(
          'Only the requester can cancel this match request.',
          'FORBIDDEN'
        );
      }
    }

    if (matchRow.status === 'Expired') {
      throw new ConflictError('This match request has expired.', 'MATCH_REQUEST_EXPIRED');
    }

    if (matchRow.status === 'Pending' && matchRow.is_expired) {
      await expireStalePendingMatchRequests(client, [
        matchRow.requester_id,
        matchRow.candidate_id,
      ]);
      return { expired: true };
    }

    if (matchRow.status !== 'Pending') {
      throw new ConflictError(
        `Match request cannot be ${action.toLowerCase()}ed from status '${matchRow.status}'.`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    await expireStaleOpportunities(client);
    await expireStalePendingMatchRequests(client, [
      matchRow.requester_id,
      matchRow.candidate_id,
    ]);

    const sourceOpp = await resolveSourceOpportunityForMatch(
      {
        opportunityId: matchRow.opportunity_id ?? undefined,
        learningRequestId: matchRow.learning_request_id ?? undefined,
      },
      client,
      'FOR UPDATE'
    );

    let updatedRow: RawMatchRequestRow;

    if (action === 'Accept') {
      if (sourceOpp.status !== 'ACTIVE') {
        throw new ConflictError(
          'Learning opportunity is no longer active.',
          'INVALID_STATUS_TRANSITION'
        );
      }
      if (
        sourceOpp.expires_at != null &&
        new Date(sourceOpp.expires_at).getTime() <= Date.now()
      ) {
        throw new ConflictError(
          'Learning opportunity has expired.',
          'STALE_RECOMMENDATION'
        );
      }

      let targetOppRow: RawOpportunityRow | null = null;
      if (matchRow.target_opportunity_id) {
        const tgtRes = await client.query<RawOpportunityRow>(
          `SELECT * FROM learning_opportunities WHERE id = $1 FOR UPDATE`,
          [matchRow.target_opportunity_id]
        );
        targetOppRow = tgtRes.rows[0] ?? null;
        if (!targetOppRow) {
          throw new ConflictError(
            'Target opportunity no longer exists.',
            'STALE_RECOMMENDATION'
          );
        }
      }

      const [requesterInfo, requesterBaseProfile, candidateBaseProfile] =
        await Promise.all([
          assertRequesterEligibleForMatch(matchRow.requester_id, client),
          loadSingleCandidateBaseProfile(matchRow.requester_id, client),
          loadSingleCandidateBaseProfile(matchRow.candidate_id, client),
        ]);

      if (!candidateBaseProfile) {
        throw new ConflictError(
          'Candidate account no longer exists.',
          'STALE_RECOMMENDATION'
        );
      }

      if (
        requesterBaseProfile?.maxActiveCollaborations != null &&
        (requesterBaseProfile.activeCollaborationsCount ?? 0) >=
          requesterBaseProfile.maxActiveCollaborations
      ) {
        throw new ConflictError(
          'Requester has reached their maximum active collaborations limit.',
          'CONFLICTING_ACTIVE_MATCH'
        );
      }

      const sourceActiveCount = await countActiveCollaborationsForOpportunity(
        sourceOpp.id,
        client
      );
      const sourceLimit = getEffectiveOpportunityLimit(sourceOpp);
      if (sourceLimit != null && sourceActiveCount >= sourceLimit) {
        throw new ConflictError(
          'This learning opportunity has reached its maximum collaboration capacity.',
          'CONFLICTING_ACTIVE_MATCH'
        );
      }

      const targetActiveCount = targetOppRow
        ? await countActiveCollaborationsForOpportunity(targetOppRow.id, client)
        : 0;

      const candidateProfile: CandidateEligibilityProfile = targetOppRow
        ? {
            ...candidateBaseProfile,
            targetOpportunity: opportunityRowToCandidateOpp(
              targetOppRow,
              targetActiveCount
            ),
          }
        : candidateBaseProfile;

      const matchingInput = await buildMatchingInputFromOppRow(sourceOpp, client);
      const blockedIds = await getBidirectionalBlockedIds(
        matchRow.requester_id,
        client
      );

      const evaluation = await evaluateCandidateMatchForOpportunity(
        sourceOpp,
        matchingInput,
        candidateProfile,
        blockedIds,
        client
      );
      if (!evaluation.eligible) {
        throw new ConflictError(
          evaluation.reason ?? 'Match is no longer eligible.',
          'STALE_RECOMMENDATION'
        );
      }

      const acceptRes = await client.query<RawMatchRequestRow>(
        `UPDATE peer_match_requests
         SET status = 'Accepted',
             responded_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [matchId]
      );
      updatedRow = acceptRes.rows[0];

      const collaborationId = `collab-${randomUUID()}`;
      await client.query(
        `INSERT INTO peer_collaborations (
           id, match_request_id, learning_request_id,
           opportunity_id, target_opportunity_id, collaboration_mode,
           requester_id, candidate_id, subject_id, subject_name,
           topics, learning_goal, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'Active')`,
        [
          collaborationId,
          matchId,
          sourceOpp.legacy_learning_request_id ?? null,
          sourceOpp.id,
          targetOppRow?.id ?? null,
          evaluation.collaborationMode,
          matchRow.requester_id,
          matchRow.candidate_id,
          sourceOpp.subject_id,
          sourceOpp.subject_name,
          sourceOpp.selected_topics ?? [],
          sourceOpp.learning_goal ?? '',
        ]
      );

      // Mark source opportunity FULFILLED & expire competing pending requests ONLY if capacity reached
      if (sourceLimit != null && sourceActiveCount + 1 >= sourceLimit) {
        await client.query(
          `UPDATE learning_opportunities SET status = 'FULFILLED' WHERE id = $1`,
          [sourceOpp.id]
        );
        if (sourceOpp.legacy_learning_request_id) {
          await client.query(
            `UPDATE peer_learning_requests SET status = 'MATCHED' WHERE id = $1`,
            [sourceOpp.legacy_learning_request_id]
          );
        }
        const expiredCompetingSource =
          await client.query<ExpiredMatchNotificationRow>(
            `UPDATE peer_match_requests pmr
             SET status = 'Expired',
                 responded_at = NOW()
             FROM users cand_u
             WHERE (pmr.opportunity_id = $1 OR pmr.target_opportunity_id = $1)
               AND pmr.id <> $2
               AND pmr.status = 'Pending'
               AND cand_u.id = pmr.candidate_id
             RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, $3::text AS subject_name`,
            [sourceOpp.id, matchId, sourceOpp.subject_name]
          );
        if (expiredCompetingSource.rows.length > 0) {
          await emitExpiredMatchNotifications(expiredCompetingSource.rows, client);
        }
      }

      // Mark target opportunity FULFILLED & expire competing pending requests ONLY if its explicit capacity reached
      if (targetOppRow) {
        const targetLimit = getEffectiveOpportunityLimit(targetOppRow);
        if (targetLimit != null && targetActiveCount + 1 >= targetLimit) {
          await client.query(
            `UPDATE learning_opportunities SET status = 'FULFILLED' WHERE id = $1`,
            [targetOppRow.id]
          );
          if (targetOppRow.legacy_learning_request_id) {
            await client.query(
              `UPDATE peer_learning_requests SET status = 'MATCHED' WHERE id = $1`,
              [targetOppRow.legacy_learning_request_id]
            );
          }
          const expiredCompetingTarget =
            await client.query<ExpiredMatchNotificationRow>(
              `UPDATE peer_match_requests pmr
               SET status = 'Expired',
                   responded_at = NOW()
               FROM users cand_u
               WHERE (pmr.opportunity_id = $1 OR pmr.target_opportunity_id = $1)
                 AND pmr.id <> $2
                 AND pmr.status = 'Pending'
                 AND cand_u.id = pmr.candidate_id
               RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, $3::text AS subject_name`,
              [targetOppRow.id, matchId, targetOppRow.subject_name]
            );
          if (expiredCompetingTarget.rows.length > 0) {
            await emitExpiredMatchNotifications(
              expiredCompetingTarget.rows,
              client
            );
          }
        }
      }

      await createNotification(
        {
          userId: matchRow.requester_id,
          type: 'MATCH_REQUEST_ACCEPTED',
          title: 'Peer Match Accepted',
          description: `${actor.name} accepted your collaboration request for ${sourceOpp.subject_name}.`,
          message: `${actor.name} accepted your collaboration request for ${sourceOpp.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-accepted:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            collaborationId,
            opportunityId: sourceOpp.id,
            targetOpportunityId: targetOppRow?.id ?? undefined,
            subjectName: sourceOpp.subject_name,
          },
        },
        client
      );

      const participants: Array<{ id: string; peerName: string }> = [
        { id: matchRow.requester_id, peerName: candidateBaseProfile.displayName },
        { id: matchRow.candidate_id, peerName: requesterInfo.name },
      ];
      for (const participant of participants) {
        await createNotification(
          {
            userId: participant.id,
            type: 'COLLABORATION_ACTIVATED',
            title: 'Collaboration Activated',
            description: `Your collaboration with ${participant.peerName} for ${sourceOpp.subject_name} is now active.`,
            message: `Your collaboration with ${participant.peerName} for ${sourceOpp.subject_name} is now active.`,
            relatedEntityType: 'collaboration',
            relatedEntityId: collaborationId,
            dedupKey: `collab-activated:${collaborationId}:${participant.id}`,
            actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collaborationId}`,
            metadata: {
              collaborationId,
              matchRequestId: matchId,
              opportunityId: sourceOpp.id,
              subjectName: sourceOpp.subject_name,
            },
          },
          client
        );
      }
    } else if (action === 'Decline') {
      const declineRes = await client.query<RawMatchRequestRow>(
        `UPDATE peer_match_requests
         SET status = 'Declined',
             responded_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [matchId]
      );
      updatedRow = declineRes.rows[0];

      await createNotification(
        {
          userId: matchRow.requester_id,
          type: 'MATCH_REQUEST_DECLINED',
          title: 'Peer Match Declined',
          description: `${actor.name} declined your collaboration request for ${sourceOpp.subject_name}.`,
          message: `${actor.name} declined your collaboration request for ${sourceOpp.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-declined:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: sourceOpp.legacy_learning_request_id ?? undefined,
            opportunityId: sourceOpp.id,
            subjectName: sourceOpp.subject_name,
          },
        },
        client
      );
    } else {
      const cancelRes = await client.query<RawMatchRequestRow>(
        `UPDATE peer_match_requests
         SET status = 'Cancelled',
             responded_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [matchId]
      );
      updatedRow = cancelRes.rows[0];

      await client.query(
        `INSERT INTO peer_learning_profiles (id, user_id, declined_or_cancelled_count)
         VALUES ($1, $2, 1)
         ON CONFLICT (user_id) DO UPDATE
         SET declined_or_cancelled_count = peer_learning_profiles.declined_or_cancelled_count + 1`,
        [`peer-${randomUUID()}`, matchRow.requester_id]
      );

      await createNotification(
        {
          userId: matchRow.candidate_id,
          type: 'MATCH_REQUEST_CANCELLED',
          title: 'Peer Match Request Cancelled',
          description: `${actor.name} cancelled the collaboration request for ${sourceOpp.subject_name}.`,
          message: `${actor.name} cancelled the collaboration request for ${sourceOpp.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-cancelled:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: sourceOpp.legacy_learning_request_id ?? undefined,
            opportunityId: sourceOpp.id,
            subjectName: sourceOpp.subject_name,
          },
        },
        client
      );
    }

    const enrichedRes = await client.query<RawMatchRequestRow>(
      `SELECT pmr.*,
              req_u.name AS requester_name, req_u.branch AS requester_branch, req_u.semester AS requester_semester,
              cand_u.name AS candidate_name, cand_u.branch AS candidate_branch, cand_u.semester AS candidate_semester,
              COALESCE(lo.subject_name, plr.subject_name) AS subject_name,
              COALESCE(lo.subject_code, plr.subject_code) AS subject_code,
              COALESCE(lo.selected_topics, plr.selected_topics) AS selected_topics,
              COALESCE(lo.learning_goal, plr.learning_goal) AS learning_goal,
              COALESCE(lo.learning_format, plr.learning_format) AS learning_format
       FROM peer_match_requests pmr
       JOIN users req_u ON req_u.id = pmr.requester_id
       JOIN users cand_u ON cand_u.id = pmr.candidate_id
       LEFT JOIN learning_opportunities lo ON lo.id = pmr.opportunity_id
       LEFT JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
       WHERE pmr.id = $1`,
      [updatedRow.id]
    );

    return {
      expired: false,
      match: mapMatchRequestRow(enrichedRes.rows[0], actor.id),
    };
  });

  if (outcome.expired) {
    throw new ConflictError('This match request has expired.', 'MATCH_REQUEST_EXPIRED');
  }

  return outcome.match;
}
