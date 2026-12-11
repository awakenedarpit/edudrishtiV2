import { randomUUID } from 'node:crypto';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import {
  ALGORITHM_VERSION,
  checkCandidateEligibility,
  rankPeerCandidates,
  scoreCandidateMatch,
  type AvailabilitySlotInput,
  type CandidateEligibilityProfile,
  type CompatibilityBand,
  type CriterionBreakdown,
  type KnowledgeLevel,
  type MatchRecommendationOutput,
  type MatchingRequestInput,
  type TeachTopicEntry,
} from './matchingEngine';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  isPgError,
  NotFoundError,
} from '../utils/errors';
import { createNotification, toIsoString } from './common';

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
  teachTopics: TeachTopicEntry[];
  learnTopics: string[];
  subjects: string[];
  skills: string[];
  currentKnowledgeLevel: KnowledgeLevel;
  preferredLearningMethods: string[];
  languages: string[];
  preferredFormats: string[];
  availabilitySlots: PeerAvailabilitySlotDto[];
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

export interface SanitizedRecommendationCard {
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
  existingMatchStatus: PeerMatchStatus | null;
  existingMatchId: string | null;
}

export interface PeerMatchRequestDto {
  id: string;
  requesterId: string;
  candidateId: string;
  learningRequestId: string;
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
  teach_topics: unknown;
  learn_topics: string[] | null;
  current_knowledge_level: KnowledgeLevel | null;
  preferred_learning_methods: string[] | null;
  languages: string[] | null;
  preferred_formats: string[] | null;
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
  learning_request_id: string;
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
    learningRequestId: row.learning_request_id,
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

function buildCandidateProfileFromRow(
  row: RawCandidateJoinRow,
  slots: AvailabilitySlotInput[],
  hasConflictingActiveMatch: boolean
): CandidateEligibilityProfile {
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
    hasConflictingActiveMatch,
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

async function getBidirectionalBlockedIds(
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

async function buildMatchingRequestInput(
  row: RawLearningRequestRow,
  client?: PoolClient
): Promise<MatchingRequestInput> {
  const explicitSlots = parseAvailabilityJson(row.availability_preferences);
  const requesterAvailability =
    explicitSlots.length > 0
      ? explicitSlots
      : await getUserAvailabilitySlots(row.requester_id, client);

  return {
    id: row.id,
    requesterId: row.requester_id,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    subjectCode: row.subject_code,
    selectedTopics: row.selected_topics ?? [],
    learningGoal: row.learning_goal,
    knowledgeLevel: row.knowledge_level,
    preferredMethods: row.preferred_methods ?? [],
    preferredLanguage: row.preferred_language,
    learningFormat: row.learning_format,
    mandatoryFormat: Boolean(row.mandatory_format),
    sessionDurationMinutes: Number(row.session_duration_minutes),
    requesterAvailability,
  };
}

async function loadCandidateProfileById(
  candidateId: string,
  learningRequestId: string,
  client?: PoolClient
): Promise<CandidateEligibilityProfile | null> {
  const res = await dbQuery<RawCandidateJoinRow>(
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
    [candidateId],
    client
  );
  const row = res.rows[0];
  if (!row) return null;

  const slots = await getUserAvailabilitySlots(candidateId, client);

  const conflictRes = await dbQuery<{ id: string }>(
    `SELECT id
     FROM peer_match_requests
     WHERE learning_request_id = $1
       AND status = 'Accepted'
     LIMIT 1`,
    [learningRequestId],
    client
  );

  return buildCandidateProfileFromRow(
    row,
    slots,
    (conflictRes.rowCount ?? 0) > 0
  );
}

async function loadAllStudentCandidateProfiles(
  requesterId: string,
  learningRequestId: string,
  client?: PoolClient
): Promise<CandidateEligibilityProfile[]> {
  const res = await dbQuery<RawCandidateJoinRow>(
    `SELECT u.id AS user_id, u.name, u.avatar_initials, u.member_id, u.branch, u.semester,
            u.role, u.status, u.bio, u.subjects AS user_subjects, u.skills AS user_skills,
            u.study_preferences AS user_study_preferences, u.study_mode AS user_study_mode,
            p.id AS profile_id, p.discoverable, p.is_available, p.learning_intro,
            p.teach_topics, p.learn_topics, p.subjects AS profile_subjects,
            p.current_knowledge_level, p.preferred_learning_methods, p.languages,
            p.preferred_formats, p.reliability_score, p.completed_collaborations
     FROM users u
     LEFT JOIN peer_learning_profiles p ON p.user_id = u.id
     WHERE u.id <> $1`,
    [requesterId],
    client
  );

  if (res.rows.length === 0) return [];

  const candidateIds = res.rows.map((r) => r.user_id);
  const slotsRes = await dbQuery<RawSlotRow>(
    `SELECT id, user_id, day_of_week, start_minute, end_minute, timezone, is_active
     FROM peer_availability_slots
     WHERE user_id = ANY($1::text[]) AND is_active = TRUE
     ORDER BY day_of_week ASC, start_minute ASC`,
    [candidateIds],
    client
  );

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

  const conflictRes = await dbQuery<{ id: string }>(
    `SELECT id
     FROM peer_match_requests
     WHERE learning_request_id = $1
       AND status = 'Accepted'
     LIMIT 1`,
    [learningRequestId],
    client
  );
  const hasAcceptedMatchForRequest = (conflictRes.rowCount ?? 0) > 0;

  return res.rows.map((row) =>
    buildCandidateProfileFromRow(
      row,
      slotsByUser.get(row.user_id) ?? [],
      hasAcceptedMatchForRequest
    )
  );
}

function collectRelevantTopicsForCard(
  request: MatchingRequestInput,
  candidate: CandidateEligibilityProfile,
  rec: MatchRecommendationOutput
): string[] {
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

async function persistMatchingSnapshotAndBuildCards(
  requestRow: RawLearningRequestRow,
  matchingInput: MatchingRequestInput,
  client: PoolClient
): Promise<SanitizedRecommendationCard[]> {
  const candidates = await loadAllStudentCandidateProfiles(
    requestRow.requester_id,
    requestRow.id,
    client
  );
  const blockedIds = await getBidirectionalBlockedIds(
    requestRow.requester_id,
    client
  );
  const existingMatchesRes = await client.query<{
    id: string;
    candidate_id: string;
    status: PeerMatchStatus;
  }>(
    `SELECT id, candidate_id, status
     FROM peer_match_requests
     WHERE learning_request_id = $1
     ORDER BY created_at DESC`,
    [requestRow.id]
  );

  const { recommendations } = rankPeerCandidates(
    matchingInput,
    candidates,
    blockedIds
  );

  const candidateMap = new Map(candidates.map((c) => [c.userId, c]));
  const matchByCandidate = new Map<
    string,
    { id: string; status: PeerMatchStatus }
  >();
  for (const m of existingMatchesRes.rows) {
    if (!matchByCandidate.has(m.candidate_id)) {
      matchByCandidate.set(m.candidate_id, { id: m.id, status: m.status });
    }
  }

  const matchedCandidateIds = recommendations.map((r) => r.candidateId);
  if (matchedCandidateIds.length === 0) {
    await client.query(
      `DELETE FROM matching_results WHERE learning_request_id = $1`,
      [requestRow.id]
    );
  } else {
    await client.query(
      `DELETE FROM matching_results
       WHERE learning_request_id = $1
         AND NOT (matched_student_id = ANY($2::text[]))`,
      [requestRow.id, matchedCandidateIds]
    );
  }

  const calculatedAt = new Date().toISOString();
  const cards: SanitizedRecommendationCard[] = [];

  for (const rec of recommendations) {
    await client.query(
      `INSERT INTO matching_results (
         id, student_id, matched_student_id, learning_request_id,
         compatibility_score, subject_overlap_score, availability_overlap_score,
         shared_subjects, matching_availability, match_reason,
         status, is_sample_data,
         criterion_scores, explanation_reasons, limitation_notes,
         compatibility_band, algorithm_version, calculated_at
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7,
         $8, $9, $10,
         'SUGGESTED', FALSE,
         $11::jsonb, $12, $13,
         $14, $15, $16::timestamptz
       )
       ON CONFLICT (learning_request_id, matched_student_id)
       WHERE learning_request_id IS NOT NULL
       DO UPDATE SET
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
         calculated_at = EXCLUDED.calculated_at`,
      [
        `mr-${randomUUID()}`,
        requestRow.requester_id,
        rec.candidateId,
        requestRow.id,
        rec.score,
        rec.criterionScores.subjectTopic ?? 0,
        rec.criterionScores.availability ?? 0,
        uniqueTrimmed([requestRow.subject_name, ...rec.matchedTopics]),
        [rec.overlapSummary],
        rec.reasons.join('; '),
        JSON.stringify(rec.criterionScores),
        rec.reasons,
        rec.limitations,
        rec.band,
        rec.algorithmVersion || ALGORITHM_VERSION,
        calculatedAt,
      ]
    );

    const candidate = candidateMap.get(rec.candidateId);
    const existingMatch = matchByCandidate.get(rec.candidateId);

    cards.push({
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
      algorithmVersion: rec.algorithmVersion,
      calculatedAt,
      existingMatchStatus: existingMatch?.status ?? null,
      existingMatchId: existingMatch?.id ?? null,
    });
  }

  return cards;
}

export async function getMyPeerProfile(
  actor: AuthenticatedUser
): Promise<PeerConnectProfileDto> {
  const [profileRes, slots, blocksRes] = await Promise.all([
    query<RawProfileRow>(
      `SELECT id, user_id, subjects, discoverable, is_available, learning_intro,
              teach_topics, learn_topics, current_knowledge_level,
              preferred_learning_methods, languages, preferred_formats,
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
  ]);

  const row = profileRes.rows[0];
  const blockedUserIds = blocksRes.rows.map((r) => r.blocked_id);

  if (!row) {
    return {
      userId: actor.id,
      displayName: actor.name,
      ...(actor.branch ? { branch: actor.branch } : {}),
      ...(actor.semester != null ? { semester: actor.semester } : {}),
      discoverable: true,
      isAvailable: true,
      learningIntro: actor.bio ?? '',
      teachTopics: [],
      learnTopics: [],
      subjects: actor.subjects ?? [],
      skills: actor.skills ?? [],
      currentKnowledgeLevel: 'Intermediate',
      preferredLearningMethods: actor.studyPreferences ?? [],
      languages: ['English'],
      preferredFormats: actor.studyMode ? [actor.studyMode] : ['Online'],
      availabilitySlots: slots,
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
    teachTopics: parseTeachTopics(row.teach_topics),
    learnTopics: row.learn_topics ?? [],
    subjects: row.subjects ?? [],
    skills: actor.skills ?? [],
    currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
    preferredLearningMethods: row.preferred_learning_methods ?? [],
    languages: row.languages ?? [],
    preferredFormats: row.preferred_formats ?? [],
    availabilitySlots: slots,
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
    teachTopics: TeachTopicEntry[];
    learnTopics: string[];
    subjects?: string[];
    currentKnowledgeLevel: KnowledgeLevel;
    preferredLearningMethods: string[];
    languages: string[];
    preferredFormats: string[];
    availabilitySlots: AvailabilitySlotInput[];
  }
): Promise<PeerConnectProfileDto> {
  return withTransaction(async (client) => {
    const derivedSubjects =
      payload.subjects !== undefined
        ? uniqueTrimmed(payload.subjects)
        : uniqueTrimmed(payload.teachTopics.map((t) => t.subjectName));

    const profileId = `peer-${randomUUID()}`;
    const upsertRes = await client.query<RawProfileRow>(
      `INSERT INTO peer_learning_profiles (
         id, user_id, discoverable, is_available, learning_intro,
         teach_topics, learn_topics, current_knowledge_level,
         preferred_learning_methods, languages, preferred_formats, subjects
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6::jsonb, $7, $8,
         $9, $10, $11, $12
       )
       ON CONFLICT (user_id) DO UPDATE SET
         discoverable = EXCLUDED.discoverable,
         is_available = EXCLUDED.is_available,
         learning_intro = EXCLUDED.learning_intro,
         teach_topics = EXCLUDED.teach_topics,
         learn_topics = EXCLUDED.learn_topics,
         current_knowledge_level = EXCLUDED.current_knowledge_level,
         preferred_learning_methods = EXCLUDED.preferred_learning_methods,
         languages = EXCLUDED.languages,
         preferred_formats = EXCLUDED.preferred_formats,
         subjects = EXCLUDED.subjects
       RETURNING id, user_id, subjects, discoverable, is_available, learning_intro,
                 teach_topics, learn_topics, current_knowledge_level,
                 preferred_learning_methods, languages, preferred_formats,
                 reliability_score, completed_collaborations, updated_at`,
      [
        profileId,
        actor.id,
        payload.discoverable,
        payload.isAvailable,
        payload.learningIntro.trim(),
        JSON.stringify(payload.teachTopics),
        uniqueTrimmed(payload.learnTopics),
        payload.currentKnowledgeLevel,
        uniqueTrimmed(payload.preferredLearningMethods),
        uniqueTrimmed(payload.languages),
        uniqueTrimmed(payload.preferredFormats),
        derivedSubjects,
      ]
    );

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

    const blocksRes = await client.query<{ blocked_id: string }>(
      `SELECT blocked_id FROM peer_blocks WHERE blocker_id = $1 ORDER BY created_at DESC`,
      [actor.id]
    );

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
      teachTopics: parseTeachTopics(row.teach_topics),
      learnTopics: row.learn_topics ?? [],
      subjects: row.subjects ?? [],
      skills: actor.skills ?? [],
      currentKnowledgeLevel: row.current_knowledge_level ?? 'Intermediate',
      preferredLearningMethods: row.preferred_learning_methods ?? [],
      languages: row.languages ?? [],
      preferredFormats: row.preferred_formats ?? [],
      availabilitySlots: insertedSlots,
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

export async function createPeerLearningRequest(
  actor: AuthenticatedUser,
  payload: {
    subjectId?: string | null;
    subjectName: string;
    subjectCode?: string | null;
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
  }
): Promise<{
  request: PeerLearningRequestDto;
  recommendations: SanitizedRecommendationCard[];
}> {
  return withTransaction(async (client) => {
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
        uniqueTrimmed(payload.selectedTopics),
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
    const matchingInput = await buildMatchingRequestInput(requestRow, client);
    const recommendations = await persistMatchingSnapshotAndBuildCards(
      requestRow,
      matchingInput,
      client
    );

    return {
      request: mapLearningRequestRow(requestRow),
      recommendations,
    };
  });
}

export async function listMyPeerLearningRequests(
  actor: AuthenticatedUser
): Promise<PeerLearningRequestDto[]> {
  const res = await query<RawLearningRequestRow>(
    `SELECT *
     FROM peer_learning_requests
     WHERE requester_id = $1
     ORDER BY created_at DESC`,
    [actor.id]
  );
  return res.rows.map(mapLearningRequestRow);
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

    await client.query(
      `UPDATE peer_match_requests
       SET status = 'Cancelled',
           responded_at = NOW()
       WHERE learning_request_id = $1
         AND status = 'Pending'`,
      [requestId]
    );

    return mapLearningRequestRow(updatedRes.rows[0]);
  });
}

export async function getRecommendationsForRequest(
  actor: AuthenticatedUser,
  requestId: string
): Promise<{
  request: PeerLearningRequestDto;
  recommendations: SanitizedRecommendationCard[];
}> {
  return withTransaction(async (client) => {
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

    const matchingInput = await buildMatchingRequestInput(requestRow, client);
    const recommendations = await persistMatchingSnapshotAndBuildCards(
      requestRow,
      matchingInput,
      client
    );

    return {
      request: mapLearningRequestRow(requestRow),
      recommendations,
    };
  });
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
         FROM peer_learning_requests plr, users cand_u
         WHERE pmr.learning_request_id = plr.id
           AND cand_u.id = pmr.candidate_id
           AND pmr.status = 'Pending'
           AND pmr.expires_at <= NOW()
           AND (pmr.requester_id = ANY($1::text[]) OR pmr.candidate_id = ANY($1::text[]))
         RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, plr.subject_name`
      : `UPDATE peer_match_requests pmr
         SET status = 'Expired',
             responded_at = NOW()
         FROM peer_learning_requests plr, users cand_u
         WHERE pmr.learning_request_id = plr.id
           AND cand_u.id = pmr.candidate_id
           AND pmr.status = 'Pending'
           AND pmr.expires_at <= NOW()
         RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, plr.subject_name`;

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
    learningRequestId: string;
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
      await expireStalePendingMatchRequests(client, [actor.id, payload.candidateId]);

      const reqRes = await client.query<RawLearningRequestRow>(
        `SELECT * FROM peer_learning_requests WHERE id = $1 FOR SHARE`,
        [payload.learningRequestId]
      );
      const learningRequest = reqRes.rows[0];
      if (!learningRequest) {
        throw new NotFoundError('Peer learning request not found.', 'REQUEST_NOT_FOUND');
      }
      if (learningRequest.requester_id !== actor.id) {
        throw new ForbiddenError(
          'You can only send match requests for your own learning requests.',
          'FORBIDDEN'
        );
      }
      if (learningRequest.status !== 'OPEN') {
        throw new ConflictError(
          'This learning request is no longer open for new matches.',
          'REQUEST_NOT_OPEN'
        );
      }

      const candidateProfile = await loadCandidateProfileById(
        payload.candidateId,
        learningRequest.id,
        client
      );
      if (!candidateProfile) {
        throw new NotFoundError('Candidate student was not found.', 'CANDIDATE_NOT_FOUND');
      }

      const matchingInput = await buildMatchingRequestInput(learningRequest, client);
      const blockedIds = await getBidirectionalBlockedIds(actor.id, client);

      const eligibility = checkCandidateEligibility(
        matchingInput,
        candidateProfile,
        blockedIds
      );
      if (!eligibility.eligible) {
        throw new ConflictError(eligibility.reason, 'STALE_RECOMMENDATION');
      }

      const dupRes = await client.query<{ id: string }>(
        `SELECT id
         FROM peer_match_requests
         WHERE requester_id = $1
           AND candidate_id = $2
           AND learning_request_id = $3
           AND status = 'Pending'
         LIMIT 1`,
        [actor.id, payload.candidateId, learningRequest.id]
      );
      if ((dupRes.rowCount ?? 0) > 0) {
        throw new ConflictError(
          'A pending match request already exists for this candidate and learning request.',
          'DUPLICATE_MATCH_REQUEST'
        );
      }

      const rec = scoreCandidateMatch(matchingInput, candidateProfile);
      const matchId = `pmr-${randomUUID()}`;
      const insertRes = await client.query<RawMatchRequestRow>(
        `INSERT INTO peer_match_requests (
           id, requester_id, candidate_id, learning_request_id,
           compatibility_score, compatibility_band, criterion_scores,
           explanation_reasons, status, note, expires_at
         )
         VALUES (
           $1, $2, $3, $4,
           $5, $6, $7::jsonb,
           $8, 'Pending', $9, NOW() + INTERVAL '7 days'
         )
         RETURNING *`,
        [
          matchId,
          actor.id,
          payload.candidateId,
          learningRequest.id,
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
          description: `${actor.name} invited you to collaborate on ${learningRequest.subject_name}.`,
          message: `${actor.name} invited you to collaborate on ${learningRequest.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-received:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: learningRequest.id,
            subjectName: learningRequest.subject_name,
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
          candidate_name: candidateProfile.displayName,
          candidate_branch: candidateProfile.branch ?? null,
          candidate_semester: candidateProfile.semester ?? null,
          subject_name: learningRequest.subject_name,
          subject_code: learningRequest.subject_code,
          selected_topics: learningRequest.selected_topics,
          learning_goal: learningRequest.learning_goal,
          learning_format: learningRequest.learning_format,
        },
        actor.id
      );
    });
  } catch (err) {
    if (
      isPgError(err) &&
      err.code === '23505' &&
      err.constraint === 'idx_peer_match_unique_pending'
    ) {
      throw new ConflictError(
        'A pending match request already exists for this candidate and learning request.',
        'DUPLICATE_MATCH_REQUEST'
      );
    }
    throw err;
  }
}

export async function listMyPeerMatches(
  actor: AuthenticatedUser
): Promise<PeerMatchesOverviewDto> {
  await expireStalePendingMatchRequests(undefined, [actor.id]);

  const [matchesRes, blocksRes] = await Promise.all([
    query<RawMatchRequestRow>(
      `SELECT pmr.*,
              req_u.name AS requester_name, req_u.branch AS requester_branch, req_u.semester AS requester_semester,
              cand_u.name AS candidate_name, cand_u.branch AS candidate_branch, cand_u.semester AS candidate_semester,
              plr.subject_name, plr.subject_code, plr.selected_topics, plr.learning_goal, plr.learning_format
       FROM peer_match_requests pmr
       JOIN users req_u ON req_u.id = pmr.requester_id
       JOIN users cand_u ON cand_u.id = pmr.candidate_id
       JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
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

export async function respondToPeerMatch(
  actor: AuthenticatedUser,
  matchId: string,
  action: PeerMatchAction
): Promise<PeerMatchRequestDto> {
  const outcome = await withTransaction<
    { expired: true } | { expired: false; match: PeerMatchRequestDto }
  >(async (client) => {
    const lookupRes = await client.query<{ id: string; learning_request_id: string }>(
      `SELECT id, learning_request_id FROM peer_match_requests WHERE id = $1`,
      [matchId]
    );
    const lookup = lookupRes.rows[0];
    if (!lookup) {
      throw new NotFoundError('Match request not found.', 'MATCH_REQUEST_NOT_FOUND');
    }

    // Lock parent learning request first to serialize competing Accept calls without deadlocks.
    const reqLockRes = await client.query<RawLearningRequestRow>(
      `SELECT * FROM peer_learning_requests WHERE id = $1 FOR UPDATE`,
      [lookup.learning_request_id]
    );
    const learningRequest = reqLockRes.rows[0];
    if (!learningRequest) {
      throw new NotFoundError('Parent peer learning request not found.', 'REQUEST_NOT_FOUND');
    }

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
      // Commit expiration + notification before throwing 409 MATCH_REQUEST_EXPIRED.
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

    await expireStalePendingMatchRequests(client, [
      matchRow.requester_id,
      matchRow.candidate_id,
    ]);

    let updatedRow: RawMatchRequestRow;

    if (action === 'Accept') {
      if (learningRequest.status !== 'OPEN') {
        throw new ConflictError(
          'Learning request is no longer open.',
          'INVALID_STATUS_TRANSITION'
        );
      }

      const conflictingRes = await client.query<{ id: string }>(
        `SELECT id
         FROM peer_match_requests
         WHERE learning_request_id = $1
           AND status = 'Accepted'
         LIMIT 1`,
        [learningRequest.id]
      );
      if ((conflictingRes.rowCount ?? 0) > 0) {
        throw new ConflictError(
          'Another match has already been accepted for this learning request.',
          'CONFLICTING_ACTIVE_MATCH'
        );
      }

      const requesterInfo = await assertRequesterEligibleForMatch(
        matchRow.requester_id,
        client
      );
      const candidateProfile = await loadCandidateProfileById(
        matchRow.candidate_id,
        learningRequest.id,
        client
      );
      const matchingInput = await buildMatchingRequestInput(learningRequest, client);
      const blockedIds = await getBidirectionalBlockedIds(
        matchRow.requester_id,
        client
      );

      if (!candidateProfile) {
        throw new ConflictError(
          'Candidate account no longer exists.',
          'STALE_RECOMMENDATION'
        );
      }

      const eligibility = checkCandidateEligibility(
        matchingInput,
        candidateProfile,
        blockedIds
      );
      if (!eligibility.eligible) {
        throw new ConflictError(eligibility.reason, 'STALE_RECOMMENDATION');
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
           requester_id, candidate_id, subject_id, subject_name,
           topics, learning_goal, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Active')`,
        [
          collaborationId,
          matchId,
          learningRequest.id,
          matchRow.requester_id,
          matchRow.candidate_id,
          learningRequest.subject_id,
          learningRequest.subject_name,
          learningRequest.selected_topics ?? [],
          learningRequest.learning_goal ?? '',
        ]
      );

      const expiredCompetingRes = await client.query<ExpiredMatchNotificationRow>(
        `UPDATE peer_match_requests pmr
         SET status = 'Expired',
             responded_at = NOW()
         FROM users cand_u
         WHERE pmr.learning_request_id = $1
           AND pmr.id <> $2
           AND pmr.status = 'Pending'
           AND cand_u.id = pmr.candidate_id
         RETURNING pmr.id, pmr.requester_id, cand_u.name AS candidate_name, $3::text AS subject_name`,
        [learningRequest.id, matchId, learningRequest.subject_name]
      );
      if (expiredCompetingRes.rows.length > 0) {
        await emitExpiredMatchNotifications(expiredCompetingRes.rows, client);
      }

      await client.query(
        `UPDATE peer_learning_requests
         SET status = 'MATCHED'
         WHERE id = $1`,
        [learningRequest.id]
      );

      await createNotification(
        {
          userId: matchRow.requester_id,
          type: 'MATCH_REQUEST_ACCEPTED',
          title: 'Peer Match Accepted',
          description: `${actor.name} accepted your collaboration request for ${learningRequest.subject_name}.`,
          message: `${actor.name} accepted your collaboration request for ${learningRequest.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-accepted:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            collaborationId,
            subjectName: learningRequest.subject_name,
          },
        },
        client
      );

      const participants: Array<{ id: string; peerName: string }> = [
        { id: matchRow.requester_id, peerName: candidateProfile.displayName },
        { id: matchRow.candidate_id, peerName: requesterInfo.name },
      ];
      for (const participant of participants) {
        await createNotification(
          {
            userId: participant.id,
            type: 'COLLABORATION_ACTIVATED',
            title: 'Collaboration Activated',
            description: `Your collaboration with ${participant.peerName} for ${learningRequest.subject_name} is now active.`,
            message: `Your collaboration with ${participant.peerName} for ${learningRequest.subject_name} is now active.`,
            relatedEntityType: 'collaboration',
            relatedEntityId: collaborationId,
            dedupKey: `collab-activated:${collaborationId}:${participant.id}`,
            actionPath: `/student/peer-connect?tab=collaborations&collaborationId=${collaborationId}`,
            metadata: {
              collaborationId,
              matchRequestId: matchId,
              subjectName: learningRequest.subject_name,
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
          description: `${actor.name} declined your collaboration request for ${learningRequest.subject_name}.`,
          message: `${actor.name} declined your collaboration request for ${learningRequest.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-declined:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: learningRequest.id,
            subjectName: learningRequest.subject_name,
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
          description: `${actor.name} cancelled the collaboration request for ${learningRequest.subject_name}.`,
          message: `${actor.name} cancelled the collaboration request for ${learningRequest.subject_name}.`,
          relatedEntityType: 'match_request',
          relatedEntityId: matchId,
          dedupKey: `match-cancelled:${matchId}`,
          actionPath: `/student/peer-connect?tab=requests&matchId=${matchId}`,
          metadata: {
            matchRequestId: matchId,
            learningRequestId: learningRequest.id,
            subjectName: learningRequest.subject_name,
          },
        },
        client
      );
    }

    const enrichedRes = await client.query<RawMatchRequestRow>(
      `SELECT pmr.*,
              req_u.name AS requester_name, req_u.branch AS requester_branch, req_u.semester AS requester_semester,
              cand_u.name AS candidate_name, cand_u.branch AS candidate_branch, cand_u.semester AS candidate_semester,
              plr.subject_name, plr.subject_code, plr.selected_topics, plr.learning_goal, plr.learning_format
       FROM peer_match_requests pmr
       JOIN users req_u ON req_u.id = pmr.requester_id
       JOIN users cand_u ON cand_u.id = pmr.candidate_id
       JOIN peer_learning_requests plr ON plr.id = pmr.learning_request_id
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
