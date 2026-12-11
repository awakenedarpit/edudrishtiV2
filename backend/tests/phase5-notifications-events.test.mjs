import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, beforeEach, describe, test } from 'node:test';

const require = createRequire(import.meta.url);

// Deterministic offline test environment BEFORE loading app/env modules
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'development';
process.env.DATABASE_URL = 'postgresql://offline:offline@127.0.0.1:5432/edudrishti_p5_offline';
process.env.LOCAL_JWT_SECRET = 'phase5-offline-test-jwt-secret-min-32-chars!!';
process.env.SES_ENABLED = 'false';
process.env.SES_SENDER_EMAIL = '';
process.env.NOTIFICATIONS_EVENT_MODE = 'local';
process.env.EVENTBRIDGE_BUS_NAME = '';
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
          subjects: ['DBMS'],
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
          is_tutor: true,
          notifications_enabled: true,
          email_digest_enabled: false,
          created_by: null,
          last_login_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
    ]),
    notifications: new Map(),
    notificationPreferences: new Map(),
    processedEvents: new Map(),
    seq: 1,
  };
}

let state = createState();
let forceNotificationInsertError = false;

function handleSql(text, params = []) {
  const sql = text.replace(/\s+/g, ' ').trim();

  // Health check
  if (/^SELECT 1/i.test(sql)) {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }

  // Auth middleware user lookup (cognito_sub OR id)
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

  // Auth middleware revoked token check
  if (/FROM revoked_tokens/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }

  // Update users.email_digest_enabled mirror
  if (/^UPDATE users SET email_digest_enabled = \$2/i.test(sql)) {
    const user = state.users.get(params[0]);
    if (!user) return { rows: [], rowCount: 0 };
    user.email_digest_enabled = Boolean(params[1]);
    user.updated_at = new Date().toISOString();
    return { rows: [], rowCount: 1 };
  }

  // notification_preferences SELECT
  if (/FROM notification_preferences WHERE user_id = \$1/i.test(sql)) {
    const pref = state.notificationPreferences.get(params[0]);
    return { rows: pref ? [{ ...pref }] : [], rowCount: pref ? 1 : 0 };
  }

  // notification_preferences UPSERT
  if (/^INSERT INTO notification_preferences/i.test(sql)) {
    const [
      userId,
      peerMatchingEnabled,
      studyGroupsEnabled,
      tutoringEnabled,
      resourcesEnabled,
      emailEnabled,
    ] = params;
    const row = {
      user_id: userId,
      peer_matching_enabled: Boolean(peerMatchingEnabled),
      study_groups_enabled: Boolean(studyGroupsEnabled),
      tutoring_enabled: Boolean(tutoringEnabled),
      resources_enabled: Boolean(resourcesEnabled),
      email_enabled: Boolean(emailEnabled),
      updated_at: new Date().toISOString(),
    };
    state.notificationPreferences.set(userId, row);
    return { rows: [{ ...row }], rowCount: 1 };
  }

  // processed_events INSERT ON CONFLICT DO NOTHING
  if (/^INSERT INTO processed_events/i.test(sql)) {
    const [eventId, eventType, source, metadataJson] = params;
    if (state.processedEvents.has(eventId)) {
      return { rows: [], rowCount: 0 };
    }
    const row = {
      event_id: eventId,
      event_type: eventType,
      source: source || 'edudrishti.api',
      status: 'PROCESSING',
      attempts: 1,
      last_error: null,
      processed_at: new Date().toISOString(),
      metadata: typeof metadataJson === 'string' ? JSON.parse(metadataJson) : metadataJson ?? {},
    };
    state.processedEvents.set(eventId, row);
    return { rows: [{ event_id: eventId }], rowCount: 1 };
  }

  // processed_events reclaim FAILED row
  if (/^UPDATE processed_events SET status = 'PROCESSING'/i.test(sql)) {
    const row = state.processedEvents.get(params[0]);
    if (!row || row.status !== 'FAILED') {
      return { rows: [], rowCount: 0 };
    }
    row.status = 'PROCESSING';
    row.attempts += 1;
    row.last_error = null;
    row.processed_at = new Date().toISOString();
    return { rows: [{ event_id: row.event_id }], rowCount: 1 };
  }

  // processed_events mark PROCESSED
  if (/^UPDATE processed_events SET status = 'PROCESSED'/i.test(sql)) {
    const row = state.processedEvents.get(params[0]);
    if (!row) return { rows: [], rowCount: 0 };
    row.status = 'PROCESSED';
    row.last_error = null;
    row.processed_at = new Date().toISOString();
    return { rows: [], rowCount: 1 };
  }

  // processed_events mark FAILED
  if (/^UPDATE processed_events SET status = 'FAILED'/i.test(sql)) {
    const row = state.processedEvents.get(params[0]);
    if (!row) return { rows: [], rowCount: 0 };
    row.status = 'FAILED';
    row.last_error = params[1];
    row.processed_at = new Date().toISOString();
    return { rows: [], rowCount: 1 };
  }

  // notifications INSERT
  if (/^INSERT INTO notifications/i.test(sql)) {
    if (forceNotificationInsertError) {
      throw new Error('Simulated transient DB write error');
    }
    const [
      id,
      userId,
      type,
      title,
      description,
      message,
      relatedEntityType,
      relatedEntityId,
      dedupKey,
      actionPath,
      metadataJson,
    ] = params;

    if (dedupKey) {
      for (const existing of state.notifications.values()) {
        if (existing.user_id === userId && existing.dedup_key === dedupKey) {
          return { rows: [], rowCount: 0 };
        }
      }
    }

    const row = {
      id,
      user_id: userId,
      type,
      title,
      description,
      message: message ?? description,
      related_entity_type: relatedEntityType,
      related_entity_id: relatedEntityId,
      dedup_key: dedupKey,
      action_path: actionPath,
      is_read: false,
      read_at: null,
      metadata: typeof metadataJson === 'string' ? JSON.parse(metadataJson) : metadataJson ?? {},
      created_at: new Date(Date.now() + state.seq++).toISOString(),
    };
    state.notifications.set(id, row);
    return { rows: [{ id }], rowCount: 1 };
  }

  // notifications SELECT by dedup_key
  if (/SELECT id FROM notifications WHERE user_id = \$1 AND dedup_key = \$2/i.test(sql)) {
    for (const existing of state.notifications.values()) {
      if (existing.user_id === params[0] && existing.dedup_key === params[1]) {
        return { rows: [{ id: existing.id }], rowCount: 1 };
      }
    }
    return { rows: [], rowCount: 0 };
  }

  // notifications ownership check
  if (/SELECT user_id FROM notifications WHERE id = \$1/i.test(sql)) {
    const row = state.notifications.get(params[0]);
    return { rows: row ? [{ user_id: row.user_id }] : [], rowCount: row ? 1 : 0 };
  }

  // notifications COUNT unread
  if (/SELECT COUNT\(\*\)::TEXT AS count FROM notifications WHERE user_id = \$1 AND is_read = FALSE/i.test(sql)) {
    let count = 0;
    for (const row of state.notifications.values()) {
      if (row.user_id === params[0] && !row.is_read) count += 1;
    }
    return { rows: [{ count: String(count) }], rowCount: 1 };
  }

  // notifications list or total count
  if (/FROM notifications WHERE /i.test(sql) && (/ORDER BY created_at DESC/i.test(sql) || /SELECT COUNT/i.test(sql))) {
    const userId = params[0];
    let rows = Array.from(state.notifications.values()).filter((r) => r.user_id === userId);
    if (/is_read = TRUE/i.test(sql)) {
      rows = rows.filter((r) => r.is_read);
    } else if (/is_read = FALSE/i.test(sql)) {
      rows = rows.filter((r) => !r.is_read);
    }
    const typeMatch = sql.match(/type = \$(\d+)/i);
    if (typeMatch) {
      const idx = Number.parseInt(typeMatch[1], 10) - 1;
      rows = rows.filter((r) => r.type === params[idx]);
    }

    if (/SELECT COUNT/i.test(sql)) {
      return { rows: [{ count: String(rows.length) }], rowCount: 1 };
    }

    rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const limit = Number(params[params.length - 2] ?? 20);
    const offset = Number(params[params.length - 1] ?? 0);
    const paged = rows.slice(offset, offset + limit).map((r) => ({ ...r }));
    return { rows: paged, rowCount: paged.length };
  }

  // notifications mark one read
  if (/^UPDATE notifications SET is_read = TRUE.*WHERE id = \$1 AND user_id = \$2/i.test(sql)) {
    const row = state.notifications.get(params[0]);
    if (!row || row.user_id !== params[1]) return { rows: [], rowCount: 0 };
    row.is_read = true;
    row.read_at = row.read_at ?? new Date().toISOString();
    return { rows: [{ ...row }], rowCount: 1 };
  }

  // notifications mark all read
  if (/^UPDATE notifications SET is_read = TRUE.*WHERE user_id = \$1 AND is_read = FALSE/i.test(sql)) {
    let updated = 0;
    for (const row of state.notifications.values()) {
      if (row.user_id === params[0] && !row.is_read) {
        row.is_read = true;
        row.read_at = row.read_at ?? new Date().toISOString();
        updated += 1;
      }
    }
    return { rows: [], rowCount: updated };
  }

  // notifications delete
  if (/^DELETE FROM notifications WHERE id = \$1 AND user_id = \$2/i.test(sql)) {
    const row = state.notifications.get(params[0]);
    if (!row || row.user_id !== params[1]) return { rows: [], rowCount: 0 };
    state.notifications.delete(params[0]);
    return { rows: [{ id: params[0] }], rowCount: 1 };
  }

  throw new Error(`Unhandled SQL in Phase 5 mock pool: ${sql}`);
}

class MockPool {
  on() {
    return this;
  }
  async query(text, params) {
    return handleSql(text, params);
  }
  async connect() {
    return {
      on() {},
      release() {},
      async query(text, params) {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(text.trim())) {
          return { rows: [], rowCount: 0 };
        }
        return handleSql(text, params);
      },
    };
  }
  async end() {}
}

pg.Pool = MockPool;

// Load compiled backend modules AFTER installing mock Pool
const { env } = require('../dist/src/config/env');
const { createApp } = require('../dist/src/app');
const { signLocalToken } = require('../dist/src/middleware/auth');
const { closePool } = require('../dist/src/db/pool');
const { createNotification } = require('../dist/src/services/common');
const {
  sendNotificationEmail,
  setSesClientForTests,
  setEmailBackoffMsForTests,
} = require('../dist/src/services/emailService');
const { processNotificationEvent } = require('../dist/src/events/handlers');
const { dispatchNotificationEvent } = require('../dist/src/events/dispatcher');
const { handler: sqsHandler } = require('../dist/src/lambda/notificationProcessorHandler');

let server;
let baseUrl;
let student1Token;
let student2Token;

async function apiRequest(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

before(async () => {
  setEmailBackoffMsForTests(0);
  const app = createApp();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  student1Token = signLocalToken({
    id: 'u-student-1',
    email: 'student1@edudrishti.edu',
    memberId: 'ED2026CSE001',
    role: 'STUDENT',
  }).token;
  student2Token = signLocalToken({
    id: 'u-student-2',
    email: 'student2@edudrishti.edu',
    memberId: 'ED2026CSE002',
    role: 'STUDENT',
  }).token;
});

beforeEach(() => {
  state = createState();
  forceNotificationInsertError = false;
  setSesClientForTests(null);
  env.SES_ENABLED = false;
  env.SES_SENDER_EMAIL = '';
  env.NOTIFICATIONS_EVENT_MODE = 'local';
  env.EVENTBRIDGE_BUS_NAME = '';
});

after(async () => {
  setSesClientForTests(null);
  setEmailBackoffMsForTests(null);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closePool();
  pg.Pool = OriginalPool;
});

describe('Phase 5: Notifications REST API & isolation', () => {
  test('creation, retrieval, pagination, unread count, mark read, mark all read, delete, and isolation', async () => {
    const n1 = await createNotification({
      userId: 'u-student-1',
      type: 'PEER_MATCH_REQUEST',
      title: 'Match 1',
      message: 'First match',
      dedupKey: 'k1',
    });
    const n2 = await createNotification({
      userId: 'u-student-1',
      type: 'TUTORING_REQUEST',
      title: 'Tutoring 1',
      message: 'First tutoring',
      dedupKey: 'k2',
    });
    const nOther = await createNotification({
      userId: 'u-student-2',
      type: 'RESOURCE_PUBLISHED',
      title: 'Other user notification',
      message: 'Private to student 2',
      dedupKey: 'k3',
    });

    // Pagination
    const page1 = await apiRequest('/api/v1/notifications?page=1&limit=1', {
      token: student1Token,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.json.data.items.length, 1);
    assert.equal(page1.json.data.pagination.total, 2);
    assert.equal(page1.json.data.pagination.totalPages, 2);
    assert.equal(page1.json.data.unreadCount, 2);

    // Unread count
    const unread = await apiRequest('/api/v1/notifications/unread-count', {
      token: student1Token,
    });
    assert.equal(unread.status, 200);
    assert.equal(unread.json.data.unreadCount, 2);

    // Isolation: student1 cannot mark or delete student2's notification
    const crossRead = await apiRequest(`/api/v1/notifications/${nOther}/read`, {
      method: 'PATCH',
      token: student1Token,
    });
    assert.equal(crossRead.status, 403);

    const crossDelete = await apiRequest(`/api/v1/notifications/${nOther}`, {
      method: 'DELETE',
      token: student1Token,
    });
    assert.equal(crossDelete.status, 403);

    // Missing notification -> 404
    const missing = await apiRequest('/api/v1/notifications/non-existent-id/read', {
      method: 'PATCH',
      token: student1Token,
    });
    assert.equal(missing.status, 404);

    // Mark single read
    const readOne = await apiRequest(`/api/v1/notifications/${n1}/read`, {
      method: 'PATCH',
      token: student1Token,
    });
    assert.equal(readOne.status, 200);
    assert.equal(readOne.json.data.notification.isRead, true);

    // Mark all read
    const readAll = await apiRequest('/api/v1/notifications/read-all', {
      method: 'PATCH',
      token: student1Token,
    });
    assert.equal(readAll.status, 200);
    assert.equal(readAll.json.data.updatedCount, 1);

    const afterReadAll = await apiRequest('/api/v1/notifications/unread-count', {
      token: student1Token,
    });
    assert.equal(afterReadAll.json.data.unreadCount, 0);

    // Delete own notification
    const del = await apiRequest(`/api/v1/notifications/${n2}`, {
      method: 'DELETE',
      token: student1Token,
    });
    assert.equal(del.status, 200);
    assert.equal(del.json.data.deleted, true);
  });
});

describe('Phase 5: Notification Preferences API', () => {
  test('GET defaults, PATCH partial update mirrors users.email_digest_enabled, rejects invalid payloads', async () => {
    // Route ordering check: /preferences must NOT match /:id
    const initial = await apiRequest('/api/v1/notifications/preferences', {
      token: student1Token,
    });
    assert.equal(initial.status, 200);
    assert.deepEqual(
      {
        peerMatchingEnabled: initial.json.data.preferences.peerMatchingEnabled,
        studyGroupsEnabled: initial.json.data.preferences.studyGroupsEnabled,
        tutoringEnabled: initial.json.data.preferences.tutoringEnabled,
        resourcesEnabled: initial.json.data.preferences.resourcesEnabled,
        emailEnabled: initial.json.data.preferences.emailEnabled,
      },
      {
        peerMatchingEnabled: true,
        studyGroupsEnabled: true,
        tutoringEnabled: true,
        resourcesEnabled: true,
        emailEnabled: false,
      }
    );

    // Partial update
    const updated = await apiRequest('/api/v1/notifications/preferences', {
      method: 'PATCH',
      token: student1Token,
      body: { peerMatchingEnabled: false, emailEnabled: true },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.data.preferences.peerMatchingEnabled, false);
    assert.equal(updated.json.data.preferences.studyGroupsEnabled, true);
    assert.equal(updated.json.data.preferences.emailEnabled, true);
    assert.equal(state.users.get('u-student-1').email_digest_enabled, true);

    // Empty body -> 400
    const emptyPatch = await apiRequest('/api/v1/notifications/preferences', {
      method: 'PATCH',
      token: student1Token,
      body: {},
    });
    assert.equal(emptyPatch.status, 400);

    // Wrong field type -> 400
    const badType = await apiRequest('/api/v1/notifications/preferences', {
      method: 'PATCH',
      token: student1Token,
      body: { emailEnabled: 'yes' },
    });
    assert.equal(badType.status, 400);

    // Unknown field -> 400
    const unknownField = await apiRequest('/api/v1/notifications/preferences', {
      method: 'PATCH',
      token: student1Token,
      body: { unknownToggle: true },
    });
    assert.equal(unknownField.status, 400);
  });
});

describe('Phase 5: Event-Driven Processing & Preference Gating', () => {
  test('processes all 6 domain event types and enforces duplicate idempotency', async () => {
    const events = [
      {
        eventId: 'evt-pm-created-1',
        eventType: 'PeerMatchCreated',
        recipientUserId: 'u-student-1',
        actorName: 'Aarav',
        matchId: 'm-1',
        subject: 'DBMS',
      },
      {
        eventId: 'evt-pm-updated-1',
        eventType: 'PeerMatchUpdated',
        recipientUserId: 'u-student-1',
        matchId: 'm-1',
        status: 'Accepted',
        subject: 'DBMS',
      },
      {
        eventId: 'evt-sg-invite-1',
        eventType: 'StudyGroupInvitationCreated',
        recipientUserId: 'u-student-1',
        actorName: 'Priya',
        groupId: 'g-1',
        groupName: 'OS Exam Prep',
      },
      {
        eventId: 'evt-sg-joined-1',
        eventType: 'StudyGroupMemberJoined',
        recipientUserId: 'u-student-1',
        groupId: 'g-1',
        groupName: 'OS Exam Prep',
        memberName: 'Rohan',
      },
      {
        eventId: 'evt-tutor-req-1',
        eventType: 'TutoringRequestCreated',
        recipientUserId: 'u-student-2',
        actorName: 'Student One',
        requestId: 'tr-1',
        subject: 'Operating Systems',
        topic: 'Deadlocks',
      },
      {
        eventId: 'evt-resource-pub-1',
        eventType: 'ResourcePublished',
        recipientUserId: 'u-student-1',
        resourceId: 'res-1',
        title: 'DBMS Normalization Cheatsheet',
        subject: 'DBMS',
      },
    ];

    for (const evt of events) {
      const outcome = await processNotificationEvent(evt);
      assert.equal(outcome.status, 'PROCESSED');
      assert.equal(outcome.inAppSkipped, false);
      assert.ok(outcome.notificationId);
    }

    assert.equal(state.notifications.size, 6);

    // Duplicate event skipped cleanly
    const dup = await processNotificationEvent(events[0]);
    assert.equal(dup.status, 'DUPLICATE_SKIPPED');
    assert.equal(state.notifications.size, 6);
  });

  test('skips optional categories when disabled but ALWAYS delivers essential events', async () => {
    state.notificationPreferences.set('u-student-1', {
      user_id: 'u-student-1',
      peer_matching_enabled: false,
      study_groups_enabled: false,
      tutoring_enabled: false,
      resources_enabled: false,
      email_enabled: false,
      updated_at: new Date().toISOString(),
    });

    const sentCommands = [];
    env.SES_ENABLED = true;
    env.SES_SENDER_EMAIL = 'noreply@edudrishti.edu';
    setSesClientForTests({
      async send(cmd) {
        sentCommands.push(cmd);
        return { MessageId: 'mock-msg-essential' };
      },
    });

    // Optional event should be skipped (no in-app, no email)
    const optionalOutcome = await processNotificationEvent({
      eventId: 'evt-opt-skip-1',
      eventType: 'PeerMatchCreated',
      recipientUserId: 'u-student-1',
      matchId: 'm-skip',
    });
    assert.equal(optionalOutcome.status, 'PROCESSED');
    assert.equal(optionalOutcome.inAppSkipped, true);
    assert.equal(optionalOutcome.emailAttempted, false);
    assert.equal(state.notifications.size, 0);
    assert.equal(sentCommands.length, 0);

    // Essential AccountStatusChanged ALWAYS delivers in-app and email
    const accountOutcome = await processNotificationEvent({
      eventId: 'evt-acct-1',
      eventType: 'AccountStatusChanged',
      recipientUserId: 'u-student-1',
      status: 'SUSPENDED',
      reason: 'Policy review',
    });
    assert.equal(accountOutcome.status, 'PROCESSED');
    assert.equal(accountOutcome.inAppSkipped, false);
    assert.equal(accountOutcome.emailDelivered, true);

    // Essential AdminAnnouncement ALWAYS delivers in-app and email
    const announcementOutcome = await processNotificationEvent({
      eventId: 'evt-ann-1',
      eventType: 'AdminAnnouncement',
      recipientUserId: 'u-student-1',
      announcementId: 'ann-1',
      title: 'Scheduled Maintenance',
      message: 'Portal maintenance window starts at 02:00 UTC.',
    });
    assert.equal(announcementOutcome.status, 'PROCESSED');
    assert.equal(announcementOutcome.inAppSkipped, false);
    assert.equal(announcementOutcome.emailDelivered, true);

    assert.equal(state.notifications.size, 2);
    assert.equal(sentCommands.length, 2);
  });

  test('EventBridge dispatcher returns structured payload without calling AWS', () => {
    env.NOTIFICATIONS_EVENT_MODE = 'eventbridge';
    env.EVENTBRIDGE_BUS_NAME = 'edudrishti-dev-bus';

    const result = dispatchNotificationEvent({
      eventId: 'evt-eb-1',
      eventType: 'ResourcePublished',
      recipientUserId: 'u-student-1',
      resourceId: 'res-99',
      title: 'Graph Algorithms Notes',
    });

    assert.equal(result.mode, 'eventbridge');
    assert.equal(result.queued, true);
    assert.equal(result.eventBridgeEntry.EventBusName, 'edudrishti-dev-bus');
    assert.equal(result.eventBridgeEntry.DetailType, 'ResourcePublished');
  });
});

describe('Phase 5: Amazon SES Email Service & SQS Lambda Handler', () => {
  test('simulates send when disabled, delivers with mock client, and retries transient failures', async () => {
    // Simulated when SES_ENABLED=false
    const simulated = await sendNotificationEmail({
      to: 'student1@edudrishti.edu',
      category: 'peer_matching',
      subject: 'Test',
      title: 'Hello',
      body: 'Body',
    });
    assert.equal(simulated.delivered, false);
    assert.equal(simulated.simulated, true);
    assert.equal(simulated.reason, 'SES_DISABLED_OR_UNCONFIGURED');

    // Retry on transient error then succeed
    env.SES_ENABLED = true;
    env.SES_SENDER_EMAIL = 'noreply@edudrishti.edu';
    let calls = 0;
    setSesClientForTests({
      async send() {
        calls += 1;
        if (calls === 1) {
          const err = new Error('Throttling');
          err.name = 'ThrottlingException';
          throw err;
        }
        return { MessageId: 'ses-msg-retry-ok' };
      },
    });

    const delivered = await sendNotificationEmail({
      to: 'student1@edudrishti.edu',
      category: 'study_groups',
      subject: 'Retry test',
      title: 'Group Invite',
      body: 'Join our <study> group',
      actionPath: '/study-groups/g-1',
    });
    assert.equal(delivered.delivered, true);
    assert.equal(delivered.simulated, false);
    assert.equal(delivered.messageId, 'ses-msg-retry-ok');
    assert.equal(delivered.attempts, 2);
    assert.equal(calls, 2);
  });

  test('SQS handler supports EventBridge envelope, direct JSON, retries, and batchItemFailures', async () => {
    const sqsEvent = {
      Records: [
        {
          messageId: 'msg-ok-envelope',
          body: JSON.stringify({
            id: 'evt-sqs-env-1',
            source: 'edudrishti.api',
            'detail-type': 'ResourcePublished',
            detail: {
              recipientUserId: 'u-student-1',
              resourceId: 'res-sqs-1',
              title: 'SQS Guide',
            },
          }),
        },
        {
          messageId: 'msg-ok-dup',
          body: JSON.stringify({
            eventId: 'evt-sqs-env-1',
            eventType: 'ResourcePublished',
            recipientUserId: 'u-student-1',
            resourceId: 'res-sqs-1',
            title: 'SQS Guide',
          }),
        },
        {
          messageId: 'msg-bad-json',
          body: '{not-valid-json',
        },
      ],
    };

    const res = await sqsHandler(sqsEvent);
    assert.deepEqual(res, {
      batchItemFailures: [{ itemIdentifier: 'msg-bad-json' }],
    });
    assert.equal(state.notifications.size, 1);

    // Retry behavior on a FAILED processed_events row
    forceNotificationInsertError = true;
    const failRes = await sqsHandler({
      Records: [
        {
          messageId: 'msg-transient-db',
          body: JSON.stringify({
            eventId: 'evt-sqs-retry-1',
            eventType: 'PeerMatchCreated',
            recipientUserId: 'u-student-1',
            matchId: 'm-retry',
          }),
        },
      ],
    });
    assert.deepEqual(failRes, {
      batchItemFailures: [{ itemIdentifier: 'msg-transient-db' }],
    });
    assert.equal(state.processedEvents.get('evt-sqs-retry-1').status, 'FAILED');

    forceNotificationInsertError = false;
    const retryRes = await sqsHandler({
      Records: [
        {
          messageId: 'msg-transient-db',
          body: JSON.stringify({
            eventId: 'evt-sqs-retry-1',
            eventType: 'PeerMatchCreated',
            recipientUserId: 'u-student-1',
            matchId: 'm-retry',
          }),
        },
      ],
    });
    assert.deepEqual(retryRes, { batchItemFailures: [] });
    assert.equal(state.processedEvents.get('evt-sqs-retry-1').status, 'PROCESSED');
    assert.equal(state.processedEvents.get('evt-sqs-retry-1').attempts, 2);
  });
});
