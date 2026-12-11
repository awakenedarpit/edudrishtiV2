import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';

const require = createRequire(import.meta.url);

// Configure deterministic offline Lambda environment BEFORE loading env/handlers
process.env.NODE_ENV = 'production';
process.env.APP_ENV = 'staging';
process.env.AWS_LAMBDA_FUNCTION_NAME = 'edudrishti-sam-offline-test';
process.env.DATABASE_URL = 'postgresql://offline:offline@127.0.0.1:5432/edudrishti_offline';
process.env.LOCAL_JWT_SECRET = 'offline-lambda-test-jwt-secret-min-32-chars';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';

const pg = require('pg');
const OriginalPool = pg.Pool;

const poolConstructorCalls = [];
const sqlQueries = [];

const SYNTHETIC_USERS = {
  'user-student-1': {
    id: 'user-student-1',
    cognito_sub: null,
    email: 'student.lambda@edudrishti.edu',
    member_id: 'ED2026CSE101',
    name: 'Lambda Student',
    avatar_initials: 'LS',
    role: 'STUDENT',
    status: 'ACTIVE',
    permissions: [],
    branch: 'CSE',
    semester: 6,
    academic_year: '2025-26',
    must_change_password: false,
    bio: '',
    study_mode: 'Online',
    subjects: ['Cloud Computing'],
    skills: ['AWS'],
    study_preferences: [],
    availability_slots: [],
    is_tutor: false,
    notifications_enabled: true,
    email_digest_enabled: false,
    created_by: null,
    last_login_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  'user-admin-1': {
    id: 'user-admin-1',
    cognito_sub: null,
    email: 'admin.lambda@edudrishti.edu',
    member_id: 'ADM-LAMBDA-01',
    name: 'Lambda Portal Admin',
    avatar_initials: 'LA',
    role: 'ADMIN',
    status: 'ACTIVE',
    permissions: ['manage_academics'],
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
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
};

function handleOfflineQuery(text, params = []) {
  sqlQueries.push({ text: String(text), params });
  const sql = String(text);

  if (/SELECT\s+1\s+AS\s+ok/i.test(sql)) {
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }
  if (/FROM\s+revoked_tokens/i.test(sql)) {
    return { rows: [], rowCount: 0 };
  }
  if (/FROM\s+users/i.test(sql)) {
    const key = String(params[0] || '');
    const user =
      SYNTHETIC_USERS[key] ||
      Object.values(SYNTHETIC_USERS).find(
        (u) => u.email.toLowerCase() === key.toLowerCase()
      );
    return user ? { rows: [user], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  if (/COUNT\(\*\)/i.test(sql)) {
    return { rows: [{ total: '0' }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

class OfflineTrackedPool extends OriginalPool {
  constructor(options) {
    super(options);
    poolConstructorCalls.push(options);
  }

  async query(text, params) {
    return handleOfflineQuery(text, params);
  }

  async connect() {
    return {
      query: async (text, params) => handleOfflineQuery(text, params),
      release: () => {},
      on: () => {},
    };
  }
}

pg.Pool = OfflineTrackedPool;

// Load compiled modules AFTER installing offline Pool spy
const { env } = require('../dist/src/config/env.js');
const { closePool } = require('../dist/src/db/pool.js');
const { signLocalToken } = require('../dist/src/middleware/auth.js');
const { createLambdaHandler } = require('../dist/src/lambda/adapter.js');
const { handler: authIdentityHandler } = require('../dist/src/lambda/authIdentityHandler.js');
const { handler: academicsVaultHandler } = require('../dist/src/lambda/academicsVaultHandler.js');
const { handler: groupsCollabHandler } = require('../dist/src/lambda/groupsCollabHandler.js');
const { handler: peerMatchingApiHandler } = require('../dist/src/lambda/peerMatchingApiHandler.js');

function buildEventV2({
  method = 'GET',
  rawPath = '/api/v1/health',
  rawQueryString = '',
  queryStringParameters = undefined,
  headers = {},
  cookies = undefined,
  body = undefined,
  isBase64Encoded = false,
  sourceIp = '203.0.113.42',
  requestId = 'req-apigw-v2-test',
} = {}) {
  return {
    version: '2.0',
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString,
    ...(queryStringParameters ? { queryStringParameters } : {}),
    ...(cookies ? { cookies } : {}),
    headers: {
      host: 'api.edudrishti.test',
      ...headers,
    },
    requestContext: {
      accountId: '123456789012',
      apiId: 'edudrishti-http-api',
      domainName: 'api.edudrishti.test',
      domainPrefix: 'api',
      http: {
        method,
        path: rawPath,
        protocol: 'HTTP/1.1',
        sourceIp,
        userAgent: 'sam-local-compat-test/1.0',
      },
      requestId,
      routeKey: `${method} ${rawPath}`,
      stage: '$default',
      time: '11/Dec/2026:16:00:00 +0000',
      timeEpoch: 1797004800000,
    },
    ...(body !== undefined ? { body } : {}),
    isBase64Encoded,
  };
}

function buildLambdaContext() {
  return {
    callbackWaitsForEmptyEventLoop: true,
    functionName: 'edudrishti-sam-offline-test',
    functionVersion: '$LATEST',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:edudrishti-sam-offline-test',
    memoryLimitInMB: '512',
    awsRequestId: 'aws-ctx-req-1',
    logGroupName: '/aws/lambda/edudrishti-sam-offline-test',
    logStreamName: '2026/12/11/[$LATEST]test',
    getRemainingTimeInMillis: () => 25000,
    done: () => {},
    fail: () => {},
    succeed: () => {},
  };
}

function parseJsonBody(res) {
  return res.body ? JSON.parse(res.body) : null;
}

describe('Phase 2 Offline Lambda & API Gateway v2 Compatibility Suite', () => {
  let studentToken;
  let adminToken;

  before(() => {
    studentToken = signLocalToken({
      id: 'user-student-1',
      email: 'student.lambda@edudrishti.edu',
      memberId: 'ED2026CSE101',
      role: 'STUDENT',
    }).token;

    adminToken = signLocalToken({
      id: 'user-admin-1',
      email: 'admin.lambda@edudrishti.edu',
      memberId: 'ADM-LAMBDA-01',
      role: 'ADMIN',
    }).token;
  });

  after(async () => {
    await closePool();
    pg.Pool = OriginalPool;
  });

  test('1. Zero DB connection opened on module import and env Lambda defaults resolved', () => {
    assert.equal(env.APP_ENV, 'staging');
    assert.equal(env.IS_LAMBDA, true);
    assert.equal(
      poolConstructorCalls.length,
      0,
      'getPool() must NOT instantiate pg.Pool at module import time'
    );
    assert.equal(sqlQueries.length, 0);
  });

  test('2. Non-DB routes (POST /register, OPTIONS CORS, unauth /auth/me, 404 isolation) execute without touching DB', async () => {
    // POST /api/v1/register -> 403 PUBLIC_REGISTRATION_DISABLED
    const regCtx = buildLambdaContext();
    const regRes = await authIdentityHandler(
      buildEventV2({
        method: 'POST',
        rawPath: '/api/v1/register',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Blocked User',
          email: 'blocked@edudrishti.edu',
          password: 'Password123!',
        }),
      }),
      regCtx
    );
    assert.equal(regCtx.callbackWaitsForEmptyEventLoop, false);
    assert.equal(regRes.statusCode, 403);
    assert.equal(parseJsonBody(regRes).code, 'PUBLIC_REGISTRATION_DISABLED');

    // OPTIONS /api/v1/subjects -> CORS headers for allowed origin
    const corsCtx = buildLambdaContext();
    const corsRes = await academicsVaultHandler(
      buildEventV2({
        method: 'OPTIONS',
        rawPath: '/api/v1/subjects',
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'Authorization, Content-Type',
        },
      }),
      corsCtx
    );
    assert.equal(corsCtx.callbackWaitsForEmptyEventLoop, false);
    assert.equal(corsRes.statusCode, 204);
    assert.equal(
      corsRes.headers['access-control-allow-origin'],
      'http://localhost:5173'
    );
    assert.equal(corsRes.headers['access-control-allow-credentials'], 'true');

    // Unauthenticated /api/v1/auth/me -> 401
    const unauthRes = await authIdentityHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/auth/me',
      }),
      buildLambdaContext()
    );
    assert.equal(unauthRes.statusCode, 401);
    assert.equal(parseJsonBody(unauthRes).code, 'UNAUTHORIZED');

    // Domain isolation: authIdentityHandler returns 404 on /api/v1/pyqs
    const isolated404 = await authIdentityHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/pyqs',
      }),
      buildLambdaContext()
    );
    assert.equal(isolated404.statusCode, 404);
    assert.equal(parseJsonBody(isolated404).code, 'NOT_FOUND');

    // Still ZERO DB connections created by non-DB routes
    assert.equal(poolConstructorCalls.length, 0);
    assert.equal(sqlQueries.length, 0);
  });

  test('3. GET /api/v1/health returns 200 across handlers and initializes lazy pool with max=2 on Lambda', async () => {
    for (const handlerFn of [
      authIdentityHandler,
      academicsVaultHandler,
      groupsCollabHandler,
      peerMatchingApiHandler,
    ]) {
      const ctx = buildLambdaContext();
      const res = await handlerFn(
        buildEventV2({
          method: 'GET',
          rawPath: '/api/v1/health',
        }),
        ctx
      );
      assert.equal(ctx.callbackWaitsForEmptyEventLoop, false);
      assert.equal(res.statusCode, 200);
      const body = parseJsonBody(res);
      assert.equal(body.success, true);
      assert.equal(body.data.status, 'ok');
      assert.equal(body.data.database, 'connected');
    }

    assert.equal(poolConstructorCalls.length, 1);
    assert.equal(poolConstructorCalls[0].max, 2);
  });

  test('4. Signed JWT resolves RBAC via offline pool (STUDENT 403 on /admin/students, ADMIN 403 on /admin/admins)', async () => {
    const studentOnStudents = await authIdentityHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/admin/students',
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      buildLambdaContext()
    );
    assert.equal(studentOnStudents.statusCode, 403);
    assert.equal(parseJsonBody(studentOnStudents).code, 'FORBIDDEN');

    const adminOnAdmins = await authIdentityHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/admin/admins',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      buildLambdaContext()
    );
    assert.equal(adminOnAdmins.statusCode, 403);
    assert.equal(parseJsonBody(adminOnAdmins).code, 'FORBIDDEN_ROLE');
  });

  test('5. Domain routing isolation across academicsVaultHandler, groupsCollabHandler, and peerMatchingApiHandler', async () => {
    // academicsVaultHandler routes /api/v1/pyqs
    const pyqsRes = await academicsVaultHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/pyqs',
        queryStringParameters: { semester: '6' },
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      buildLambdaContext()
    );
    assert.equal(pyqsRes.statusCode, 200);
    assert.equal(pyqsRes.isBase64Encoded, false);
    assert.ok(Array.isArray(parseJsonBody(pyqsRes).data.pyqs));

    // groupsCollabHandler routes /api/v1/study-groups (and rejects /api/v1/pyqs with 404)
    const groupsRes = await groupsCollabHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/study-groups',
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      buildLambdaContext()
    );
    assert.equal(groupsRes.statusCode, 200);
    assert.ok(Array.isArray(parseJsonBody(groupsRes).data.groups));

    const groupsPyq404 = await groupsCollabHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/pyqs',
      }),
      buildLambdaContext()
    );
    assert.equal(groupsPyq404.statusCode, 404);

    // peerMatchingApiHandler routes /api/v1/learning-opportunities
    const oppsRes = await peerMatchingApiHandler(
      buildEventV2({
        method: 'GET',
        rawPath: '/api/v1/learning-opportunities',
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      buildLambdaContext()
    );
    assert.equal(oppsRes.statusCode, 200);
    assert.ok(Array.isArray(parseJsonBody(oppsRes).data.items));
  });

  test('6. Adapter handles base64 request bodies, cookies, multiValueHeaders, binary responses, and requestId logs without leaking tokens', async () => {
    const express = require('express');
    const { requestLoggerMiddleware } = require('../dist/src/utils/logger.js');

    const capturedLogs = [];
    const origLog = console.log;
    console.log = (msg) => capturedLogs.push(String(msg));

    try {
      const miniApp = express();
      miniApp.use(express.json());
      miniApp.use(requestLoggerMiddleware);
      miniApp.post('/echo', (req, res) => {
        res.cookie('session', 'abc123', { httpOnly: true });
        res.cookie('theme', 'dark');
        res.json({
          received: req.body,
          cookieHeader: req.headers.cookie,
          query: req.query,
          requestId: req.requestId,
        });
      });
      miniApp.get('/binary', (_req, res) => {
        res.type('application/octet-stream').send(Buffer.from([0xde, 0xad, 0xbe, 0xef]));
      });

      const miniHandler = createLambdaHandler(miniApp);

      const postRes = await miniHandler(
        buildEventV2({
          method: 'POST',
          rawPath: '/echo',
          rawQueryString: 'mode=lambda',
          cookies: ['a=1', 'b=2'],
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer secret.jwt.token',
          },
          body: Buffer.from(JSON.stringify({ ok: true, count: 42 }), 'utf8').toString('base64'),
          isBase64Encoded: true,
          requestId: 'apigw-req-999',
        }),
        buildLambdaContext()
      );

      assert.equal(postRes.statusCode, 200);
      assert.equal(postRes.isBase64Encoded, false);
      assert.deepEqual(postRes.cookies, ['session=abc123; Path=/; HttpOnly', 'theme=dark; Path=/']);
      assert.deepEqual(postRes.multiValueHeaders['set-cookie'], postRes.cookies);
      const parsedEcho = parseJsonBody(postRes);
      assert.deepEqual(parsedEcho.received, { ok: true, count: 42 });
      assert.equal(parsedEcho.cookieHeader, 'a=1; b=2');
      assert.deepEqual(parsedEcho.query, { mode: 'lambda' });
      assert.equal(parsedEcho.requestId, 'apigw-req-999');

      const binRes = await miniHandler(
        buildEventV2({
          method: 'GET',
          rawPath: '/binary',
        }),
        buildLambdaContext()
      );
      assert.equal(binRes.statusCode, 200);
      assert.equal(binRes.isBase64Encoded, true);
      assert.deepEqual(
        Buffer.from(binRes.body, 'base64'),
        Buffer.from([0xde, 0xad, 0xbe, 0xef])
      );

      const joinedLogs = capturedLogs.join('\n');
      assert.ok(joinedLogs.includes('apigw-req-999'));
      assert.equal(joinedLogs.includes('secret.jwt.token'), false);
    } finally {
      console.log = origLog;
    }
  });
});
