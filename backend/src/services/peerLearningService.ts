import { randomUUID } from 'node:crypto';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { createNotification, toIsoString, writeAuditLog } from './common';

export interface TutorProfileDto {
  id: string;
  userId: string;
  studentId: string;
  studentName: string;
  branch: string;
  semester: number;
  subjects: string[];
  expertise: string[];
  availability: string[];
  rating: number;
  sessionsCompleted: number;
  hourlyNote: string;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TutoringRequestDto {
  id: string;
  tutorProfileId: string;
  tutorId: string;
  tutorUserId: string;
  tutorName: string;
  studentId: string;
  studentName: string;
  subject: string;
  topic: string;
  preferredTime: string;
  note: string;
  status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface MatchRecommendationDto {
  id: string;
  studentId: string;
  matchedStudentId: string;
  matchedStudentName: string;
  matchedStudentEmail: string;
  matchedStudentBranch?: string;
  matchedStudentSemester?: number;
  matchedStudentAvatarInitials: string;
  compatibilityScore: number;
  subjectOverlapScore: number;
  availabilityOverlapScore: number;
  sharedSubjects: string[];
  matchingAvailability: string[];
  matchReason: string;
  status: 'SUGGESTED' | 'CONNECTED' | 'DISMISSED';
  createdAt: string;
  updatedAt: string;
}

function mapTutorRow(row: {
  id: string;
  user_id: string;
  student_name: string;
  branch: string | null;
  semester: number | null;
  subjects: string[] | null;
  expertise: string[] | null;
  availability: string[] | null;
  rating: string | number;
  sessions_completed: number;
  hourly_note: string | null;
  is_available: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): TutorProfileDto {
  return {
    id: row.id,
    userId: row.user_id,
    studentId: row.user_id,
    studentName: row.student_name,
    branch: row.branch ?? 'CSE',
    semester: row.semester ?? 1,
    subjects: row.subjects ?? [],
    expertise: row.expertise ?? [],
    availability: row.availability ?? [],
    rating: Number(row.rating),
    sessionsCompleted: row.sessions_completed,
    hourlyNote: row.hourly_note ?? '',
    isAvailable: Boolean(row.is_available),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapTutoringRequestRow(row: {
  id: string;
  tutor_profile_id: string;
  tutor_user_id: string;
  tutor_name: string;
  student_id: string;
  student_name: string;
  subject: string;
  topic: string;
  preferred_time: string;
  note: string | null;
  status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
  created_at: Date | string;
  updated_at: Date | string;
}): TutoringRequestDto {
  return {
    id: row.id,
    tutorProfileId: row.tutor_profile_id,
    tutorId: row.tutor_profile_id,
    tutorUserId: row.tutor_user_id,
    tutorName: row.tutor_name,
    studentId: row.student_id,
    studentName: row.student_name,
    subject: row.subject,
    topic: row.topic,
    preferredTime: row.preferred_time,
    note: row.note ?? '',
    status: row.status,
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function listTutors(
  filters: { subject?: string; branch?: string; available?: boolean },
  caller: AuthenticatedUser
): Promise<{ tutors: TutorProfileDto[]; requests: TutoringRequestDto[] }> {
  const conditions: string[] = [`u.status = 'ACTIVE'`];
  const values: unknown[] = [];

  if (filters.available !== undefined) {
    values.push(filters.available);
    conditions.push(`p.is_available = $${values.length}`);
  }
  if (filters.branch) {
    values.push(filters.branch);
    conditions.push(`LOWER(COALESCE(u.branch, '')) = LOWER($${values.length})`);
  }
  if (filters.subject) {
    values.push(`%${filters.subject}%`);
    conditions.push(
      `EXISTS (SELECT 1 FROM UNNEST(p.subjects) AS subj WHERE subj ILIKE $${values.length})`
    );
  }

  const tutorsRes = await query<{
    id: string;
    user_id: string;
    student_name: string;
    branch: string | null;
    semester: number | null;
    subjects: string[] | null;
    expertise: string[] | null;
    availability: string[] | null;
    rating: string | number;
    sessions_completed: number;
    hourly_note: string | null;
    is_available: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT p.*, u.name AS student_name, u.branch, u.semester
     FROM peer_learning_profiles p
     JOIN users u ON u.id = p.user_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY p.rating DESC, p.sessions_completed DESC, p.created_at DESC`,
    values
  );

  const requests = await listTutoringRequests(caller);

  return {
    tutors: tutorsRes.rows.map(mapTutorRow),
    requests,
  };
}

export async function upsertTutorProfile(
  actor: AuthenticatedUser,
  payload: {
    subjects: string[];
    expertise?: string[];
    availability?: string[];
    hourlyNote?: string;
    isAvailable?: boolean;
  }
): Promise<TutorProfileDto> {
  return withTransaction(async (client) => {
    const id = `tutor-${randomUUID()}`;
    const isAvailable = payload.isAvailable ?? true;

    const res = await client.query<{
      id: string;
      user_id: string;
      subjects: string[] | null;
      expertise: string[] | null;
      availability: string[] | null;
      rating: string | number;
      sessions_completed: number;
      hourly_note: string | null;
      is_available: boolean;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `INSERT INTO peer_learning_profiles (
         id, user_id, subjects, expertise, availability, hourly_note, is_available
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id) DO UPDATE
         SET subjects = EXCLUDED.subjects,
             expertise = EXCLUDED.expertise,
             availability = EXCLUDED.availability,
             hourly_note = EXCLUDED.hourly_note,
             is_available = EXCLUDED.is_available
       RETURNING *`,
      [
        id,
        actor.id,
        payload.subjects,
        payload.expertise ?? [],
        payload.availability ?? actor.availabilitySlots ?? [],
        payload.hourlyNote?.trim() ?? '',
        isAvailable,
      ]
    );

    await client.query('UPDATE users SET is_tutor = $1 WHERE id = $2', [
      isAvailable,
      actor.id,
    ]);

    // Sync unified AVAILABLE_TO_TEACH opportunity row so /api/v1/tutors stays
    // integrated with the shared matching engine & discovery feed.
    const tutorOppId = `opp-tutor-${actor.id}`;
    const existingTutorOpp = await client.query<{ id: string }>(
      `SELECT id FROM learning_opportunities WHERE id = $1 LIMIT 1`,
      [tutorOppId]
    );
    const primarySubject = payload.subjects[0]?.trim() ?? '';
    if (primarySubject) {
      const subMatchRes = await client.query<{ id: string; code: string; name: string }>(
        `SELECT id, code, name
         FROM subjects
         WHERE LOWER(name) = LOWER($1) OR LOWER(code) = LOWER($1)
         LIMIT 1`,
        [primarySubject]
      );
      const matchedSubject = subMatchRes.rows[0];
      const oppStatus = isAvailable ? 'ACTIVE' : 'PAUSED';

      if (existingTutorOpp.rows[0]) {
        await client.query(
          `UPDATE learning_opportunities
           SET subject_id = $2,
               subject_name = $3,
               subject_code = $4,
               selected_topics = $5,
               teaching_capabilities = $6,
               description = $7,
               discoverable = $8,
               status = $9
           WHERE id = $1`,
          [
            tutorOppId,
            matchedSubject?.id ?? null,
            matchedSubject?.name ?? primarySubject,
            matchedSubject?.code ?? null,
            payload.expertise ?? [],
            payload.subjects,
            payload.hourlyNote?.trim() ?? '',
            isAvailable,
            oppStatus,
          ]
        );
      } else if (isAvailable) {
        await client.query(
          `INSERT INTO learning_opportunities (
             id, student_id, opportunity_type,
             subject_id, subject_name, subject_code, selected_topics,
             learning_goal, current_knowledge_level, expertise_level,
             teaching_capabilities, preferred_learning_methods, languages,
             learning_format, mandatory_format, availability_slots,
             session_duration_minutes, description, discoverable, status
           )
           VALUES (
             $1, $2, 'AVAILABLE_TO_TEACH',
             $3, $4, $5, $6,
             'Conceptual understanding', 'Advanced', 'Advanced',
             $7, ARRAY[]::TEXT[], ARRAY['English']::TEXT[],
             'Online', FALSE, '[]'::JSONB,
             60, $8, TRUE, 'ACTIVE'
           )`,
          [
            tutorOppId,
            actor.id,
            matchedSubject?.id ?? null,
            matchedSubject?.name ?? primarySubject,
            matchedSubject?.code ?? null,
            payload.expertise ?? [],
            payload.subjects,
            payload.hourlyNote?.trim() ?? '',
          ]
        );
      }
    } else if (existingTutorOpp.rows[0] && !isAvailable) {
      await client.query(
        `UPDATE learning_opportunities SET status = 'PAUSED' WHERE id = $1`,
        [tutorOppId]
      );
    }

    return mapTutorRow({
      ...res.rows[0],
      student_name: actor.name,
      branch: actor.branch ?? null,
      semester: actor.semester ?? null,
    });
  });
}

export async function listTutoringRequests(
  actor: AuthenticatedUser
): Promise<TutoringRequestDto[]> {
  const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
  const whereSql = isAdmin
    ? ''
    : 'WHERE tr.student_id = $1 OR p.user_id = $1';
  const params = isAdmin ? [] : [actor.id];

  const res = await query<{
    id: string;
    tutor_profile_id: string;
    tutor_user_id: string;
    tutor_name: string;
    student_id: string;
    student_name: string;
    subject: string;
    topic: string;
    preferred_time: string;
    note: string | null;
    status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT tr.id, tr.tutor_profile_id, p.user_id AS tutor_user_id, tu.name AS tutor_name,
            tr.student_id, su.name AS student_name, tr.subject, tr.topic,
            tr.preferred_time, tr.note, tr.status, tr.created_at, tr.updated_at
     FROM tutoring_requests tr
     JOIN peer_learning_profiles p ON p.id = tr.tutor_profile_id
     JOIN users tu ON tu.id = p.user_id
     JOIN users su ON su.id = tr.student_id
     ${whereSql}
     ORDER BY tr.created_at DESC`,
    params
  );

  return res.rows.map(mapTutoringRequestRow);
}

export async function createTutoringRequest(
  actor: AuthenticatedUser,
  payload: {
    tutorId: string;
    subject: string;
    topic: string;
    preferredTime?: string;
    note?: string;
  }
): Promise<TutoringRequestDto> {
  const profileRes = await query<{
    id: string;
    user_id: string;
    tutor_name: string;
  }>(
    `SELECT p.id, p.user_id, u.name AS tutor_name
     FROM peer_learning_profiles p
     JOIN users u ON u.id = p.user_id
     WHERE p.id = $1 OR p.user_id = $1
     LIMIT 1`,
    [payload.tutorId.trim()]
  );

  const profile = profileRes.rows[0];
  if (!profile) {
    throw new NotFoundError('Peer tutor profile not found.');
  }
  if (profile.user_id === actor.id) {
    throw new BadRequestError(
      'You cannot submit a tutoring request to yourself.',
      'SELF_TUTOR_REQUEST'
    );
  }

  return withTransaction(async (client) => {
    const id = `treq-${randomUUID()}`;
    const inserted = await client.query<{
      id: string;
      tutor_profile_id: string;
      student_id: string;
      subject: string;
      topic: string;
      preferred_time: string;
      note: string | null;
      status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `INSERT INTO tutoring_requests (
         id, tutor_profile_id, student_id, subject, topic, preferred_time, note, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Pending')
       RETURNING *`,
      [
        id,
        profile.id,
        actor.id,
        payload.subject.trim(),
        payload.topic.trim(),
        payload.preferredTime?.trim() || 'Flexible',
        payload.note?.trim() ?? '',
      ]
    );

    await createNotification(
      {
        userId: profile.user_id,
        type: 'TUTORING_REQUEST',
        title: `New peer tutoring request (${payload.subject.trim()})`,
        description: `${actor.name} requested help with '${payload.topic.trim()}'.`,
        actionPath: '/peer-tutoring',
      },
      client
    );

    return mapTutoringRequestRow({
      ...inserted.rows[0],
      tutor_user_id: profile.user_id,
      tutor_name: profile.tutor_name,
      student_name: actor.name,
    });
  });
}

export async function respondTutoringRequest(
  actor: AuthenticatedUser,
  requestId: string,
  status: 'Accepted' | 'Declined' | 'Completed' | 'Cancelled'
): Promise<TutoringRequestDto> {
  return withTransaction(async (client) => {
    const reqRes = await client.query<{
      id: string;
      tutor_profile_id: string;
      tutor_user_id: string;
      tutor_name: string;
      student_id: string;
      student_name: string;
      subject: string;
      topic: string;
      preferred_time: string;
      note: string | null;
      status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
    }>(
      `SELECT tr.*, p.user_id AS tutor_user_id, tu.name AS tutor_name, su.name AS student_name
       FROM tutoring_requests tr
       JOIN peer_learning_profiles p ON p.id = tr.tutor_profile_id
       JOIN users tu ON tu.id = p.user_id
       JOIN users su ON su.id = tr.student_id
       WHERE tr.id = $1
       FOR UPDATE`,
      [requestId]
    );

    const existing = reqRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Tutoring request not found.');
    }

    const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
    const isTutor = existing.tutor_user_id === actor.id;
    const isRequester = existing.student_id === actor.id;

    if (status === 'Cancelled') {
      if (!isRequester && !isTutor && !isAdmin) {
        throw new ForbiddenError('Not authorized to cancel this tutoring request.');
      }
    } else if (!isTutor && !isAdmin) {
      throw new ForbiddenError(
        'Only the target tutor or an administrator can respond to this tutoring request.'
      );
    }

    const updatedRes = await client.query<{
      id: string;
      tutor_profile_id: string;
      student_id: string;
      subject: string;
      topic: string;
      preferred_time: string;
      note: string | null;
      status: 'Pending' | 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE tutoring_requests
       SET status = $1
       WHERE id = $2
       RETURNING *`,
      [status, requestId]
    );

    if (status === 'Completed' && existing.status !== 'Completed') {
      await client.query(
        'UPDATE peer_learning_profiles SET sessions_completed = sessions_completed + 1 WHERE id = $1',
        [existing.tutor_profile_id]
      );
    }

    if (status === 'Accepted' || status === 'Declined') {
      await createNotification(
        {
          userId: existing.student_id,
          type: `TUTORING_REQUEST_${status.toUpperCase()}`,
          title: `Tutoring request ${status.toLowerCase()}`,
          description: `${existing.tutor_name} ${status.toLowerCase()} your request for ${existing.subject}.`,
          actionPath: '/peer-tutoring',
        },
        client
      );
    }

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated tutoring request status to ${status}`,
        target: requestId,
        category: 'collaboration',
      },
      client
    );

    return mapTutoringRequestRow({
      ...updatedRes.rows[0],
      tutor_user_id: existing.tutor_user_id,
      tutor_name: existing.tutor_name,
      student_name: existing.student_name,
    });
  });
}

function computeOverlap(listA: string[], listB: string[]): {
  shared: string[];
  score: number;
} {
  const normA = new Map<string, string>();
  for (const item of listA) {
    const clean = item.trim();
    if (clean) normA.set(clean.toLowerCase(), clean);
  }
  const normB = new Set(
    listB.map((item) => item.trim().toLowerCase()).filter(Boolean)
  );
  const shared: string[] = [];
  for (const [lower, original] of normA.entries()) {
    if (normB.has(lower)) {
      shared.push(original);
    }
  }
  const unionCount = new Set([...normA.keys(), ...normB]).size;
  const score =
    unionCount === 0 ? 0 : Number(((shared.length / unionCount) * 100).toFixed(2));
  return { shared, score };
}

export async function getMatchingRecommendations(
  actor: AuthenticatedUser
): Promise<MatchRecommendationDto[]> {
  const candidatesRes = await query<{
    id: string;
    name: string;
    email: string;
    avatar_initials: string;
    branch: string | null;
    semester: number | null;
    subjects: string[] | null;
    availability_slots: string[] | null;
  }>(
    `SELECT id, name, email, avatar_initials, branch, semester, subjects, availability_slots
     FROM users
     WHERE role = 'STUDENT' AND status = 'ACTIVE' AND id <> $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [actor.id]
  );

  await withTransaction(async (client) => {
    for (const cand of candidatesRes.rows) {
      const subj = computeOverlap(actor.subjects ?? [], cand.subjects ?? []);
      const avail = computeOverlap(
        actor.availabilitySlots ?? [],
        cand.availability_slots ?? []
      );
      const sameBranch =
        actor.branch &&
        cand.branch &&
        actor.branch.trim().toLowerCase() === cand.branch.trim().toLowerCase();
      const sameSemester =
        actor.semester !== undefined &&
        cand.semester !== undefined &&
        actor.semester === cand.semester;
      const contextBonus = (sameBranch ? 10 : 0) + (sameSemester ? 5 : 0);

      const compatibilityScore = Math.min(
        100,
        Number((subj.score * 0.6 + avail.score * 0.25 + contextBonus).toFixed(2))
      );

      const reasons: string[] = [];
      if (subj.shared.length > 0) {
        reasons.push(`Shared subjects: ${subj.shared.slice(0, 3).join(', ')}`);
      }
      if (avail.shared.length > 0) {
        reasons.push(`Matching slots: ${avail.shared.slice(0, 2).join(', ')}`);
      }
      if (sameBranch) {
        reasons.push(`Same branch (${cand.branch})`);
      }
      if (reasons.length === 0) {
        reasons.push('Active peer student in EduDrishti directory');
      }

      await client.query(
        `INSERT INTO matching_results (
           id, student_id, matched_student_id, compatibility_score,
           subject_overlap_score, availability_overlap_score,
           shared_subjects, matching_availability, match_reason, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'SUGGESTED')
         ON CONFLICT (student_id, matched_student_id)
         WHERE learning_request_id IS NULL AND opportunity_id IS NULL
         DO UPDATE
           SET compatibility_score = EXCLUDED.compatibility_score,
               subject_overlap_score = EXCLUDED.subject_overlap_score,
               availability_overlap_score = EXCLUDED.availability_overlap_score,
               shared_subjects = EXCLUDED.shared_subjects,
               matching_availability = EXCLUDED.matching_availability,
               match_reason = EXCLUDED.match_reason`,
        [
          `match-${randomUUID()}`,
          actor.id,
          cand.id,
          compatibilityScore,
          subj.score,
          avail.score,
          subj.shared,
          avail.shared,
          reasons.join(' • '),
        ]
      );
    }
  });

  const rowsRes = await query<{
    id: string;
    student_id: string;
    matched_student_id: string;
    matched_name: string;
    matched_email: string;
    matched_branch: string | null;
    matched_semester: number | null;
    matched_avatar_initials: string;
    compatibility_score: string | number;
    subject_overlap_score: string | number;
    availability_overlap_score: string | number;
    shared_subjects: string[] | null;
    matching_availability: string[] | null;
    match_reason: string;
    status: 'SUGGESTED' | 'CONNECTED' | 'DISMISSED';
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT mr.*, u.name AS matched_name, u.email AS matched_email,
            u.branch AS matched_branch, u.semester AS matched_semester,
            u.avatar_initials AS matched_avatar_initials
     FROM matching_results mr
     JOIN users u ON u.id = mr.matched_student_id
     WHERE mr.student_id = $1
       AND mr.learning_request_id IS NULL
       AND mr.opportunity_id IS NULL
       AND u.status = 'ACTIVE'
       AND mr.status <> 'DISMISSED'
     ORDER BY mr.compatibility_score DESC, mr.created_at DESC`,
    [actor.id]
  );

  return rowsRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    matchedStudentId: r.matched_student_id,
    matchedStudentName: r.matched_name,
    matchedStudentEmail: r.matched_email,
    matchedStudentBranch: r.matched_branch ?? undefined,
    matchedStudentSemester: r.matched_semester ?? undefined,
    matchedStudentAvatarInitials: r.matched_avatar_initials,
    compatibilityScore: Number(r.compatibility_score),
    subjectOverlapScore: Number(r.subject_overlap_score),
    availabilityOverlapScore: Number(r.availability_overlap_score),
    sharedSubjects: r.shared_subjects ?? [],
    matchingAvailability: r.matching_availability ?? [],
    matchReason: r.match_reason,
    status: r.status,
    createdAt: toIsoString(r.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(r.updated_at) ?? new Date().toISOString(),
  }));
}

export async function respondToMatch(
  actor: AuthenticatedUser,
  matchId: string,
  nextStatus: 'CONNECTED' | 'DISMISSED'
): Promise<{ id: string; status: 'CONNECTED' | 'DISMISSED'; matchedStudentId: string }> {
  return withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      student_id: string;
      matched_student_id: string;
    }>(
      `UPDATE matching_results
       SET status = $1
       WHERE id = $2 AND student_id = $3 AND learning_request_id IS NULL AND opportunity_id IS NULL
       RETURNING id, student_id, matched_student_id`,
      [nextStatus, matchId, actor.id]
    );
    const updated = res.rows[0];
    if (!updated) {
      throw new NotFoundError('Match recommendation not found.');
    }

    if (nextStatus === 'CONNECTED') {
      await createNotification(
        {
          userId: updated.matched_student_id,
          type: 'PEER_MATCH_CONNECTED',
          title: 'New study partner connection',
          description: `${actor.name} connected with you via EduDrishti Smart Matching.`,
          actionPath: '/matching',
        },
        client
      );
    }

    return {
      id: updated.id,
      status: nextStatus,
      matchedStudentId: updated.matched_student_id,
    };
  });
}
