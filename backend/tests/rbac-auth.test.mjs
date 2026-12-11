import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createSign, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createLocalServer } = require('../dist/src/local/server.js');

const COGNITO_REGION = 'us-east-1';
const COGNITO_POOL_ID = 'us-east-1_blt6qzv6M';
const COGNITO_CLIENT_ID = '4cef2pvemeh3a2i8dfcibadum9';
const COGNITO_ISSUER = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/${COGNITO_POOL_ID}`;

function signRs256Jwt(privateKey, kid, payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString(
    'base64url'
  );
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

describe('EduDrishti Local-First Backend RBAC & Auth Security Suite (12 Scenarios)', () => {
  let tmpDir;
  let dbPath;
  let logPath;
  let serverInstance;
  let baseUrl;
  let rsaPrivateKey;
  let rsaJwk;
  const rsaKid = 'test-cognito-rsa-key-1';

  const superAdminEmail = 'superadmin@edudrishti.edu';
  const superAdminId = 'ADM-SUPER-001';
  const superAdminTempPw = 'InitSuper#2026';
  const superAdminPw = 'StrongSuper#2026';
  let superAdminUserId;
  let superAdminToken;

  const portalAdminEmail = 'portaladmin@edudrishti.edu';
  const portalAdminTempPw = 'InitAdmin#2026';
  const portalAdminPw = 'StrongAdmin#2026';
  let portalAdminToken;

  const studentEmail = 'student1@edudrishti.edu';
  const studentMemberId = 'ED2026CSE001';
  const studentTempPw = 'InitStudent#2026';
  const studentPw = 'StrongStudent#2026';
  let studentUserId;
  let studentToken;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edudrishti-rbac-'));
    dbPath = path.join(tmpDir, 'edudrishti.db.json');
    logPath = path.join(tmpDir, 'edudrishti.log');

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

    serverInstance = createLocalServer({
      host: '127.0.0.1',
      port: 0,
      dbPath,
      logPath,
      consoleLog: false,
      cognitoProvisioningEnabled: false,
      jwtOptions: {
        region: COGNITO_REGION,
        userPoolId: COGNITO_POOL_ID,
        clientId: COGNITO_CLIENT_ID,
        localJwtSecret: 'test-local-jwt-secret-with-more-than-32-chars',
        jwksFetcher: async (url) => {
          assert.equal(url, `${COGNITO_ISSUER}/.well-known/jwks.json`);
          return { keys: [rsaJwk] };
        },
      },
    });

    const started = await serverInstance.start();
    baseUrl = started.url;
  });

  after(async () => {
    if (serverInstance) {
      await serverInstance.close();
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Scenario 1: Zero hardcoded user credentials in seed DB and healthy /health endpoint', async () => {
    const health = await api(baseUrl, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.mode, 'local');
    assert.equal(health.body.cognitoPoolId, COGNITO_POOL_ID);
    assert.equal(health.body.region, COGNITO_REGION);

    const rawDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(rawDb.users.length, 0, 'Seed DB must contain ZERO hardcoded users or passwords');
    assert.ok(rawDb.branches.length > 0, 'Seed DB must contain academic branches');
    assert.ok(rawDb.semesters.length > 0, 'Seed DB must contain semesters');
    assert.ok(rawDb.subjects.length > 0, 'Seed DB must contain subjects');
    assert.ok(rawDb.pyqs.length > 0, 'Seed DB must contain PYQs');
    assert.ok(rawDb.resources.length > 0, 'Seed DB must contain resources');
    assert.ok(rawDb.groups.length > 0, 'Seed DB must contain study groups');
    assert.ok(rawDb.tutors.length > 0, 'Seed DB must contain tutors');
  });

  test('Scenario 2: All public registration endpoints are strictly disabled (403)', async () => {
    const endpoints = ['/auth/register', '/auth/signup', '/register', '/signup'];
    for (const ep of endpoints) {
      const res = await api(baseUrl, ep, {
        method: 'POST',
        body: {
          name: 'Rogue User',
          email: 'rogue@edudrishti.edu',
          password: 'Password123!',
          role: 'SUPER_ADMIN',
        },
      });
      assert.equal(res.status, 403, `${ep} must return 403`);
      assert.match(res.body.error, /Public registration is disabled/i);
    }
    serverInstance.db.reload();
    assert.equal(serverInstance.db.getSnapshot().users.length, 0);
  });

  test('Scenario 3: Controlled Super Admin CLI bootstrap + NEW_PASSWORD_REQUIRED challenge flow', async () => {
    const scriptPath = path.resolve(
      process.cwd(),
      'dist/scripts/bootstrap-local-super-admin.js'
    );
    execFileSync(
      process.execPath,
      [
        scriptPath,
        `--email=${superAdminEmail}`,
        '--name=Dr. System Super Admin',
        `--id=${superAdminId}`,
        `--password=${superAdminTempPw}`,
        `--db=${dbPath}`,
        `--log=${logPath}`,
      ],
      { stdio: 'pipe' }
    );

    serverInstance.db.reload();
    const seededUsers = serverInstance.db.getSnapshot().users;
    assert.equal(seededUsers.length, 1);
    assert.ok(seededUsers[0].passwordHash.startsWith('scrypt$'));
    assert.equal(seededUsers[0].mustChangePassword, true);
    superAdminUserId = seededUsers[0].userId;

    // First login returns NEW_PASSWORD_REQUIRED challenge
    const loginRes = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: {
        identifier: superAdminEmail,
        password: superAdminTempPw,
        portal: 'super_admin',
      },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.challengeName, 'NEW_PASSWORD_REQUIRED');
    assert.ok(loginRes.body.challengeToken);
    assert.equal(loginRes.body.passwordHash, undefined);

    // Weak password (< 8 chars) rejected
    const weakRes = await api(baseUrl, '/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: loginRes.body.challengeToken,
        newPassword: 'short',
        portal: 'super_admin',
      },
    });
    assert.equal(weakRes.status, 400);

    // Complete with strong password
    const completeRes = await api(baseUrl, '/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: loginRes.body.challengeToken,
        newPassword: superAdminPw,
        portal: 'super_admin',
      },
    });
    assert.equal(completeRes.status, 200);
    assert.ok(completeRes.body.token);
    assert.equal(completeRes.body.user.role, 'SUPER_ADMIN');
    assert.equal(completeRes.body.user.passwordHash, undefined);
    superAdminToken = completeRes.body.token;

    // Replaying the same challengeToken must fail
    const replayRes = await api(baseUrl, '/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: loginRes.body.challengeToken,
        newPassword: 'AnotherStrong#2026',
        portal: 'super_admin',
      },
    });
    assert.equal(replayRes.status, 401);

    // Verify /auth/me works
    const meRes = await api(baseUrl, '/auth/me', { token: superAdminToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.email, superAdminEmail);
    assert.equal(meRes.body.user.passwordHash, undefined);
  });

  test('Scenario 4: Invalid credentials and missing/tampered JWT rejected (401)', async () => {
    const badPw = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: {
        identifier: superAdminEmail,
        password: 'WrongPassword123',
        portal: 'super_admin',
      },
    });
    assert.equal(badPw.status, 401);

    const unknownUser = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: {
        identifier: 'nobody@edudrishti.edu',
        password: 'WrongPassword123',
        portal: 'student',
      },
    });
    assert.equal(unknownUser.status, 401);

    const noToken = await api(baseUrl, '/auth/me');
    assert.equal(noToken.status, 401);

    const tamperedToken = await api(baseUrl, '/auth/me', {
      token: `${superAdminToken.slice(0, -4)}xxxx`,
    });
    assert.equal(tamperedToken.status, 401);
  });

  test('Scenario 5: 3-Portal strict isolation (PORTAL_UNAUTHORIZED 403)', async () => {
    // Super Admin creates Portal Admin (without manage_pyqs) and Student
    const createAdminRes = await api(baseUrl, '/admin/admins', {
      method: 'POST',
      token: superAdminToken,
      body: {
        name: 'Portal Admin One',
        adminId: 'ADM-002',
        email: portalAdminEmail,
        role: 'ADMIN',
        permissions: ['manage_students', 'manage_academics', 'view_audit_logs'],
        temporaryPassword: portalAdminTempPw,
      },
    });
    assert.equal(createAdminRes.status, 201);
    assert.equal(createAdminRes.body.admin.role, 'ADMIN');
    assert.equal(createAdminRes.body.admin.passwordHash, undefined);

    const createStudentRes = await api(baseUrl, '/admin/students', {
      method: 'POST',
      token: superAdminToken,
      body: {
        name: 'Aarav Verma',
        studentId: studentMemberId,
        email: studentEmail,
        branch: 'CSE',
        semester: 6,
        academicYear: '2025-26',
        temporaryPassword: studentTempPw,
      },
    });
    assert.equal(createStudentRes.status, 201);
    assert.equal(createStudentRes.body.student.role, 'STUDENT');
    assert.equal(createStudentRes.body.student.passwordHash, undefined);
    assert.ok(createStudentRes.body.setupInstructions);
    assert.equal(createStudentRes.body.temporaryPassword, undefined);
    studentUserId = createStudentRes.body.student.userId;

    // Cross-portal attempts BEFORE password setup must still be blocked
    const studentOnAdmin = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentEmail, password: studentTempPw, portal: 'admin' },
    });
    assert.equal(studentOnAdmin.status, 403);
    assert.equal(studentOnAdmin.body.code, 'PORTAL_UNAUTHORIZED');

    const adminOnSuper = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: portalAdminEmail, password: portalAdminTempPw, portal: 'super_admin' },
    });
    assert.equal(adminOnSuper.status, 403);
    assert.equal(adminOnSuper.body.code, 'PORTAL_UNAUTHORIZED');

    // Complete first-login challenges on matching portals
    const adminChal = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: portalAdminEmail, password: portalAdminTempPw, portal: 'admin' },
    });
    assert.equal(adminChal.body.challengeName, 'NEW_PASSWORD_REQUIRED');
    const adminDone = await api(baseUrl, '/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: adminChal.body.challengeToken,
        newPassword: portalAdminPw,
        portal: 'admin',
      },
    });
    assert.equal(adminDone.status, 200);
    portalAdminToken = adminDone.body.token;

    // Student signs in by memberId too
    const stuChal = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentMemberId, password: studentTempPw, portal: 'student' },
    });
    assert.equal(stuChal.body.challengeName, 'NEW_PASSWORD_REQUIRED');
    const stuDone = await api(baseUrl, '/auth/complete-new-password', {
      method: 'POST',
      body: {
        challengeToken: stuChal.body.challengeToken,
        newPassword: studentPw,
        portal: 'student',
      },
    });
    assert.equal(stuDone.status, 200);
    studentToken = stuDone.body.token;

    // Super Admin blocked from student & admin portals
    const superOnStudent = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: superAdminEmail, password: superAdminPw, portal: 'student' },
    });
    assert.equal(superOnStudent.status, 403);
    assert.equal(superOnStudent.body.code, 'PORTAL_UNAUTHORIZED');

    const superOnAdmin = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: superAdminEmail, password: superAdminPw, portal: 'admin' },
    });
    assert.equal(superOnAdmin.status, 403);
    assert.equal(superOnAdmin.body.code, 'PORTAL_UNAUTHORIZED');

    // /auth/me?portal=... check
    const mePortalMismatch = await api(baseUrl, '/auth/me?portal=super_admin', {
      token: portalAdminToken,
    });
    assert.equal(mePortalMismatch.status, 403);
    assert.equal(mePortalMismatch.body.code, 'PORTAL_UNAUTHORIZED');
  });

  test('Scenario 6: Deactivated account blocked on login & existing JWTs (403 ACCOUNT_DEACTIVATED)', async () => {
    const deactRes = await api(baseUrl, `/admin/students/${studentUserId}`, {
      method: 'PATCH',
      token: portalAdminToken,
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.body.student.status, 'INACTIVE');

    const loginBlocked = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentEmail, password: studentPw, portal: 'student' },
    });
    assert.equal(loginBlocked.status, 403);
    assert.equal(loginBlocked.body.code, 'ACCOUNT_DEACTIVATED');

    const activeTokenBlocked = await api(baseUrl, '/auth/me', {
      token: studentToken,
    });
    assert.equal(activeTokenBlocked.status, 403);
    assert.equal(activeTokenBlocked.body.code, 'ACCOUNT_DEACTIVATED');

    // Re-activate student for remaining tests
    const reactRes = await api(baseUrl, `/admin/students/${studentUserId}`, {
      method: 'PATCH',
      token: portalAdminToken,
      body: { status: 'ACTIVE' },
    });
    assert.equal(reactRes.status, 200);
    assert.equal(reactRes.body.student.status, 'ACTIVE');
  });

  test('Scenario 7: Token revocation on POST /auth/logout invalidates bearer token (401)', async () => {
    const freshLogin = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentEmail, password: studentPw, portal: 'student' },
    });
    assert.equal(freshLogin.status, 200);
    const tempTok = freshLogin.body.token;

    const beforeLogout = await api(baseUrl, '/auth/me', { token: tempTok });
    assert.equal(beforeLogout.status, 200);

    const logoutRes = await api(baseUrl, '/auth/logout', {
      method: 'POST',
      token: tempTok,
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.body.ok, true);

    const afterLogout = await api(baseUrl, '/auth/me', { token: tempTok });
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.code, 'TOKEN_REVOKED');
  });

  test('Scenario 8: Self-profile update works for safe fields and blocks role/privilege elevation (403 ROLE_ELEVATION_FORBIDDEN)', async () => {
    const safeUpdate = await api(baseUrl, '/auth/profile', {
      method: 'PATCH',
      token: studentToken,
      body: {
        bio: 'Focused on Distributed Systems & Cloud Security',
        studyMode: 'Online',
        skills: ['TypeScript', 'AWS'],
        availabilitySlots: ['Sat 10 AM–12 PM'],
      },
    });
    assert.equal(safeUpdate.status, 200);
    assert.equal(safeUpdate.body.user.bio, 'Focused on Distributed Systems & Cloud Security');
    assert.equal(safeUpdate.body.user.role, 'STUDENT');

    const forbiddenFields = [
      { role: 'SUPER_ADMIN' },
      { permissions: ['manage_admins'] },
      { status: 'INACTIVE' },
      { branch: 'Mechanical' },
      { semester: 8 },
      { academicYear: '2030-31' },
      { memberId: 'ADM-HACK-1' },
    ];

    for (const payload of forbiddenFields) {
      const attempt = await api(baseUrl, '/auth/profile', {
        method: 'PATCH',
        token: studentToken,
        body: payload,
      });
      assert.equal(attempt.status, 403);
      assert.equal(attempt.body.code, 'ROLE_ELEVATION_FORBIDDEN');
    }

    const meAfter = await api(baseUrl, '/auth/me', { token: studentToken });
    assert.equal(meAfter.body.user.role, 'STUDENT');
    assert.equal(meAfter.body.user.branch, 'CSE');
    assert.equal(meAfter.body.user.semester, 6);
  });

  test('Scenario 9: Student blocked from admin & content mutation routes (403), allowed student reads/collab', async () => {
    const blockedCalls = [
      ['/admin/students', 'GET'],
      ['/admin/students', 'POST', { name: 'X', email: 'x@e.edu', studentId: 'X1', branch: 'CSE', semester: 1 }],
      ['/admin/admins', 'GET'],
      ['/admin/admins', 'POST', { name: 'X', email: 'x@e.edu', adminId: 'A1', role: 'ADMIN' }],
      ['/admin/audit-logs', 'GET'],
      ['/dashboard/admin', 'GET'],
      ['/academics/branches', 'POST', { code: 'BIO', name: 'Biotech' }],
      ['/pyqs', 'POST', { title: 'Test', branch: 'CSE', semester: 6, subject: 'Cloud' }],
      ['/pyqs/upload-url', 'POST', { fileName: 'test.pdf' }],
      ['/resources', 'POST', { title: 'Test', branch: 'CSE', semester: 6, subject: 'Cloud' }],
      ['/resources/upload-url', 'POST', { fileName: 'notes.pdf' }],
    ];

    for (const [ep, method, body] of blockedCalls) {
      const res = await api(baseUrl, ep, { method, token: studentToken, body });
      assert.equal(res.status, 403, `Student ${method} ${ep} must return 403`);
    }

    const stuDash = await api(baseUrl, '/dashboard/student', { token: studentToken });
    assert.equal(stuDash.status, 200);
    const pyqsList = await api(baseUrl, '/pyqs', { token: studentToken });
    assert.equal(pyqsList.status, 200);
    assert.ok(pyqsList.body.pyqs.length > 0);
    const joinGroup = await api(baseUrl, '/groups/grp-01/join', {
      method: 'POST',
      token: studentToken,
    });
    assert.equal(joinGroup.status, 200);
    assert.ok(joinGroup.body.group.memberIds.includes(studentUserId));
  });

  test('Scenario 10: Portal Admin (ADMIN) RBAC & isolation from SUPER_ADMIN routes', async () => {
    // Portal Admin can list students and access admin dashboard
    const listStudents = await api(baseUrl, '/admin/students', { token: portalAdminToken });
    assert.equal(listStudents.status, 200);
    assert.equal(listStudents.body.students.length, 1);

    const adminDash = await api(baseUrl, '/dashboard/admin', { token: portalAdminToken });
    assert.equal(adminDash.status, 200);

    // Cannot create ADMIN via /admin/students
    const elevStudent = await api(baseUrl, '/admin/students', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        name: 'Sneaky Admin',
        studentId: 'ED999',
        email: 'sneaky@edudrishti.edu',
        branch: 'CSE',
        semester: 4,
        role: 'ADMIN',
      },
    });
    assert.equal(elevStudent.status, 403);
    assert.equal(elevStudent.body.code, 'ROLE_ELEVATION_FORBIDDEN');

    // Portal Admin strictly blocked from /admin/admins
    const listAdmins = await api(baseUrl, '/admin/admins', { token: portalAdminToken });
    assert.equal(listAdmins.status, 403);

    const createAdmin = await api(baseUrl, '/admin/admins', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        name: 'Unauthorized Admin',
        adminId: 'ADM-999',
        email: 'unauth@edudrishti.edu',
        role: 'ADMIN',
      },
    });
    assert.equal(createAdmin.status, 403);

    // Portal Admin without manage_pyqs cannot create PYQ, but WITH manage_academics can create branch
    const pyqDenied = await api(baseUrl, '/pyqs', {
      method: 'POST',
      token: portalAdminToken,
      body: {
        title: 'Blocked PYQ',
        branch: 'CSE',
        semester: 6,
        subject: 'Cloud Computing',
      },
    });
    assert.equal(pyqDenied.status, 403);

    const branchOk = await api(baseUrl, '/academics/branches', {
      method: 'POST',
      token: portalAdminToken,
      body: { code: 'CIVIL', name: 'Civil Engineering' },
    });
    assert.equal(branchOk.status, 201);
  });

  test('Scenario 11: Super Admin management & Last-Super-Admin protection (409)', async () => {
    const adminsRes = await api(baseUrl, '/admin/admins', { token: superAdminToken });
    assert.equal(adminsRes.status, 200);
    assert.equal(adminsRes.body.admins.length, 2);

    // Cannot deactivate or demote the sole active SUPER_ADMIN
    const deactivateLast = await api(baseUrl, `/admin/admins/${superAdminUserId}`, {
      method: 'PATCH',
      token: superAdminToken,
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactivateLast.status, 409);
    assert.equal(deactivateLast.body.code, 'LAST_SUPER_ADMIN_PROTECTED');

    const demoteLast = await api(baseUrl, `/admin/admins/${superAdminUserId}`, {
      method: 'PATCH',
      token: superAdminToken,
      body: { role: 'ADMIN' },
    });
    assert.equal(demoteLast.status, 409);
    assert.equal(demoteLast.body.code, 'LAST_SUPER_ADMIN_PROTECTED');

    // Provision a second SUPER_ADMIN -> now deactivating the second succeeds, leaving 1 active
    const secondSuperRes = await api(baseUrl, '/admin/admins', {
      method: 'POST',
      token: superAdminToken,
      body: {
        name: 'Backup Super Admin',
        adminId: 'ADM-SUPER-002',
        email: 'superadmin2@edudrishti.edu',
        role: 'SUPER_ADMIN',
        temporaryPassword: 'BackupSuper#2026',
      },
    });
    assert.equal(secondSuperRes.status, 201);
    const secondId = secondSuperRes.body.admin.userId;

    const deactivateSecond = await api(baseUrl, `/admin/admins/${secondId}`, {
      method: 'PATCH',
      token: superAdminToken,
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactivateSecond.status, 200);

    // Now sole remaining active SUPER_ADMIN is protected again
    const deactivateSole = await api(baseUrl, `/admin/admins/${superAdminUserId}`, {
      method: 'PATCH',
      token: superAdminToken,
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactivateSole.status, 409);

    const logsRes = await api(baseUrl, '/admin/audit-logs', { token: superAdminToken });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.body.logs.length > 0);
  });

  test('Scenario 12: Real Cognito RS256 JWKS verification, header spoofing immunity, password change & security logs', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const validCognitoIdToken = signRs256Jwt(rsaPrivateKey, rsaKid, {
      sub: studentUserId,
      email: studentEmail,
      token_use: 'id',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      iat: nowSec,
      exp: nowSec + 3600,
    });

    // Spoofed role header must NEVER override DB role
    const cognitoMe = await api(baseUrl, '/auth/me', {
      token: validCognitoIdToken,
      headers: {
        'x-user-role': 'SUPER_ADMIN',
        'x-role': 'SUPER_ADMIN',
      },
    });
    assert.equal(cognitoMe.status, 200);
    assert.equal(cognitoMe.body.user.role, 'STUDENT');

    const spoofAdminAttempt = await api(baseUrl, '/admin/admins', {
      token: validCognitoIdToken,
      headers: { 'x-user-role': 'SUPER_ADMIN' },
    });
    assert.equal(spoofAdminAttempt.status, 403);

    // Expired / wrong issuer / wrong audience Cognito JWTs must be rejected (401)
    const expiredToken = signRs256Jwt(rsaPrivateKey, rsaKid, {
      sub: studentUserId,
      email: studentEmail,
      token_use: 'id',
      iss: COGNITO_ISSUER,
      aud: COGNITO_CLIENT_ID,
      exp: nowSec - 60,
    });
    assert.equal((await api(baseUrl, '/auth/me', { token: expiredToken })).status, 401);

    const wrongIssToken = signRs256Jwt(rsaPrivateKey, rsaKid, {
      sub: studentUserId,
      email: studentEmail,
      token_use: 'id',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_WRONG',
      aud: COGNITO_CLIENT_ID,
      exp: nowSec + 3600,
    });
    assert.equal((await api(baseUrl, '/auth/me', { token: wrongIssToken })).status, 401);

    const wrongAudToken = signRs256Jwt(rsaPrivateKey, rsaKid, {
      sub: studentUserId,
      email: studentEmail,
      token_use: 'id',
      iss: COGNITO_ISSUER,
      aud: 'wrong-client-id',
      exp: nowSec + 3600,
    });
    assert.equal((await api(baseUrl, '/auth/me', { token: wrongAudToken })).status, 401);

    // Authenticated password change flow
    const wrongCurrent = await api(baseUrl, '/auth/change-password', {
      method: 'POST',
      token: studentToken,
      body: { currentPassword: 'NotCurrent#1', newPassword: 'RotatedStudent#2026' },
    });
    assert.equal(wrongCurrent.status, 401);

    const rotatedPw = 'RotatedStudent#2026';
    const changeOk = await api(baseUrl, '/auth/change-password', {
      method: 'POST',
      token: studentToken,
      body: { currentPassword: studentPw, newPassword: rotatedPw },
    });
    assert.equal(changeOk.status, 200);

    const oldLoginFails = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentEmail, password: studentPw, portal: 'student' },
    });
    assert.equal(oldLoginFails.status, 401);

    const newLoginOk = await api(baseUrl, '/auth/local-login', {
      method: 'POST',
      body: { identifier: studentEmail, password: rotatedPw, portal: 'student' },
    });
    assert.equal(newLoginOk.status, 200);

    // Structured log verification & zero plaintext secret leakage
    const logContent = fs.readFileSync(logPath, 'utf8');
    const logLines = logContent
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.ok(logLines.some((l) => l.level === 'SECURITY' && l.event === 'ROLE_ELEVATION_ATTEMPT'));
    assert.ok(
      logLines.some((l) => l.level === 'SECURITY' && l.event === 'PUBLIC_REGISTRATION_BLOCKED')
    );
    assert.equal(logContent.includes(superAdminPw), false);
    assert.equal(logContent.includes(studentPw), false);
    assert.equal(logContent.includes(rotatedPw), false);
  });
});
