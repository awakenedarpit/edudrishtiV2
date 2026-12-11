import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const { env } = require('../dist/src/config/env.js');
const { createApp } = require('../dist/src/app.js');
const { query, closePool } = require('../dist/src/db/pool.js');
const { signLocalToken } = require('../dist/src/middleware/auth.js');
const { createNotification } = require('../dist/src/services/common.js');
const {
  expireStalePendingMatchRequests,
} = require('../dist/src/services/peerConnectService.js');

const runId = randomUUID().slice(0, 8);

async function api(baseUrl, pathName, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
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

async function startHttpServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

/**
 * Computes the next future Monday UTC date string (YYYY-MM-DD) so session timestamps
 * always target an upcoming Monday in UTC/IST/EST tests.
 */
function getNextMondayDateParts() {
  const now = new Date();
  const day = now.getUTCDay();
  const daysUntilNextMon = ((1 - day + 7) % 7) || 7;
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilNextMon + 7)
  );
  return {
    year: target.getUTCFullYear(),
    month: target.getUTCMonth() + 1,
    day: target.getUTCDate(),
  };
}

function isoUtcAt(mondayParts, hour, minute = 0, dayOffset = 0) {
  return new Date(
    Date.UTC(mondayParts.year, mondayParts.month - 1, mondayParts.day + dayOffset, hour, minute, 0)
  ).toISOString();
}

describe('Smart Peer Connect Phase 2 — Lifecycle, Notifications, Collaborations & Sessions (20 Scenarios)', () => {
  let serverInstance;
  let baseUrl;

  const createdUserIds = [];
  const createdBranchIds = [];
  const createdSemesterIds = [];
  const createdSubjectIds = [];

  let studentA;
  let studentB;
  let studentC;
  let studentD;
  let adminUser;

  let testSubjectId;
  let testSubjectCode;
  let testSubjectName;

  const nextMon = getNextMondayDateParts();

  async function createTestUser({
    name,
    role = 'STUDENT',
    status = 'ACTIVE',
    branch = 'CSE',
    semester = 4,
  }) {
    const id = `test-p2-${role.toLowerCase()}-${runId}-${randomUUID().slice(0, 6)}`;
    const email = `${id}@edudrishti.test`;
    const memberId = `TP2${runId.toUpperCase()}${randomUUID().slice(0, 5).toUpperCase()}`;
    await query(
      `INSERT INTO users (
         id, email, member_id, name, avatar_initials, role, status, branch, semester
       )
       VALUES ($1, $2, $3, $4, 'P2', $5, $6, $7, $8)`,
      [id, email, memberId, name, role, status, branch, semester]
    );
    createdUserIds.push(id);
    const { token } = signLocalToken({ id, email, memberId, role });
    return { id, email, memberId, name, role, status, token };
  }

  before(async () => {
    assert.ok(env.DATABASE_URL, 'DATABASE_URL must be configured for live Neon tests.');
    serverInstance = await startHttpServer();
    baseUrl = serverInstance.baseUrl;

    const branchId = `br-p2-${runId}`;
    const semId = `sem-p2-${runId}`;
    testSubjectId = `sub-p2-${runId}`;
    testSubjectCode = `P2${runId.toUpperCase().slice(0, 5)}`;
    testSubjectName = `Distributed Systems P2 ${runId}`;

    await query(
      `INSERT INTO branches (id, code, name, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [branchId, `BP2${runId.toUpperCase().slice(0, 4)}`, `Test Branch P2 ${runId}`]
    );
    createdBranchIds.push(branchId);

    const usedSemRes = await query(`SELECT number FROM semesters`);
    const usedNums = new Set(usedSemRes.rows.map((r) => Number(r.number)));
    let semNum = 11;
    while (usedNums.has(semNum) && semNum > 1) {
      semNum -= 1;
    }

    if (!usedNums.has(semNum)) {
      await query(
        `INSERT INTO semesters (id, number, label, academic_year, is_available)
         VALUES ($1, $2, $3, '2026-27', TRUE)`,
        [semId, semNum, `Semester ${semNum}`]
      );
      createdSemesterIds.push(semId);
    }
    const semRowRes = await query(
      `SELECT id, number FROM semesters WHERE number = $1 LIMIT 1`,
      [semNum]
    );
    const actualSemId = semRowRes.rows[0].id;
    const actualSemNum = Number(semRowRes.rows[0].number);

    await query(
      `INSERT INTO subjects (id, code, name, branch_id, semester_id, semester_number, credits)
       VALUES ($1, $2, $3, $4, $5, $6, 4)`,
      [testSubjectId, testSubjectCode, testSubjectName, branchId, actualSemId, actualSemNum]
    );
    createdSubjectIds.push(testSubjectId);

    studentA = await createTestUser({ name: `Alice P2 ${runId}` });
    studentB = await createTestUser({ name: `Bob P2 ${runId}` });
    studentC = await createTestUser({ name: `Charlie P2 ${runId}` });
    studentD = await createTestUser({ name: `Diana P2 ${runId}` });
    adminUser = await createTestUser({ name: `Admin P2 ${runId}`, role: 'ADMIN' });

    // Student A: Asia/Kolkata Mon 18:00-21:00 IST => 12:30-15:30 UTC
    const profileA = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentA.token,
      body: {
        discoverable: true,
        currentKnowledgeLevel: 'Beginner',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Consistency', 'Raft'],
            maxTeachLevel: 'Intermediate',
            goals: ['Conceptual understanding'],
          },
        ],
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 18 * 60, endMinute: 21 * 60, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(profileA.status, 200);

    // Student B: America/New_York Mon 08:00-10:00 EST (in Dec: 13:00-15:00 UTC)
    // and Tue 08:00-10:00 EST (13:00-15:00 UTC)
    const profileB = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentB.token,
      body: {
        discoverable: true,
        currentKnowledgeLevel: 'Advanced',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Consistency', 'Raft', 'Paxos'],
            maxTeachLevel: 'Advanced',
            goals: ['Conceptual understanding', 'Practice'],
          },
        ],
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 8 * 60, endMinute: 10 * 60, timezone: 'America/New_York' },
          { dayOfWeek: 2, startMinute: 8 * 60, endMinute: 10 * 60, timezone: 'America/New_York' },
        ],
      },
    });
    assert.equal(profileB.status, 200);

    // Student C: UTC Mon 12:00-16:00 UTC
    const profileC = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentC.token,
      body: {
        discoverable: true,
        currentKnowledgeLevel: 'Advanced',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Consistency', 'Raft'],
            maxTeachLevel: 'Advanced',
            goals: ['Conceptual understanding', 'Practice'],
          },
        ],
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 12 * 60, endMinute: 16 * 60, timezone: 'UTC' },
        ],
      },
    });
    assert.equal(profileC.status, 200);

    // Student D: no declared availability slots (tests optional availability branch)
    const profileD = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentD.token,
      body: {
        discoverable: true,
        currentKnowledgeLevel: 'Intermediate',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Consistency'],
            maxTeachLevel: 'Intermediate',
            goals: ['Practice'],
          },
        ],
        availabilitySlots: [],
      },
    });
    assert.equal(profileD.status, 200);
  });

  after(async () => {
    try {
      if (serverInstance) {
        await serverInstance.close();
      }
      if (createdUserIds.length > 0) {
        await query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [createdUserIds]);
        await query(`DELETE FROM users WHERE id = ANY($1)`, [createdUserIds]);
      }
      if (createdSubjectIds.length > 0) {
        await query(`DELETE FROM subjects WHERE id = ANY($1)`, [createdSubjectIds]);
      }
      if (createdSemesterIds.length > 0) {
        await query(`DELETE FROM semesters WHERE id = ANY($1)`, [createdSemesterIds]);
      }
      if (createdBranchIds.length > 0) {
        await query(`DELETE FROM branches WHERE id = ANY($1)`, [createdBranchIds]);
      }
    } finally {
      await closePool();
    }
  });

  async function createLearningRequest(studentToken) {
    const res = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: studentToken,
      body: {
        subjectId: testSubjectId,
        selectedTopics: ['Consistency', 'Raft'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Beginner',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
      },
    });
    assert.equal(res.status, 201);
    return res.body.data.request;
  }

  test('Scenarios 1-5: Match create, duplicate guard, RBAC, Decline, Cancel + cancelled count & notifications', async () => {
    const req1 = await createLearningRequest(studentA.token);

    // Scenario 1: Create match request -> expiresAt ~7d, MATCH_REQUEST_RECEIVED notification
    const matchRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: {
        learningRequestId: req1.id,
        candidateId: studentB.id,
        note: 'Study Raft consensus',
      },
    });
    assert.equal(matchRes.status, 201);
    const match1 = matchRes.body.data.match;
    assert.equal(match1.status, 'Pending');
    assert.ok(match1.expiresAt);
    assert.equal(match1.learningGoal, 'Conceptual understanding');
    assert.equal(match1.learningFormat, 'Online');
    const daysToExpiry =
      (Date.parse(match1.expiresAt) - Date.now()) / (1000 * 60 * 60 * 24);
    assert.ok(daysToExpiry > 6.5 && daysToExpiry <= 7.1);

    const notifB = await api(
      baseUrl,
      '/api/v1/notifications?type=MATCH_REQUEST_RECEIVED',
      { token: studentB.token }
    );
    assert.equal(notifB.status, 200);
    const recvNotif = notifB.body.data.items.find(
      (n) => n.relatedEntityId === match1.id
    );
    assert.ok(recvNotif, 'Candidate B must receive MATCH_REQUEST_RECEIVED');
    assert.equal(
      recvNotif.actionPath,
      `/student/peer-connect?tab=requests&matchId=${match1.id}`
    );

    // Scenario 2: Duplicate pending match returns 409
    const dupRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: req1.id, candidateId: studentB.id },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body.code, 'DUPLICATE_MATCH_REQUEST');

    // Scenario 3: Authorization guards on PATCH /matches/:id
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/matches/${match1.id}`, {
          method: 'PATCH',
          token: studentA.token,
          body: { action: 'Decline' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/matches/${match1.id}`, {
          method: 'PATCH',
          token: studentB.token,
          body: { action: 'Cancel' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/matches/${match1.id}`, {
          method: 'PATCH',
          token: studentC.token,
          body: { action: 'Accept' },
        })
      ).status,
      403
    );

    // Scenario 4: Decline emits MATCH_REQUEST_DECLINED to requester
    const decRes = await api(baseUrl, `/api/v1/peer/matches/${match1.id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: { action: 'Decline' },
    });
    assert.equal(decRes.status, 200);
    assert.equal(decRes.body.data.match.status, 'Declined');

    const notifA = await api(
      baseUrl,
      '/api/v1/notifications?type=MATCH_REQUEST_DECLINED',
      { token: studentA.token }
    );
    assert.ok(
      notifA.body.data.items.some((n) => n.relatedEntityId === match1.id),
      'Requester A must receive MATCH_REQUEST_DECLINED'
    );

    // Scenario 5: Cancel increments declined_or_cancelled_count & emits MATCH_REQUEST_CANCELLED
    const match2Res = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: req1.id, candidateId: studentB.id },
    });
    assert.equal(match2Res.status, 201);
    const match2Id = match2Res.body.data.match.id;

    const beforeCancelProfile = await query(
      `SELECT declined_or_cancelled_count FROM peer_learning_profiles WHERE user_id = $1`,
      [studentA.id]
    );
    const prevCancelCount = Number(
      beforeCancelProfile.rows[0]?.declined_or_cancelled_count ?? 0
    );

    const cancelRes = await api(baseUrl, `/api/v1/peer/matches/${match2Id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { action: 'Cancel' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.match.status, 'Cancelled');

    const afterCancelProfile = await query(
      `SELECT declined_or_cancelled_count FROM peer_learning_profiles WHERE user_id = $1`,
      [studentA.id]
    );
    assert.equal(
      Number(afterCancelProfile.rows[0].declined_or_cancelled_count),
      prevCancelCount + 1
    );

    const notifBCancel = await api(
      baseUrl,
      '/api/v1/notifications?type=MATCH_REQUEST_CANCELLED',
      { token: studentB.token }
    );
    assert.ok(
      notifBCancel.body.data.items.some((n) => n.relatedEntityId === match2Id)
    );
  });

  test('Scenarios 6-10: Lazy match expiry, dedup idempotency, notification pagination/ownership/privacy', async () => {
    const reqExp = await createLearningRequest(studentA.token);
    const mExp1 = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentA.token,
        body: { learningRequestId: reqExp.id, candidateId: studentB.id },
      })
    ).body.data.match;
    const mExp2 = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentA.token,
        body: { learningRequestId: reqExp.id, candidateId: studentC.id },
      })
    ).body.data.match;

    // Backdate both expires_at to the past
    await query(
      `UPDATE peer_match_requests
       SET expires_at = NOW() - INTERVAL '2 hours'
       WHERE id = ANY($1::text[])`,
      [[mExp1.id, mExp2.id]]
    );

    // Scenario 6a: Responding to an expired match returns 409 MATCH_REQUEST_EXPIRED and commits Expired status
    const acceptExpired = await api(baseUrl, `/api/v1/peer/matches/${mExp1.id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: { action: 'Accept' },
    });
    assert.equal(acceptExpired.status, 409);
    assert.equal(acceptExpired.body.code, 'MATCH_REQUEST_EXPIRED');

    // Scenario 6b: listMyPeerMatches lazily expires stale requests and includes expiresAt
    const overviewA = await api(baseUrl, '/api/v1/peer/matches', {
      token: studentA.token,
    });
    assert.equal(overviewA.status, 200);
    const row1 = overviewA.body.data.sent.find((m) => m.id === mExp1.id);
    const row2 = overviewA.body.data.sent.find((m) => m.id === mExp2.id);
    assert.equal(row1?.status, 'Expired');
    assert.equal(row2?.status, 'Expired');
    assert.ok(row1?.expiresAt);
    assert.equal('email' in row1, false);
    assert.equal('memberId' in row1, false);

    // Scenario 8: Dedup idempotency (calling expireStalePendingMatchRequests + createNotification with same dedupKey)
    const expCallAgain = await expireStalePendingMatchRequests(undefined, [studentA.id]);
    assert.equal(expCallAgain.length, 0);

    const dedupKey = `test-dedup-${runId}`;
    const n1 = await createNotification({
      userId: studentD.id,
      type: 'MATCH_REQUEST_EXPIRED',
      title: 'Dedup Test',
      description: 'First call',
      dedupKey,
      metadata: { email: 'secret@leak.test', token: 'secret-tok', safeKey: 'ok' },
    });
    const n2 = await createNotification({
      userId: studentD.id,
      type: 'MATCH_REQUEST_EXPIRED',
      title: 'Dedup Test',
      description: 'Second call',
      dedupKey,
    });
    assert.equal(n1, n2);

    const dedupDbCount = await query(
      `SELECT COUNT(*)::int AS cnt FROM notifications WHERE user_id = $1 AND dedup_key = $2`,
      [studentD.id, dedupKey]
    );
    assert.equal(dedupDbCount.rows[0].cnt, 1);

    // Scenario 9 & 10: Notifications pagination, unread-count, filter, privacy sanitization, ownership (403/404), read-all & delete
    const unreadBefore = await api(baseUrl, '/api/v1/notifications/unread-count', {
      token: studentD.token,
    });
    assert.equal(unreadBefore.status, 200);
    assert.ok(unreadBefore.body.data.unreadCount >= 1);

    const listD = await api(
      baseUrl,
      '/api/v1/notifications?page=1&limit=10&isRead=false',
      { token: studentD.token }
    );
    assert.equal(listD.status, 200);
    assert.ok(listD.body.data.pagination.total >= 1);
    const dItem = listD.body.data.items.find((i) => i.id === n1);
    assert.ok(dItem);
    // Sensitive keys stripped from metadata
    assert.equal('email' in dItem.metadata, false);
    assert.equal('token' in dItem.metadata, false);
    assert.equal(dItem.metadata.safeKey, 'ok');

    // Ownership checks: Student A cannot read or delete Student D's notification (403)
    const otherRead = await api(baseUrl, `/api/v1/notifications/${n1}/read`, {
      method: 'PATCH',
      token: studentA.token,
    });
    assert.equal(otherRead.status, 403);
    const otherDel = await api(baseUrl, `/api/v1/notifications/${n1}`, {
      method: 'DELETE',
      token: studentA.token,
    });
    assert.equal(otherDel.status, 403);

    // Nonexistent notification -> 404
    const missingRead = await api(
      baseUrl,
      '/api/v1/notifications/notif-does-not-exist/read',
      { method: 'PATCH', token: studentD.token }
    );
    assert.equal(missingRead.status, 404);

    // Mark owned notification read -> unread count drops
    const markOne = await api(baseUrl, `/api/v1/notifications/${n1}/read`, {
      method: 'PATCH',
      token: studentD.token,
    });
    assert.equal(markOne.status, 200);
    assert.equal(markOne.body.data.notification.isRead, true);
    assert.ok(markOne.body.data.notification.readAt);

    // Read-all on Student A
    const readAllA = await api(baseUrl, '/api/v1/notifications/read-all', {
      method: 'PATCH',
      token: studentA.token,
    });
    assert.equal(readAllA.status, 200);
    const unreadAfterA = await api(baseUrl, '/api/v1/notifications/unread-count', {
      token: studentA.token,
    });
    assert.equal(unreadAfterA.body.data.unreadCount, 0);

    // Delete owned notification on Student D
    const delD = await api(baseUrl, `/api/v1/notifications/${n1}`, {
      method: 'DELETE',
      token: studentD.token,
    });
    assert.equal(delD.status, 200);
    assert.equal(delD.body.data.deleted, true);
  });

  test('Scenarios 7, 11-18: Collaboration activation, auth, status transitions, sessions, cross-TZ availability, overlap, concurrency, feedback & reliability', async () => {
    // Student A sends match requests to B and C for a fresh request
    const reqCollab = await createLearningRequest(studentA.token);
    const mB = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentA.token,
        body: { learningRequestId: reqCollab.id, candidateId: studentB.id },
      })
    ).body.data.match;
    const mC = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentA.token,
        body: { learningRequestId: reqCollab.id, candidateId: studentC.id },
      })
    ).body.data.match;

    // Scenario 7: Accept creates 1:1 collaboration, expires competing match, emits MATCH_REQUEST_ACCEPTED + COLLABORATION_ACTIVATED
    const acceptB = await api(baseUrl, `/api/v1/peer/matches/${mB.id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: { action: 'Accept' },
    });
    assert.equal(acceptB.status, 200);
    assert.equal(acceptB.body.data.match.status, 'Accepted');

    // Verify competing match to C expired
    const overviewAfterAccept = await api(baseUrl, '/api/v1/peer/matches', {
      token: studentA.token,
    });
    const mCAfter = overviewAfterAccept.body.data.sent.find((m) => m.id === mC.id);
    assert.equal(mCAfter?.status, 'Expired');

    // Verify COLLABORATION_ACTIVATED notifications for BOTH A and B
    const [notifsA, notifsB] = await Promise.all([
      api(baseUrl, '/api/v1/notifications?type=COLLABORATION_ACTIVATED', {
        token: studentA.token,
      }),
      api(baseUrl, '/api/v1/notifications?type=COLLABORATION_ACTIVATED', {
        token: studentB.token,
      }),
    ]);
    assert.ok(notifsA.body.data.items.length >= 1);
    assert.ok(notifsB.body.data.items.length >= 1);

    // Scenario 11: List collaborations + privacy check + unauthorized access (403)
    const collabsA = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: studentA.token,
    });
    assert.equal(collabsA.status, 200);
    const collabAB = collabsA.body.data.collaborations.find(
      (c) => c.matchRequestId === mB.id
    );
    assert.ok(collabAB, 'Collaboration must exist for accepted match');
    assert.equal(collabAB.status, 'Active');
    assert.equal('email' in collabAB.peer, false);
    assert.equal('memberId' in collabAB.peer, false);
    assert.equal('availabilitySlots' in collabAB.peer, false);

    // Unrelated Student C cannot view or mutate collaboration AB (403)
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}`, {
          token: studentC.token,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}`, {
          method: 'PATCH',
          token: studentC.token,
          body: { status: 'Paused' },
        })
      ).status,
      403
    );

    // Scenario 12a: Pause collaboration prevents session proposal, then Resume to Active
    const pauseRes = await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { status: 'Paused' },
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.data.collaboration.status, 'Paused');

    const pausedSessionAttempt = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/sessions`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          title: 'Paused Session Attempt',
          startAt: isoUtcAt(nextMon, 13, 0),
          endAt: isoUtcAt(nextMon, 14, 0),
          timezone: 'UTC',
          format: 'Online',
        },
      }
    );
    assert.equal(pausedSessionAttempt.status, 409);

    const resumeRes = await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: { status: 'Active' },
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.body.data.collaboration.status, 'Active');

    // Scenario 13: Session validation & cross-timezone availability check
    // Invalid endAt <= startAt -> 400
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}/sessions`, {
          method: 'POST',
          token: studentA.token,
          body: {
            title: 'Bad Window',
            startAt: isoUtcAt(nextMon, 14, 0),
            endAt: isoUtcAt(nextMon, 13, 0),
            timezone: 'UTC',
            format: 'Online',
          },
        })
      ).status,
      400
    );

    // Invalid IANA timezone -> 400
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}/sessions`, {
          method: 'POST',
          token: studentA.token,
          body: {
            title: 'Bad TZ',
            startAt: isoUtcAt(nextMon, 13, 0),
            endAt: isoUtcAt(nextMon, 14, 0),
            timezone: 'Mars/Phobos',
            format: 'Online',
          },
        })
      ).status,
      400
    );

    // Mon 12:30-13:30 UTC is inside A's IST slot (18:00-19:00 IST) but outside B's EST slot (07:30-08:30 EST; B starts at 08:00 EST = 13:00 UTC)
    const availMismatch = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/sessions`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          title: 'Outside B Availability',
          startAt: isoUtcAt(nextMon, 12, 30),
          endAt: isoUtcAt(nextMon, 13, 30),
          timezone: 'Asia/Kolkata',
          format: 'Online',
        },
      }
    );
    assert.equal(availMismatch.status, 409);
    assert.equal(availMismatch.body.code, 'AVAILABILITY_MISMATCH');
    assert.equal(
      /America\/New_York|08:00|480/.test(availMismatch.body.error),
      false,
      'Error message must NEVER leak the other participant schedule'
    );

    // Mon 13:00-14:00 UTC fits BOTH A (18:30-19:30 IST) and B (08:00-09:00 EST)
    const propRes = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/sessions`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          title: 'Raft Leader Election Deep Dive',
          subjectTopic: 'Raft',
          startAt: isoUtcAt(nextMon, 13, 0),
          endAt: isoUtcAt(nextMon, 14, 0),
          timezone: 'Asia/Kolkata',
          format: 'Online',
          locationOrLink: 'https://meet.example.com/raft-1',
        },
      }
    );
    assert.equal(propRes.status, 201);
    const session1 = propRes.body.data.session;
    assert.equal(session1.status, 'Proposed');

    // Scenario 14: Proposer A cannot self-confirm or self-decline (403); unrelated C gets 403
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
          method: 'PATCH',
          token: studentA.token,
          body: { action: 'Confirm' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
          method: 'PATCH',
          token: studentA.token,
          body: { action: 'Decline' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
          method: 'PATCH',
          token: studentC.token,
          body: { action: 'Confirm' },
        })
      ).status,
      403
    );

    // Scenario 16a: Concurrent Confirm on the SAME session -> [200, 409]
    const [conf1, conf2] = await Promise.all([
      api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Confirm' },
      }),
      api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Confirm' },
      }),
    ]);
    assert.deepEqual([conf1.status, conf2.status].sort((a, b) => a - b), [200, 409]);

    const confirmedNotifA = await api(
      baseUrl,
      '/api/v1/notifications?type=SESSION_CONFIRMED',
      { token: studentA.token }
    );
    assert.ok(
      confirmedNotifA.body.data.items.some((n) => n.relatedEntityId === session1.id)
    );

    // Scenario 15 & 16b: Create second collaboration (Student C -> Student B) to test overlap & concurrent Confirm across collaborations
    const reqCB = await createLearningRequest(studentC.token);
    const mCB = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentC.token,
        body: { learningRequestId: reqCB.id, candidateId: studentB.id },
      })
    ).body.data.match;
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/matches/${mCB.id}`, {
          method: 'PATCH',
          token: studentB.token,
          body: { action: 'Accept' },
        })
      ).status,
      200
    );
    const collabsC = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: studentC.token,
    });
    const collabCB = collabsC.body.data.collaborations.find(
      (c) => c.matchRequestId === mCB.id
    );
    assert.ok(collabCB);

    // Proposing overlapping Mon 13:30-14:30 UTC in collabCB fails with 409 SESSION_OVERLAP_CONFLICT because B has Confirmed session1 (13:00-14:00)
    const overlapProp = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabCB.id}/sessions`,
      {
        method: 'POST',
        token: studentC.token,
        body: {
          title: 'Overlapping Session',
          startAt: isoUtcAt(nextMon, 13, 30),
          endAt: isoUtcAt(nextMon, 14, 30),
          timezone: 'UTC',
          format: 'Online',
        },
      }
    );
    assert.equal(overlapProp.status, 409);
    assert.equal(overlapProp.body.code, 'SESSION_OVERLAP_CONFLICT');

    // Back-to-back Mon 14:00-15:00 UTC in collabCB succeeds (201)
    const backToBackProp = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabCB.id}/sessions`,
      {
        method: 'POST',
        token: studentC.token,
        body: {
          title: 'Back To Back Session',
          startAt: isoUtcAt(nextMon, 14, 0),
          endAt: isoUtcAt(nextMon, 15, 0),
          timezone: 'UTC',
          format: 'Online',
        },
      }
    );
    assert.equal(backToBackProp.status, 201);
    const sBackToBack = backToBackProp.body.data.session;

    // Also test concurrent Confirm race on two different Proposed sessions sharing Student B at Mon 14:00-15:00 UTC!
    const propAB2 = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/sessions`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          title: 'Competing 14:00 Session AB',
          startAt: isoUtcAt(nextMon, 14, 0),
          endAt: isoUtcAt(nextMon, 15, 0),
          timezone: 'UTC',
          format: 'Online',
        },
      }
    );
    assert.equal(propAB2.status, 201);
    const sAB2 = propAB2.body.data.session;

    const [raceS1, raceS2] = await Promise.all([
      api(baseUrl, `/api/v1/peer/sessions/${sBackToBack.id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Confirm' },
      }),
      api(baseUrl, `/api/v1/peer/sessions/${sAB2.id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Confirm' },
      }),
    ]);
    assert.deepEqual([raceS1.status, raceS2.status].sort((a, b) => a - b), [200, 409]);

    // Scenario 17: Reschedule, Confirm rescheduled, Complete, Cancel, Decline
    // Cleanly test Reschedule on session1 (Confirmed -> Reschedule Requested by B -> Confirmed by A -> Completed)
    const reschRes = await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: {
        action: 'Reschedule',
        startAt: isoUtcAt(nextMon, 13, 0),
        endAt: isoUtcAt(nextMon, 13, 45),
        timezone: 'America/New_York',
        note: 'Shortening to 45 mins',
      },
    });
    assert.equal(reschRes.status, 200);
    assert.equal(reschRes.body.data.session.status, 'Reschedule Requested');
    assert.equal(reschRes.body.data.session.proposedBy, studentB.id);

    // B cannot confirm their own reschedule request
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
          method: 'PATCH',
          token: studentB.token,
          body: { action: 'Confirm' },
        })
      ).status,
      403
    );

    // A confirms B's rescheduled slot
    const confResch = await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { action: 'Confirm' },
    });
    assert.equal(confResch.status, 200);
    assert.equal(confResch.body.data.session.status, 'Confirmed');

    // Complete session1
    const compSess = await api(baseUrl, `/api/v1/peer/sessions/${session1.id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { action: 'Complete' },
    });
    assert.equal(compSess.status, 200);
    assert.equal(compSess.body.data.session.status, 'Completed');
    assert.ok(compSess.body.data.session.completedAt);

    // Cancel whichever of sAB2/sBackToBack is still Proposed, and verify Decline on a fresh session
    const sToCancel = raceS1.status === 200 ? sAB2.id : sBackToBack.id;
    const cancelActorToken = raceS1.status === 200 ? studentA.token : studentC.token;
    const cancelSess = await api(baseUrl, `/api/v1/peer/sessions/${sToCancel}`, {
      method: 'PATCH',
      token: cancelActorToken,
      body: { action: 'Cancel', note: 'No longer needed' },
    });
    assert.equal(cancelSess.status, 200);
    assert.equal(cancelSess.body.data.session.status, 'Cancelled');

    // Verify feedback rejected BEFORE collaboration is Completed (409)
    const earlyFeedback = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/feedback`,
      {
        method: 'POST',
        token: studentA.token,
        body: { rating: 5, attended: true, comment: 'Too early' },
      }
    );
    assert.equal(earlyFeedback.status, 409);

    // Scenario 12b & 18: Complete collaboration AB -> increments completed_collaborations -> submit feedback -> reliability score -> duplicate blocked -> terminal transition blocked
    const completeCollab = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}`,
      {
        method: 'PATCH',
        token: studentA.token,
        body: { status: 'Completed' },
      }
    );
    assert.equal(completeCollab.status, 200);
    assert.equal(completeCollab.body.data.collaboration.status, 'Completed');
    assert.ok(completeCollab.body.data.collaboration.completedAt);

    // Cannot transition Completed -> Active
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAB.id}`, {
          method: 'PATCH',
          token: studentA.token,
          body: { status: 'Active' },
        })
      ).status,
      409
    );

    const fbA = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/feedback`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          rating: 5,
          attended: true,
          helpfulnessTags: ['Clear explanations', 'Punctual'],
          comment: 'Great Raft walkthrough!',
        },
      }
    );
    assert.equal(fbA.status, 201);
    assert.equal(fbA.body.data.feedback.revieweeId, studentB.id);

    // Duplicate feedback from Student A blocked (409)
    const dupFbA = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/feedback`,
      {
        method: 'POST',
        token: studentA.token,
        body: { rating: 4, attended: true },
      }
    );
    assert.equal(dupFbA.status, 409);

    // Student B submits feedback for Student A (rating 4, attended false => 4*18 + 0 = 72)
    const fbB = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAB.id}/feedback`,
      {
        method: 'POST',
        token: studentB.token,
        body: { rating: 4, attended: false, comment: 'Missed one session' },
      }
    );
    assert.equal(fbB.status, 201);

    const relScores = await query(
      `SELECT user_id, reliability_score, completed_collaborations
       FROM peer_learning_profiles
       WHERE user_id = ANY($1::text[])`,
      [[studentA.id, studentB.id]]
    );
    const profA = relScores.rows.find((r) => r.user_id === studentA.id);
    const profB = relScores.rows.find((r) => r.user_id === studentB.id);
    assert.equal(Number(profB.reliability_score), 100);
    assert.equal(Number(profA.reliability_score), 72);
    assert.ok(Number(profA.completed_collaborations) >= 1);
    assert.ok(Number(profB.completed_collaborations) >= 1);

    const fbNotifB = await api(
      baseUrl,
      '/api/v1/notifications?type=FEEDBACK_RECEIVED',
      { token: studentB.token }
    );
    assert.ok(
      fbNotifB.body.data.items.some((n) => n.relatedEntityId === collabAB.id)
    );
  });

  test('Scenario 19 & 20: Optional-availability participant & deactivated student handling', async () => {
    // Student A creates request and sends matches to Student D (no slots) and Student C
    const reqD = await createLearningRequest(studentA.token);
    const mD = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentA.token,
        body: { learningRequestId: reqD.id, candidateId: studentD.id },
      })
    ).body.data.match;
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/matches/${mD.id}`, {
          method: 'PATCH',
          token: studentD.token,
          body: { action: 'Accept' },
        })
      ).status,
      200
    );

    const collabAD = (
      await api(baseUrl, '/api/v1/peer/collaborations', { token: studentA.token })
    ).body.data.collaborations.find((c) => c.matchRequestId === mD.id);
    assert.ok(collabAD);

    // Student D has 0 slots so any time inside A's Monday 18:00-21:00 IST (12:30-15:30 UTC) succeeds
    const propAD = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${collabAD.id}/sessions`,
      {
        method: 'POST',
        token: studentA.token,
        body: {
          title: 'Optional Availability Partner Session',
          startAt: isoUtcAt(nextMon, 12, 30),
          endAt: isoUtcAt(nextMon, 13, 0),
          timezone: 'Asia/Kolkata',
          format: 'Online',
        },
      }
    );
    assert.equal(propAD.status, 201);

    // Student D declines that session
    const declineAD = await api(
      baseUrl,
      `/api/v1/peer/sessions/${propAD.body.data.session.id}`,
      {
        method: 'PATCH',
        token: studentD.token,
        body: { action: 'Decline' },
      }
    );
    assert.equal(declineAD.status, 200);
    assert.equal(declineAD.body.data.session.status, 'Declined');

    // Now test Deactivated Student handling:
    // Create a pending match from Student C -> Student D, then deactivate Student C
    const reqC2 = await createLearningRequest(studentC.token);
    const mCD = (
      await api(baseUrl, '/api/v1/peer/matches', {
        method: 'POST',
        token: studentC.token,
        body: { learningRequestId: reqC2.id, candidateId: studentD.id },
      })
    ).body.data.match;

    await query(`UPDATE users SET status = 'INACTIVE' WHERE id = $1`, [studentC.id]);

    // Deactivated Student C gets 403 ACCOUNT_DEACTIVATED on any API call
    const deactCall = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: studentC.token,
    });
    assert.equal(deactCall.status, 403);
    assert.equal(deactCall.body.code, 'ACCOUNT_DEACTIVATED');

    // Active Student D cannot accept pending match from deactivated requester C (409 STALE_RECOMMENDATION)
    const acceptFromInactive = await api(baseUrl, `/api/v1/peer/matches/${mCD.id}`, {
      method: 'PATCH',
      token: studentD.token,
      body: { action: 'Accept' },
    });
    assert.equal(acceptFromInactive.status, 409);
    assert.equal(acceptFromInactive.body.code, 'STALE_RECOMMENDATION');

    // Active Student B cannot propose a session in existing collaboration with deactivated Student C (409 PARTICIPANT_INACTIVE)
    const collabsB = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: studentB.token,
    });
    const activeCollabBC = collabsB.body.data.collaborations.find(
      (c) =>
        (c.requesterId === studentC.id || c.candidateId === studentC.id) &&
        c.status === 'Active'
    );
    assert.ok(activeCollabBC);

    const sessionWithInactive = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${activeCollabBC.id}/sessions`,
      {
        method: 'POST',
        token: studentB.token,
        body: {
          title: 'Session With Deactivated Peer',
          startAt: isoUtcAt(nextMon, 13, 0, 1), // Tuesday 13:00-14:00 UTC
          endAt: isoUtcAt(nextMon, 14, 0, 1),
          timezone: 'America/New_York',
          format: 'Online',
        },
      }
    );
    assert.equal(sessionWithInactive.status, 409);
    assert.equal(sessionWithInactive.body.code, 'PARTICIPANT_INACTIVE');

    // Admin cannot create collaborations/sessions (403 FORBIDDEN_ROLE)
    assert.equal(
      (
        await api(baseUrl, `/api/v1/peer/collaborations/${collabAD.id}/sessions`, {
          method: 'POST',
          token: adminUser.token,
          body: {
            title: 'Admin Attempt',
            startAt: isoUtcAt(nextMon, 12, 30),
            endAt: isoUtcAt(nextMon, 13, 0),
            timezone: 'UTC',
            format: 'Online',
          },
        })
      ).status,
      403
    );
  });
});
