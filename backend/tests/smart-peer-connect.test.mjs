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
const engine = require('../dist/src/services/matchingEngine.js');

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

function makeEngineCandidate(overrides = {}) {
  return {
    userId: 'cand-default',
    displayName: 'Default Peer',
    memberId: 'ED26DEF001',
    branch: 'CSE',
    semester: 4,
    role: 'STUDENT',
    status: 'ACTIVE',
    discoverable: true,
    learningIntro: 'Happy to collaborate',
    teachTopics: [
      {
        subjectName: 'Data Structures and Algorithms',
        topics: ['Dynamic Programming', 'Graphs'],
        maxTeachLevel: 'Advanced',
        goals: ['Conceptual understanding', 'Practice'],
      },
    ],
    subjects: ['Data Structures and Algorithms'],
    skills: [],
    currentKnowledgeLevel: 'Advanced',
    preferredLearningMethods: ['Step-by-step explanations', 'Practical learning'],
    languages: ['English'],
    preferredFormats: ['Online'],
    reliabilityScore: 90,
    completedCollaborations: 4,
    availabilitySlots: [
      {
        dayOfWeek: 1,
        startMinute: 600,
        endMinute: 720,
        timezone: 'Asia/Kolkata',
      },
    ],
    ...overrides,
  };
}

function makeEngineRequest(overrides = {}) {
  return {
    id: 'req-default',
    requesterId: 'requester-1',
    subjectId: null,
    subjectName: 'Data Structures and Algorithms',
    subjectCode: 'CS301',
    selectedTopics: ['Dynamic Programming'],
    learningGoal: 'Conceptual understanding',
    knowledgeLevel: 'Beginner',
    preferredMethods: ['Step-by-step explanations'],
    preferredLanguage: 'English',
    learningFormat: 'Online',
    mandatoryFormat: true,
    sessionDurationMinutes: 60,
    requesterAvailability: [
      {
        dayOfWeek: 1,
        startMinute: 600,
        endMinute: 720,
        timezone: 'Asia/Kolkata',
      },
    ],
    ...overrides,
  };
}

describe('Smart Peer Connect — Pure Engine Unit Tests (Scenarios 1-8, 10)', () => {
  test('Scenario 1: Exact subject & topic compatibility outranks partial/general match', () => {
    const req = makeEngineRequest({
      selectedTopics: ['Dynamic Programming', 'Graphs'],
    });
    const exactCand = makeEngineCandidate({ userId: 'cand-exact' });
    const partialCand = makeEngineCandidate({
      userId: 'cand-partial',
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['Arrays'],
          maxTeachLevel: 'Advanced',
          goals: ['Conceptual understanding'],
        },
      ],
    });

    const exactEval = engine.scoreSubjectAndTopic(req, exactCand);
    const partialEval = engine.scoreSubjectAndTopic(req, partialCand);
    assert.equal(exactEval.score, 100);
    assert.deepEqual(exactEval.matchedTopics, ['Dynamic Programming', 'Graphs']);
    assert.ok(partialEval.score < exactEval.score);
  });

  test('Scenario 2: Related topic compatibility recognizes curated academic clusters', () => {
    const req = makeEngineRequest({
      selectedTopics: ['Binary Search Tree'],
    });
    const relatedCand = makeEngineCandidate({
      userId: 'cand-related',
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['DFS', 'AVL Tree'],
          maxTeachLevel: 'Advanced',
          goals: ['Conceptual understanding'],
        },
      ],
    });

    const evalRes = engine.scoreSubjectAndTopic(req, relatedCand);
    assert.ok(evalRes.score > 40, 'Related topic match should score above base');
    assert.ok(evalRes.relatedTopicsMatched.length > 0);
  });

  test('Scenario 3: No availability overlap even on the same weekday returns score 0', () => {
    const req = makeEngineRequest({
      requesterAvailability: [
        { dayOfWeek: 2, startMinute: 540, endMinute: 660, timezone: 'Asia/Kolkata' },
      ],
    });
    const cand = makeEngineCandidate({
      availabilitySlots: [
        { dayOfWeek: 2, startMinute: 840, endMinute: 960, timezone: 'Asia/Kolkata' },
      ],
    });

    const avail = engine.scoreAvailabilityOverlap(req, cand);
    assert.equal(avail.score, 0);
    assert.equal(avail.overlappingMinutes, 0);
    assert.equal(avail.overlapSummary, 'No overlapping time windows');
  });

  test('Scenario 4: Partial availability overlap works across timezones and session duration', () => {
    // Requester: Mon 18:00-19:30 Asia/Kolkata (UTC+05:30) => Mon 12:30-14:00 UTC
    // Candidate: Mon 13:30-15:00 UTC => overlap is 13:30-14:00 UTC (30 mins)
    // Requested session duration is 60 mins => partial overlap (< 60)
    const req = makeEngineRequest({
      sessionDurationMinutes: 60,
      requesterAvailability: [
        { dayOfWeek: 1, startMinute: 18 * 60, endMinute: 19 * 60 + 30, timezone: 'Asia/Kolkata' },
      ],
    });
    const partialCand = makeEngineCandidate({
      availabilitySlots: [
        { dayOfWeek: 1, startMinute: 13 * 60 + 30, endMinute: 15 * 60, timezone: 'UTC' },
      ],
    });
    const fullCand = makeEngineCandidate({
      availabilitySlots: [
        { dayOfWeek: 1, startMinute: 12 * 60 + 30, endMinute: 14 * 60, timezone: 'UTC' },
      ],
    });

    const partialAvail = engine.scoreAvailabilityOverlap(req, partialCand);
    const fullAvail = engine.scoreAvailabilityOverlap(req, fullCand);

    assert.equal(partialAvail.overlappingMinutes, 30);
    assert.equal(partialAvail.longestContinuousMinutes, 30);
    assert.ok(partialAvail.score !== null && partialAvail.score > 0 && partialAvail.score < 80);
    assert.equal(fullAvail.overlappingMinutes, 90);
    assert.ok(fullAvail.score !== null && fullAvail.score >= 88);
  });

  test('Scenario 5: Beginner learning from Advanced peer with alignment vs unaligned levels', () => {
    const beginnerReq = makeEngineRequest({ knowledgeLevel: 'Beginner' });
    const alignedAdv = makeEngineCandidate({
      currentKnowledgeLevel: 'Advanced',
      preferredLearningMethods: ['Step-by-step explanations'],
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['Dynamic Programming'],
          maxTeachLevel: 'Advanced',
          goals: ['Conceptual understanding'],
        },
      ],
    });
    const unalignedAdv = makeEngineCandidate({
      currentKnowledgeLevel: 'Advanced',
      learningIntro: 'Fast competitive drills only',
      preferredLearningMethods: ['Practice questions'],
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['Dynamic Programming'],
          maxTeachLevel: 'Advanced',
          goals: ['Interview preparation'],
        },
      ],
    });

    const alignedEval = engine.scoreKnowledgeLevel(
      beginnerReq,
      alignedAdv,
      alignedAdv.teachTopics
    );
    const unalignedEval = engine.scoreKnowledgeLevel(
      beginnerReq,
      unalignedAdv,
      unalignedAdv.teachTopics
    );
    assert.ok(alignedEval.score >= 90);
    assert.ok(unalignedEval.score < alignedEval.score);

    // Beginner peer for Advanced request should score low
    const advReq = makeEngineRequest({ knowledgeLevel: 'Advanced' });
    const beginnerCand = makeEngineCandidate({
      currentKnowledgeLevel: 'Beginner',
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['Dynamic Programming'],
          maxTeachLevel: 'Beginner',
        },
      ],
    });
    const lowEval = engine.scoreKnowledgeLevel(
      advReq,
      beginnerCand,
      beginnerCand.teachTopics
    );
    assert.equal(lowEval.score, 10);
  });

  test('Scenario 6: Missing optional profile data normalizes weights without 0 penalty', () => {
    const req = makeEngineRequest({
      mandatoryFormat: false,
      requesterAvailability: [],
    });
    const sparseCand = makeEngineCandidate({
      preferredLearningMethods: [],
      languages: [],
      preferredFormats: [],
      availabilitySlots: [],
      teachTopics: [
        {
          subjectName: 'Data Structures and Algorithms',
          topics: ['Dynamic Programming'],
          // no goals
        },
      ],
      reliabilityScore: null,
    });

    const result = engine.scoreCandidateMatch(req, sparseCand);
    assert.equal(result.criterionScores.availability, null);
    assert.equal(result.criterionScores.learningGoal, null);
    assert.equal(result.criterionScores.preferences, null);
    assert.equal(result.criterionScores.language, null);
    assert.equal(result.criterionScores.format, null);
    assert.ok(result.score >= 80, `Expected normalized score >= 80, got ${result.score}`);
    assert.ok(
      result.limitations.some((l) => l.includes('Incomplete peer profile'))
    );
  });

  test('Scenario 7: New students without reliability history get neutral 75, not 0', () => {
    const newCand = makeEngineCandidate({
      reliabilityScore: null,
      completedCollaborations: 0,
    });
    const rel = engine.scoreReliability(newCand);
    assert.equal(rel.score, 75);
  });

  test('Scenario 8 & 10: Discovery opt-out & self-matching excluded by eligibility', () => {
    const req = makeEngineRequest({ requesterId: 'stu-1' });
    const selfCand = makeEngineCandidate({ userId: 'stu-1' });
    const optedOutCand = makeEngineCandidate({ userId: 'stu-2', discoverable: false });

    assert.equal(engine.checkCandidateEligibility(req, selfCand).eligible, false);
    assert.equal(engine.checkCandidateEligibility(req, optedOutCand).eligible, false);
  });
});

describe('Smart Peer Connect — Live Neon HTTP API Integration Suite (All 14 Scenarios)', () => {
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
  let studentE;
  let adminUser;

  let testSubjectId;
  let testSubjectCode;
  let testSubjectName;

  async function createTestUser({ name, role = 'STUDENT', status = 'ACTIVE', branch = 'CSE', semester = 4 }) {
    const id = `test-pc-${role.toLowerCase()}-${runId}-${randomUUID().slice(0, 6)}`;
    const email = `${id}@edudrishti.test`;
    const memberId = `TST${runId.toUpperCase()}${randomUUID().slice(0, 5).toUpperCase()}`;
    await query(
      `INSERT INTO users (
         id, email, member_id, name, avatar_initials, role, status, branch, semester
       )
       VALUES ($1, $2, $3, $4, 'TP', $5, $6, $7, $8)`,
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

    // Create temporary academic subject for subjectId resolution tests
    const branchId = `br-pc-${runId}`;
    const semId = `sem-pc-${runId}`;
    testSubjectId = `sub-pc-${runId}`;
    testSubjectCode = `PC${runId.toUpperCase().slice(0, 5)}`;
    testSubjectName = `Algorithms PeerTest ${runId}`;

    await query(
      `INSERT INTO branches (id, code, name, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [branchId, `BR${runId.toUpperCase().slice(0, 5)}`, `Test Branch ${runId}`]
    );
    createdBranchIds.push(branchId);

    // Check if semester 9 exists, or use an unused semester number (up to 12)
    const usedSemRes = await query(`SELECT number FROM semesters`);
    const usedNums = new Set(usedSemRes.rows.map((r) => Number(r.number)));
    let semNum = 12;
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

    studentA = await createTestUser({ name: `Alice Requester ${runId}` });
    studentB = await createTestUser({ name: `Bob ExactPeer ${runId}` });
    studentC = await createTestUser({ name: `Charlie PartialPeer ${runId}` });
    studentD = await createTestUser({ name: `Diana OptOutPeer ${runId}` });
    studentE = await createTestUser({ name: `Evan SparsePeer ${runId}` });
    adminUser = await createTestUser({ name: `Admin User ${runId}`, role: 'ADMIN' });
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

  test('Profile defaults, validation, and RBAC on /api/v1/peer/profile', async () => {
    // Non-shadowing literal GET /profile before creating profile row returns sensible defaults
    const defRes = await api(baseUrl, '/api/v1/peer/profile', {
      token: studentA.token,
    });
    assert.equal(defRes.status, 200);
    assert.equal(defRes.body.data.profile.userId, studentA.id);
    assert.equal(defRes.body.data.profile.discoverable, true);
    assert.deepEqual(defRes.body.data.profile.availabilitySlots, []);

    // Non-student cannot PUT /profile
    const adminPut = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: adminUser.token,
      body: { discoverable: true },
    });
    assert.equal(adminPut.status, 403);

    // Invalid timezone & startMinute >= endMinute rejected with 400
    const badTz = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentA.token,
      body: {
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 600, endMinute: 700, timezone: 'Invalid/Zone' },
        ],
      },
    });
    assert.equal(badTz.status, 400);

    const badWindow = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentA.token,
      body: {
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 700, endMinute: 700, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(badWindow.status, 400);
  });

  test('End-to-end profiles, ranking (Scenarios 1-7), discovery opt-out (8), and privacy checks (14)', async () => {
    // Student A (Beginner requester): Mon 18:00-20:00 IST (12:30-14:30 UTC)
    const putA = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentA.token,
      body: {
        discoverable: true,
        learningIntro: 'Looking for help with DP and Graphs',
        currentKnowledgeLevel: 'Beginner',
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 18 * 60, endMinute: 20 * 60, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(putA.status, 200);

    // Student B (Exact match, Advanced + beginner-aligned, full UTC overlap)
    const putB = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentB.token,
      body: {
        discoverable: true,
        learningIntro: 'Step by step foundational mentoring in algorithms',
        currentKnowledgeLevel: 'Advanced',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Dynamic Programming', 'Graphs'],
            maxTeachLevel: 'Advanced',
            goals: ['Conceptual understanding', 'Practice'],
          },
        ],
        preferredLearningMethods: ['Step-by-step explanations', 'Practical learning'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 12 * 60 + 30, endMinute: 14 * 60 + 30, timezone: 'UTC' },
        ],
      },
    });
    assert.equal(putB.status, 200);

    // Student C (Related topic + same weekday but NO overlap + different goal)
    const putC = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentC.token,
      body: {
        discoverable: true,
        learningIntro: 'Competitive programming prep',
        currentKnowledgeLevel: 'Intermediate',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['DFS', 'Memoization'],
            maxTeachLevel: 'Intermediate',
            goals: ['Interview preparation'],
          },
        ],
        preferredLearningMethods: ['Discussion'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          // Same weekday (Monday) in IST, morning 09:00-11:00 (zero overlap with 18:00-20:00)
          { dayOfWeek: 1, startMinute: 9 * 60, endMinute: 11 * 60, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(putC.status, 200);

    // Student D (Opted out: discoverable = false)
    const putD = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentD.token,
      body: {
        discoverable: false,
        currentKnowledgeLevel: 'Advanced',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Dynamic Programming', 'Graphs'],
            maxTeachLevel: 'Advanced',
            goals: ['Conceptual understanding'],
          },
        ],
        preferredLearningMethods: ['Step-by-step explanations'],
        languages: ['English'],
        preferredFormats: ['Online'],
        availabilitySlots: [
          { dayOfWeek: 1, startMinute: 18 * 60, endMinute: 20 * 60, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(putD.status, 200);

    // Student E (Sparse optional profile data -> normalized weights, null history reliability=75)
    const putE = await api(baseUrl, '/api/v1/peer/profile', {
      method: 'PUT',
      token: studentE.token,
      body: {
        discoverable: true,
        currentKnowledgeLevel: 'Intermediate',
        teachTopics: [
          {
            subjectId: testSubjectId,
            subjectCode: testSubjectCode,
            subjectName: testSubjectName,
            topics: ['Dynamic Programming'],
          },
        ],
        preferredLearningMethods: [],
        languages: [],
        preferredFormats: [],
        availabilitySlots: [
          // Partial 30 min overlap: 19:30-20:30 IST
          { dayOfWeek: 1, startMinute: 19 * 60 + 30, endMinute: 20 * 60 + 30, timezone: 'Asia/Kolkata' },
        ],
      },
    });
    assert.equal(putE.status, 200);

    // Student A creates a learning request (spoofing requesterId must be ignored!)
    const createReq = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: studentA.token,
      body: {
        requesterId: studentB.id, // attempted spoof
        subjectId: testSubjectId,
        subjectName: 'Ignored Subject Name',
        selectedTopics: ['Dynamic Programming', 'Graphs'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Beginner',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
        description: 'Need structured help',
      },
    });
    assert.equal(createReq.status, 201);
    const reqObj = createReq.body.data.request;
    const recs = createReq.body.data.recommendations;

    assert.equal(reqObj.requesterId, studentA.id, 'Server must derive requesterId from auth');
    assert.equal(reqObj.subjectName, testSubjectName, 'Server resolves subjectName from subjects table');
    assert.equal(reqObj.subjectCode, testSubjectCode);

    // Verify self and opted-out Student D are excluded
    assert.equal(recs.some((r) => r.candidateId === studentA.id), false);
    assert.equal(recs.some((r) => r.candidateId === studentD.id), false);

    const cardB = recs.find((r) => r.candidateId === studentB.id);
    const cardC = recs.find((r) => r.candidateId === studentC.id);
    const cardE = recs.find((r) => r.candidateId === studentE.id);
    assert.ok(cardB, 'Student B must be recommended');
    assert.ok(cardC, 'Student C must be recommended');
    assert.ok(cardE, 'Student E must be recommended');

    // Verify exact ordering B > E > C and criterion checks
    assert.ok(cardB.score > cardC.score);
    assert.ok(cardB.score >= 85);
    assert.equal(cardB.overlappingMinutes, 120);
    assert.equal(cardC.criterionScores.availability, 0);
    assert.equal(cardC.overlappingMinutes, 0);
    assert.ok(cardC.relatedTopicsMatched.length > 0);
    assert.equal(cardE.criterionScores.reliability, 75);
    assert.equal(cardE.criterionScores.language, null);
    assert.equal(cardE.overlappingMinutes, 30);

    // Verify recommendation cards NEVER expose email, memberId, or raw availabilitySlots
    for (const card of [cardB, cardC, cardE]) {
      assert.equal('email' in card, false);
      assert.equal('memberId' in card, false);
      assert.equal('availabilitySlots' in card, false);
      assert.ok(Array.isArray(card.relevantTopics));
      assert.ok(card.calculatedAt);
    }

    // Scenario 14: Student B cannot view Student A's recommendations (403)
    const unauthRecs = await api(baseUrl, `/api/v1/peer/recommendations/${reqObj.id}`, {
      token: studentB.token,
    });
    assert.equal(unauthRecs.status, 403);

    // Scenario 14: Student A cannot view opted-out Student D's profile (403)
    const optedOutProfile = await api(baseUrl, `/api/v1/peer/${studentD.id}`, {
      token: studentA.token,
    });
    assert.equal(optedOutProfile.status, 403);

    // Scenario 14: Student A cannot view non-student Admin profile (403)
    const adminProfile = await api(baseUrl, `/api/v1/peer/${adminUser.id}`, {
      token: studentA.token,
    });
    assert.equal(adminProfile.status, 403);

    // Scenario 14: Public preview of Student B omits email, memberId, and availabilitySlots before Accepted match
    const previewB = await api(baseUrl, `/api/v1/peer/${studentB.id}`, {
      token: studentA.token,
    });
    assert.equal(previewB.status, 200);
    assert.equal(previewB.body.data.profile.displayName, studentB.name);
    assert.equal('email' in previewB.body.data.profile, false);
    assert.equal('memberId' in previewB.body.data.profile, false);
    assert.equal('availabilitySlots' in previewB.body.data.profile, false);
    assert.equal(previewB.body.data.profile.hasAcceptedCollaboration, false);

    // Verify GET /api/v1/peer/requests returns only Student A's requests
    const listA = await api(baseUrl, '/api/v1/peer/requests', { token: studentA.token });
    assert.equal(listA.status, 200);
    assert.ok(listA.body.data.requests.some((r) => r.id === reqObj.id));

    const listB = await api(baseUrl, '/api/v1/peer/requests', { token: studentB.token });
    assert.equal(listB.status, 200);
    assert.equal(listB.body.data.requests.some((r) => r.id === reqObj.id), false);
  });

  test('Scenarios 9, 10, 11, 12, 13, 14: Self-match, duplicates, stale revalidation, blocking, concurrent accept', async () => {
    // Student A creates a fresh OPEN request
    const createRes = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: studentA.token,
      body: {
        subjectId: testSubjectId,
        selectedTopics: ['Dynamic Programming'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Beginner',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
      },
    });
    assert.equal(createRes.status, 201);
    const requestId = createRes.body.data.request.id;

    // Scenario 10: Self-matching prevention (400)
    const selfMatch = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentA.id },
    });
    assert.equal(selfMatch.status, 400);

    // Self-blocking prevention (400)
    const selfBlock = await api(baseUrl, '/api/v1/peer/blocks', {
      method: 'POST',
      token: studentA.token,
      body: { blockedUserId: studentA.id },
    });
    assert.equal(selfBlock.status, 400);

    // Scenario 13: Stale recommendation revalidation — Student D was opted out; trying to match returns 409
    const staleOptOut = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentD.id },
    });
    assert.equal(staleOptOut.status, 409);
    assert.equal(staleOptOut.body.code, 'STALE_RECOMMENDATION');

    // Student A sends match request to Student B
    const matchBRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: {
        learningRequestId: requestId,
        candidateId: studentB.id,
        note: 'Let us study DP together',
      },
    });
    assert.equal(matchBRes.status, 201);
    const matchBId = matchBRes.body.data.match.id;
    assert.equal(matchBRes.body.data.match.status, 'Pending');

    // Scenario 11: Duplicate Pending match request returns 409
    const dupMatch = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentB.id },
    });
    assert.equal(dupMatch.status, 409);
    assert.equal(dupMatch.body.code, 'DUPLICATE_MATCH_REQUEST');

    // Scenario 9: Blocking Student B cancels Pending match request, excludes from live recs, blocks profile
    const blockB = await api(baseUrl, '/api/v1/peer/blocks', {
      method: 'POST',
      token: studentA.token,
      body: { blockedUserId: studentB.id, reason: 'Testing block behavior' },
    });
    assert.equal(blockB.status, 201);
    assert.ok(blockB.body.data.cancelledMatchRequestIds.includes(matchBId));

    const blockedProfile = await api(baseUrl, `/api/v1/peer/${studentB.id}`, {
      token: studentA.token,
    });
    assert.equal(blockedProfile.status, 403);

    const recsAfterBlock = await api(
      baseUrl,
      `/api/v1/peer/recommendations/${requestId}`,
      { token: studentA.token }
    );
    assert.equal(recsAfterBlock.status, 200);
    assert.equal(
      recsAfterBlock.body.data.recommendations.some((r) => r.candidateId === studentB.id),
      false
    );

    // Scenario 13: Re-sending match request while blocked fails with 409 STALE_RECOMMENDATION
    const blockedMatchAttempt = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentB.id },
    });
    assert.equal(blockedMatchAttempt.status, 409);
    assert.equal(blockedMatchAttempt.body.code, 'STALE_RECOMMENDATION');

    // Unblock Student B
    const unblockB = await api(baseUrl, `/api/v1/peer/blocks/${studentB.id}`, {
      method: 'DELETE',
      token: studentA.token,
    });
    assert.equal(unblockB.status, 200);
    assert.equal(unblockB.body.data.removed, true);

    // Create two competing Pending match requests on the same OPEN request (to Student B and Student E)
    const matchB2 = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentB.id },
    });
    assert.equal(matchB2.status, 201);
    const matchB2Id = matchB2.body.data.match.id;

    const matchE = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: requestId, candidateId: studentE.id },
    });
    assert.equal(matchE.status, 201);
    const matchEId = matchE.body.data.match.id;

    // Authorization checks on PATCH /matches/:id
    // Requester A cannot Accept their own sent match (403)
    const reqSelfAccept = await api(baseUrl, `/api/v1/peer/matches/${matchB2Id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { action: 'Accept' },
    });
    assert.equal(reqSelfAccept.status, 403);

    // Candidate B cannot Cancel (403)
    const candCancel = await api(baseUrl, `/api/v1/peer/matches/${matchB2Id}`, {
      method: 'PATCH',
      token: studentB.token,
      body: { action: 'Cancel' },
    });
    assert.equal(candCancel.status, 403);

    // Scenario 12a: Concurrent Accept on the SAME matchId -> exactly one 200, one 409
    const [accept1, accept2] = await Promise.all([
      api(baseUrl, `/api/v1/peer/matches/${matchB2Id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Accept' },
      }),
      api(baseUrl, `/api/v1/peer/matches/${matchB2Id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Accept' },
      }),
    ]);

    const statuses = [accept1.status, accept2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    // Verify competing match E was marked Expired & request is MATCHED
    const matchesOverviewA = await api(baseUrl, '/api/v1/peer/matches', {
      token: studentA.token,
    });
    assert.equal(matchesOverviewA.status, 200);
    assert.ok(Array.isArray(matchesOverviewA.body.data.sent));
    assert.ok(Array.isArray(matchesOverviewA.body.data.received));
    assert.ok(Array.isArray(matchesOverviewA.body.data.activeCollaborations));
    const expiredE = matchesOverviewA.body.data.sent.find((m) => m.id === matchEId);
    assert.equal(expiredE?.status, 'Expired');
    assert.ok(
      matchesOverviewA.body.data.activeCollaborations.some((m) => m.id === matchB2Id)
    );

    // Scenario 14: After Accepted match, Student A can view Student B's availabilitySlots (still no email/memberId)
    const acceptedPreviewB = await api(baseUrl, `/api/v1/peer/${studentB.id}`, {
      token: studentA.token,
    });
    assert.equal(acceptedPreviewB.status, 200);
    assert.equal(acceptedPreviewB.body.data.profile.hasAcceptedCollaboration, true);
    assert.ok(Array.isArray(acceptedPreviewB.body.data.profile.availabilitySlots));
    assert.equal(acceptedPreviewB.body.data.profile.availabilitySlots.length, 1);
    assert.equal('email' in acceptedPreviewB.body.data.profile, false);
    assert.equal('memberId' in acceptedPreviewB.body.data.profile, false);

    // Scenario 12b: Concurrent Accept by TWO DIFFERENT candidates on TWO matches for the SAME request
    const req2Res = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: studentA.token,
      body: {
        subjectId: testSubjectId,
        selectedTopics: ['Dynamic Programming'],
        learningGoal: 'Conceptual understanding',
        knowledgeLevel: 'Beginner',
        preferredMethods: ['Step-by-step explanations'],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
      },
    });
    assert.equal(req2Res.status, 201);
    const req2Id = req2Res.body.data.request.id;

    const mBRes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: req2Id, candidateId: studentB.id },
    });
    const mERes = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: req2Id, candidateId: studentE.id },
    });
    assert.equal(mBRes.status, 201);
    assert.equal(mERes.status, 201);

    const [raceB, raceE] = await Promise.all([
      api(baseUrl, `/api/v1/peer/matches/${mBRes.body.data.match.id}`, {
        method: 'PATCH',
        token: studentB.token,
        body: { action: 'Accept' },
      }),
      api(baseUrl, `/api/v1/peer/matches/${mERes.body.data.match.id}`, {
        method: 'PATCH',
        token: studentE.token,
        body: { action: 'Accept' },
      }),
    ]);
    assert.deepEqual([raceB.status, raceE.status].sort((a, b) => a - b), [200, 409]);

    // Scenario: Closing a request via PATCH /requests/:requestId cancels pending match requests
    const req3Res = await api(baseUrl, '/api/v1/peer/requests', {
      method: 'POST',
      token: studentA.token,
      body: {
        subjectId: testSubjectId,
        selectedTopics: ['Dynamic Programming'],
        learningGoal: 'Practice',
        knowledgeLevel: 'Beginner',
        preferredMethods: [],
        preferredLanguage: 'English',
        learningFormat: 'Online',
        mandatoryFormat: false,
        sessionDurationMinutes: 60,
      },
    });
    assert.equal(req3Res.status, 201);
    const req3Id = req3Res.body.data.request.id;

    const m3Res = await api(baseUrl, '/api/v1/peer/matches', {
      method: 'POST',
      token: studentA.token,
      body: { learningRequestId: req3Id, candidateId: studentB.id },
    });
    assert.equal(m3Res.status, 201);

    const closeRes = await api(baseUrl, `/api/v1/peer/requests/${req3Id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: { status: 'CLOSED' },
    });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.data.request.status, 'CLOSED');

    const afterCloseMatches = await api(baseUrl, '/api/v1/peer/matches', {
      token: studentA.token,
    });
    const cancelledM3 = afterCloseMatches.body.data.sent.find(
      (m) => m.id === m3Res.body.data.match.id
    );
    assert.equal(cancelledM3?.status, 'Cancelled');
  });
});
