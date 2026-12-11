import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';

const require = createRequire(import.meta.url);

// Configure deterministic offline environment BEFORE loading env/app/handlers
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'staging';
process.env.DATABASE_URL = 'postgresql://offline:offline@127.0.0.1:5432/edudrishti_p4_offline';
process.env.LOCAL_JWT_SECRET = 'phase4-offline-test-jwt-secret-min-32-chars!!';
process.env.COGNITO_REGION = 'us-east-1';
process.env.COGNITO_USER_POOL_ID = 'us-east-1_blt6qzv6M';
process.env.COGNITO_CLIENT_ID = '4cef2pvemeh3a2i8dfcibadum9';
process.env.COGNITO_PROVISIONING_ENABLED = 'false';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.AWS_S3_BUCKET = '';

const COGNITO_ISSUER = `https://cognito-idp.${process.env.COGNITO_REGION}.amazonaws.com/${process.env.COGNITO_USER_POOL_ID}`;
const COGNITO_CLIENT_ID = process.env.COGNITO_CLIENT_ID;

const pg = require('pg');
const OriginalPool = pg.Pool;

function createInMemoryState() {
  const now = new Date().toISOString();
  return {
    users: new Map([
      [
        'u-super-1',
        {
          id: 'u-super-1',
          cognito_sub: 'sub-super-1',
          email: 'super1@edudrishti.edu',
          member_id: 'ADM-SUPER-01',
          name: 'Super Admin One',
          avatar_initials: 'SA',
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          permissions: [
            'manage_students',
            'manage_admins',
            'manage_pyqs',
            'manage_resources',
            'manage_academics',
            'view_audit_logs',
          ],
          branch: null,
          semester: null,
          academic_year: null,
          must_change_password: false,
          bio: '',
          study_mode: null,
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
      [
        'u-admin-1',
        {
          id: 'u-admin-1',
          cognito_sub: 'sub-admin-1',
          email: 'admin1@edudrishti.edu',
          member_id: 'ADM-001',
          name: 'Portal Admin One',
          avatar_initials: 'PA',
          role: 'ADMIN',
          status: 'ACTIVE',
          permissions: ['manage_students', 'manage_resources', 'manage_academics'],
          branch: null,
          semester: null,
          academic_year: null,
          must_change_password: false,
          bio: '',
          study_mode: null,
          subjects: [],
          skills: [],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: 'u-super-1',
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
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
          subjects: ['DBMS'],
          skills: ['SQL'],
          study_preferences: [],
          availability_slots: [],
          is_tutor: true,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: 'u-admin-1',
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
          study_mode: 'Hybrid',
          subjects: ['OS'],
          skills: ['C'],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: 'u-admin-1',
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'u-student-3',
        {
          id: 'u-student-3',
          cognito_sub: 'sub-student-3',
          email: 'student3@edudrishti.edu',
          member_id: 'ED2026CSE003',
          name: 'Student Three',
          avatar_initials: 'S3',
          role: 'STUDENT',
          status: 'ACTIVE',
          permissions: [],
          branch: 'ECE',
          semester: 4,
          academic_year: '2025-26',
          must_change_password: false,
          bio: '',
          study_mode: 'Online',
          subjects: ['Networks'],
          skills: [],
          study_preferences: [],
          availability_slots: [],
          is_tutor: false,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: 'u-admin-1',
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
      [
        'u-deactivated',
        {
          id: 'u-deactivated',
          cognito_sub: 'sub-deactivated',
          email: 'inactive@edudrishti.edu',
          member_id: 'ED2026CSE999',
          name: 'Inactive Student',
          avatar_initials: 'IS',
          role: 'STUDENT',
          status: 'INACTIVE',
          permissions: [],
          branch: 'CSE',
          semester: 2,
          academic_year: '2025-26',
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
          created_by: 'u-admin-1',
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    groups: new Map([
      [
        'grp-1',
        {
          id: 'grp-1',
          name: 'DBMS Mastery Group',
          subject_id: null,
          subject_name: 'DBMS',
          description: 'SQL and Normalization',
          schedule: 'Mon 6PM',
          study_mode: 'Online',
          location_or_link: 'https://meet.example.com/dbms',
          max_members: 10,
          status: 'ACTIVE',
          join_policy: 'OPEN',
          branch: 'CSE',
          semester: 6,
          tags: ['dbms'],
          next_session: 'Monday',
          creator_id: 'u-student-1',
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    memberships: new Map([
      ['grp-1:u-student-1', { id: 'gm-1', group_id: 'grp-1', user_id: 'u-student-1', member_role: 'CREATOR', joined_at: now }],
      ['grp-1:u-student-2', { id: 'gm-2', group_id: 'grp-1', user_id: 'u-student-2', member_role: 'MEMBER', joined_at: now }],
      ['grp-1:u-student-3', { id: 'gm-3', group_id: 'grp-1', user_id: 'u-student-3', member_role: 'MEMBER', joined_at: now }],
    ]),
    peerMatches: new Map([
      [
        'pmr-1',
        {
          id: 'pmr-1',
          learning_request_id: null,
          opportunity_id: 'opp-1',
          target_opportunity_id: null,
          requester_id: 'u-student-1',
          candidate_id: 'u-student-2',
          match_type: 'DIRECT',
          match_score: 88,
          compatibility_label: 'Strong Match',
          matched_topics: ['Transactions'],
          explanation: ['Shared subject'],
          score_breakdown: {},
          note: 'Hi, want to pair up?',
          status: 'Pending',
          created_at: now,
          responded_at: null,
          expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
          is_expired: false,
        },
      ],
    ]),
    resources: new Map([
      [
        'res-1',
        {
          id: 'res-1',
          document_id: 'doc-res-1',
          title: 'DBMS Normalization Guide',
          description: 'Complete guide to 1NF-BCNF',
          resource_type: 'PDF Guide',
          branch: 'CSE',
          semester: 6,
          subject: 'DBMS',
          subject_code: 'CS601',
          subject_id: null,
          object_key: 'study-resources/cse/6/dbms-guide.pdf',
          original_filename: 'dbms-guide.pdf',
          file_size_bytes: 204800,
          approval_status: 'APPROVED',
          upload_status: 'CONFIRMED',
          uploaded_by: 'u-admin-1',
          uploader_name: 'Portal Admin One',
          upload_timestamp: now,
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    notes: new Map([
      [
        'note-1',
        {
          id: 'note-1',
          document_id: 'doc-note-1',
          title: 'OS Scheduling Notes',
          summary: 'Round robin and SJF',
          branch: 'CSE',
          semester: 6,
          subject: 'OS',
          subject_code: 'CS602',
          subject_id: null,
          tags: ['os', 'scheduling'],
          upvotes: 5,
          object_key: 'notes-pool/cse/6/os-notes.pdf',
          original_filename: 'os-notes.pdf',
          file_size_bytes: 102400,
          approval_status: 'APPROVED',
          upload_status: 'CONFIRMED',
          uploaded_by: 'u-student-1',
          uploader_name: 'Student One',
          upload_timestamp: now,
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    auditLogs: [],
  };
}

let state = createInMemoryState();

function handleMockSql(text, params = []) {
  const sql = String(text).replace(/\s+/g, ' ').trim();

  if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }
  if (/^SELECT 1 AS ok/i.test(sql)) {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }
  if (/FROM revoked_tokens/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }
  if (/^INSERT INTO audit_logs/i.test(sql)) {
    state.auditLogs.push({ sql, params });
    return { rows: [], rowCount: 1 };
  }
  if (/^INSERT INTO notifications/i.test(sql)) {
    return { rows: [{ id: 'notif-mock', created_at: new Date().toISOString() }], rowCount: 1 };
  }

  // USERS: lookup by cognito_sub or id
  if (/FROM users WHERE cognito_sub = \$1 OR id = \$1/i.test(sql)) {
    const key = String(params[0] ?? '');
    const u = [...state.users.values()].find(
      (r) => r.cognito_sub === key || r.id === key
    );
    return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  // USERS: lookup by email
  if (/FROM users WHERE LOWER\(email\) = LOWER\(\$1\)/i.test(sql) && !/OR UPPER\(member_id\)/i.test(sql)) {
    const email = String(params[0] ?? '').toLowerCase();
    const u = [...state.users.values()].find((r) => r.email.toLowerCase() === email);
    return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  // USERS: duplicate check
  if (/FROM users WHERE LOWER\(email\) = LOWER\(\$1\) OR UPPER\(member_id\) = UPPER\(\$2\)/i.test(sql)) {
    const email = String(params[0] ?? '').toLowerCase();
    const memberId = String(params[1] ?? '').toUpperCase();
    const u = [...state.users.values()].find(
      (r) => r.email.toLowerCase() === email || r.member_id.toUpperCase() === memberId
    );
    return u ? { rows: [{ id: u.id, email: u.email, member_id: u.member_id }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  // USERS: active super admins lock check
  if (/FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'/i.test(sql)) {
    const rows = [...state.users.values()]
      .filter((u) => u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE')
      .map((u) => ({ id: u.id }));
    return { rows, rowCount: rows.length };
  }
  // USERS: single lookup by id (with optional role filter)
  if (/FROM users WHERE id = \$1/i.test(sql)) {
    const u = state.users.get(String(params[0]));
    if (!u) return { rows: [], rowCount: 0 };
    if (/AND role = 'STUDENT'/i.test(sql) && u.role !== 'STUDENT') {
      return { rows: [], rowCount: 0 };
    }
    if (/AND role IN \('ADMIN', 'SUPER_ADMIN'\)/i.test(sql) && u.role === 'STUDENT') {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [u], rowCount: 1 };
  }
  // USERS: lock by array of ids
  if (/SELECT id FROM users WHERE id = ANY/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }
  // USERS: list / count
  if (/FROM users/i.test(sql) && (/^SELECT COUNT/i.test(sql) || /^SELECT /i.test(sql))) {
    let rows = [...state.users.values()];
    if (/role = 'STUDENT'/i.test(sql)) {
      rows = rows.filter((u) => u.role === 'STUDENT');
    } else if (/role = \$1/i.test(sql) && params[0]) {
      rows = rows.filter((u) => u.role === params[0]);
    }
    if (/status = \$(\d+)/i.test(sql)) {
      const m = sql.match(/status = \$(\d+)/i);
      const idx = Number(m[1]) - 1;
      if (params[idx]) rows = rows.filter((u) => u.status === params[idx]);
    }
    if (/ILIKE/i.test(sql)) {
      const searchParam = params.find((p) => typeof p === 'string' && p.startsWith('%') && p.endsWith('%'));
      if (searchParam) {
        const needle = searchParam.slice(1, -1).toLowerCase();
        rows = rows.filter(
          (u) =>
            u.name.toLowerCase().includes(needle) ||
            u.email.toLowerCase().includes(needle) ||
            u.member_id.toLowerCase().includes(needle)
        );
      }
    }
    if (/^SELECT COUNT/i.test(sql)) {
      return { rows: [{ count: String(rows.length) }], rowCount: 1 };
    }
    return { rows, rowCount: rows.length };
  }
  // USERS: INSERT student
  if (/^INSERT INTO users/i.test(sql) && /'STUDENT'/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      cognito_sub: params[1],
      email: params[2],
      member_id: params[3],
      name: params[4],
      avatar_initials: params[5],
      role: 'STUDENT',
      status: params[6],
      permissions: [],
      branch: params[7],
      semester: params[8],
      academic_year: params[9],
      must_change_password: true,
      bio: '',
      study_mode: null,
      subjects: [],
      skills: [],
      study_preferences: [],
      availability_slots: [],
      is_tutor: false,
      notifications_enabled: true,
      email_digest_enabled: false,
      created_by: params[11],
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    state.users.set(row.id, row);
    return { rows: [row], rowCount: 1 };
  }
  // USERS: INSERT admin
  if (/^INSERT INTO users/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      cognito_sub: params[1],
      email: params[2],
      member_id: params[3],
      name: params[4],
      avatar_initials: params[5],
      role: params[6],
      status: params[7],
      permissions: params[8],
      branch: null,
      semester: null,
      academic_year: null,
      must_change_password: true,
      bio: '',
      study_mode: null,
      subjects: [],
      skills: [],
      study_preferences: [],
      availability_slots: [],
      is_tutor: false,
      notifications_enabled: true,
      email_digest_enabled: false,
      created_by: params[10],
      last_login_at: null,
      created_at: now,
      updated_at: now,
    };
    state.users.set(row.id, row);
    return { rows: [row], rowCount: 1 };
  }
  // USERS: UPDATE student
  if (/^UPDATE users SET name = \$1, avatar_initials = \$2, branch = \$3/i.test(sql)) {
    const u = state.users.get(String(params[6]));
    if (!u) return { rows: [], rowCount: 0 };
    u.name = params[0];
    u.avatar_initials = params[1];
    u.branch = params[2];
    u.semester = params[3];
    u.academic_year = params[4];
    u.status = params[5];
    u.updated_at = new Date().toISOString();
    return { rows: [u], rowCount: 1 };
  }
  // USERS: UPDATE admin
  if (/^UPDATE users SET name = \$1, avatar_initials = \$2, role = \$3/i.test(sql)) {
    const u = state.users.get(String(params[5]));
    if (!u) return { rows: [], rowCount: 0 };
    u.name = params[0];
    u.avatar_initials = params[1];
    u.role = params[2];
    u.permissions = params[3];
    u.status = params[4];
    u.updated_at = new Date().toISOString();
    return { rows: [u], rowCount: 1 };
  }

  // STUDY GROUPS
  if (/FROM study_groups WHERE id = \$1/i.test(sql)) {
    const g = state.groups.get(String(params[0]));
    return g ? { rows: [g], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  if (/FROM study_groups sg/i.test(sql) && /WHERE sg\.id = \$1/i.test(sql)) {
    const g = state.groups.get(String(params[0]));
    if (!g) return { rows: [], rowCount: 0 };
    const creator = state.users.get(g.creator_id);
    const memberIds = [...state.memberships.values()]
      .filter((m) => m.group_id === g.id)
      .map((m) => m.user_id);
    return {
      rows: [
        {
          ...g,
          creator_name: creator?.name ?? null,
          member_ids: memberIds,
          my_join_request_status: null,
        },
      ],
      rowCount: 1,
    };
  }
  if (/FROM group_memberships gm JOIN users u/i.test(sql)) {
    const groupId = String(params[0]);
    const rows = [...state.memberships.values()]
      .filter((m) => m.group_id === groupId)
      .map((m) => {
        const u = state.users.get(m.user_id);
        return {
          id: m.id,
          user_id: m.user_id,
          name: u?.name ?? 'User',
          email: u?.email ?? '',
          member_id: u?.member_id ?? '',
          avatar_initials: u?.avatar_initials ?? 'U',
          branch: u?.branch ?? null,
          semester: u?.semester ?? null,
          member_role: m.member_role,
          joined_at: m.joined_at,
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (/SELECT id, member_role FROM group_memberships WHERE group_id = \$1 AND user_id = \$2/i.test(sql)) {
    const key = `${params[0]}:${params[1]}`;
    const m = state.memberships.get(key);
    return m ? { rows: [m], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  if (/^DELETE FROM group_memberships WHERE group_id = \$1 AND user_id = \$2/i.test(sql)) {
    const key = `${params[0]}:${params[1]}`;
    const existed = state.memberships.delete(key);
    return { rows: [], rowCount: existed ? 1 : 0 };
  }
  if (/FROM group_join_requests/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }

  // PEER MATCHES
  if (/UPDATE learning_opportunities|UPDATE peer_match_requests.*Expired/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }
  if (/FROM learning_opportunities/i.test(sql) && /WHERE (?:lo\.)?id = \$1/i.test(sql)) {
    return {
      rows: [
        {
          id: 'opp-1',
          student_id: 'u-student-1',
          opportunity_type: 'LOOKING_TO_LEARN',
          subject_id: null,
          subject_name: 'DBMS',
          subject_code: 'CS601',
          topic_ids: [],
          selected_topics: ['Transactions'],
          learning_goal: 'Exam Prep',
          current_knowledge_level: 'Beginner',
          preferred_learning_methods: ['Problem Solving'],
          languages: ['English'],
          learning_format: 'Online',
          mandatory_format: true,
          availability_slots: [],
          session_duration_minutes: 60,
          description: '',
          discoverable: true,
          max_collaborations: 1,
          status: 'ACTIVE',
          legacy_learning_request_id: null,
          expires_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          student_name: 'Student One',
          student_branch: 'CSE',
          student_semester: 6,
        },
      ],
      rowCount: 1,
    };
  }
  if (/FROM peer_match_requests pmr/i.test(sql) && /WHERE pmr\.id = \$1/i.test(sql)) {
    const m = state.peerMatches.get(String(params[0]));
    if (!m) return { rows: [], rowCount: 0 };
    const reqU = state.users.get(m.requester_id);
    const candU = state.users.get(m.candidate_id);
    return {
      rows: [
        {
          ...m,
          requester_name: reqU?.name ?? 'Requester',
          requester_branch: reqU?.branch ?? null,
          requester_semester: reqU?.semester ?? null,
          candidate_name: candU?.name ?? 'Candidate',
          candidate_branch: candU?.branch ?? null,
          candidate_semester: candU?.semester ?? null,
          subject_name: 'DBMS',
          subject_code: 'CS601',
          selected_topics: ['Transactions'],
          learning_goal: 'Exam Prep',
          learning_format: 'Online',
        },
      ],
      rowCount: 1,
    };
  }
  if (/FROM peer_match_requests pmr/i.test(sql)) {
    const uid = String(params[0]);
    const rows = [...state.peerMatches.values()]
      .filter((m) => m.requester_id === uid || m.candidate_id === uid)
      .map((m) => {
        const reqU = state.users.get(m.requester_id);
        const candU = state.users.get(m.candidate_id);
        return {
          ...m,
          requester_name: reqU?.name ?? 'Requester',
          requester_branch: reqU?.branch ?? null,
          requester_semester: reqU?.semester ?? null,
          candidate_name: candU?.name ?? 'Candidate',
          candidate_branch: candU?.branch ?? null,
          candidate_semester: candU?.semester ?? null,
          subject_name: 'DBMS',
          subject_code: 'CS601',
          selected_topics: ['Transactions'],
          learning_goal: 'Exam Prep',
          learning_format: 'Online',
        };
      });
    return { rows, rowCount: rows.length };
  }
  if (/FROM peer_match_requests WHERE id = \$1/i.test(sql)) {
    const m = state.peerMatches.get(String(params[0]));
    return m ? { rows: [{ ...m }], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  if (/^UPDATE peer_match_requests SET status = /i.test(sql)) {
    const statusMatch = sql.match(/SET status = '([^']+)'/i);
    const id = String(statusMatch ? params[0] : params[1]);
    const nextStatus = statusMatch ? statusMatch[1] : params[0];
    const m = state.peerMatches.get(id);
    if (!m) return { rows: [], rowCount: 0 };
    m.status = nextStatus;
    m.responded_at = new Date().toISOString();
    return { rows: [{ ...m }], rowCount: 1 };
  }
  if (/FROM peer_blocks/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }

  // RESOURCES
  if (/FROM study_resource_metadata rm/i.test(sql)) {
    if (/rm\.id = \$(\d+)/i.test(sql)) {
      const m = sql.match(/rm\.id = \$(\d+)/i);
      const id = String(params[Number(m[1]) - 1]);
      const r = state.resources.get(id);
      return r ? { rows: [r], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    const rows = [...state.resources.values()];
    return { rows, rowCount: rows.length };
  }

  // NOTES POOL
  if (/FROM notes_pool_metadata npm/i.test(sql)) {
    const rows = [...state.notes.values()];
    return { rows, rowCount: rows.length };
  }
  if (/^INSERT INTO documents/i.test(sql)) {
    return { rows: [{ id: params[0], upload_timestamp: new Date().toISOString() }], rowCount: 1 };
  }
  if (/^INSERT INTO notes_pool_metadata/i.test(sql)) {
    const now = new Date().toISOString();
    const row = {
      id: params[0],
      document_id: params[1],
      title: params[2],
      summary: params[3],
      branch: params[4],
      semester: params[5],
      subject: params[6],
      subject_code: params[7],
      subject_id: null,
      tags: params[8],
      upvotes: 0,
      object_key: 'notes-pool/mock.pdf',
      original_filename: 'mock.pdf',
      file_size_bytes: 1234,
      approval_status: 'APPROVED',
      upload_status: 'CONFIRMED',
      uploaded_by: 'u-student-1',
      uploader_name: 'Student One',
      upload_timestamp: now,
      created_at: now,
      updated_at: now,
    };
    state.notes.set(row.id, row);
    return { rows: [row], rowCount: 1 };
  }

  return { rows: [], rowCount: 0 };
}

class MockPool extends OriginalPool {
  constructor(options) {
    super(options);
  }
  async query(text, params) {
    return handleMockSql(text, params);
  }
  async connect() {
    return {
      query: async (text, params) => handleMockSql(text, params),
      release: () => {},
      on: () => {},
    };
  }
  async end() {}
}

pg.Pool = MockPool;

const { createApp } = require('../dist/src/app.js');
const { setJwksFetcherForTests, signLocalToken } = require('../dist/src/middleware/auth.js');
const { closePool } = require('../dist/src/db/pool.js');
const authIdentityLambda = require('../dist/src/lambda/authIdentityHandler.js');
const academicsVaultLambda = require('../dist/src/lambda/academicsVaultHandler.js');
const groupsCollabLambda = require('../dist/src/lambda/groupsCollabHandler.js');
const peerMatchingLambda = require('../dist/src/lambda/peerMatchingApiHandler.js');

function signRs256Jwt(privateKey, kid, payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${header}.${body}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const sig = signer.sign(privateKey).toString('base64url');
  return `${signingInput}.${sig}`;
}

async function httpJson(baseUrl, pathName, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathName}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

function makeLambdaEvent(method, pathName, token, body) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return {
    version: '2.0',
    routeKey: `${method} ${pathName}`,
    rawPath: pathName,
    rawQueryString: '',
    headers,
    requestContext: {
      http: {
        method,
        path: pathName,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'node-test',
      },
      requestId: 'req-p4-test',
      stage: '$default',
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

describe('Phase 4 Backend API Integration & RBAC Suite (Offline Mocked Pool)', () => {
  let server;
  let baseUrl;
  let rsaPrivateKey;
  let rsaJwk;
  const kid = 'p4-test-kid-1';

  const superToken = () =>
    signLocalToken({
      id: 'u-super-1',
      email: 'super1@edudrishti.edu',
      memberId: 'ADM-SUPER-01',
      role: 'SUPER_ADMIN',
    }).token;
  const adminToken = () =>
    signLocalToken({
      id: 'u-admin-1',
      email: 'admin1@edudrishti.edu',
      memberId: 'ADM-001',
      role: 'ADMIN',
    }).token;
  const student1Token = () =>
    signLocalToken({
      id: 'u-student-1',
      email: 'student1@edudrishti.edu',
      memberId: 'ED2026CSE001',
      role: 'STUDENT',
    }).token;
  const student2Token = () =>
    signLocalToken({
      id: 'u-student-2',
      email: 'student2@edudrishti.edu',
      memberId: 'ED2026CSE002',
      role: 'STUDENT',
    }).token;
  const student3Token = () =>
    signLocalToken({
      id: 'u-student-3',
      email: 'student3@edudrishti.edu',
      memberId: 'ED2026CSE003',
      role: 'STUDENT',
    }).token;

  before(async () => {
    state = createInMemoryState();
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    rsaPrivateKey = privateKey;
    rsaJwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };

    setJwksFetcherForTests(async (url) => {
      assert.equal(url, `${COGNITO_ISSUER}/.well-known/jwks.json`);
      return { keys: [rsaJwk] };
    });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    setJwksFetcherForTests(null);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closePool();
    pg.Pool = OriginalPool;
  });

  test('GET /api/v1/health returns 200 healthy envelope', async () => {
    const res = await httpJson(baseUrl, '/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
  });

  test('Cognito RS256 JWKS token validation enforces iss, exp, aud/client_id, token_use & active status', async () => {
    const now = Math.floor(Date.now() / 1000);

    // Valid ID token
    const validIdToken = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      email: 'student1@edudrishti.edu',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      token_use: 'id',
      iat: now,
      exp: now + 3600,
    });
    const okId = await httpJson(baseUrl, '/api/v1/users/me', { token: validIdToken });
    assert.equal(okId.status, 200);
    assert.equal(okId.body.data.user.id, 'u-student-1');

    // Valid access token (uses client_id instead of aud)
    const validAccessToken = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      iss: COGNITO_ISSUER,
      client_id: COGNITO_CLIENT_ID,
      token_use: 'access',
      iat: now,
      exp: now + 3600,
    });
    const okAccess = await httpJson(baseUrl, '/api/v1/users/me', { token: validAccessToken });
    assert.equal(okAccess.status, 200);

    // Wrong issuer -> 401
    const badIss = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_WRONG',
      aud: COGNITO_CLIENT_ID,
      token_use: 'id',
      iat: now,
      exp: now + 3600,
    });
    const rIss = await httpJson(baseUrl, '/api/v1/users/me', { token: badIss });
    assert.equal(rIss.status, 401);
    assert.equal(rIss.body.code, 'INVALID_ISSUER');

    // Expired -> 401
    const expired = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      token_use: 'id',
      iat: now - 7200,
      exp: now - 3600,
    });
    const rExp = await httpJson(baseUrl, '/api/v1/users/me', { token: expired });
    assert.equal(rExp.status, 401);
    assert.equal(rExp.body.code, 'TOKEN_EXPIRED');

    // Wrong audience -> 401
    const badAud = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      iss: COGNITO_ISSUER,
      aud: 'wrong-client-id',
      token_use: 'id',
      iat: now,
      exp: now + 3600,
    });
    const rAud = await httpJson(baseUrl, '/api/v1/users/me', { token: badAud });
    assert.equal(rAud.status, 401);
    assert.equal(rAud.body.code, 'INVALID_AUDIENCE');

    // Invalid token_use -> 401
    const badUse = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-student-1',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      token_use: 'refresh',
      iat: now,
      exp: now + 3600,
    });
    const rUse = await httpJson(baseUrl, '/api/v1/users/me', { token: badUse });
    assert.equal(rUse.status, 401);
    assert.equal(rUse.body.code, 'INVALID_TOKEN_USE');

    // Deactivated account -> 403
    const deactivatedToken = signRs256Jwt(rsaPrivateKey, kid, {
      sub: 'sub-deactivated',
      email: 'inactive@edudrishti.edu',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      token_use: 'id',
      iat: now,
      exp: now + 3600,
    });
    const rDeact = await httpJson(baseUrl, '/api/v1/users/me', { token: deactivatedToken });
    assert.equal(rDeact.status, 403);
    assert.equal(rDeact.body.code, 'ACCOUNT_DEACTIVATED');
  });

  test('Users endpoints enforce RBAC, cross-user isolation, and Last-Super-Admin 409', async () => {
    // STUDENT -> 403 on GET /users
    const stuList = await httpJson(baseUrl, '/api/v1/users', { token: student1Token() });
    assert.equal(stuList.status, 403);

    // ADMIN -> students only
    const admList = await httpJson(baseUrl, '/api/v1/users', { token: adminToken() });
    assert.equal(admList.status, 200);
    assert.ok(admList.body.data.users.length > 0);
    assert.ok(admList.body.data.users.every((u) => u.role === 'STUDENT'));
    assert.ok(admList.body.data.users.every((u) => !('password_hash' in u) && !('passwordHash' in u)));

    // SUPER_ADMIN -> students + admins
    const supList = await httpJson(baseUrl, '/api/v1/users', { token: superToken() });
    assert.equal(supList.status, 200);
    assert.ok(supList.body.data.users.some((u) => u.role === 'SUPER_ADMIN'));
    assert.ok(supList.body.data.users.some((u) => u.role === 'STUDENT'));

    // GET /users/:id RBAC
    const stuSelf = await httpJson(baseUrl, '/api/v1/users/u-student-1', { token: student1Token() });
    assert.equal(stuSelf.status, 200);
    const stuOther = await httpJson(baseUrl, '/api/v1/users/u-student-2', { token: student1Token() });
    assert.equal(stuOther.status, 403);
    const admSelf = await httpJson(baseUrl, '/api/v1/users/u-admin-1', { token: adminToken() });
    assert.equal(admSelf.status, 200);
    const admStudent = await httpJson(baseUrl, '/api/v1/users/u-student-1', { token: adminToken() });
    assert.equal(admStudent.status, 200);
    const admSuper = await httpJson(baseUrl, '/api/v1/users/u-super-1', { token: adminToken() });
    assert.equal(admSuper.status, 403);
    const missingUser = await httpJson(baseUrl, '/api/v1/users/no-such-user', { token: superToken() });
    assert.equal(missingUser.status, 404);

    // POST /users RBAC
    const stuCreate = await httpJson(baseUrl, '/api/v1/users', {
      method: 'POST',
      token: student1Token(),
      body: { name: 'X', email: 'x@edudrishti.edu', memberId: 'EDX1', branch: 'CSE', semester: 1 },
    });
    assert.equal(stuCreate.status, 403);

    const admCreateAdmin = await httpJson(baseUrl, '/api/v1/users', {
      method: 'POST',
      token: adminToken(),
      body: { name: 'Evil Admin', email: 'evil@edudrishti.edu', memberId: 'ADM-EVIL', role: 'ADMIN' },
    });
    assert.equal(admCreateAdmin.status, 403);

    const admCreateStu = await httpJson(baseUrl, '/api/v1/users', {
      method: 'POST',
      token: adminToken(),
      body: {
        name: 'New Student',
        email: 'newstu@edudrishti.edu',
        memberId: 'ED2026CSE055',
        branch: 'CSE',
        semester: 4,
      },
    });
    assert.equal(admCreateStu.status, 201);
    assert.equal(admCreateStu.body.data.user.role, 'STUDENT');

    const supCreateAdmin = await httpJson(baseUrl, '/api/v1/users', {
      method: 'POST',
      token: superToken(),
      body: {
        name: 'New Admin',
        email: 'newadm@edudrishti.edu',
        memberId: 'ADM-099',
        role: 'ADMIN',
      },
    });
    assert.equal(supCreateAdmin.status, 201);
    assert.equal(supCreateAdmin.body.data.user.role, 'ADMIN');

    // PATCH /users/:id/status: ADMIN cannot alter ADMIN or SUPER_ADMIN
    const admDeactSuper = await httpJson(baseUrl, '/api/v1/users/u-super-1/status', {
      method: 'PATCH',
      token: adminToken(),
      body: { status: 'DEACTIVATED' },
    });
    assert.equal(admDeactSuper.status, 403);

    // PATCH /users/:id/status: Last-Super-Admin 409
    const lastSuper = await httpJson(baseUrl, '/api/v1/users/u-super-1/status', {
      method: 'PATCH',
      token: superToken(),
      body: { status: 'DEACTIVATED' },
    });
    assert.equal(lastSuper.status, 409);
    assert.equal(lastSuper.body.code, 'LAST_SUPER_ADMIN_PROTECTED');

    // PATCH /users/:id/status: DEACTIVATED normalizes to INACTIVE
    const deactStu = await httpJson(baseUrl, '/api/v1/users/u-student-3/status', {
      method: 'PATCH',
      token: adminToken(),
      body: { status: 'DEACTIVATED' },
    });
    assert.equal(deactStu.status, 200);
    assert.equal(deactStu.body.data.user.status, 'INACTIVE');
  });

  test('DELETE /study-groups/:groupId/members/:userId enforces creator/admin RBAC & protects creator', async () => {
    // Re-activate student-3 for group test
    state.users.get('u-student-3').status = 'ACTIVE';

    // Non-creator student cannot remove another member -> 403
    const nonCreator = await httpJson(baseUrl, '/api/v1/study-groups/grp-1/members/u-student-3', {
      method: 'DELETE',
      token: student2Token(),
    });
    assert.equal(nonCreator.status, 403);

    // Cannot remove group creator -> 400
    const removeCreator = await httpJson(baseUrl, '/api/v1/study-groups/grp-1/members/u-student-1', {
      method: 'DELETE',
      token: student1Token(),
    });
    assert.equal(removeCreator.status, 400);

    // Creator can remove member via /study-groups
    const creatorRemove = await httpJson(baseUrl, '/api/v1/study-groups/grp-1/members/u-student-2', {
      method: 'DELETE',
      token: student1Token(),
    });
    assert.equal(creatorRemove.status, 200);
    assert.equal(creatorRemove.body.data.removed, true);

    // Removing missing membership -> 404
    const missingMember = await httpJson(baseUrl, '/api/v1/study-groups/grp-1/members/u-student-2', {
      method: 'DELETE',
      token: student1Token(),
    });
    assert.equal(missingMember.status, 404);

    // Admin can remove member via /groups alias
    const adminRemove = await httpJson(baseUrl, '/api/v1/groups/grp-1/members/u-student-3', {
      method: 'DELETE',
      token: adminToken(),
    });
    assert.equal(adminRemove.status, 200);
    assert.equal(adminRemove.body.data.removed, true);

    // Missing group -> 404
    const missingGroup = await httpJson(baseUrl, '/api/v1/study-groups/no-grp/members/u-student-2', {
      method: 'DELETE',
      token: adminToken(),
    });
    assert.equal(missingGroup.status, 404);
  });

  test('Peer matching /peer-matches alias & /peer/matches/:id RBAC', async () => {
    // List matches via /peer-matches
    const listRes = await httpJson(baseUrl, '/api/v1/peer-matches', { token: student1Token() });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.sent.length, 1);

    // GET /peer-matches/:id allowed for requester, candidate, SUPER_ADMIN
    const reqGet = await httpJson(baseUrl, '/api/v1/peer-matches/pmr-1', { token: student1Token() });
    assert.equal(reqGet.status, 200);
    const candGet = await httpJson(baseUrl, '/api/v1/peer-matches/pmr-1', { token: student2Token() });
    assert.equal(candGet.status, 200);
    const superGet = await httpJson(baseUrl, '/api/v1/peer-matches/pmr-1', { token: superToken() });
    assert.equal(superGet.status, 200);

    // Unrelated student -> 403
    const otherGet = await httpJson(baseUrl, '/api/v1/peer-matches/pmr-1', { token: student3Token() });
    assert.equal(otherGet.status, 403);

    // Same route works under /peer/matches/:id
    const peerGet = await httpJson(baseUrl, '/api/v1/peer/matches/pmr-1', { token: student1Token() });
    assert.equal(peerGet.status, 200);

    // Not found -> 404
    const notFound = await httpJson(baseUrl, '/api/v1/peer-matches/no-match', { token: student1Token() });
    assert.equal(notFound.status, 404);

    // Validation error on invalid POST /peer-matches -> 400
    const badPost = await httpJson(baseUrl, '/api/v1/peer-matches', {
      method: 'POST',
      token: student1Token(),
      body: {},
    });
    assert.equal(badPost.status, 400);

    // PATCH /peer-matches/:id/status delegates cleanly (cancel by requester)
    const cancelRes = await httpJson(baseUrl, '/api/v1/peer-matches/pmr-1/status', {
      method: 'PATCH',
      token: student1Token(),
      body: { action: 'Cancel' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.match.status, 'Cancelled');
  });

  test('GET /api/v1/resources/:id returns 200 with document summary or 404', async () => {
    const ok = await httpJson(baseUrl, '/api/v1/resources/res-1', { token: student1Token() });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.resource.id, 'res-1');
    assert.equal(ok.body.data.document.id, 'doc-res-1');

    const missing = await httpJson(baseUrl, '/api/v1/resources/no-res', { token: student1Token() });
    assert.equal(missing.status, 404);
  });

  test('GET /api/v1/notes alias matches /api/v1/notes-pool', async () => {
    const poolRes = await httpJson(baseUrl, '/api/v1/notes-pool', { token: student1Token() });
    const aliasRes = await httpJson(baseUrl, '/api/v1/notes', { token: student1Token() });
    assert.equal(poolRes.status, 200);
    assert.equal(aliasRes.status, 200);
    assert.deepEqual(aliasRes.body.data.notes, poolRes.body.data.notes);
  });

  test('Domain Lambda handlers route all Phase 4 endpoints cleanly', async () => {
    const authResp = await authIdentityLambda.handler(
      makeLambdaEvent('GET', '/api/v1/users', superToken())
    );
    assert.equal(authResp.statusCode, 200);

    const vaultResResp = await academicsVaultLambda.handler(
      makeLambdaEvent('GET', '/api/v1/resources/res-1', student1Token())
    );
    assert.equal(vaultResResp.statusCode, 200);

    const vaultNotesResp = await academicsVaultLambda.handler(
      makeLambdaEvent('GET', '/api/v1/notes', student1Token())
    );
    assert.equal(vaultNotesResp.statusCode, 200);

    const groupsResp = await groupsCollabLambda.handler(
      makeLambdaEvent('DELETE', '/api/v1/study-groups/grp-1/members/u-student-1', student1Token())
    );
    assert.equal(groupsResp.statusCode, 400); // creator cannot be removed

    const peerResp = await peerMatchingLambda.handler(
      makeLambdaEvent('GET', '/api/v1/peer-matches/pmr-1', student1Token())
    );
    assert.equal(peerResp.statusCode, 200);
  });
});
