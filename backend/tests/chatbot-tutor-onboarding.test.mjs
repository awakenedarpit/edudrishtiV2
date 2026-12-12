import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, beforeEach, describe, test } from 'node:test';

const require = createRequire(import.meta.url);

// Deterministic offline test environment BEFORE loading app/env modules
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'development';
process.env.DATABASE_URL = 'postgresql://offline:offline@127.0.0.1:5432/edudrishti_p6_offline';
process.env.LOCAL_JWT_SECRET = 'phase6-offline-test-jwt-secret-min-32-chars!!';
process.env.AI_PROVIDER = 'mock';
process.env.GEMINI_API_KEY = '';
process.env.GEMINI_SECRET_ARN = '';
process.env.OPENAI_API_KEY = '';
delete process.env.TUTOR_PASSING_SCORE;
delete process.env.TUTOR_REVIEW_SCORE;
process.env.TUTOR_MAX_RETAKE_ATTEMPTS = '3';
delete process.env.TUTOR_RETAKE_COOLDOWN_MINUTES;
process.env.CHAT_RATE_LIMIT_MAX = '3';
process.env.CHAT_RATE_LIMIT_WINDOW_MS = '60000';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';

const pg = require('pg');
const OriginalPool = pg.Pool;

function createState() {
  const now = new Date().toISOString();
  return {
    users: new Map([
      [
        'u-student-1',
        {
          id: 'u-student-1',
          cognito_sub: 'sub-student-1',
          email: 'student1@edudrishti.edu',
          member_id: 'ED2026CSE001',
          name: 'Student One',
          avatar_initials: 'S1',
          role: 'STUDENT',
          status: 'ACTIVE',
          permissions: [],
          branch: 'CSE',
          semester: 6,
          academic_year: '2025-26',
          must_change_password: false,
          bio: '',
          study_mode: 'Online',
          subjects: ['DBMS', 'DSA'],
          skills: ['SQL'],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: null,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'u-student-2',
        {
          id: 'u-student-2',
          cognito_sub: 'sub-student-2',
          email: 'student2@edudrishti.edu',
          member_id: 'ED2026CSE002',
          name: 'Student Two',
          avatar_initials: 'S2',
          role: 'STUDENT',
          status: 'ACTIVE',
          permissions: [],
          branch: 'CSE',
          semester: 6,
          academic_year: '2025-26',
          must_change_password: false,
          bio: '',
          study_mode: 'Online',
          subjects: ['OS'],
          skills: ['C'],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: null,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'u-admin-1',
        {
          id: 'u-admin-1',
          cognito_sub: 'sub-admin-1',
          email: 'admin1@edudrishti.edu',
          member_id: 'ADM-001',
          name: 'Admin One',
          avatar_initials: 'A1',
          role: 'ADMIN',
          status: 'ACTIVE',
          permissions: ['MANAGE_USERS'],
          branch: 'ADMIN',
          semester: null,
          academic_year: null,
          must_change_password: false,
          bio: '',
          study_mode: 'Online',
          subjects: [],
          skills: [],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: null,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    chatSessions: new Map(),
    chatMessages: new Map(),
    tutorProfiles: new Map(),
    tutorSubjects: new Map(),
    tutorAssessments: new Map(),
    assessmentQuestions: new Map(),
    assessmentResponses: new Map(),
    tutorApplications: new Map(),
    peerLearningProfiles: new Map(),
    peerCollaborationFeedback: new Map(),
  };
}

let state = createState();

function handleSql(text, params = []) {
  const sql = text.replace(/\s+/g, ' ').trim();

  if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }

  if (/^SELECT 1/i.test(sql)) {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }

  if (/FROM revoked_tokens/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }

  // Auth middleware user lookup
  if (/FROM users WHERE (cognito_sub = \$1 OR id = \$1|id = \$1)/i.test(sql)) {
    const key = params[0];
    let user = state.users.get(key);
    if (!user) {
      for (const candidate of state.users.values()) {
        if (candidate.cognito_sub === key) {
          user = candidate;
          break;
        }
      }
    }
    return { rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 };
  }

  // UPDATE users SET is_tutor = TRUE
  if (/^UPDATE users SET is_tutor = TRUE/i.test(sql)) {
    const userId = params[0];
    const user = state.users.get(userId);
    if (user) {
      user.is_tutor = true;
      user.updated_at = new Date().toISOString();
    }
    return { rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 };
  }

  // ---------------------------------------------------------------------------
  // Chat Sessions & Messages
  // ---------------------------------------------------------------------------
  if (/^SELECT .* FROM chat_sessions WHERE id = \$1/i.test(sql)) {
    const row = state.chatSessions.get(params[0]);
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/^SELECT .* FROM chat_sessions WHERE user_id = \$1/i.test(sql)) {
    const rows = Array.from(state.chatSessions.values())
      .filter((s) => s.user_id === params[0])
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((s) => ({ ...s }));
    return { rows, rowCount: rows.length };
  }

  if (/^INSERT INTO chat_sessions/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      user_id: params[1],
      cognito_sub: params[2],
      title: params[3],
      subject_context: params[4],
      learning_level: params[5],
      created_at: now,
      updated_at: now,
    };
    state.chatSessions.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE chat_sessions SET title = \$1/i.test(sql)) {
    const [title, subjectContext, learningLevel, sessionId, userId] = params;
    const row = state.chatSessions.get(sessionId);
    if (!row || row.user_id !== userId) return { rows: [], rowCount: 0 };
    row.title = title;
    row.subject_context = subjectContext;
    row.learning_level = learningLevel;
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE chat_sessions SET updated_at = NOW\(\)/i.test(sql)) {
    const [sessionId, userId] = params;
    const row = state.chatSessions.get(sessionId);
    if (!row || row.user_id !== userId) return { rows: [], rowCount: 0 };
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^DELETE FROM chat_sessions WHERE id = \$1 AND user_id = \$2/i.test(sql)) {
    const [sessionId, userId] = params;
    const row = state.chatSessions.get(sessionId);
    if (!row || row.user_id !== userId) return { rows: [], rowCount: 0 };
    state.chatSessions.delete(sessionId);
    for (const [msgId, msg] of state.chatMessages.entries()) {
      if (msg.session_id === sessionId) {
        state.chatMessages.delete(msgId);
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (/^SELECT .* FROM chat_messages WHERE session_id = \$1/i.test(sql)) {
    const rows = Array.from(state.chatMessages.values())
      .filter((m) => m.session_id === params[0])
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((m) => ({ ...m }));
    return { rows, rowCount: rows.length };
  }

  if (/^INSERT INTO chat_messages/i.test(sql)) {
    const now = new Date(Date.now() + state.chatMessages.size).toISOString();
    const isUser = /VALUES \(\$1, \$2, \$3, 'user'/i.test(sql);
    const row = isUser
      ? {
          id: params[0],
          session_id: params[1],
          user_id: params[2],
          role: 'user',
          content: params[3],
          context_metadata: JSON.parse(params[4] || '{}'),
          model_provider: null,
          created_at: now,
        }
      : {
          id: params[0],
          session_id: params[1],
          user_id: params[2],
          role: 'assistant',
          content: params[3],
          context_metadata: JSON.parse(params[4] || '{}'),
          model_provider: params[5],
          created_at: now,
        };
    state.chatMessages.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  // ---------------------------------------------------------------------------
  // Tutor Profiles & Subjects
  // ---------------------------------------------------------------------------
  if (/SELECT \* FROM tutor_profiles WHERE user_id = \$1/i.test(sql)) {
    const row = Array.from(state.tutorProfiles.values()).find(
      (p) => p.user_id === params[0]
    );
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/FROM tutor_profiles tp JOIN users u/i.test(sql)) {
    const rows = Array.from(state.tutorProfiles.values())
      .filter((tp) => tp.approval_status === 'APPROVED' && tp.is_discoverable === true)
      .map((tp) => {
        const u = state.users.get(tp.user_id);
        const app = Array.from(state.tutorApplications.values()).find(
          (a) => a.tutor_profile_id === tp.id
        );
        return {
          ...tp,
          user_name: u?.name ?? '',
          user_email: u?.email ?? '',
          avatar_initials: u?.avatar_initials ?? '',
          branch: u?.branch ?? null,
          semester: u?.semester ?? null,
          assessment_summary: app?.assessment_summary ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (/^INSERT INTO tutor_profiles/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      user_id: params[1],
      cognito_sub: params[2],
      peer_learning_profile_id: null,
      qualification: params[3],
      experience_summary: params[4],
      academic_levels: params[5],
      preferred_languages: params[6],
      tutoring_mode: params[7],
      bio: params[8],
      approval_status: 'DRAFT',
      is_discoverable: false,
      verified_qualification_notes: null,
      created_at: now,
      updated_at: now,
    };
    state.tutorProfiles.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_profiles SET qualification = \$1/i.test(sql)) {
    const row = state.tutorProfiles.get(params[6]);
    if (!row) return { rows: [], rowCount: 0 };
    row.qualification = params[0];
    row.experience_summary = params[1];
    row.academic_levels = params[2];
    row.preferred_languages = params[3];
    row.tutoring_mode = params[4];
    row.bio = params[5];
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_profiles SET approval_status = \$1, updated_at = NOW\(\) WHERE id = \$2/i.test(sql)) {
    const row = state.tutorProfiles.get(params[1]);
    if (!row) return { rows: [], rowCount: 0 };
    row.approval_status = params[0];
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_profiles SET approval_status = \$1, is_discoverable = \$2/i.test(sql)) {
    const row = state.tutorProfiles.get(params[3]);
    if (!row) return { rows: [], rowCount: 0 };
    row.approval_status = params[0];
    row.is_discoverable = params[1];
    if (params[2] !== null && params[2] !== undefined) {
      row.verified_qualification_notes = params[2];
    }
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_profiles SET peer_learning_profile_id = \$1/i.test(sql)) {
    const row = state.tutorProfiles.get(params[1]);
    if (!row) return { rows: [], rowCount: 0 };
    row.peer_learning_profile_id = params[0];
    row.updated_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^DELETE FROM tutor_subjects WHERE tutor_profile_id = \$1/i.test(sql)) {
    for (const [id, sub] of state.tutorSubjects.entries()) {
      if (sub.tutor_profile_id === params[0]) {
        state.tutorSubjects.delete(id);
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (/^INSERT INTO tutor_subjects/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      tutor_profile_id: params[1],
      subject_id: params[2],
      subject_name: params[3],
      topics: params[4],
      academic_level: params[5],
      is_verified: false,
      created_at: now,
      updated_at: now,
    };
    state.tutorSubjects.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_subjects SET is_verified = TRUE/i.test(sql)) {
    for (const sub of state.tutorSubjects.values()) {
      if (sub.tutor_profile_id === params[0]) {
        sub.is_verified = true;
        sub.updated_at = new Date().toISOString();
      }
    }
    return { rows: [], rowCount: 1 };
  }

  if (/SELECT \* FROM tutor_subjects WHERE tutor_profile_id = \$1/i.test(sql)) {
    const rows = Array.from(state.tutorSubjects.values())
      .filter((s) => s.tutor_profile_id === params[0])
      .map((s) => ({ ...s }));
    return { rows, rowCount: rows.length };
  }

  if (/SELECT \* FROM tutor_subjects WHERE tutor_profile_id = ANY/i.test(sql)) {
    const ids = new Set(params[0] || []);
    const rows = Array.from(state.tutorSubjects.values())
      .filter((s) => ids.has(s.tutor_profile_id))
      .map((s) => ({ ...s }));
    return { rows, rowCount: rows.length };
  }

  // ---------------------------------------------------------------------------
  // Tutor Assessments, Questions & Responses
  // ---------------------------------------------------------------------------
  if (/SELECT \* FROM tutor_assessments WHERE tutor_profile_id = \$1 AND LOWER\(subject_name\) = LOWER\(\$2\)/i.test(sql)) {
    const [profileId, subjectName] = params;
    const rows = Array.from(state.tutorAssessments.values())
      .filter(
        (a) =>
          a.tutor_profile_id === profileId &&
          a.subject_name.toLowerCase() === String(subjectName).toLowerCase()
      )
      .sort((a, b) => b.attempt_number - a.attempt_number)
      .map((a) => ({ ...a }));
    return { rows, rowCount: rows.length };
  }

  if (/SELECT \* FROM tutor_assessments WHERE tutor_profile_id = \$1 ORDER BY created_at DESC LIMIT 1/i.test(sql)) {
    const rows = Array.from(state.tutorAssessments.values())
      .filter((a) => a.tutor_profile_id === params[0])
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 1)
      .map((a) => ({ ...a }));
    return { rows, rowCount: rows.length };
  }

  if (/SELECT \* FROM tutor_assessments WHERE id = \$1/i.test(sql)) {
    const row = state.tutorAssessments.get(params[0]);
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/^INSERT INTO tutor_assessments/i.test(sql)) {
    const now = new Date(Date.now() + state.tutorAssessments.size).toISOString();
    const row = {
      id: params[0],
      tutor_profile_id: params[1],
      user_id: params[2],
      subject_id: params[3],
      subject_name: params[4],
      topics: params[5],
      academic_level: params[6],
      question_count: params[7],
      passing_score_percent: params[8],
      review_score_percent: params[9],
      score_percent: null,
      correct_count: null,
      total_count: null,
      topic_summary: [],
      attempt_number: params[10],
      status: 'IN_PROGRESS',
      started_at: now,
      submitted_at: null,
      created_at: now,
    };
    state.tutorAssessments.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_assessments SET score_percent = \$1/i.test(sql)) {
    const row = state.tutorAssessments.get(params[5]);
    if (!row) return { rows: [], rowCount: 0 };
    row.score_percent = params[0];
    row.correct_count = params[1];
    row.total_count = params[2];
    row.topic_summary = JSON.parse(params[3] || '[]');
    row.status = params[4];
    row.submitted_at = new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^INSERT INTO assessment_questions/i.test(sql)) {
    const row = {
      id: params[0],
      assessment_id: params[1],
      question_order: params[2],
      topic: params[3],
      difficulty: params[4],
      question_text: params[5],
      options: JSON.parse(params[6] || '[]'),
      correct_option_index: params[7],
      explanation: params[8],
      created_at: new Date().toISOString(),
    };
    state.assessmentQuestions.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/SELECT \* FROM assessment_questions WHERE assessment_id = \$1/i.test(sql)) {
    const rows = Array.from(state.assessmentQuestions.values())
      .filter((q) => q.assessment_id === params[0])
      .sort((a, b) => a.question_order - b.question_order)
      .map((q) => ({ ...q }));
    return { rows, rowCount: rows.length };
  }

  if (/^INSERT INTO assessment_responses/i.test(sql)) {
    const row = {
      id: params[0],
      assessment_id: params[1],
      question_id: params[2],
      user_id: params[3],
      selected_option_index: params[4],
      is_correct: params[5],
      created_at: new Date().toISOString(),
    };
    state.assessmentResponses.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/SELECT \* FROM assessment_responses WHERE assessment_id = \$1/i.test(sql)) {
    const rows = Array.from(state.assessmentResponses.values())
      .filter((r) => r.assessment_id === params[0])
      .map((r) => ({ ...r }));
    return { rows, rowCount: rows.length };
  }

  // ---------------------------------------------------------------------------
  // Tutor Applications & Peer Learning Profiles
  // ---------------------------------------------------------------------------
  if (/SELECT \* FROM tutor_applications WHERE tutor_profile_id = \$1/i.test(sql)) {
    const row = Array.from(state.tutorApplications.values()).find(
      (a) => a.tutor_profile_id === params[0]
    );
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/SELECT \* FROM tutor_applications WHERE user_id = \$1/i.test(sql)) {
    const row = Array.from(state.tutorApplications.values()).find(
      (a) => a.user_id === params[0]
    );
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/SELECT \* FROM tutor_applications WHERE id = \$1/i.test(sql)) {
    const row = state.tutorApplications.get(params[0]);
    return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
  }

  if (/FROM tutor_applications ta JOIN tutor_profiles tp/i.test(sql)) {
    const filterStatus = params[0];
    const rows = Array.from(state.tutorApplications.values())
      .filter((a) => (!filterStatus ? true : a.status === filterStatus))
      .map((a) => {
        const tp = state.tutorProfiles.get(a.tutor_profile_id);
        const u = state.users.get(a.user_id);
        return {
          ...a,
          user_name: u?.name ?? '',
          user_email: u?.email ?? '',
          member_id: u?.member_id ?? '',
          qualification: tp?.qualification ?? '',
          experience_summary: tp?.experience_summary ?? '',
          academic_levels: tp?.academic_levels ?? [],
          preferred_languages: tp?.preferred_languages ?? [],
          tutoring_mode: tp?.tutoring_mode ?? 'BOTH',
          bio: tp?.bio ?? '',
          approval_status: tp?.approval_status ?? 'DRAFT',
          is_discoverable: tp?.is_discoverable ?? false,
          verified_qualification_notes: tp?.verified_qualification_notes ?? null,
        };
      });
    return { rows, rowCount: rows.length };
  }

  if (/^INSERT INTO tutor_applications/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      tutor_profile_id: params[1],
      user_id: params[2],
      cognito_sub: params[3],
      latest_assessment_id: params[4],
      status: params[5],
      assessment_summary: JSON.parse(params[6] || '{}'),
      qualification_summary: params[7],
      applicant_notes: params[8],
      admin_notes: null,
      reviewed_by: null,
      reviewed_at: null,
      submitted_at: now,
      created_at: now,
      updated_at: now,
    };
    state.tutorApplications.set(row.id, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_applications SET latest_assessment_id = \$1/i.test(sql)) {
    const row = state.tutorApplications.get(params[5]);
    if (!row) return { rows: [], rowCount: 0 };
    row.latest_assessment_id = params[0];
    row.status = params[1];
    row.assessment_summary = JSON.parse(params[2] || '{}');
    row.qualification_summary = params[3];
    row.applicant_notes = params[4];
    row.submitted_at = new Date().toISOString();
    row.updated_at = row.submitted_at;
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^UPDATE tutor_applications SET status = \$1, admin_notes/i.test(sql)) {
    const row = state.tutorApplications.get(params[3]);
    if (!row) return { rows: [], rowCount: 0 };
    row.status = params[0];
    if (params[1] !== null && params[1] !== undefined) {
      row.admin_notes = params[1];
    }
    row.reviewed_by = params[2];
    row.reviewed_at = new Date().toISOString();
    row.updated_at = row.reviewed_at;
    return { rows: [{ ...row }], rowCount: 1 };
  }

  if (/^INSERT INTO peer_learning_profiles/i.test(sql)) {
    const existing = Array.from(state.peerLearningProfiles.values()).find(
      (p) => p.user_id === params[1]
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.subjects = params[2];
      existing.expertise = params[3];
      existing.hourly_note = params[5];
      existing.is_available = true;
      existing.updated_at = now;
      return { rows: [{ id: existing.id }], rowCount: 1 };
    }
    const row = {
      id: params[0],
      user_id: params[1],
      subjects: params[2],
      expertise: params[3],
      availability: params[4],
      hourly_note: params[5],
      is_available: true,
      created_at: now,
      updated_at: now,
    };
    state.peerLearningProfiles.set(row.id, row);
    return { rows: [{ id: row.id }], rowCount: 1 };
  }

  if (/FROM peer_collaboration_feedback WHERE reviewee_id = ANY/i.test(sql)) {
    const ids = new Set(params[0] || []);
    const rows = Array.from(state.peerCollaborationFeedback.values())
      .filter((fb) => ids.has(fb.reviewee_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((fb) => ({ ...fb }));
    return { rows, rowCount: rows.length };
  }

  throw new Error(`Unhandled mock SQL query: ${sql}`);
}

class MockPool {
  constructor() {}
  on() {}
  async query(text, params = []) {
    return handleSql(text, params);
  }
  async connect() {
    return {
      on() {},
      removeListener() {},
      release() {},
      async query(text, params = []) {
        return handleSql(text, params);
      },
    };
  }
  async end() {}
}

pg.Pool = MockPool;

const { createApp } = await import('../dist/src/app.js');
const { env } = await import('../dist/src/config/env.js');
const { signLocalToken } = await import('../dist/src/middleware/auth.js');
const { resetAllRateLimitersForTests } = await import('../dist/src/middleware/rateLimit.js');
const {
  callGemini,
  generateStudyTutorReply,
  setAiFetchForTests,
  setAiProviderHookForTests,
} = await import('../dist/src/services/aiProviderService.js');
const {
  invalidateGeminiSecretCache,
  resolveGeminiApiKeyFromSecretsManager,
  setSecretsManagerClientForTests,
} = await import('../dist/src/db/secrets.js');
const {
  TUTOR_SCORE_DISCLAIMER,
  validateGeneratedMcqQuestions,
} = await import('../dist/src/services/tutorOnboardingService.js');
const { closePool } = await import('../dist/src/db/pool.js');

const app = createApp();
let server;
let baseUrl;

function tokenFor(userKey) {
  const user = state.users.get(userKey);
  return signLocalToken({
    id: user.id,
    email: user.email,
    memberId: user.member_id,
    role: user.role,
  }).token;
}

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

beforeEach(() => {
  state = createState();
  resetAllRateLimitersForTests();
  setAiProviderHookForTests(null);
  setAiFetchForTests(null);
  setSecretsManagerClientForTests(null);
  invalidateGeminiSecretCache();
  env.AI_PROVIDER = 'mock';
  env.GEMINI_API_KEY = '';
  env.GEMINI_SECRET_ARN = '';
  env.GEMINI_TIMEOUT_MS = 15000;
  env.TUTOR_PASSING_SCORE = 80;
  env.TUTOR_REVIEW_SCORE = 60;
  env.TUTOR_RETAKE_COOLDOWN_MINUTES = 30;
});

after(async () => {
  setAiProviderHookForTests(null);
  setAiFetchForTests(null);
  setSecretsManagerClientForTests(null);
  invalidateGeminiSecretCache();
  pg.Pool = OriginalPool;
  await closePool().catch(() => {});
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('Phase 6: Student AI Chatbot', () => {
  test('supports full chat session CRUD, AI mock reply, and cascade delete', async () => {
    const studentToken = tokenFor('u-student-1');

    // Create session
    const created = await apiRequest('/api/v1/chat/sessions', {
      method: 'POST',
      token: studentToken,
      body: {
        title: 'DBMS Normalization Help',
        subjectContext: 'DBMS',
        learningLevel: 'Undergraduate',
      },
    });
    assert.equal(created.status, 201);
    const sessionId = created.json.data.session.id;
    assert.equal(created.json.data.session.title, 'DBMS Normalization Help');

    // List sessions
    const listRes = await apiRequest('/api/v1/chat/sessions', {
      token: studentToken,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.data.sessions.length, 1);

    // Rename session
    const patchRes = await apiRequest(`/api/v1/chat/sessions/${sessionId}`, {
      method: 'PATCH',
      token: studentToken,
      body: { title: 'DBMS 3NF & BCNF' },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.data.session.title, 'DBMS 3NF & BCNF');

    // Send message -> receives both user & assistant messages from mock AI
    const msgRes = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      token: studentToken,
      body: { content: 'Explain Third Normal Form with an example.' },
    });
    assert.equal(msgRes.status, 201);
    assert.equal(msgRes.json.data.userMessage.role, 'user');
    assert.equal(msgRes.json.data.assistantMessage.role, 'assistant');
    assert.equal(msgRes.json.data.assistantMessage.modelProvider, 'mock');
    assert.ok(msgRes.json.data.assistantMessage.content.includes('DBMS'));

    // Fetch messages
    const historyRes = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
      token: studentToken,
    });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.json.data.messages.length, 2);

    // Delete session + cascade
    const delRes = await apiRequest(`/api/v1/chat/sessions/${sessionId}`, {
      method: 'DELETE',
      token: studentToken,
    });
    assert.equal(delRes.status, 200);
    assert.equal(state.chatMessages.size, 0);
  });

  test('enforces ownership isolation (403/404) and validation (400)', async () => {
    const s1Token = tokenFor('u-student-1');
    const s2Token = tokenFor('u-student-2');

    const created = await apiRequest('/api/v1/chat/sessions', {
      method: 'POST',
      token: s1Token,
      body: { title: 'Private Session' },
    });
    const sessionId = created.json.data.session.id;

    // Student 2 cannot access, update, or delete Student 1's session
    const getOther = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
      token: s2Token,
    });
    assert.equal(getOther.status, 403);

    const patchOther = await apiRequest(`/api/v1/chat/sessions/${sessionId}`, {
      method: 'PATCH',
      token: s2Token,
      body: { title: 'Hijack' },
    });
    assert.equal(patchOther.status, 403);

    const delOther = await apiRequest(`/api/v1/chat/sessions/${sessionId}`, {
      method: 'DELETE',
      token: s2Token,
    });
    assert.equal(delOther.status, 403);

    // Non-existent session returns 404
    const missing = await apiRequest('/api/v1/chat/sessions/cs-missing/messages', {
      token: s1Token,
    });
    assert.equal(missing.status, 404);

    // Empty message returns 400
    const badMsg = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      token: s1Token,
      body: { content: '   ' },
    });
    assert.equal(badMsg.status, 400);
  });

  test('enforces sliding-window rate limit (429 RATE_LIMIT_EXCEEDED)', async () => {
    const s1Token = tokenFor('u-student-1');
    const created = await apiRequest('/api/v1/chat/sessions', {
      method: 'POST',
      token: s1Token,
      body: { title: 'Rate Limit Test' },
    });
    const sessionId = created.json.data.session.id;

    for (let i = 0; i < 3; i += 1) {
      const ok = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
        method: 'POST',
        token: s1Token,
        body: { content: `Question ${i + 1}` },
      });
      assert.equal(ok.status, 201);
    }

    const limited = await apiRequest(`/api/v1/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      token: s1Token,
      body: { content: 'Question 4 should be limited' },
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.json.code, 'RATE_LIMIT_EXCEEDED');
  });
});

describe('Phase 6: Become a Tutor & Assessment Engine', () => {
  const validPreferences = {
    qualification: 'B.Tech CSE (Honors)',
    experience: '2 years peer mentoring in DBMS and DSA',
    academicLevels: ['Undergraduate'],
    preferredLanguages: ['English', 'Hindi'],
    tutoringMode: 'BOTH',
    bio: 'Passionate about breaking down complex database concepts clearly.',
    subjects: [
      {
        subjectName: 'DBMS',
        topics: ['Normalization', 'Transactions & ACID', 'Indexing & B+ Trees'],
        academicLevel: 'Undergraduate',
      },
    ],
  };

  test('validates preferences (400), generates MCQs without leaking answers, grades, and handles admin approval', async () => {
    const studentToken = tokenFor('u-student-1');
    const student2Token = tokenFor('u-student-2');
    const adminToken = tokenFor('u-admin-1');

    // Validation error on bad preferences
    const badPref = await apiRequest('/api/v1/tutor-onboarding/preferences', {
      method: 'PUT',
      token: studentToken,
      body: { qualification: 'A', bio: 'short', subjects: [] },
    });
    assert.equal(badPref.status, 400);

    // Step 1: Save preferences
    const prefRes = await apiRequest('/api/v1/tutor-onboarding/preferences', {
      method: 'PUT',
      token: studentToken,
      body: validPreferences,
    });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.json.data.profile.approvalStatus, 'DRAFT');
    assert.equal(prefRes.json.data.subjects.length, 1);

    // Step 2: Generate assessment (5 MCQs)
    const genRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectName: 'DBMS',
        topics: ['Normalization', 'Transactions & ACID', 'Indexing & B+ Trees'],
        academicLevel: 'Undergraduate',
        questionCount: 5,
      },
    });
    assert.equal(genRes.status, 201);
    const assessmentId = genRes.json.data.assessment.id;
    const questions = genRes.json.data.questions;
    assert.equal(questions.length, 5);

    // CRITICAL: Verify NO correctOptionIndex or explanation is leaked pre-submit
    for (const q of questions) {
      assert.equal('correctOptionIndex' in q, false);
      assert.equal('explanation' in q, false);
    }

    // GET assessment while IN_PROGRESS also hides answer keys
    const inProgressGet = await apiRequest(
      `/api/v1/tutor-onboarding/assessments/${assessmentId}`,
      { token: studentToken }
    );
    assert.equal(inProgressGet.status, 200);
    for (const q of inProgressGet.json.data.questions) {
      assert.equal('correctOptionIndex' in q, false);
      assert.equal('explanation' in q, false);
    }

    // Ownership isolation: student 2 cannot view or submit student 1's assessment
    const otherGet = await apiRequest(
      `/api/v1/tutor-onboarding/assessments/${assessmentId}`,
      { token: student2Token }
    );
    assert.equal(otherGet.status, 403);

    // Step 3: Submit all correct answers using server-stored ground truth
    const answers = questions.map((q) => {
      const stored = state.assessmentQuestions.get(q.id);
      return {
        questionId: q.id,
        selectedOptionIndex: stored.correct_option_index,
      };
    });

    const submitRes = await apiRequest(
      `/api/v1/tutor-onboarding/assessments/${assessmentId}/submit`,
      {
        method: 'POST',
        token: studentToken,
        body: { answers, applicantNotes: 'Ready to mentor peers!' },
      }
    );
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.json.data.assessment.status, 'PASSED');
    assert.equal(submitRes.json.data.assessment.scorePercent, 100);
    assert.ok(submitRes.json.data.topicSummary.length > 0);
    assert.equal(submitRes.json.data.application.status, 'PENDING_REVIEW');
    assert.ok(submitRes.json.data.results[0].explanation.length > 0);

    // Before admin approval, /approved does NOT list this tutor
    const approvedBefore = await apiRequest('/api/v1/tutor-onboarding/approved', {
      token: student2Token,
    });
    assert.equal(approvedBefore.status, 200);
    assert.equal(approvedBefore.json.data.tutors.length, 0);

    // Student RBAC check: STUDENT gets 403 on admin endpoints
    const studentAdminList = await apiRequest(
      '/api/v1/tutor-onboarding/admin/applications',
      { token: studentToken }
    );
    assert.equal(studentAdminList.status, 403);

    const appId = submitRes.json.data.application.id;
    const studentAdminReview = await apiRequest(
      `/api/v1/tutor-onboarding/admin/applications/${appId}/review`,
      {
        method: 'PATCH',
        token: studentToken,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(studentAdminReview.status, 403);

    // Admin lists applications and approves
    const adminList = await apiRequest('/api/v1/tutor-onboarding/admin/applications', {
      token: adminToken,
    });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.json.data.applications.length, 1);

    const approveRes = await apiRequest(
      `/api/v1/tutor-onboarding/admin/applications/${appId}/review`,
      {
        method: 'PATCH',
        token: adminToken,
        body: {
          status: 'APPROVED',
          adminNotes: 'Strong DBMS assessment score.',
          verifiedQualificationNotes: 'Verified B.Tech CSE transcript',
        },
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.data.application.status, 'APPROVED');
    assert.equal(approveRes.json.data.profile.isDiscoverable, true);
    assert.equal(state.users.get('u-student-1').is_tutor, true);
    assert.equal(state.peerLearningProfiles.size, 1);

    // Now /approved returns the approved tutor with separated assessmentSummary, enriched fields & verifiedFeedback
    state.peerCollaborationFeedback.set('pcf-1', {
      id: 'pcf-1',
      reviewee_id: 'u-student-1',
      rating: 5,
      comment: 'Super clear explanation of 3NF and B+ Trees!',
      helpfulness_tags: ['Clear', 'Patient'],
      attended: true,
      created_at: new Date().toISOString(),
    });

    const approvedAfter = await apiRequest('/api/v1/tutor-onboarding/approved', {
      token: student2Token,
    });
    assert.equal(approvedAfter.status, 200);
    assert.equal(approvedAfter.json.data.tutors.length, 1);
    const tutor = approvedAfter.json.data.tutors[0];
    assert.equal(tutor.isDiscoverable, true);
    assert.equal(tutor.declaredQualification, 'B.Tech CSE (Honors)');
    assert.equal(tutor.verifiedQualificationNotes, 'Verified B.Tech CSE transcript');
    assert.equal(tutor.assessmentSummary.scorePercent, 100);
    assert.equal(tutor.assessmentScore, 100);
    assert.equal(tutor.assessmentStatus, 'PASSED');
    assert.ok(typeof tutor.assessmentDate === 'string' && tutor.assessmentDate.length > 0);
    assert.deepEqual(tutor.preferredLanguages, ['English', 'Hindi']);
    assert.deepEqual(tutor.academicLevels, ['Undergraduate']);
    assert.equal(tutor.subjects.length, 1);
    assert.equal(tutor.feedbackCount, 1);
    assert.equal(tutor.averageRating, 5);
    assert.equal(tutor.verifiedFeedback.length, 1);
    assert.equal(tutor.scoreDisclaimer, TUTOR_SCORE_DISCLAIMER);
  });

  test('enforces 80/60 assessment thresholds (PASSED >=80, REVIEW_REQUIRED 60-79, FAILED <60)', async () => {
    const studentToken = tokenFor('u-student-1');
    assert.equal(env.TUTOR_PASSING_SCORE, 80);
    assert.equal(env.TUTOR_REVIEW_SCORE, 60);

    await apiRequest('/api/v1/tutor-onboarding/preferences', {
      method: 'PUT',
      token: studentToken,
      body: validPreferences,
    });

    const runAttemptWithCorrectCount = async (subjectName, correctTarget) => {
      const genRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
        method: 'POST',
        token: studentToken,
        body: {
          subjectName,
          topics: ['Normalization'],
          academicLevel: 'Undergraduate',
          questionCount: 5,
        },
      });
      assert.equal(genRes.status, 201);
      const assessmentId = genRes.json.data.assessment.id;
      const answers = genRes.json.data.questions.map((q, idx) => {
        const stored = state.assessmentQuestions.get(q.id);
        return {
          questionId: q.id,
          selectedOptionIndex:
            idx < correctTarget
              ? stored.correct_option_index
              : (stored.correct_option_index + 1) % 4,
        };
      });
      return apiRequest(`/api/v1/tutor-onboarding/assessments/${assessmentId}/submit`, {
        method: 'POST',
        token: studentToken,
        body: { answers },
      });
    };

    // 4/5 = 80% -> PASSED
    const passRes = await runAttemptWithCorrectCount('DBMS', 4);
    assert.equal(passRes.status, 200);
    assert.equal(passRes.json.data.assessment.scorePercent, 80);
    assert.equal(passRes.json.data.assessment.status, 'PASSED');
    assert.equal(passRes.json.data.application.status, 'PENDING_REVIEW');

    // 3/5 = 60% -> REVIEW_REQUIRED
    const reviewRes = await runAttemptWithCorrectCount('DSA', 3);
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.json.data.assessment.scorePercent, 60);
    assert.equal(reviewRes.json.data.assessment.status, 'REVIEW_REQUIRED');
    assert.equal(reviewRes.json.data.application.status, 'PENDING_REVIEW');

    // 2/5 = 40% -> FAILED
    const failRes = await runAttemptWithCorrectCount('Operating Systems', 2);
    assert.equal(failRes.status, 200);
    assert.equal(failRes.json.data.assessment.scorePercent, 40);
    assert.equal(failRes.json.data.assessment.status, 'FAILED');
    assert.equal(failRes.json.data.application.status, 'RETAKE_REQUIRED');
  });

  test('enforces retake cooldown (429 RETAKE_COOLDOWN_ACTIVE) with nextRetakeAt', async () => {
    const studentToken = tokenFor('u-student-1');
    await apiRequest('/api/v1/tutor-onboarding/preferences', {
      method: 'PUT',
      token: studentToken,
      body: validPreferences,
    });

    const firstGen = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectName: 'DBMS',
        topics: ['Normalization'],
        academicLevel: 'Undergraduate',
        questionCount: 5,
      },
    });
    assert.equal(firstGen.status, 201);

    const firstId = firstGen.json.data.assessment.id;
    const wrongAnswers = firstGen.json.data.questions.map((q) => {
      const stored = state.assessmentQuestions.get(q.id);
      return {
        questionId: q.id,
        selectedOptionIndex: (stored.correct_option_index + 1) % 4,
      };
    });

    const submitRes = await apiRequest(
      `/api/v1/tutor-onboarding/assessments/${firstId}/submit`,
      {
        method: 'POST',
        token: studentToken,
        body: { answers: wrongAnswers },
      }
    );
    assert.equal(submitRes.status, 200);

    // Immediate retake should be blocked with 429 RETAKE_COOLDOWN_ACTIVE
    const cooldownRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectName: 'DBMS',
        topics: ['Normalization'],
        academicLevel: 'Undergraduate',
        questionCount: 5,
      },
    });
    assert.equal(cooldownRes.status, 429);
    assert.equal(cooldownRes.json.code, 'RETAKE_COOLDOWN_ACTIVE');
    assert.ok(typeof cooldownRes.json.details?.nextRetakeAt === 'string');
    assert.equal(cooldownRes.json.details?.cooldownMinutes, 30);

    // Once cooldown window has elapsed, retake succeeds
    const storedAssessment = state.tutorAssessments.get(firstId);
    storedAssessment.submitted_at = new Date(Date.now() - 31 * 60 * 1000).toISOString();

    const afterCooldownRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectName: 'DBMS',
        topics: ['Normalization'],
        academicLevel: 'Undergraduate',
        questionCount: 5,
      },
    });
    assert.equal(afterCooldownRes.status, 201);
  });

  test('enforces retake limits (MAX_RETAKE_ATTEMPTS_REACHED) and FAILED status', async () => {
    const studentToken = tokenFor('u-student-1');
    env.TUTOR_RETAKE_COOLDOWN_MINUTES = 0;

    await apiRequest('/api/v1/tutor-onboarding/preferences', {
      method: 'PUT',
      token: studentToken,
      body: validPreferences,
    });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const genRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
        method: 'POST',
        token: studentToken,
        body: {
          subjectName: 'DBMS',
          topics: ['Normalization'],
          academicLevel: 'Undergraduate',
          questionCount: 5,
        },
      });
      assert.equal(genRes.status, 201);
      const assessmentId = genRes.json.data.assessment.id;
      const wrongAnswers = genRes.json.data.questions.map((q) => {
        const stored = state.assessmentQuestions.get(q.id);
        return {
          questionId: q.id,
          selectedOptionIndex: (stored.correct_option_index + 1) % 4,
        };
      });

      const subRes = await apiRequest(
        `/api/v1/tutor-onboarding/assessments/${assessmentId}/submit`,
        {
          method: 'POST',
          token: studentToken,
          body: { answers: wrongAnswers },
        }
      );
      assert.equal(subRes.status, 200);
      assert.equal(subRes.json.data.assessment.status, 'FAILED');
      assert.equal(subRes.json.data.application.status, 'RETAKE_REQUIRED');
    }

    // 4th attempt should be rejected
    const fourthRes = await apiRequest('/api/v1/tutor-onboarding/assessments/generate', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectName: 'DBMS',
        topics: ['Normalization'],
        academicLevel: 'Undergraduate',
        questionCount: 5,
      },
    });
    assert.equal(fourthRes.status, 409);
    assert.equal(fourthRes.json.code, 'MAX_RETAKE_ATTEMPTS_REACHED');
  });

  test('validateGeneratedMcqQuestions enforces structure, uniqueness, and difficulty diversity', () => {
    const makeValidQuestion = (idx, difficulty = idx % 2 === 0 ? 'Easy' : 'Medium') => ({
      subjectKeywords: ['dbms'],
      topic: `Topic ${idx}`,
      difficulty,
      academicLevels: ['Undergraduate'],
      questionText: `Unique question ${idx}?`,
      options: ['Option A', 'Option B', 'Option C', 'Option D'],
      correctOptionIndex: 1,
      explanation: 'Explanation',
    });

    const validSet = [1, 2, 3, 4, 5].map((i) => makeValidQuestion(i));
    assert.equal(validateGeneratedMcqQuestions(validSet).length, 5);

    // Too few questions
    assert.throws(
      () => validateGeneratedMcqQuestions(validSet.slice(0, 4)),
      /between 5 and 10/
    );

    // Duplicate questionText
    const dupSet = [...validSet.slice(0, 4), { ...makeValidQuestion(1), topic: 'Other' }];
    assert.throws(() => validateGeneratedMcqQuestions(dupSet), /Duplicate question/);

    // Duplicate options
    const dupOptionSet = [...validSet];
    dupOptionSet[0] = {
      ...makeValidQuestion(1),
      options: ['Same', 'same', 'Option C', 'Option D'],
    };
    assert.throws(() => validateGeneratedMcqQuestions(dupOptionSet), /4 distinct options/);

    // Invalid correctOptionIndex
    const badIndexSet = [...validSet];
    badIndexSet[0] = { ...makeValidQuestion(1), correctOptionIndex: 4 };
    assert.throws(() => validateGeneratedMcqQuestions(badIndexSet), /correctOptionIndex/);

    // Only 1 difficulty level across 5 questions
    const singleDiffSet = [1, 2, 3, 4, 5].map((i) => makeValidQuestion(i, 'Medium'));
    assert.throws(
      () => validateGeneratedMcqQuestions(singleDiffSet),
      /at least 2 difficulty levels/
    );
  });
});

describe('Phase 6 Hardening: Gemini Secrets Manager & Fetch Resilience', () => {
  test('resolves and caches Gemini API key from AWS Secrets Manager (raw and JSON) without leaking', async () => {
    let sendCalls = 0;
    setSecretsManagerClientForTests({
      async send() {
        sendCalls += 1;
        return {
          SecretString: JSON.stringify({ GEMINI_API_KEY: 'gm-secret-from-sm-123' }),
        };
      },
    });

    const arn = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:gemini-key';
    const first = await resolveGeminiApiKeyFromSecretsManager({ secretArn: arn });
    const second = await resolveGeminiApiKeyFromSecretsManager({ secretArn: arn });
    assert.equal(first, 'gm-secret-from-sm-123');
    assert.equal(second, 'gm-secret-from-sm-123');
    assert.equal(sendCalls, 1);

    // Raw string secret with forceRefresh
    setSecretsManagerClientForTests({
      async send() {
        sendCalls += 1;
        return { SecretString: 'gm-raw-secret-456' };
      },
    });
    const refreshed = await resolveGeminiApiKeyFromSecretsManager({
      secretArn: arn,
      forceRefresh: true,
    });
    assert.equal(refreshed, 'gm-raw-secret-456');
    assert.equal(sendCalls, 2);
  });

  test('callGemini resolves GEMINI_SECRET_ARN, handles 429, AbortController timeout, and malformed payloads', async () => {
    env.AI_PROVIDER = 'gemini';
    env.GEMINI_API_KEY = '';
    env.GEMINI_SECRET_ARN =
      'arn:aws:secretsmanager:us-east-1:123456789012:secret:gemini-runtime';

    setSecretsManagerClientForTests({
      async send() {
        return { SecretString: JSON.stringify({ apiKey: 'gm-runtime-key-xyz' }) };
      },
    });

    // 1. Happy path with x-goog-api-key header verified
    setAiFetchForTests(async (_url, init) => {
      assert.equal(init.headers['x-goog-api-key'], 'gm-runtime-key-xyz');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Binary search runs in O(log n).' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const ok = await callGemini({
      userMessage: 'Explain binary search',
      history: [],
    });
    assert.equal(ok.provider, 'gemini');
    assert.equal(ok.isFallback, false);
    assert.equal(ok.content, 'Binary search runs in O(log n).');

    // 2. 429 rate limit -> TooManyRequestsError (429) without leaking key
    setAiFetchForTests(async () => new Response('rate limited', { status: 429 }));
    await assert.rejects(
      () => callGemini({ userMessage: 'Hello', history: [] }),
      (err) => {
        assert.equal(err.statusCode, 429);
        assert.equal(err.code, 'GEMINI_RATE_LIMITED');
        assert.equal(err.message.includes('gm-runtime-key-xyz'), false);
        return true;
      }
    );

    // 3. Malformed / empty JSON candidate payload -> ServiceUnavailableError (503)
    setAiFetchForTests(
      async () =>
        new Response(JSON.stringify({ candidates: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    await assert.rejects(
      () => callGemini({ userMessage: 'Hello', history: [] }),
      (err) => {
        assert.equal(err.statusCode, 503);
        assert.equal(err.code, 'GEMINI_EMPTY_RESPONSE');
        return true;
      }
    );

    // 4. AbortController timeout -> ServiceUnavailableError (503 GEMINI_TIMEOUT)
    env.GEMINI_TIMEOUT_MS = 25;
    setAiFetchForTests(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        })
    );
    await assert.rejects(
      () => callGemini({ userMessage: 'Slow request', history: [] }),
      (err) => {
        assert.equal(err.statusCode, 503);
        assert.equal(err.code, 'GEMINI_TIMEOUT');
        assert.equal(err.message.includes('gm-runtime-key-xyz'), false);
        return true;
      }
    );

    // 5. generateStudyTutorReply falls back deterministically when Gemini fails
    const fallback = await generateStudyTutorReply({
      userMessage: 'Explain normalization',
      history: [],
      context: { subjectContext: 'DBMS' },
    });
    assert.equal(fallback.provider, 'mock');
    assert.equal(fallback.isFallback, true);
  });
});
