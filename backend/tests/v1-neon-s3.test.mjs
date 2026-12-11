import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createRequire } from 'node:module';
import { S3Client } from '@aws-sdk/client-s3';

const require = createRequire(import.meta.url);

// Ensure env is loaded before importing app/pool/services
const { env } = require('../dist/src/config/env.js');
const { createApp } = require('../dist/src/app.js');
const { query, closePool } = require('../dist/src/db/pool.js');
const { setJwksFetcherForTests } = require('../dist/src/middleware/auth.js');
const { setS3ClientForTests } = require('../dist/src/services/s3Service.js');

const runId = randomUUID().slice(0, 8);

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
  return { status: res.status, headers: res.headers, body: json };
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

describe('EduDrishti Express /api/v1 + Live Neon + Mocked S3 + RBAC Suite', () => {
  let serverInstance;
  let baseUrl;
  let rsaPrivateKey;
  let rsaJwk;
  const rsaKid = `test-kid-${runId}`;

  const superAdminEmail = `superadmin-${runId}@edudrishti.test`;
  const superAdminMemberId = `ADM-SUP-${runId.toUpperCase()}`;
  const superAdminTempPw = 'InitSuper#2026';
  const superAdminPw = 'StrongSuper#2026';
  let superAdminUserId;
  let superAdminToken;

  const portalAdminEmail = `admin-${runId}@edudrishti.test`;
  const portalAdminMemberId = `ADM-PORT-${runId.toUpperCase()}`;
  const portalAdminTempPw = 'InitAdmin#2026';
  const portalAdminPw = 'StrongAdmin#2026';
  let portalAdminUserId;
  let portalAdminToken;

  const student1Email = `student1-${runId}@edudrishti.test`;
  const student1MemberId = `ED26CSE1${runId.toUpperCase()}`;
  const student1TempPw = 'InitStud1#2026';
  const student1Pw = 'StrongStud1#2026';
  let student1UserId;
  let student1Token;

  const student2Email = `student2-${runId}@edudrishti.test`;
  const student2MemberId = `ED26CSE2${runId.toUpperCase()}`;
  const student2TempPw = 'InitStud2#2026';
  const student2Pw = 'StrongStud2#2026';
  let student2UserId;
  let student2Token;

  // Track created IDs for guaranteed cleanup
  const createdBranchIds = [];
  const createdSubjectIds = [];
  const createdGroupIds = [];
  const createdDocumentIds = [];
  const createdIntentIds = [];
  const createdUserEmails = [
    superAdminEmail,
    portalAdminEmail,
    student1Email,
    student2Email,
  ];

  // Mock S3 storage + injectable S3Client
  const mockS3Store = new Map();
  const s3SendCalls = [];
  let savedAccessKey;
  let savedSecretKey;

  function createMockS3Client() {
    const client = new S3Client({
      region: env.AWS_REGION,
      credentials: {
        accessKeyId: 'mock-access-key-id',
        secretAccessKey: 'mock-secret-access-key',
      },
    });
    client.send = async (command) => {
      const cmdName = command?.constructor?.name || 'UnknownCommand';
      const input = command?.input || {};
      s3SendCalls.push({ cmdName, bucket: input.Bucket, key: input.Key });

      if (cmdName === 'HeadObjectCommand') {
        const entry = mockS3Store.get(input.Key);
        if (!entry) {
          const err = new Error('NotFound');
          err.name = 'NotFound';
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
        return {
          ContentLength: entry.size,
          ContentType: entry.contentType,
          ETag: entry.etag || '"mock-etag-123"',
          ChecksumSHA256: entry.checksumSha256,
          ServerSideEncryption: entry.serverSideEncryption || 'AES256',
        };
      }

      if (cmdName === 'DeleteObjectCommand') {
        mockS3Store.delete(input.Key);
        return {};
      }

      if (cmdName === 'DeleteObjectsCommand') {
        const objects = input.Delete?.Objects || [];
        const deleted = [];
        for (const obj of objects) {
          if (obj.Key) {
            mockS3Store.delete(obj.Key);
            deleted.push({ Key: obj.Key });
          }
        }
        return { Deleted: deleted, Errors: [] };
      }

      return {};
    };
    return client;
  }

  before(async () => {
    assert.ok(env.DATABASE_URL, 'DATABASE_URL must be configured for live Neon tests.');
    savedAccessKey = process.env.AWS_ACCESS_KEY_ID;
    savedSecretKey = process.env.AWS_SECRET_ACCESS_KEY;

    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    rsaPrivateKey = privateKey;
    rsaJwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: rsaKid,
      alg: 'RS256',
      use: 'sig',
    };

    const expectedIssuer = `https://cognito-idp.${env.COGNITO_REGION}.amazonaws.com/${env.COGNITO_USER_POOL_ID}`;
    setJwksFetcherForTests(async (url) => {
      assert.equal(url, `${expectedIssuer}/.well-known/jwks.json`);
      return { keys: [rsaJwk] };
    });

    serverInstance = await startHttpServer();
    baseUrl = serverInstance.baseUrl;
  });

  after(async () => {
    setJwksFetcherForTests(null);
    setS3ClientForTests(null);
    if (savedAccessKey === undefined) delete process.env.AWS_ACCESS_KEY_ID;
    else process.env.AWS_ACCESS_KEY_ID = savedAccessKey;
    if (savedSecretKey === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
    else process.env.AWS_SECRET_ACCESS_KEY = savedSecretKey;

    if (serverInstance) {
      await serverInstance.close();
    }

    // Clean up all test records in live Neon DB
    try {
      if (createdGroupIds.length > 0) {
        await query('DELETE FROM study_groups WHERE id = ANY($1)', [createdGroupIds]);
      }
      if (createdDocumentIds.length > 0) {
        await query('DELETE FROM documents WHERE id = ANY($1)', [createdDocumentIds]);
      }
      if (createdIntentIds.length > 0) {
        await query('DELETE FROM pending_upload_intents WHERE id = ANY($1)', [createdIntentIds]);
      }
      if (createdSubjectIds.length > 0) {
        await query('DELETE FROM subjects WHERE id = ANY($1)', [createdSubjectIds]);
      }
      if (createdBranchIds.length > 0) {
        await query('DELETE FROM branches WHERE id = ANY($1)', [createdBranchIds]);
      }

      const userRows = await query(
        'SELECT id FROM users WHERE LOWER(email) = ANY($1)',
        [createdUserEmails.map((e) => e.toLowerCase())]
      );
      const userIds = userRows.rows.map((r) => r.id);

      if (userIds.length > 0) {
        await query('DELETE FROM revoked_tokens WHERE user_id = ANY($1)', [userIds]);
        await query('DELETE FROM notifications WHERE user_id = ANY($1)', [userIds]);
        await query('DELETE FROM audit_logs WHERE actor_id = ANY($1) OR target = ANY($2)', [
          userIds,
          createdUserEmails,
        ]);
        await query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
      } else {
        await query('DELETE FROM audit_logs WHERE target = ANY($1)', [createdUserEmails]);
      }
    } finally {
      await closePool();
    }
  });

  test('1. /api/v1/health reports connected Neon DB and runtime metadata', async () => {
    const res = await api(baseUrl, '/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.service, 'edudrishti-backend');
    assert.equal(res.body.data.database, 'connected');
    assert.equal(typeof res.body.data.dbLatencyMs, 'number');
    assert.equal(typeof res.body.data.s3Configured, 'boolean');
    assert.equal(res.body.data.s3Bucket, env.AWS_S3_BUCKET);
    assert.equal(res.body.data.cognitoPoolId, env.COGNITO_USER_POOL_ID);
  });

  test('2. Public registration endpoints are permanently disabled (403)', async () => {
    for (const ep of [
      '/api/v1/auth/register',
      '/api/v1/auth/signup',
      '/api/v1/register',
      '/api/v1/signup',
    ]) {
      const res = await api(baseUrl, ep, {
        method: 'POST',
        body: { email: 'rogue@edudrishti.test', password: 'Password123!', role: 'SUPER_ADMIN' },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.code, 'PUBLIC_REGISTRATION_DISABLED');
    }
  });

  test('3. Bootstrap Neon Super Admin CLI + NEW_PASSWORD_REQUIRED + /auth/me + RS256 Cognito JWKS', async () => {
    const scriptPath = path.resolve(
      process.cwd(),
      'dist/scripts/bootstrap-neon-super-admin.js'
    );
    execFileSync(
      process.execPath,
      [
        scriptPath,
        `--email=${superAdminEmail}`,
        `--name=Super Admin ${runId}`,
        `--id=${superAdminMemberId}`,
        `--password=${superAdminTempPw}`,
      ],
      { stdio: 'pipe' }
    );

    const dbUser = await query(
      'SELECT id, role, status, password_hash, must_change_password FROM users WHERE LOWER(email) = LOWER($1)',
      [superAdminEmail]
    );
    assert.equal(dbUser.rows.length, 1);
    assert.equal(dbUser.rows[0].role, 'SUPER_ADMIN');
    assert.equal(dbUser.rows[0].must_change_password, true);
    assert.ok(dbUser.rows[0].password_hash.startsWith('scrypt$'));
    superAdminUserId = dbUser.rows[0].id;

    // First login yields NEW_PASSWORD_REQUIRED challenge
    const login1 = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: {
        identifier: superAdminEmail,
        password: superAdminTempPw,
        portal: 'super_admin',
      },
    });
    assert.equal(login1.status, 200);
    assert.equal(login1.body.data.status, 'NEW_PASSWORD_REQUIRED');
    assert.ok(login1.body.data.challengeToken);

    // Complete password setup
    const complete = await api(baseUrl, '/api/v1/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: login1.body.data.challengeToken,
        newPassword: superAdminPw,
        portal: 'super_admin',
      },
    });
    assert.equal(complete.status, 200);
    assert.equal(complete.body.data.status, 'AUTHENTICATED');
    assert.ok(complete.body.data.token);
    assert.equal(complete.body.data.user.role, 'SUPER_ADMIN');
    assert.equal(complete.body.data.user.passwordHash, undefined);
    superAdminToken = complete.body.data.token;

    // Challenge token replay must be rejected (revoked in Neon)
    const replay = await api(baseUrl, '/api/v1/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: login1.body.data.challengeToken,
        newPassword: 'AnotherStrong#2026',
        portal: 'super_admin',
      },
    });
    assert.equal(replay.status, 401);

    // /auth/me succeeds on super_admin portal, rejects student portal
    const meOk = await api(baseUrl, '/api/v1/auth/me?portal=super_admin', {
      token: superAdminToken,
    });
    assert.equal(meOk.status, 200);
    assert.equal(meOk.body.data.user.email, superAdminEmail);

    const meWrongPortal = await api(baseUrl, '/api/v1/auth/me?portal=student', {
      token: superAdminToken,
    });
    assert.equal(meWrongPortal.status, 403);
    assert.equal(meWrongPortal.body.code, 'PORTAL_UNAUTHORIZED');

    // RS256 Cognito JWT verified via JWKS fetcher resolves authoritative user from Neon
    const nowSec = Math.floor(Date.now() / 1000);
    const rs256Token = signRs256Jwt(rsaPrivateKey, rsaKid, {
      sub: superAdminUserId,
      email: superAdminEmail,
      token_use: 'id',
      iss: `https://cognito-idp.${env.COGNITO_REGION}.amazonaws.com/${env.COGNITO_USER_POOL_ID}`,
      aud: env.COGNITO_CLIENT_ID,
      jti: `rs256-${runId}`,
      iat: nowSec,
      exp: nowSec + 600,
    });
    const meRs256 = await api(baseUrl, '/api/v1/auth/me', { token: rs256Token });
    assert.equal(meRs256.status, 200);
    assert.equal(meRs256.body.data.user.id, superAdminUserId);
  });

  test('4. Admin governance, Last-Super-Admin protection (409), Student provisioning & RBAC', async () => {
    // Check if our bootstrapped super admin is the sole active SUPER_ADMIN
    const activeSupCount = await query(
      "SELECT COUNT(*)::INT AS c FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'"
    );
    if (activeSupCount.rows[0].c === 1) {
      const demoteRes = await api(
        baseUrl,
        `/api/v1/admin/admins/${encodeURIComponent(superAdminUserId)}`,
        {
          method: 'PATCH',
          token: superAdminToken,
          body: { status: 'INACTIVE' },
        }
      );
      assert.equal(demoteRes.status, 409);
      assert.equal(demoteRes.body.code, 'LAST_SUPER_ADMIN_PROTECTED');
    }

    // Create Portal Admin (without manage_pyqs)
    const createAdmin = await api(baseUrl, '/api/v1/admin/admins', {
      method: 'POST',
      token: superAdminToken,
      body: {
        name: `Portal Admin ${runId}`,
        email: portalAdminEmail,
        memberId: portalAdminMemberId,
        role: 'ADMIN',
        permissions: ['manage_students', 'manage_academics', 'view_audit_logs'],
        tempPassword: portalAdminTempPw,
      },
    });
    assert.equal(createAdmin.status, 201);
    portalAdminUserId = createAdmin.body.data.admin.id;

    // Portal Admin logs in & completes new password
    const adminChallenge = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: { identifier: portalAdminEmail, password: portalAdminTempPw, portal: 'admin' },
    });
    assert.equal(adminChallenge.status, 200);
    const adminAuth = await api(baseUrl, '/api/v1/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: adminChallenge.body.data.challengeToken,
        newPassword: portalAdminPw,
        portal: 'admin',
      },
    });
    assert.equal(adminAuth.status, 200);
    portalAdminToken = adminAuth.body.data.token;

    // Portal Admin cannot access /admin/admins (SUPER_ADMIN only)
    const adminsDenied = await api(baseUrl, '/api/v1/admin/admins', {
      token: portalAdminToken,
    });
    assert.equal(adminsDenied.status, 403);
    assert.equal(adminsDenied.body.code, 'FORBIDDEN_ROLE');

    // Portal Admin cannot assign role=SUPER_ADMIN when creating student
    const roleEscStudent = await api(baseUrl, '/api/v1/admin/students', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        name: 'Rogue Student',
        email: `rogue-${runId}@edudrishti.test`,
        memberId: `ROGUE-${runId}`,
        branch: 'CSE',
        semester: 4,
        role: 'SUPER_ADMIN',
      },
    });
    assert.equal(roleEscStudent.status, 403);
    assert.equal(roleEscStudent.body.code, 'ROLE_ELEVATION_FORBIDDEN');

    // Portal Admin creates Student 1 & Student 2
    const createS1 = await api(baseUrl, '/api/v1/admin/students', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        name: `Student One ${runId}`,
        email: student1Email,
        memberId: student1MemberId,
        branch: 'CSE',
        semester: 4,
        tempPassword: student1TempPw,
      },
    });
    assert.equal(createS1.status, 201);
    student1UserId = createS1.body.data.student.id;

    const createS2 = await api(baseUrl, '/api/v1/admin/students', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        name: `Student Two ${runId}`,
        email: student2Email,
        memberId: student2MemberId,
        branch: 'CSE',
        semester: 4,
        tempPassword: student2TempPw,
      },
    });
    assert.equal(createS2.status, 201);
    student2UserId = createS2.body.data.student.id;

    // Student 1 cannot login via admin portal
    const wrongPortal = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: { identifier: student1Email, password: student1TempPw, portal: 'admin' },
    });
    assert.equal(wrongPortal.status, 403);
    assert.equal(wrongPortal.body.code, 'PORTAL_UNAUTHORIZED');

    // Both students complete first-login password setup
    const s1Login = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: { identifier: student1MemberId, password: student1TempPw, portal: 'student' },
    });
    assert.equal(s1Login.status, 200);
    const s1Done = await api(baseUrl, '/api/v1/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: s1Login.body.data.challengeToken,
        newPassword: student1Pw,
        portal: 'student',
      },
    });
    assert.equal(s1Done.status, 200);
    student1Token = s1Done.body.data.token;

    const s2Login = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: { identifier: student2Email, password: student2TempPw, portal: 'student' },
    });
    const s2Done = await api(baseUrl, '/api/v1/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: s2Login.body.data.challengeToken,
        newPassword: student2Pw,
        portal: 'student',
      },
    });
    student2Token = s2Done.body.data.token;

    // Student self profile update allows bio/subjects/availabilitySlots, blocks role/branch
    const badProfile = await api(baseUrl, '/api/v1/auth/profile', {
      method: 'PATCH',
      token: student1Token,
      body: { bio: 'Trying elevation', role: 'ADMIN' },
    });
    assert.equal(badProfile.status, 403);
    assert.equal(badProfile.body.code, 'ROLE_ELEVATION_FORBIDDEN');

    const okProfile1 = await api(baseUrl, '/api/v1/auth/profile', {
      method: 'PATCH',
      token: student1Token,
      body: {
        bio: 'Algorithms & Systems enthusiast',
        studyMode: 'Hybrid',
        subjects: ['CS401', 'CS402'],
        availabilitySlots: ['Sat 5PM', 'Sun 10AM'],
      },
    });
    assert.equal(okProfile1.status, 200);
    assert.deepEqual(okProfile1.body.data.user.subjects, ['CS401', 'CS402']);

    await api(baseUrl, '/api/v1/auth/profile', {
      method: 'PATCH',
      token: student2Token,
      body: {
        subjects: ['CS401', 'CS502'],
        availabilitySlots: ['Sat 5PM'],
      },
    });
  });

  test('5. Live Neon persistence: Academics, Study Groups, Join Requests, Notifications, Matching & Restart', async () => {
    // Academics: Create Branch & Subject (referencing branch & semester)
    const branchCode = `TST${runId.slice(0, 4).toUpperCase()}`;
    const createBranch = await api(baseUrl, '/api/v1/academics/branches', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: branchCode,
        name: `Test Engineering ${runId}`,
        departmentHead: 'Dr. Test',
      },
    });
    assert.equal(createBranch.status, 201);
    const branchId = createBranch.body.data.branch.id;
    createdBranchIds.push(branchId);

    const subCode = `TS401${runId.slice(0, 3).toUpperCase()}`;
    const createSubject = await api(baseUrl, '/api/v1/academics/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: subCode,
        name: `Distributed Test Systems ${runId}`,
        branchId,
        semesterNumber: 4,
        credits: 4,
      },
    });
    assert.equal(createSubject.status, 201);
    const subjectId = createSubject.body.data.subject.id;
    createdSubjectIds.push(subjectId);
    assert.equal(createSubject.body.data.subject.branchId, branchId);
    assert.equal(createSubject.body.data.subject.semesterId, 'sem-4');

    // Study Groups: Student 1 creates group (CREATOR membership in transaction)
    const createGroup = await api(baseUrl, '/api/v1/groups', {
      method: 'POST',
      token: student1Token,
      body: {
        name: `Test Study Pod ${runId}`,
        subject: `Distributed Test Systems ${runId}`,
        subjectId,
        branch: 'CSE',
        semester: 4,
        studyMode: 'Hybrid',
        maxMembers: 2,
        tags: ['Test', 'Neon'],
      },
    });
    assert.equal(createGroup.status, 201);
    const groupId = createGroup.body.data.group.id;
    createdGroupIds.push(groupId);
    assert.ok(createGroup.body.data.group.memberIds.includes(student1UserId));

    // Student 2 submits join request -> Student 1 approves -> membership + notification created
    const joinReqRes = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(groupId)}/join-requests`,
      {
        method: 'POST',
        token: student2Token,
        body: { message: 'Would love to collaborate on CS401!' },
      }
    );
    assert.equal(joinReqRes.status, 201);
    const requestId = joinReqRes.body.data.joinRequest.id;

    // Student 2 cannot approve their own join request
    const selfApprove = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
      {
        method: 'PATCH',
        token: student2Token,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(selfApprove.status, 403);

    // Student 1 approves join request
    const approveRes = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
      {
        method: 'PATCH',
        token: student1Token,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.joinRequest.status, 'APPROVED');
    assert.ok(approveRes.body.data.group.memberIds.includes(student2UserId));

    // Student 2 received notification in Neon
    const notifRes = await api(baseUrl, '/api/v1/notifications?unreadOnly=true', {
      token: student2Token,
    });
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.data.notifications.some((n) => n.type === 'GROUP_JOIN_APPROVED'));

    // Capacity check: Portal Admin tries direct join on full maxMembers=2 group -> 409
    const fullJoin = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(groupId)}/join`,
      { method: 'POST', token: portalAdminToken }
    );
    assert.equal(fullJoin.status, 409);

    // Peer Learning & Smart Matching
    const tutorRes = await api(baseUrl, '/api/v1/tutors', {
      method: 'POST',
      token: student1Token,
      body: {
        subjects: ['CS401'],
        expertise: ['Concurrency', 'Virtual Memory'],
        availability: ['Sat 5PM'],
        hourlyNote: 'Free peer review',
        isAvailable: true,
      },
    });
    assert.equal(tutorRes.status, 200);

    const tutorReqRes = await api(baseUrl, '/api/v1/tutors/requests', {
      method: 'POST',
      token: student2Token,
      body: {
        tutorId: tutorRes.body.data.tutor.id,
        subject: 'CS401',
        topic: 'Deadlock avoidance',
        preferredTime: 'Sat 5PM',
      },
    });
    assert.equal(tutorReqRes.status, 201);

    const matchRes = await api(baseUrl, '/api/v1/matching/recommendations', {
      token: student1Token,
    });
    assert.equal(matchRes.status, 200);
    const matchWithS2 = matchRes.body.data.recommendations.find(
      (m) => m.matchedStudentId === student2UserId
    );
    assert.ok(matchWithS2, 'Smart matching must recommend Student 2');
    assert.ok(matchWithS2.compatibilityScore > 0);

    const acceptMatch = await api(
      baseUrl,
      `/api/v1/matching/${encodeURIComponent(matchWithS2.id)}/accept`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(acceptMatch.status, 200);
    assert.equal(acceptMatch.body.data.match.status, 'CONNECTED');

    // Simulate Server Restart: close HTTP server and start a fresh instance
    await serverInstance.close();
    serverInstance = await startHttpServer();
    baseUrl = serverInstance.baseUrl;

    const subjectAfterRestart = await api(
      baseUrl,
      `/api/v1/academics/subjects/${encodeURIComponent(subjectId)}`,
      { token: student1Token }
    );
    assert.equal(subjectAfterRestart.status, 200);
    assert.equal(subjectAfterRestart.body.data.subject.code, subCode);

    const groupAfterRestart = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(groupId)}`,
      { token: student2Token }
    );
    assert.equal(groupAfterRestart.status, 200);
    assert.equal(groupAfterRestart.body.data.group.memberCount, 2);
  });

  test('6. S3 Presigned Upload / Confirm / Download / Delete + Missing Credentials + Unauthorized Rejection', async () => {
    // Without AWS keys or injected S3Client -> 503 S3_NOT_CONFIGURED (never fakes success)
    setS3ClientForTests(null);
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;

    const noCredsRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: superAdminToken,
      body: {
        category: 'pyqs',
        fileName: 'CS401-2025.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 1024,
      },
    });
    assert.equal(noCredsRes.status, 503);
    assert.equal(noCredsRes.body.code, 'S3_NOT_CONFIGURED');

    // Inject mocked S3Client
    setS3ClientForTests(createMockS3Client());

    // Student & Admin without manage_pyqs cannot request PYQ upload URL
    const studentPyqDenied = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'pyqs',
        fileName: 'rogue.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 2048,
      },
    });
    assert.equal(studentPyqDenied.status, 403);

    const adminPyqDenied = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        category: 'pyqs',
        fileName: 'denied.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 2048,
      },
    });
    assert.equal(adminPyqDenied.status, 403);
    assert.equal(adminPyqDenied.body.code, 'FORBIDDEN_PERMISSION');

    // Unsupported MIME type rejected (400)
    const badMimeRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: superAdminToken,
      body: {
        category: 'pyqs',
        fileName: 'malware.exe',
        contentType: 'application/x-msdownload',
        fileSizeBytes: 2048,
      },
    });
    assert.equal(badMimeRes.status, 400);
    assert.equal(badMimeRes.body.code, 'UNSUPPORTED_FILE_TYPE');

    // Oversized file (> 25 MB) rejected (400)
    const oversizedRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: superAdminToken,
      body: {
        category: 'pyqs',
        fileName: 'huge.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 26 * 1024 * 1024,
      },
    });
    assert.equal(oversizedRes.status, 400);

    // Super Admin requests PYQ presigned upload URL (creates pending_upload_intent, NOT documents row)
    const uploadUrlRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: superAdminToken,
      body: {
        category: 'pyqs',
        fileName: `CS401-EndSem-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 4096,
        academicYear: '2025-26',
        branch: 'CSE',
        semester: 4,
        subjectCode: 'CS401',
        subjectName: 'Operating Systems',
        examType: 'End-Semester',
      },
    });
    assert.equal(uploadUrlRes.status, 201);
    const {
      intentId,
      uploadUrl,
      uploadHeaders,
      objectKey,
      bucketName,
      expiresInSeconds,
      maxFileSizeBytes,
    } = uploadUrlRes.body.data;
    assert.ok(intentId);
    createdIntentIds.push(intentId);
    assert.equal(uploadUrlRes.body.data.documentId, undefined);
    assert.ok(objectKey.startsWith('pyqs/'));
    assert.equal(bucketName, env.AWS_S3_BUCKET);
    assert.equal(expiresInSeconds, 300);
    assert.equal(maxFileSizeBytes, 25 * 1024 * 1024);
    assert.deepEqual(uploadHeaders, {
      'Content-Type': 'application/pdf',
      'x-amz-server-side-encryption': 'AES256',
    });
    assert.match(uploadUrl, /X-Amz-Signature=/);
    assert.match(uploadUrl, /x-amz-server-side-encryption/);

    // Verify 0 documents rows exist before confirm-upload; 1 PENDING intent exists
    const docsBeforeConfirm = await query(
      'SELECT id FROM documents WHERE object_key = $1',
      [objectKey]
    );
    assert.equal(docsBeforeConfirm.rows.length, 0);
    const intentBeforeConfirm = await query(
      'SELECT status FROM pending_upload_intents WHERE id = $1',
      [intentId]
    );
    assert.equal(intentBeforeConfirm.rows[0]?.status, 'PENDING');

    // Confirm before object exists in S3 fails with UPLOAD_NOT_FOUND
    const prematureConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: superAdminToken,
      body: { intentId, title: `CS401 End-Sem ${runId}` },
    });
    assert.equal(prematureConfirm.status, 400);
    assert.equal(prematureConfirm.body.code, 'UPLOAD_NOT_FOUND');

    // Simulate client PUT to S3 presigned URL
    mockS3Store.set(objectKey, {
      size: 4321,
      contentType: 'application/pdf',
      etag: '"mock-etag-pyq"',
    });

    // Confirm upload runs HeadObjectCommand, approves document, and inserts pyq_metadata
    const confirmRes = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: superAdminToken,
      body: {
        intentId,
        title: `CS401 End-Sem ${runId}`,
        academicYear: '2025-26',
        branch: 'CSE',
        semester: 4,
        subject: 'Operating Systems',
        subjectCode: 'CS401',
        examType: 'End-Semester',
      },
    });
    assert.equal(confirmRes.status, 200);
    const documentId = confirmRes.body.data.document.id;
    createdDocumentIds.push(documentId);
    assert.equal(confirmRes.body.data.document.approvalStatus, 'APPROVED');
    assert.equal(confirmRes.body.data.document.uploadStatus, 'CONFIRMED');
    assert.equal(confirmRes.body.data.document.etag, '"mock-etag-pyq"');
    assert.ok(confirmRes.body.data.document.verifiedAt);
    assert.equal(confirmRes.body.data.document.fileSizeBytes, 4321);
    assert.ok(confirmRes.body.data.metadataId);
    const pyqId = confirmRes.body.data.metadataId;

    const intentAfterConfirm = await query(
      'SELECT status FROM pending_upload_intents WHERE id = $1',
      [intentId]
    );
    assert.equal(intentAfterConfirm.rows[0]?.status, 'CONFIRMED');

    // Fetch file metadata & presigned download URL
    const getFileRes = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}`,
      { token: student1Token }
    );
    assert.equal(getFileRes.status, 200);
    assert.equal(getFileRes.body.data.document.objectKey, objectKey);

    const downloadRes = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}/download`,
      { token: student1Token }
    );
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.body.data.expiresInSeconds, 300);
    assert.match(downloadRes.body.data.downloadUrl, /X-Amz-Signature=/);

    const pyqDownloadRes = await api(
      baseUrl,
      `/api/v1/pyqs/${encodeURIComponent(pyqId)}/download-url`,
      { token: student1Token }
    );
    assert.equal(pyqDownloadRes.status, 200);
    assert.match(pyqDownloadRes.body.data.downloadUrl, /X-Amz-Signature=/);

    // Student cannot delete admin-uploaded file (403)
    const deleteDenied = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}`,
      { method: 'DELETE', token: student1Token }
    );
    assert.equal(deleteDenied.status, 403);

    // Non-permissioned Portal Admin cannot delete PYQ (403)
    const adminDeleteDenied = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}`,
      { method: 'DELETE', token: portalAdminToken }
    );
    assert.equal(adminDeleteDenied.status, 403);
    assert.equal(adminDeleteDenied.body.code, 'FORBIDDEN_PERMISSION');

    // Super Admin deletes file -> S3 DeleteObjectCommand + Neon cascade delete
    const deleteOk = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}`,
      { method: 'DELETE', token: superAdminToken }
    );
    assert.equal(deleteOk.status, 200);
    assert.equal(mockS3Store.has(objectKey), false);
    assert.ok(
      s3SendCalls.some(
        (c) => c.cmdName === 'DeleteObjectCommand' && c.key === objectKey
      )
    );

    const afterDelete = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(documentId)}`,
      { token: superAdminToken }
    );
    assert.equal(afterDelete.status, 404);

    // Student can upload to notes-pool, upvote, download, and delete own note
    const noteUploadUrl = await api(baseUrl, '/api/v1/notes-pool/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        fileName: `notes-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 1500,
        branch: 'CSE',
        semester: 4,
      },
    });
    assert.equal(noteUploadUrl.status, 201);
    const noteIntentId = noteUploadUrl.body.data.intentId;
    const noteKey = noteUploadUrl.body.data.objectKey;
    createdIntentIds.push(noteIntentId);
    assert.ok(noteKey.startsWith('notes-pool/'));

    mockS3Store.set(noteKey, { size: 1500, contentType: 'application/pdf' });

    const noteConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: {
        intentId: noteIntentId,
        title: `Deadlocks Cheat Sheet ${runId}`,
        summary: 'Banker algorithm summary',
        branch: 'CSE',
        semester: 4,
        subject: 'Operating Systems',
        subjectCode: 'CS401',
        tags: ['OS', 'Deadlocks'],
      },
    });
    assert.equal(noteConfirm.status, 200);
    createdDocumentIds.push(noteConfirm.body.data.document.id);
    const noteId = noteConfirm.body.data.metadataId;

    const upvote = await api(
      baseUrl,
      `/api/v1/notes-pool/${encodeURIComponent(noteId)}/upvote`,
      { method: 'POST', token: student2Token }
    );
    assert.equal(upvote.status, 200);
    assert.equal(upvote.body.data.note.upvotes, 1);

    const noteDelete = await api(
      baseUrl,
      `/api/v1/notes-pool/${encodeURIComponent(noteId)}`,
      { method: 'DELETE', token: student1Token }
    );
    assert.equal(noteDelete.status, 200);
  });

  test('7. Dashboards, Audit Logs, Change Password, and Logout Token Revocation in Neon', async () => {
    const adminDash = await api(baseUrl, '/api/v1/dashboard/admin', {
      token: portalAdminToken,
    });
    assert.equal(adminDash.status, 200);
    assert.ok(adminDash.body.data.counts.totalStudents >= 2);

    const studentDash = await api(baseUrl, '/api/v1/dashboard/student', {
      token: student1Token,
    });
    assert.equal(studentDash.status, 200);
    assert.ok(Array.isArray(studentDash.body.data.subjects));

    const logsRes = await api(baseUrl, '/api/v1/admin/audit-logs?limit=20', {
      token: portalAdminToken,
    });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.body.data.logs.length > 0);

    // Change password & verify new password works
    const nextStudentPw = 'UpdatedStud1#2026';
    const changePw = await api(baseUrl, '/api/v1/auth/change-password', {
      method: 'POST',
      token: student1Token,
      body: { oldPassword: student1Pw, newPassword: nextStudentPw },
    });
    assert.equal(changePw.status, 200);

    const relogin = await api(baseUrl, '/api/v1/auth/local-login', {
      method: 'POST',
      body: {
        identifier: student1Email,
        password: nextStudentPw,
        portal: 'student',
      },
    });
    assert.equal(relogin.status, 200);
    const freshToken = relogin.body.data.token;

    // Logout revokes JWT in Neon revoked_tokens
    const logoutRes = await api(baseUrl, '/api/v1/auth/logout', {
      method: 'POST',
      token: freshToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api(baseUrl, '/api/v1/auth/me', {
      token: freshToken,
    });
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.code, 'TOKEN_REVOKED');
  });

  test('8. Phase 2: /users/me alias & /subjects CRUD, PUT, branch/semester duplicate 409, cross-branch same code', async () => {
    // /api/v1/users/me alias works with same auth & portal enforcement
    const usersMeStudent = await api(baseUrl, '/api/v1/users/me?portal=student', {
      token: student1Token,
    });
    assert.equal(usersMeStudent.status, 200);
    assert.equal(usersMeStudent.body.data.user.email, student1Email);

    const usersMeAdmin = await api(baseUrl, '/api/v1/users/me?portal=admin', {
      token: portalAdminToken,
    });
    assert.equal(usersMeAdmin.status, 200);
    assert.equal(usersMeAdmin.body.data.user.email, portalAdminEmail);

    const usersMeMismatch = await api(baseUrl, '/api/v1/users/me?portal=admin', {
      token: student1Token,
    });
    assert.equal(usersMeMismatch.status, 403);
    assert.equal(usersMeMismatch.body.code, 'PORTAL_UNAUTHORIZED');

    // Create two distinct branches for scoped uniqueness verification
    const brACode = `P2A${runId.slice(0, 3).toUpperCase()}`;
    const brBCode = `P2B${runId.slice(0, 3).toUpperCase()}`;
    const brARes = await api(baseUrl, '/api/v1/academics/branches', {
      method: 'POST',
      token: portalAdminToken,
      body: { code: brACode, name: `Phase 2 Branch A ${runId}` },
    });
    assert.equal(brARes.status, 201);
    const branchAId = brARes.body.data.branch.id;
    createdBranchIds.push(branchAId);

    const brBRes = await api(baseUrl, '/api/v1/academics/branches', {
      method: 'POST',
      token: portalAdminToken,
      body: { code: brBCode, name: `Phase 2 Branch B ${runId}` },
    });
    assert.equal(brBRes.status, 201);
    const branchBId = brBRes.body.data.branch.id;
    createdBranchIds.push(branchBId);

    // Student cannot mutate /api/v1/subjects (403)
    const studentSubDenied = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: student1Token,
      body: {
        code: 'CS999',
        name: 'Denied Subject',
        branchId: branchAId,
        semesterNumber: 4,
      },
    });
    assert.equal(studentSubDenied.status, 403);

    // Create subject via /api/v1/subjects
    const sharedCode = `P2S${runId.slice(0, 4).toUpperCase()}`;
    const sub1Name = `Phase2 Compilers ${runId}`;
    const createSub1 = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: sharedCode.toLowerCase(),
        name: sub1Name,
        branchId: branchAId,
        semesterNumber: 4,
        credits: 4,
        description: 'Initial syllabus',
      },
    });
    assert.equal(createSub1.status, 201);
    const sub1 = createSub1.body.data.subject;
    createdSubjectIds.push(sub1.id);
    assert.equal(sub1.code, sharedCode);
    assert.equal(sub1.branchCode, brACode);
    assert.equal(sub1.branchName, `Phase 2 Branch A ${runId}`);

    // Duplicate code (case-insensitive) in same branch+semester -> 409 DUPLICATE_RESOURCE
    const dupCode = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: sharedCode.toLowerCase(),
        name: `Different Name ${runId}`,
        branchId: branchAId,
        semesterNumber: 4,
      },
    });
    assert.equal(dupCode.status, 409);
    assert.equal(dupCode.body.code, 'DUPLICATE_RESOURCE');

    // Duplicate name (case-insensitive) in same branch+semester -> 409 DUPLICATE_RESOURCE
    const dupName = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: `ALT${runId.slice(0, 4).toUpperCase()}`,
        name: sub1Name.toUpperCase(),
        branchId: branchAId,
        semesterNumber: 4,
      },
    });
    assert.equal(dupName.status, 409);
    assert.equal(dupName.body.code, 'DUPLICATE_RESOURCE');

    // Same code allowed across a different branch in the same semester
    const crossBranchSub = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: sharedCode,
        name: `Cross Branch Compilers ${runId}`,
        branchId: branchBId,
        semesterNumber: 4,
      },
    });
    assert.equal(crossBranchSub.status, 201);
    const sub2 = crossBranchSub.body.data.subject;
    createdSubjectIds.push(sub2.id);
    assert.equal(sub2.branchCode, brBCode);

    // Same code allowed in a different semester of the same branch
    const diffSemSub = await api(baseUrl, '/api/v1/subjects', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        code: sharedCode,
        name: `Sem 5 Compilers ${runId}`,
        branchId: branchAId,
        semesterNumber: 5,
      },
    });
    assert.equal(diffSemSub.status, 201);
    const sub3 = diffSemSub.body.data.subject;
    createdSubjectIds.push(sub3.id);

    // GET /api/v1/subjects & GET /api/v1/subjects/:id
    const listSubs = await api(
      baseUrl,
      `/api/v1/subjects?branchId=${encodeURIComponent(branchAId)}&semesterNumber=4`,
      { token: student1Token }
    );
    assert.equal(listSubs.status, 200);
    assert.equal(listSubs.body.data.subjects.length, 1);
    assert.equal(listSubs.body.data.subjects[0].branchCode, brACode);

    const getSub = await api(baseUrl, `/api/v1/subjects/${encodeURIComponent(sub1.id)}`, {
      token: student1Token,
    });
    assert.equal(getSub.status, 200);
    assert.equal(getSub.body.data.subject.branchCode, brACode);
    assert.equal(getSub.body.data.subject.branchName, `Phase 2 Branch A ${runId}`);

    // PUT /api/v1/subjects/:id & PUT /api/v1/academics/subjects/:id
    const putSub1 = await api(baseUrl, `/api/v1/subjects/${encodeURIComponent(sub1.id)}`, {
      method: 'PUT',
      token: portalAdminToken,
      body: { name: `Phase2 Advanced Compilers ${runId}`, credits: 5 },
    });
    assert.equal(putSub1.status, 200);
    assert.equal(putSub1.body.data.subject.credits, 5);
    assert.equal(putSub1.body.data.subject.branchCode, brACode);

    const putSub2 = await api(
      baseUrl,
      `/api/v1/academics/subjects/${encodeURIComponent(sub2.id)}`,
      {
        method: 'PUT',
        token: portalAdminToken,
        body: { credits: 3 },
      }
    );
    assert.equal(putSub2.status, 200);
    assert.equal(putSub2.body.data.subject.credits, 3);

    // Updating sub3 into (branchA, sem4) with colliding code -> 409 DUPLICATE_RESOURCE
    const putCollision = await api(baseUrl, `/api/v1/subjects/${encodeURIComponent(sub3.id)}`, {
      method: 'PUT',
      token: portalAdminToken,
      body: { semesterNumber: 4 },
    });
    assert.equal(putCollision.status, 409);
    assert.equal(putCollision.body.code, 'DUPLICATE_RESOURCE');

    // DELETE /api/v1/subjects/:id
    const delSub3 = await api(baseUrl, `/api/v1/subjects/${encodeURIComponent(sub3.id)}`, {
      method: 'DELETE',
      token: portalAdminToken,
    });
    assert.equal(delSub3.status, 200);
    assert.equal(delSub3.body.data.deleted, true);

    const getDeletedSub = await api(baseUrl, `/api/v1/subjects/${encodeURIComponent(sub3.id)}`, {
      token: student1Token,
    });
    assert.equal(getDeletedSub.status, 404);
  });

  test('9. Phase 2: /study-groups & /groups routes, joinPolicy, capacity/shrink/leave guards, archive & DB pool restart', async () => {
    // Student 1 creates an OPEN group (maxMembers = 3) via /api/v1/study-groups
    const openCreate = await api(baseUrl, '/api/v1/study-groups', {
      method: 'POST',
      token: student1Token,
      body: {
        name: `Open Study Pod ${runId}`,
        subject: 'Operating Systems',
        branch: 'CSE',
        semester: 4,
        studyMode: 'Hybrid',
        maxMembers: 3,
        joinPolicy: 'OPEN',
        tags: ['Phase2', 'Open'],
      },
    });
    assert.equal(openCreate.status, 201);
    const openGroupId = openCreate.body.data.group.id;
    createdGroupIds.push(openGroupId);
    assert.equal(openCreate.body.data.group.status, 'ACTIVE');
    assert.equal(openCreate.body.data.group.joinPolicy, 'OPEN');

    // Student 2 & Portal Admin join OPEN group (reaches capacity 3/3)
    const s2Join = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}/join`,
      { method: 'POST', token: student2Token }
    );
    assert.equal(s2Join.status, 200);
    assert.equal(s2Join.body.data.group.memberCount, 2);

    const adminJoin = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(openGroupId)}/join`,
      { method: 'POST', token: portalAdminToken }
    );
    assert.equal(adminJoin.status, 200);
    assert.equal(adminJoin.body.data.group.memberCount, 3);

    // Capacity guard: Super Admin blocked at maxMembers=3 -> 409 GROUP_CAPACITY_REACHED
    const overCapacityJoin = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}/join`,
      { method: 'POST', token: superAdminToken }
    );
    assert.equal(overCapacityJoin.status, 409);
    assert.equal(overCapacityJoin.body.code, 'GROUP_CAPACITY_REACHED');

    // Shrink guard: cannot reduce maxMembers below active member count (3) -> 400 VALIDATION_ERROR
    const shrinkRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { maxMembers: 2 },
      }
    );
    assert.equal(shrinkRes.status, 400);
    assert.equal(shrinkRes.body.code, 'VALIDATION_ERROR');

    // Non-creator student cannot PUT update group (403)
    const nonCreatorPut = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}`,
      {
        method: 'PUT',
        token: student2Token,
        body: { description: 'Unauthorized edit' },
      }
    );
    assert.equal(nonCreatorPut.status, 403);

    // Creator updates group via PUT
    const creatorPut = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { description: 'Updated via PUT', maxMembers: 4 },
      }
    );
    assert.equal(creatorPut.status, 200);
    assert.equal(creatorPut.body.data.group.description, 'Updated via PUT');
    assert.equal(creatorPut.body.data.group.maxMembers, 4);

    // Creator leave guard: Student 1 cannot leave active group while other members exist (400 CREATOR_CANNOT_LEAVE)
    const creatorLeave = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}/leave`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(creatorLeave.status, 400);
    assert.equal(creatorLeave.body.code, 'CREATOR_CANNOT_LEAVE');

    // Non-creator leaves cleanly
    const adminLeave = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}/leave`,
      { method: 'POST', token: portalAdminToken }
    );
    assert.equal(adminLeave.status, 200);
    assert.equal(adminLeave.body.data.group.memberCount, 2);

    // GET /created, /joined, /my, and ?scope=
    const createdRes = await api(baseUrl, '/api/v1/study-groups/created', {
      token: student1Token,
    });
    assert.equal(createdRes.status, 200);
    assert.ok(createdRes.body.data.groups.some((g) => g.id === openGroupId));

    const joinedRes = await api(baseUrl, '/api/v1/study-groups/joined', {
      token: student2Token,
    });
    assert.equal(joinedRes.status, 200);
    assert.ok(joinedRes.body.data.groups.some((g) => g.id === openGroupId));

    const myRes = await api(baseUrl, '/api/v1/groups/my', {
      token: student2Token,
    });
    assert.equal(myRes.status, 200);
    assert.ok(myRes.body.data.groups.some((g) => g.id === openGroupId));

    // GET /:id & /:id/members & /:id/memberships DTO fields
    const detailRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}`,
      { token: student1Token }
    );
    assert.equal(detailRes.status, 200);
    assert.ok(Array.isArray(detailRes.body.data.group.members));
    assert.ok(Array.isArray(detailRes.body.data.group.joinRequests));
    const firstMember = detailRes.body.data.group.members[0];
    assert.ok(firstMember.id);
    assert.equal(firstMember.userId, student1UserId);
    assert.equal(firstMember.membershipRole, 'CREATOR');
    assert.equal(firstMember.membershipStatus, 'ACTIVE');
    assert.ok(firstMember.memberId);
    assert.ok(firstMember.email);
    assert.ok(firstMember.avatarInitials);
    assert.ok(firstMember.joinedAt);

    const membersRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}/members`,
      { token: student2Token }
    );
    assert.equal(membersRes.status, 200);
    assert.equal(membersRes.body.data.members.length, 2);

    const membershipsRes = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(openGroupId)}/memberships`,
      { token: student2Token }
    );
    assert.equal(membershipsRes.status, 200);
    assert.equal(membershipsRes.body.data.memberships.length, 2);

    // RESTRICTED group workflow
    const restrictedCreate = await api(baseUrl, '/api/v1/study-groups', {
      method: 'POST',
      token: student1Token,
      body: {
        name: `Restricted Pod ${runId}`,
        subject: 'DBMS',
        branch: 'CSE',
        semester: 4,
        maxMembers: 2,
        joinPolicy: 'RESTRICTED',
      },
    });
    assert.equal(restrictedCreate.status, 201);
    const restrictedGroupId = restrictedCreate.body.data.group.id;
    createdGroupIds.push(restrictedGroupId);
    assert.equal(restrictedCreate.body.data.group.joinPolicy, 'RESTRICTED');

    // Direct /join rejected on RESTRICTED group (403 RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED)
    const directJoinBlocked = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join`,
      { method: 'POST', token: student2Token }
    );
    assert.equal(directJoinBlocked.status, 403);
    assert.equal(directJoinBlocked.body.code, 'RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED');

    // Student 2 submits join request; duplicate PENDING request rejected (409)
    const s2Req = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests`,
      {
        method: 'POST',
        token: student2Token,
        body: { message: 'Please admit me' },
      }
    );
    assert.equal(s2Req.status, 201);
    const s2ReqId = s2Req.body.data.joinRequest.id;

    const dupPendingReq = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests`,
      {
        method: 'POST',
        token: student2Token,
        body: { message: 'Duplicate request' },
      }
    );
    assert.equal(dupPendingReq.status, 409);

    // Portal Admin submits join request -> Student 1 rejects via PUT -> re-transition blocked (409 INVALID_STATUS_TRANSITION)
    const adminReq = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests`,
      {
        method: 'POST',
        token: portalAdminToken,
        body: { message: 'Admin observer request' },
      }
    );
    assert.equal(adminReq.status, 201);
    const adminReqId = adminReq.body.data.joinRequest.id;

    const rejectAdminReq = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests/${encodeURIComponent(adminReqId)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { status: 'REJECTED' },
      }
    );
    assert.equal(rejectAdminReq.status, 200);
    assert.equal(rejectAdminReq.body.data.joinRequest.status, 'REJECTED');

    const reTransitionRejected = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests/${encodeURIComponent(adminReqId)}`,
      {
        method: 'PATCH',
        token: student1Token,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(reTransitionRejected.status, 409);
    assert.equal(reTransitionRejected.body.code, 'INVALID_STATUS_TRANSITION');

    // Approve Student 2's request via PUT -> membership created -> re-transition blocked (409)
    const approveS2Req = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests/${encodeURIComponent(s2ReqId)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(approveS2Req.status, 200);
    assert.equal(approveS2Req.body.data.joinRequest.status, 'APPROVED');
    assert.equal(approveS2Req.body.data.group.memberCount, 2);

    const reTransitionApproved = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests/${encodeURIComponent(s2ReqId)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { status: 'REJECTED' },
      }
    );
    assert.equal(reTransitionApproved.status, 409);
    assert.equal(reTransitionApproved.body.code, 'INVALID_STATUS_TRANSITION');

    // Capacity guard on reviewJoinRequest: approving 3rd user when maxMembers=2 -> 409 GROUP_CAPACITY_REACHED
    const supReq = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests`,
      {
        method: 'POST',
        token: superAdminToken,
        body: { message: 'Requesting when full' },
      }
    );
    assert.equal(supReq.status, 201);
    const approveAtCapacity = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests/${encodeURIComponent(supReq.body.data.joinRequest.id)}`,
      {
        method: 'PUT',
        token: student1Token,
        body: { status: 'APPROVED' },
      }
    );
    assert.equal(approveAtCapacity.status, 409);
    assert.equal(approveAtCapacity.body.code, 'GROUP_CAPACITY_REACHED');

    // Archive restricted group via POST /:groupId/archive
    const archiveRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/archive`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(archiveRes.status, 200);
    assert.equal(archiveRes.body.data.archived, true);
    assert.equal(archiveRes.body.data.group.status, 'ARCHIVED');

    // Filter ?status=ARCHIVED&joinPolicy=RESTRICTED vs ?status=ACTIVE
    const archivedList = await api(
      baseUrl,
      '/api/v1/study-groups?status=ARCHIVED&joinPolicy=RESTRICTED',
      { token: student1Token }
    );
    assert.equal(archivedList.status, 200);
    assert.ok(archivedList.body.data.groups.some((g) => g.id === restrictedGroupId));

    const activeList = await api(baseUrl, '/api/v1/study-groups?status=ACTIVE', {
      token: student1Token,
    });
    assert.equal(activeList.status, 200);
    assert.equal(
      activeList.body.data.groups.some((g) => g.id === restrictedGroupId),
      false
    );

    // Joining archived group is rejected (409)
    const joinArchived = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}/join-requests`,
      {
        method: 'POST',
        token: superAdminToken,
        body: { message: 'Should fail on archived group' },
      }
    );
    assert.equal(joinArchived.status, 409);

    // DELETE /:groupId?archive=true archives; hard DELETE removes
    const tempGroupRes = await api(baseUrl, '/api/v1/study-groups', {
      method: 'POST',
      token: student1Token,
      body: { name: `Temp Archive Delete ${runId}`, subject: 'OS' },
    });
    assert.equal(tempGroupRes.status, 201);
    const tempGroupId = tempGroupRes.body.data.group.id;
    createdGroupIds.push(tempGroupId);

    const softDeleteRes = await api(
      baseUrl,
      `/api/v1/groups/${encodeURIComponent(tempGroupId)}?archive=true`,
      { method: 'DELETE', token: student1Token }
    );
    assert.equal(softDeleteRes.status, 200);
    assert.equal(softDeleteRes.body.data.archived, true);
    assert.equal(softDeleteRes.body.data.group.status, 'ARCHIVED');

    const hardDeleteRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(tempGroupId)}`,
      { method: 'DELETE', token: student1Token }
    );
    assert.equal(hardDeleteRes.status, 200);
    assert.equal(hardDeleteRes.body.data.deleted, true);

    const afterHardDelete = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(tempGroupId)}`,
      { token: student1Token }
    );
    assert.equal(afterHardDelete.status, 404);

    // Verify persistence across a fresh Neon DB pool & fresh HTTP server restart
    await serverInstance.close();
    await closePool();
    serverInstance = await startHttpServer();
    baseUrl = serverInstance.baseUrl;

    const persistedOpen = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(openGroupId)}`,
      { token: student2Token }
    );
    assert.equal(persistedOpen.status, 200);
    assert.equal(persistedOpen.body.data.group.description, 'Updated via PUT');
    assert.equal(persistedOpen.body.data.group.maxMembers, 4);
    assert.equal(persistedOpen.body.data.group.memberCount, 2);

    const persistedArchived = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(restrictedGroupId)}`,
      { token: student1Token }
    );
    assert.equal(persistedArchived.status, 200);
    assert.equal(persistedArchived.body.data.group.status, 'ARCHIVED');
    assert.equal(persistedArchived.body.data.group.joinPolicy, 'RESTRICTED');
  });

  test('10. Phase 3: S3 HeadObject verification, cleanupAbandonedUploads, GET /files pagination & RBAC, group-attachments, approval moderation', async () => {
    setS3ClientForTests(createMockS3Client());

    // 1. Verification failure: oversize / MIME mismatch / checksum mismatch reject & clean up S3 object without inserting documents row
    const badSizeUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'notes-pool',
        fileName: `oversize-check-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 2048,
      },
    });
    assert.equal(badSizeUpload.status, 201);
    const badSizeIntentId = badSizeUpload.body.data.intentId;
    const badSizeKey = badSizeUpload.body.data.objectKey;
    createdIntentIds.push(badSizeIntentId);

    mockS3Store.set(badSizeKey, {
      size: 26 * 1024 * 1024, // exceeds 25 MB
      contentType: 'application/pdf',
    });
    const badSizeConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: { intentId: badSizeIntentId },
    });
    assert.equal(badSizeConfirm.status, 400);
    assert.equal(badSizeConfirm.body.code, 'VALIDATION_ERROR');
    assert.equal(mockS3Store.has(badSizeKey), false);
    const badSizeDocs = await query('SELECT id FROM documents WHERE object_key = $1', [badSizeKey]);
    assert.equal(badSizeDocs.rows.length, 0);
    const badSizeIntent = await query('SELECT status FROM pending_upload_intents WHERE id = $1', [badSizeIntentId]);
    assert.equal(badSizeIntent.rows[0]?.status, 'FAILED');

    const badMimeUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'notes-pool',
        fileName: `mime-mismatch-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 1024,
      },
    });
    assert.equal(badMimeUpload.status, 201);
    const badMimeIntentId = badMimeUpload.body.data.intentId;
    const badMimeKey = badMimeUpload.body.data.objectKey;
    createdIntentIds.push(badMimeIntentId);

    mockS3Store.set(badMimeKey, {
      size: 1024,
      contentType: 'application/x-msdownload',
    });
    const badMimeConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: { intentId: badMimeIntentId },
    });
    assert.equal(badMimeConfirm.status, 400);
    assert.equal(badMimeConfirm.body.code, 'VALIDATION_ERROR');
    assert.equal(mockS3Store.has(badMimeKey), false);
    const badMimeDocs = await query('SELECT id FROM documents WHERE object_key = $1', [badMimeKey]);
    assert.equal(badMimeDocs.rows.length, 0);

    // Checksum mismatch check
    const checksumUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'notes-pool',
        fileName: `checksum-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 1024,
        checksumSha256: 'expected-sha256-abc',
      },
    });
    assert.equal(checksumUpload.status, 201);
    const checksumIntentId = checksumUpload.body.data.intentId;
    const checksumKey = checksumUpload.body.data.objectKey;
    createdIntentIds.push(checksumIntentId);

    mockS3Store.set(checksumKey, {
      size: 1024,
      contentType: 'application/pdf',
      checksumSha256: 'wrong-sha256-xyz',
    });
    const checksumConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: { intentId: checksumIntentId },
    });
    assert.equal(checksumConfirm.status, 400);
    assert.equal(checksumConfirm.body.code, 'VALIDATION_ERROR');
    assert.equal(mockS3Store.has(checksumKey), false);

    // 2. cleanupAbandonedUploads expires stale pending intents & deletes orphaned S3 objects
    const staleUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'notes-pool',
        fileName: `abandoned-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 1200,
      },
    });
    assert.equal(staleUpload.status, 201);
    const staleIntentId = staleUpload.body.data.intentId;
    const staleKey = staleUpload.body.data.objectKey;
    createdIntentIds.push(staleIntentId);
    mockS3Store.set(staleKey, { size: 1200, contentType: 'application/pdf' });

    await query(
      "UPDATE pending_upload_intents SET expires_at = NOW() - INTERVAL '5 minutes' WHERE id = $1",
      [staleIntentId]
    );

    const studentCleanupDenied = await api(baseUrl, '/api/v1/files/cleanup-abandoned', {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(studentCleanupDenied.status, 403);

    const adminCleanupOk = await api(baseUrl, '/api/v1/files/cleanup-abandoned', {
      method: 'POST',
      token: portalAdminToken,
    });
    assert.equal(adminCleanupOk.status, 200);
    assert.ok(adminCleanupOk.body.data.cleanedCount >= 1);
    assert.ok(adminCleanupOk.body.data.s3DeletedCount >= 1);
    assert.equal(mockS3Store.has(staleKey), false);

    const staleIntentAfter = await query(
      'SELECT status FROM pending_upload_intents WHERE id = $1',
      [staleIntentId]
    );
    assert.equal(staleIntentAfter.rows[0]?.status, 'EXPIRED');

    // 3. group-attachments: requires groupId, member upload/read/download allowed, non-member blocked (403), group delete cleans up S3 + documents
    const missingGroupId = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'group-attachments',
        fileName: 'no-group.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 512,
      },
    });
    assert.equal(missingGroupId.status, 400);
    assert.equal(missingGroupId.body.code, 'VALIDATION_ERROR');

    const privateGroupRes = await api(baseUrl, '/api/v1/study-groups', {
      method: 'POST',
      token: student1Token,
      body: {
        name: `Private Files Pod ${runId}`,
        subject: 'Computer Networks',
        branch: 'CSE',
        semester: 5,
      },
    });
    assert.equal(privateGroupRes.status, 201);
    const privateGroupId = privateGroupRes.body.data.group.id;
    createdGroupIds.push(privateGroupId);

    // Non-member student2 cannot upload to privateGroupId
    const nonMemberUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student2Token,
      body: {
        category: 'group-attachments',
        groupId: privateGroupId,
        fileName: 'intruder.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 512,
      },
    });
    assert.equal(nonMemberUpload.status, 403);
    assert.equal(nonMemberUpload.body.code, 'GROUP_MEMBERSHIP_REQUIRED');

    // Member student1 uploads group attachment -> key prefix group-attachments/<groupId>/...
    const grpUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'group-attachments',
        groupId: privateGroupId,
        fileName: `Pod Notes ${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 2222,
      },
    });
    assert.equal(grpUpload.status, 201);
    const grpIntentId = grpUpload.body.data.intentId;
    const grpObjectKey = grpUpload.body.data.objectKey;
    createdIntentIds.push(grpIntentId);
    assert.ok(grpObjectKey.startsWith(`group-attachments/${privateGroupId}/`));
    assert.equal(grpUpload.body.data.uploadHeaders['x-amz-server-side-encryption'], 'AES256');

    mockS3Store.set(grpObjectKey, { size: 2222, contentType: 'application/pdf' });
    const grpConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: { intentId: grpIntentId },
    });
    assert.equal(grpConfirm.status, 200);
    const grpDocId = grpConfirm.body.data.document.id;
    createdDocumentIds.push(grpDocId);

    // Member student1 can read metadata, download, and list group files
    const memberMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(grpDocId)}`,
      { token: student1Token }
    );
    assert.equal(memberMeta.status, 200);

    const memberDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(grpDocId)}/download`,
      { token: student1Token }
    );
    assert.equal(memberDownload.status, 200);

    const memberList = await api(
      baseUrl,
      `/api/v1/files?category=group-attachments&groupId=${encodeURIComponent(privateGroupId)}`,
      { token: student1Token }
    );
    assert.equal(memberList.status, 200);
    assert.equal(memberList.body.data.items.length, 1);
    assert.equal(memberList.body.data.items[0].id, grpDocId);

    // Non-member student2 is blocked (403) on metadata, download, and group listing, and does not see it in general listing
    const nonMemberMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(grpDocId)}`,
      { token: student2Token }
    );
    assert.equal(nonMemberMeta.status, 403);
    assert.equal(nonMemberMeta.body.code, 'GROUP_MEMBERSHIP_REQUIRED');

    const nonMemberDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(grpDocId)}/download`,
      { token: student2Token }
    );
    assert.equal(nonMemberDownload.status, 403);
    assert.equal(nonMemberDownload.body.code, 'GROUP_MEMBERSHIP_REQUIRED');

    const nonMemberGroupList = await api(
      baseUrl,
      `/api/v1/files?groupId=${encodeURIComponent(privateGroupId)}`,
      { token: student2Token }
    );
    assert.equal(nonMemberGroupList.status, 403);
    assert.equal(nonMemberGroupList.body.code, 'GROUP_MEMBERSHIP_REQUIRED');

    const nonMemberGeneralList = await api(
      baseUrl,
      '/api/v1/files?category=group-attachments',
      { token: student2Token }
    );
    assert.equal(nonMemberGeneralList.status, 200);
    assert.equal(
      nonMemberGeneralList.body.data.items.some((d) => d.id === grpDocId),
      false
    );

    // Non-permissioned Portal Admin cannot delete group attachment
    const adminGrpDelDenied = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(grpDocId)}`,
      { method: 'DELETE', token: portalAdminToken }
    );
    assert.equal(adminGrpDelDenied.status, 403);
    assert.equal(adminGrpDelDenied.body.code, 'FORBIDDEN_PERMISSION');

    // Deleting the study group cleans up GROUP_FILE documents + S3 objects
    const delGrpRes = await api(
      baseUrl,
      `/api/v1/study-groups/${encodeURIComponent(privateGroupId)}`,
      { method: 'DELETE', token: student1Token }
    );
    assert.equal(delGrpRes.status, 200);
    assert.equal(mockS3Store.has(grpObjectKey), false);
    const grpDocsAfterDel = await query('SELECT id FROM documents WHERE id = $1', [grpDocId]);
    assert.equal(grpDocsAfterDel.rows.length, 0);

    // 4. Approval moderation workflow (PENDING -> APPROVED -> REJECTED) + GET /api/v1/files pagination & filtering
    const modNoteUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: student1Token,
      body: {
        category: 'notes-pool',
        fileName: `moderated-note-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 1800,
        branch: 'CSE',
        semester: 4,
      },
    });
    assert.equal(modNoteUpload.status, 201);
    const modIntentId = modNoteUpload.body.data.intentId;
    const modKey = modNoteUpload.body.data.objectKey;
    createdIntentIds.push(modIntentId);
    mockS3Store.set(modKey, { size: 1800, contentType: 'application/pdf' });

    const modConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: student1Token,
      body: {
        intentId: modIntentId,
        approvalStatus: 'PENDING',
        title: `Moderated Note ${runId}`,
        branch: 'CSE',
        semester: 4,
        subject: 'Computer Networks',
        subjectCode: 'CS501',
      },
    });
    assert.equal(modConfirm.status, 200);
    const modDocId = modConfirm.body.data.document.id;
    createdDocumentIds.push(modDocId);
    assert.equal(modConfirm.body.data.document.approvalStatus, 'PENDING');

    // Other student blocked while PENDING; owner allowed
    const s2PendingMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}`,
      { token: student2Token }
    );
    assert.equal(s2PendingMeta.status, 403);
    assert.equal(s2PendingMeta.body.code, 'DOCUMENT_PENDING_APPROVAL');

    const s2PendingDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/download`,
      { token: student2Token }
    );
    assert.equal(s2PendingDownload.status, 403);

    const s1PendingMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}`,
      { token: student1Token }
    );
    assert.equal(s1PendingMeta.status, 200);

    // Non-permissioned admin cannot moderate approval status
    const adminModDenied = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/approval`,
      {
        method: 'PATCH',
        token: portalAdminToken,
        body: { approvalStatus: 'APPROVED' },
      }
    );
    assert.equal(adminModDenied.status, 403);
    assert.equal(adminModDenied.body.code, 'FORBIDDEN_PERMISSION');

    // Super Admin approves -> student2 can access + appears in paginated GET /api/v1/files & /notes-pool
    const approveNote = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/approval`,
      {
        method: 'PATCH',
        token: superAdminToken,
        body: { approvalStatus: 'APPROVED' },
      }
    );
    assert.equal(approveNote.status, 200);
    assert.equal(approveNote.body.data.document.approvalStatus, 'APPROVED');

    const s2ApprovedDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/download`,
      { token: student2Token }
    );
    assert.equal(s2ApprovedDownload.status, 200);

    const filesPage1 = await api(
      baseUrl,
      `/api/v1/files?category=notes-pool&branch=CSE&semester=4&search=${encodeURIComponent(runId)}&page=1&limit=1`,
      { token: student2Token }
    );
    assert.equal(filesPage1.status, 200);
    assert.equal(filesPage1.body.data.items.length, 1);
    assert.equal(filesPage1.body.data.pagination.page, 1);
    assert.equal(filesPage1.body.data.pagination.limit, 1);
    assert.ok(filesPage1.body.data.pagination.total >= 1);
    assert.ok(filesPage1.body.data.pagination.totalPages >= 1);

    // Super Admin rejects -> students blocked (403 DOCUMENT_REJECTED)
    const rejectNote = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/approval`,
      {
        method: 'PATCH',
        token: superAdminToken,
        body: { approvalStatus: 'REJECTED' },
      }
    );
    assert.equal(rejectNote.status, 200);
    assert.equal(rejectNote.body.data.document.approvalStatus, 'REJECTED');

    const s2RejectedMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}`,
      { token: student2Token }
    );
    assert.equal(s2RejectedMeta.status, 403);
    assert.equal(s2RejectedMeta.body.code, 'DOCUMENT_REJECTED');

    const s1RejectedDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}/download`,
      { token: student1Token }
    );
    assert.equal(s1RejectedDownload.status, 403);
    assert.equal(s1RejectedDownload.body.code, 'DOCUMENT_REJECTED');

    // Unverified upload_status !== 'CONFIRMED' blocked with 400 UPLOAD_NOT_VERIFIED
    await query(
      "UPDATE documents SET upload_status = 'PENDING_UPLOAD' WHERE id = $1",
      [modDocId]
    );
    const unverifiedMeta = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(modDocId)}`,
      { token: superAdminToken }
    );
    assert.equal(unverifiedMeta.status, 400);
    assert.equal(unverifiedMeta.body.code, 'UPLOAD_NOT_VERIFIED');
  });
});
