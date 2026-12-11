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

describe('Unified Learning Opportunities & Peer-to-Teach Integration (15 Scenarios)', () => {
  let serverInstance;
  let baseUrl;

  const createdUserIds = [];
  const createdBranchIds = [];
  const createdSemesterIds = [];
  const createdSubjectIds = [];
  const createdTopicIds = [];

  let teacherA;
  let learnerB;
  let learnerC;
  let studentD;
  let studentE;
  let mutualF;

  let subjectDsaId;
  let subjectDsaCode;
  let subjectDsaName;

  let subjectMathId;
  let subjectMathCode;
  let subjectMathName;

  let subjectProgId;
  let subjectProgCode;
  let subjectProgName;

  let topicDpId;
  let topicGraphsId;
  let topicMathId;
  let topicProgId;

  async function createTestUser({
    name,
    role = 'STUDENT',
    status = 'ACTIVE',
    branch = 'CSE',
    semester = 4,
  }) {
    const id = `test-uni-${role.toLowerCase()}-${runId}-${randomUUID().slice(0, 6)}`;
    const email = `${id}@edudrishti.test`;
    const memberId = `TUNI${runId.toUpperCase()}${randomUUID().slice(0, 5).toUpperCase()}`;
    await query(
      `INSERT INTO users (
         id, email, member_id, name, avatar_initials, role, status, branch, semester
       )
       VALUES ($1, $2, $3, $4, 'UN', $5, $6, $7, $8)`,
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

    const branchId = `br-uni-${runId}`;
    const branchCode = `BUNI${runId.toUpperCase().slice(0, 4)}`;
    await query(
      `INSERT INTO branches (id, code, name, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [branchId, branchCode, `Unified Test Branch ${runId}`]
    );
    createdBranchIds.push(branchId);

    const usedSemRes = await query(`SELECT number FROM semesters`);
    const usedNums = new Set(usedSemRes.rows.map((r) => Number(r.number)));
    let semNum = 10;
    while (usedNums.has(semNum) && semNum > 1) {
      semNum -= 1;
    }
    const semId = `sem-uni-${runId}`;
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
    const activeSemId = semRowRes.rows[0].id;
    const activeSemNum = semRowRes.rows[0].number;

    subjectDsaId = `sub-uni-dsa-${runId}`;
    subjectDsaCode = `UDSA${runId.toUpperCase().slice(0, 4)}`;
    subjectDsaName = `Unified DSA ${runId}`;

    subjectMathId = `sub-uni-math-${runId}`;
    subjectMathCode = `UMTH${runId.toUpperCase().slice(0, 4)}`;
    subjectMathName = `Discrete Mathematics ${runId}`;

    subjectProgId = `sub-uni-prog-${runId}`;
    subjectProgCode = `UPRG${runId.toUpperCase().slice(0, 4)}`;
    subjectProgName = `Systems Programming ${runId}`;

    for (const [sid, scode, sname] of [
      [subjectDsaId, subjectDsaCode, subjectDsaName],
      [subjectMathId, subjectMathCode, subjectMathName],
      [subjectProgId, subjectProgCode, subjectProgName],
    ]) {
      await query(
        `INSERT INTO subjects (
           id, code, name, branch_id, semester_id, semester_number, credits
         )
         VALUES ($1, $2, $3, $4, $5, $6, 4)`,
        [sid, scode, sname, branchId, activeSemId, activeSemNum]
      );
      createdSubjectIds.push(sid);
    }

    topicDpId = `topic-uni-dp-${runId}`;
    topicGraphsId = `topic-uni-graphs-${runId}`;
    topicMathId = `topic-uni-math-${runId}`;
    topicProgId = `topic-uni-prog-${runId}`;

    for (const [tid, sid, slug, tname, clusterKey, aliases] of [
      [topicDpId, subjectDsaId, 'dynamic-programming', 'Dynamic Programming', 'dsa-algorithms', ['DP', 'Memoization']],
      [topicGraphsId, subjectDsaId, 'trees-graphs', 'Trees & Graphs', 'dsa-trees-graphs', ['Graphs', 'DFS', 'BFS', 'Binary Search Tree']],
      [topicMathId, subjectMathId, 'graph-theory-math', 'Graph Theory & Logic', 'math-discrete', ['Combinatorics', 'Propositional Logic']],
      [topicProgId, subjectProgId, 'rust-concurrency', 'Concurrency & Memory Safety', 'sys-prog', ['Threads', 'Mutex', 'Async']],
    ]) {
      await query(
        `INSERT INTO subject_topics (id, subject_id, slug, name, cluster_key, aliases)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [tid, sid, slug, tname, clusterKey, aliases]
      );
      createdTopicIds.push(tid);
    }

    teacherA = await createTestUser({ name: `Teacher A ${runId}`, branch: branchCode, semester: activeSemNum });
    learnerB = await createTestUser({ name: `Learner B ${runId}`, branch: branchCode, semester: activeSemNum });
    learnerC = await createTestUser({ name: `Learner C ${runId}`, branch: branchCode, semester: activeSemNum });
    studentD = await createTestUser({ name: `Student D ${runId}`, branch: branchCode, semester: activeSemNum });
    studentE = await createTestUser({ name: `Student E ${runId}`, branch: branchCode, semester: activeSemNum });
    mutualF = await createTestUser({ name: `Mutual F ${runId}`, branch: branchCode, semester: activeSemNum });

    // Configure shared availability & profiles cleanly
    const monEveningIst = [{ dayOfWeek: 1, startMinute: 18 * 60, endMinute: 20 * 60, timezone: 'Asia/Kolkata' }];
    const monOverlapUtc = [{ dayOfWeek: 1, startMinute: 12 * 60 + 30, endMinute: 14 * 60 + 30, timezone: 'UTC' }];
    const monNoOverlapIst = [{ dayOfWeek: 1, startMinute: 9 * 60, endMinute: 11 * 60, timezone: 'Asia/Kolkata' }];

    for (const [u, slots, extra] of [
      [teacherA, monEveningIst, { currentKnowledgeLevel: 'Advanced', maxActiveCollaborations: null }],
      [learnerB, monOverlapUtc, { currentKnowledgeLevel: 'Beginner', maxActiveCollaborations: null }],
      [learnerC, monEveningIst, { currentKnowledgeLevel: 'Intermediate', maxActiveCollaborations: null }],
      [studentD, monNoOverlapIst, { currentKnowledgeLevel: 'Beginner', maxActiveCollaborations: null }],
      [studentE, monEveningIst, { currentKnowledgeLevel: 'Beginner', maxActiveCollaborations: null }],
      [mutualF, monOverlapUtc, { currentKnowledgeLevel: 'Intermediate', maxActiveCollaborations: null }],
    ]) {
      const res = await api(baseUrl, '/api/v1/peer/profile', {
        method: 'PUT',
        token: u.token,
        body: {
          discoverable: true,
          isAvailable: true,
          learningIntro: `Profile for ${u.name}`,
          currentKnowledgeLevel: extra.currentKnowledgeLevel,
          preferredLearningMethods: ['Step-by-step explanations', 'Practical learning'],
          languages: ['English'],
          preferredFormats: ['Online'],
          availabilitySlots: slots,
          maxActiveCollaborations: extra.maxActiveCollaborations,
        },
      });
      assert.equal(res.status, 200);
    }
  });

  after(async () => {
    try {
      if (createdUserIds.length > 0) {
        // Delete in leaf-to-root order so multi-path FK cascades on matching_results never deadlock or collide.
        await query(
          `DELETE FROM peer_collaboration_feedback WHERE reviewer_id = ANY($1::text[]) OR reviewee_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM peer_collaboration_sessions WHERE proposed_by = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM peer_collaborations WHERE requester_id = ANY($1::text[]) OR candidate_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM peer_match_requests WHERE requester_id = ANY($1::text[]) OR candidate_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM matching_results WHERE student_id = ANY($1::text[]) OR matched_student_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM learning_opportunities WHERE student_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(
          `DELETE FROM peer_learning_requests WHERE requester_id = ANY($1::text[])`,
          [createdUserIds]
        );
        await query(`DELETE FROM notifications WHERE user_id = ANY($1::text[])`, [createdUserIds]);
        await query(`DELETE FROM users WHERE id = ANY($1::text[])`, [createdUserIds]);
      }
      if (createdTopicIds.length > 0) {
        await query(`DELETE FROM subject_topics WHERE id = ANY($1::text[])`, [createdTopicIds]);
      }
      if (createdSubjectIds.length > 0) {
        await query(`DELETE FROM subjects WHERE id = ANY($1::text[])`, [createdSubjectIds]);
      }
      if (createdSemesterIds.length > 0) {
        await query(`DELETE FROM semesters WHERE id = ANY($1::text[])`, [createdSemesterIds]);
      }
      if (createdBranchIds.length > 0) {
        await query(`DELETE FROM branches WHERE id = ANY($1::text[])`, [createdBranchIds]);
      }
    } finally {
      if (serverInstance) {
        await serverInstance.close();
      }
      await closePool();
    }
  });

  test('Scenarios 1, 2, 3, 13, 14: One AVAILABLE_TO_TEACH recommended to multiple independent learners + independent lifecycles + exact topicIds + privacy + confirmation', async () => {
    // Verify GET /api/v1/learning-opportunities/topics works before /:id
    const topicsRes = await api(
      baseUrl,
      `/api/v1/learning-opportunities/topics?subjectId=${encodeURIComponent(subjectDsaId)}`,
      { token: teacherA.token }
    );
    assert.equal(topicsRes.status, 200);
    assert.ok(topicsRes.body.data.topics.some((t) => t.id === topicDpId));

    // Scenario 13 / Confirmation: Publishing ACTIVE without confirmed: true must fail 400 VALIDATION_ERROR
    const unconfirmedPub = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: teacherA.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        status: 'ACTIVE',
      },
    });
    assert.equal(unconfirmedPub.status, 400);
    assert.equal(unconfirmedPub.body.code, 'VALIDATION_ERROR');

    // Create as DRAFT when confirmed omitted, then publish via PATCH /status with confirmed: true
    const draftRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: teacherA.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        topicIds: [topicDpId, topicGraphsId],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Advanced',
        expertiseLevel: 'Advanced',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        description: 'Multi-learner DSA mentoring',
      },
    });
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.body.data.opportunity.status, 'DRAFT');
    const teachOppId = draftRes.body.data.opportunity.id;

    // Non-owner cannot view DRAFT (403) or modify (403)
    const nonOwnerDraft = await api(baseUrl, `/api/v1/learning-opportunities/${teachOppId}`, {
      token: learnerB.token,
    });
    assert.equal(nonOwnerDraft.status, 403);

    const nonOwnerEdit = await api(baseUrl, `/api/v1/learning-opportunities/${teachOppId}`, {
      method: 'PUT',
      token: learnerB.token,
      body: { description: 'Hijack attempt' },
    });
    assert.equal(nonOwnerEdit.status, 403);

    // Transition DRAFT -> ACTIVE without confirmed fails 400
    const unconfirmedActivate = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${teachOppId}/status`,
      {
        method: 'PATCH',
        token: teacherA.token,
        body: { status: 'ACTIVE' },
      }
    );
    assert.equal(unconfirmedActivate.status, 400);

    // Transition DRAFT -> ACTIVE with confirmed: true succeeds
    const activateRes = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${teachOppId}/status`,
      {
        method: 'PATCH',
        token: teacherA.token,
        body: { status: 'ACTIVE', confirmed: true },
      }
    );
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.body.data.opportunity.status, 'ACTIVE');
    assert.equal(activateRes.body.data.opportunity.maxCollaborations, null);

    // Non-owner discovery omits email, memberId, and raw availabilitySlots
    const discoverRes = await api(
      baseUrl,
      `/api/v1/learning-opportunities?type=AVAILABLE_TO_TEACH&mine=false&subjectId=${encodeURIComponent(subjectDsaId)}`,
      { token: learnerB.token }
    );
    assert.equal(discoverRes.status, 200);
    const discoveredA = discoverRes.body.data.items.find((o) => o.id === teachOppId);
    assert.ok(discoveredA, 'Learner B must discover Teacher A active opportunity');
    assert.equal('email' in discoveredA, false);
    assert.equal('memberId' in discoveredA, false);
    assert.equal('availabilitySlots' in discoveredA, false);

    // Scenario 1 & 2: Both Learner B and Learner C independently create LOOKING_TO_LEARN requests
    const reqBRes = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: learnerB.token,
      body: {
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        selectedTopics: ['Dynamic Programming'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Beginner',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(reqBRes.status, 201);
    const oppBId = reqBRes.body.data.opportunityId;
    const recBForA = reqBRes.body.data.recommendations.find(
      (r) => r.candidateId === teacherA.id && r.targetOpportunityId === teachOppId
    );
    assert.ok(recBForA, 'Learner B must receive Teacher A teaching opportunity');
    assert.equal(recBForA.recommendationType, 'DIRECT');
    assert.ok(recBForA.matchedTopics.includes('Dynamic Programming'));

    const reqCRes = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: learnerC.token,
      body: {
        subjectId: subjectDsaId,
        topicIds: [topicGraphsId],
        selectedTopics: ['Trees & Graphs'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Intermediate',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(reqCRes.status, 201);
    const oppCId = reqCRes.body.data.opportunityId;
    const recCForA = reqCRes.body.data.recommendations.find(
      (r) => r.candidateId === teacherA.id && r.targetOpportunityId === teachOppId
    );
    assert.ok(recCForA, 'Learner C must ALSO independently receive Teacher A teaching opportunity');

    // Learner B sends match request targeting Teacher A's opportunity
    const matchBRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: oppBId,
        targetOpportunityId: teachOppId,
        candidateId: teacherA.id,
        note: 'Learner B wants DP help',
      },
    });
    assert.equal(matchBRes.status, 201);
    const matchBId = matchBRes.body.data.match.id;

    // Scenario 12: Duplicate Pending match request returns 409
    const dupB = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: oppBId,
        targetOpportunityId: teachOppId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(dupB.status, 409);
    assert.equal(dupB.body.code, 'DUPLICATE_MATCH_REQUEST');

    // Learner C ALSO sends match request targeting the SAME teaching opportunity
    const matchCRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerC.token,
      body: {
        opportunityId: oppCId,
        targetOpportunityId: teachOppId,
        candidateId: teacherA.id,
        note: 'Learner C wants Graphs help',
      },
    });
    assert.equal(matchCRes.status, 201);
    const matchCId = matchCRes.body.data.match.id;

    // Teacher A checks GET /api/v1/peer/teaching-opportunities -> sees myOpportunities & interestedStudents
    const feedA = await api(baseUrl, '/api/v1/peer/teaching-opportunities', {
      token: teacherA.token,
    });
    assert.equal(feedA.status, 200);
    assert.ok(feedA.body.data.myOpportunities.some((o) => o.id === teachOppId));
    assert.ok(feedA.body.data.interestedStudents.some((s) => s.studentId === learnerB.id));
    assert.ok(feedA.body.data.interestedStudents.some((s) => s.studentId === learnerC.id));

    // Teacher A accepts Learner B's match -> teachOpp stays ACTIVE (unlimited) & Learner C's pending match stays Pending!
    const acceptB = await api(baseUrl, `/api/v1/peer/matches/${matchBId}`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { action: 'Accept' },
    });
    assert.equal(acceptB.status, 200);
    assert.equal(acceptB.body.data.match.status, 'Accepted');

    const teachOppAfterB = await api(baseUrl, `/api/v1/learning-opportunities/${teachOppId}`, {
      token: teacherA.token,
    });
    assert.equal(teachOppAfterB.body.data.opportunity.status, 'ACTIVE');
    assert.equal(teachOppAfterB.body.data.opportunity.activeCollaborationsCount, 1);

    // Teacher A ALSO accepts Learner C's match independently!
    const acceptC = await api(baseUrl, `/api/v1/peer/matches/${matchCId}`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { action: 'Accept' },
    });
    assert.equal(acceptC.status, 200);
    assert.equal(acceptC.body.data.match.status, 'Accepted');

    // Verify both collaborations exist independently
    const collabsA = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: teacherA.token,
    });
    assert.equal(collabsA.status, 200);
    assert.ok(collabsA.body.data.collaborations.some((c) => c.matchRequestId === matchBId));
    assert.ok(collabsA.body.data.collaborations.some((c) => c.matchRequestId === matchCId));

    // Close Teacher A's teaching opp after test so later scenarios start clean
    await api(baseUrl, `/api/v1/learning-opportunities/${teachOppId}/status`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { status: 'CANCELLED' },
    });
  });

  test('Scenarios 4, 5, 6, 7, 8, 9: Related topics, availability overlap vs non-overlap, PAUSED, EXPIRED, CANCELLED revalidation 409, and discoverable opt-out', async () => {
    // Teacher A publishes an active AVAILABLE_TO_TEACH on Trees & Graphs (topicIds: [topicGraphsId])
    const teachRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: teacherA.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        topicIds: [topicGraphsId],
        selectedTopics: ['Trees & Graphs', 'Binary Search Tree'],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Advanced',
        expertiseLevel: 'Advanced',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(teachRes.status, 201);
    const teachId = teachRes.body.data.opportunity.id;

    // Scenario 4 & 5: Learner B (related topic 'DFS' + timezone UTC overlap) vs Student D (same topic, NO availability overlap)
    const oppBRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityType: 'LOOKING_TO_LEARN',
        subjectId: subjectDsaId,
        selectedTopics: ['DFS'],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Beginner',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(oppBRes.status, 201);
    const oppBId = oppBRes.body.data.opportunity.id;
    const recB = oppBRes.body.data.recommendations.find(
      (r) => r.targetOpportunityId === teachId
    );
    assert.ok(recB, 'Scenario 4: Related topic DFS must match Binary Search Tree / Trees & Graphs');
    assert.ok(recB.relatedTopicsMatched.length > 0);
    assert.equal(recB.overlappingMinutes, 120);

    const oppDRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: studentD.token,
      body: {
        opportunityType: 'LOOKING_TO_LEARN',
        subjectId: subjectDsaId,
        selectedTopics: ['DFS'],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Beginner',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(oppDRes.status, 201);
    const recD = oppDRes.body.data.recommendations.find(
      (r) => r.targetOpportunityId === teachId
    );
    assert.ok(recD);
    assert.equal(recD.overlappingMinutes, 0, 'Scenario 5: Non-overlapping morning slot has 0 overlap');
    assert.ok(recB.score > recD.score, 'Scenario 5: Overlapping UTC schedule outranks non-overlapping schedule');

    // Scenario 9: Opportunity with discoverable: false is excluded from non-owner recommendations & GET /:id (403)
    const hiddenTeach = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: studentE.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        selectedTopics: ['DFS'],
        discoverable: false,
        confirmed: true,
      },
    });
    assert.equal(hiddenTeach.status, 201);
    const hiddenId = hiddenTeach.body.data.opportunity.id;

    const recsForB1 = await api(baseUrl, `/api/v1/learning-opportunities/${oppBId}/recommendations`, {
      token: learnerB.token,
    });
    assert.equal(recsForB1.status, 200);
    assert.equal(
      recsForB1.body.data.recommendations.some((r) => r.targetOpportunityId === hiddenId),
      false
    );
    const hiddenGet = await api(baseUrl, `/api/v1/learning-opportunities/${hiddenId}`, {
      token: learnerB.token,
    });
    assert.equal(hiddenGet.status, 403);

    // Scenario 6: Pausing Teacher A's opportunity excludes it from live recommendations
    const pauseRes = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${teachId}/status`,
      {
        method: 'PATCH',
        token: teacherA.token,
        body: { status: 'PAUSED' },
      }
    );
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.data.opportunity.status, 'PAUSED');

    const recsWhilePaused = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${oppBId}/recommendations`,
      { token: learnerB.token }
    );
    assert.equal(
      recsWhilePaused.body.data.recommendations.some((r) => r.targetOpportunityId === teachId),
      false
    );

    // Reactivate Teacher A's opportunity with confirmed: true
    const reactivateRes = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${teachId}/status`,
      {
        method: 'PATCH',
        token: teacherA.token,
        body: { status: 'ACTIVE', confirmed: true },
      }
    );
    assert.equal(reactivateRes.status, 200);

    // Scenario 7: Expired opportunity auto-expires lazily and is excluded from recommendations
    const expTeachRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: studentE.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        selectedTopics: ['DFS'],
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        confirmed: true,
      },
    });
    assert.equal(expTeachRes.status, 201);
    const expTeachId = expTeachRes.body.data.opportunity.id;

    // Force expiry timestamp into past to verify lazy auto-expiry
    await query(
      `UPDATE learning_opportunities SET expires_at = NOW() - INTERVAL '5 minutes' WHERE id = $1`,
      [expTeachId]
    );

    const recsAfterExpiry = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${oppBId}/recommendations`,
      { token: learnerB.token }
    );
    assert.equal(
      recsAfterExpiry.body.data.recommendations.some((r) => r.targetOpportunityId === expTeachId),
      false
    );
    const expOwnerRead = await api(baseUrl, `/api/v1/learning-opportunities/${expTeachId}`, {
      token: studentE.token,
    });
    assert.equal(expOwnerRead.body.data.opportunity.status, 'EXPIRED');

    // Cannot reactivate EXPIRED opportunity directly without fresh future expiresAt (409)
    const badReactivate = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${expTeachId}/status`,
      {
        method: 'PATCH',
        token: studentE.token,
        body: { status: 'ACTIVE', confirmed: true },
      }
    );
    assert.equal(badReactivate.status, 409);

    // Reactivating EXPIRED opportunity WITH fresh future expiresAt + confirmed: true succeeds
    const goodReactivate = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${expTeachId}/status`,
      {
        method: 'PATCH',
        token: studentE.token,
        body: {
          status: 'ACTIVE',
          confirmed: true,
          expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
        },
      }
    );
    assert.equal(goodReactivate.status, 200);
    assert.equal(goodReactivate.body.data.opportunity.status, 'ACTIVE');

    // Clean up reactivated opportunity
    await api(baseUrl, `/api/v1/learning-opportunities/${expTeachId}/status`, {
      method: 'PATCH',
      token: studentE.token,
      body: { status: 'CANCELLED' },
    });

    // Scenario 8: Teaching opportunity cancelled AFTER recommendation -> match creation & match accept revalidation fail 409!
    // First send a match request while teachId is ACTIVE
    const preCancelMatch = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: oppBId,
        targetOpportunityId: teachId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(preCancelMatch.status, 201);
    const preCancelMatchId = preCancelMatch.body.data.match.id;

    // Now Teacher A withdraws/cancels teachId
    const cancelTeach = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${teachId}/status`,
      {
        method: 'PATCH',
        token: teacherA.token,
        body: { status: 'CANCELLED' },
      }
    );
    assert.equal(cancelTeach.status, 200);

    // Trying to Accept that match fails 409
    const staleAccept = await api(baseUrl, `/api/v1/peer/matches/${preCancelMatchId}`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { action: 'Accept' },
    });
    assert.equal(staleAccept.status, 409);

    // Trying to POST a new match targeting cancelled teachId also fails 409
    const staleCreate = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: oppBId,
        targetOpportunityId: teachId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(staleCreate.status, 409);

    // Clean up open opps from this test
    await api(baseUrl, `/api/v1/learning-opportunities/${oppBId}/status`, {
      method: 'PATCH',
      token: learnerB.token,
      body: { status: 'CANCELLED' },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${oppDRes.body.data.opportunity.id}/status`, {
      method: 'PATCH',
      token: studentD.token,
      body: { status: 'CANCELLED' },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${hiddenId}/status`, {
      method: 'PATCH',
      token: studentE.token,
      body: { status: 'CANCELLED' },
    });
  });

  test('Scenario 10: Reciprocal MUTUAL_LEARNING (Math <-> Programming) returns RECIPROCAL without auto-accept', async () => {
    // Student E wants to learn Programming and can teach Math
    const oppERes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: studentE.token,
      body: {
        opportunityType: 'MUTUAL_LEARNING',
        subjectId: subjectProgId,
        topicIds: [topicProgId],
        selectedTopics: ['Concurrency & Memory Safety'],
        reverseSubjectId: subjectMathId,
        reverseTopicIds: [topicMathId],
        reverseTopics: ['Graph Theory & Logic'],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Intermediate',
        expertiseLevel: 'Advanced',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(oppERes.status, 201);
    const oppEId = oppERes.body.data.opportunity.id;

    // Mutual F wants to learn Math and can teach Programming
    const oppFRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: mutualF.token,
      body: {
        opportunityType: 'MUTUAL_LEARNING',
        subjectId: subjectMathId,
        topicIds: [topicMathId],
        selectedTopics: ['Graph Theory & Logic'],
        reverseSubjectId: subjectProgId,
        reverseTopicIds: [topicProgId],
        reverseTopics: ['Concurrency & Memory Safety'],
        learningGoal: 'Conceptual understanding',
        currentKnowledgeLevel: 'Intermediate',
        expertiseLevel: 'Advanced',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        confirmed: true,
      },
    });
    assert.equal(oppFRes.status, 201);
    const oppFId = oppFRes.body.data.opportunity.id;

    // Fetch recommendations for Student E -> Mutual F must appear in reciprocalRecommendations!
    const recsE = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${oppEId}/recommendations`,
      { token: studentE.token }
    );
    assert.equal(recsE.status, 200);
    const recForF = recsE.body.data.reciprocalRecommendations.find(
      (r) => r.candidateId === mutualF.id && r.targetOpportunityId === oppFId
    );
    assert.ok(recForF, 'Must return Mutual F in reciprocalRecommendations');
    assert.equal(recForF.recommendationType, 'RECIPROCAL');
    assert.ok(recForF.forwardScore > 0);
    assert.ok(recForF.reverseScore > 0);
    assert.ok(recForF.reciprocalSummary.theyTeachYou.length > 0);
    assert.ok(recForF.reciprocalSummary.youTeachThem.length > 0);

    // Must NOT have auto-created any match request or collaboration without explicit consent
    const matchesEBefore = await api(baseUrl, '/api/v1/peer/matches', {
      token: studentE.token,
    });
    assert.equal(
      matchesEBefore.body.data.sent.some((m) => m.opportunityId === oppEId),
      false
    );

    // Explicit match request + explicit accept -> creates RECIPROCAL collaboration
    const matchRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentE.token,
      body: {
        opportunityId: oppEId,
        targetOpportunityId: oppFId,
        candidateId: mutualF.id,
        note: 'Reciprocal Math <-> Rust swap!',
      },
    });
    assert.equal(matchRes.status, 201);
    assert.equal(matchRes.body.data.match.status, 'Pending');

    const acceptRes = await api(
      baseUrl,
      `/api/v1/peer/matches/${matchRes.body.data.match.id}`,
      {
        method: 'PATCH',
        token: mutualF.token,
        body: { action: 'Accept' },
      }
    );
    assert.equal(acceptRes.status, 200);

    const collabsF = await api(baseUrl, '/api/v1/peer/collaborations', {
      token: mutualF.token,
    });
    const recipCollab = collabsF.body.data.collaborations.find(
      (c) => c.matchRequestId === matchRes.body.data.match.id
    );
    assert.ok(recipCollab);
    assert.equal(recipCollab.collaborationMode, 'RECIPROCAL');

    await api(baseUrl, `/api/v1/learning-opportunities/${oppEId}/status`, {
      method: 'PATCH',
      token: studentE.token,
      body: { status: 'CANCELLED' },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${oppFId}/status`, {
      method: 'PATCH',
      token: mutualF.token,
      body: { status: 'CANCELLED' },
    });
  });

  test('Scenario 11: Capacity restrictions (unlimited when null; blocks new match & marks FULFILLED when maxCollaborations reached)', async () => {
    // Teacher creates AVAILABLE_TO_TEACH with maxCollaborations: 1
    const limitedTeachRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: teacherA.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        maxCollaborations: 1,
        confirmed: true,
      },
    });
    assert.equal(limitedTeachRes.status, 201);
    const limitedId = limitedTeachRes.body.data.opportunity.id;

    const learnBRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityType: 'LOOKING_TO_LEARN',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        confirmed: true,
      },
    });
    const learnBId = learnBRes.body.data.opportunity.id;

    const learnCRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: learnerC.token,
      body: {
        opportunityType: 'LOOKING_TO_LEARN',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        confirmed: true,
      },
    });
    const learnCId = learnCRes.body.data.opportunity.id;

    const mB = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: learnBId,
        targetOpportunityId: limitedId,
        candidateId: teacherA.id,
      },
    });
    const mC = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerC.token,
      body: {
        opportunityId: learnCId,
        targetOpportunityId: limitedId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(mB.status, 201);
    assert.equal(mC.status, 201);

    // Accepting B reaches maxCollaborations=1 -> marks limitedId FULFILLED & expires C's match!
    const accB = await api(baseUrl, `/api/v1/peer/matches/${mB.body.data.match.id}`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { action: 'Accept' },
    });
    assert.equal(accB.status, 200);

    const oppAfterAccept = await api(baseUrl, `/api/v1/learning-opportunities/${limitedId}`, {
      token: teacherA.token,
    });
    assert.equal(oppAfterAccept.body.data.opportunity.status, 'FULFILLED');

    // Trying to accept C's competing match fails 409
    const accC = await api(baseUrl, `/api/v1/peer/matches/${mC.body.data.match.id}`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { action: 'Accept' },
    });
    assert.equal(accC.status, 409);

    // Trying to send a new match to fulfilled opportunity fails 409
    const newMatchToFulfilled = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerC.token,
      body: {
        opportunityId: learnCId,
        targetOpportunityId: limitedId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(newMatchToFulfilled.status, 409);

    // User-level maxActiveCollaborations: set learnerB maxActiveCollaborations = 1 -> learnerB already has active collabs >= 1 -> blocks new match!
    const limitProfileRes = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: learnerB.token,
      body: {
        discoverable: true,
        isAvailable: true,
        currentKnowledgeLevel: 'Beginner',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [{ dayOfWeek: 1, startMinute: 12 * 60 + 30, endMinute: 14 * 60 + 30, timezone: 'UTC' }],
        maxActiveCollaborations: 1,
      },
    });
    assert.equal(limitProfileRes.status, 200);
    assert.equal(limitProfileRes.body.data.profile.maxActiveCollaborations, 1);

    const openTeachForCapRes = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: teacherA.token,
      body: {
        opportunityType: 'AVAILABLE_TO_TEACH',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        confirmed: true,
      },
    });
    const openTeachCapId = openTeachForCapRes.body.data.opportunity.id;

    const learnB2Res = await api(baseUrl, '/api/v1/learning-opportunities', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityType: 'LOOKING_TO_LEARN',
        subjectId: subjectDsaId,
        topicIds: [topicDpId],
        confirmed: true,
      },
    });
    const learnB2Id = learnB2Res.body.data.opportunity.id;

    const capBlockedMatch = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: learnerB.token,
      body: {
        opportunityId: learnB2Id,
        targetOpportunityId: openTeachCapId,
        candidateId: teacherA.id,
      },
    });
    assert.equal(capBlockedMatch.status, 409);

    // Reset learnerB maxActiveCollaborations back to null
    await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: learnerB.token,
      body: {
        discoverable: true,
        isAvailable: true,
        currentKnowledgeLevel: 'Beginner',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [{ dayOfWeek: 1, startMinute: 12 * 60 + 30, endMinute: 14 * 60 + 30, timezone: 'UTC' }],
        maxActiveCollaborations: null,
      },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${openTeachCapId}/status`, {
      method: 'PATCH',
      token: teacherA.token,
      body: { status: 'CANCELLED' },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${learnB2Id}/status`, {
      method: 'PATCH',
      token: learnerB.token,
      body: { status: 'CANCELLED' },
    });
    await api(baseUrl, `/api/v1/learning-opportunities/${learnCId}/status`, {
      method: 'PATCH',
      token: learnerC.token,
      body: { status: 'CANCELLED' },
    });
  });

  test('Scenario 15: Legacy /api/v1/tutors & /api/v1/matching/recommendations unified sync without unique-index collisions', async () => {
    const tutorUpsert = await api(baseUrl, '/api/v1/tutors', {
      method: 'POST',
      token: teacherA.token,
      body: {
        subjects: [subjectDsaName],
        expertise: ['Dynamic Programming'],
        availability: ['Mon 6-8 PM'],
        hourlyNote: 'Happy to mentor DSA',
        isAvailable: true,
      },
    });
    assert.equal(tutorUpsert.status, 200);
    assert.equal(tutorUpsert.body.data.tutor.isAvailable, true);

    const tutorsList = await api(baseUrl, '/api/v1/tutors', { token: learnerB.token });
    assert.equal(tutorsList.status, 200);
    assert.ok(tutorsList.body.data.tutors.some((t) => t.userId === teacherA.id));

    // Synced AVAILABLE_TO_TEACH opportunity exists in /api/v1/learning-opportunities
    const syncedTeach = await api(
      baseUrl,
      `/api/v1/learning-opportunities?type=AVAILABLE_TO_TEACH&mine=true`,
      { token: teacherA.token }
    );
    assert.equal(syncedTeach.status, 200);
    const syncedOpp = syncedTeach.body.data.items.find(
      (o) => o.id === `opp-tutor-${teacherA.id}`
    );
    assert.ok(syncedOpp);
    assert.equal(syncedOpp.status, 'ACTIVE');

    // Legacy /api/v1/matching/recommendations works cleanly alongside opportunity-scoped matching_results (migration 007)
    const legacyMatchRecs = await api(baseUrl, '/api/v1/matching/recommendations', {
      token: learnerB.token,
    });
    assert.equal(legacyMatchRecs.status, 200);
    assert.ok(Array.isArray(legacyMatchRecs.body.data.recommendations));

    // Setting isAvailable: false pauses the synced opportunity
    const tutorPause = await api(baseUrl, '/api/v1/tutors', {
      method: 'POST',
      token: teacherA.token,
      body: {
        subjects: [subjectDsaName],
        expertise: ['Dynamic Programming'],
        isAvailable: false,
      },
    });
    assert.equal(tutorPause.status, 200);
    const syncedAfterPause = await api(
      baseUrl,
      `/api/v1/learning-opportunities/${`opp-tutor-${teacherA.id}`}`,
      { token: teacherA.token }
    );
    assert.equal(syncedAfterPause.body.data.opportunity.status, 'PAUSED');
  });
});
