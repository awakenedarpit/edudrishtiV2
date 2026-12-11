import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const require = createRequire(import.meta.url);

// Ensure env is loaded before importing pool/app/services
const { env } = require('../dist/src/config/env.js');
const { createApp } = require('../dist/src/app.js');
const {
  closePool,
  createPool,
  ensurePoolInitialized,
  query,
  resolveSslOption,
  withTransaction,
} = require('../dist/src/db/pool.js');
const {
  invalidateDatabaseSecretCache,
  parseDatabaseSecretPayload,
  resolveDatabaseUrlFromSecretsManager,
  setSecretsManagerClientForTests,
} = require('../dist/src/db/secrets.js');
const { signLocalToken } = require('../dist/src/middleware/auth.js');
const { setS3ClientForTests } = require('../dist/src/services/s3Service.js');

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

describe('Phase 3 Neon SSL, Secrets Manager, Retry & S3 Collaboration Storage Suite', () => {
  let serverInstance;
  let baseUrl;
  let savedAccessKey;
  let savedSecretKey;

  const mockS3Store = new Map();
  let failNextS3Delete = false;

  const studentAId = `p3-stu-a-${runId}`;
  const studentAEmail = `p3-stua-${runId}@edudrishti.test`;
  const studentAMemberId = `P3A${runId.toUpperCase()}`;
  let studentAToken;

  const studentBId = `p3-stu-b-${runId}`;
  const studentBEmail = `p3-stub-${runId}@edudrishti.test`;
  const studentBMemberId = `P3B${runId.toUpperCase()}`;
  let studentBToken;

  const studentCId = `p3-stu-c-${runId}`;
  const studentCEmail = `p3-stuc-${runId}@edudrishti.test`;
  const studentCMemberId = `P3C${runId.toUpperCase()}`;
  let studentCToken;

  const adminId = `p3-adm-${runId}`;
  const adminEmail = `p3-adm-${runId}@edudrishti.test`;
  const adminMemberId = `P3ADM${runId.toUpperCase()}`;
  let adminToken;

  const learningReqId = `p3-lreq-${runId}`;
  const matchId = `p3-match-${runId}`;
  const collabId = `p3-collab-${runId}`;
  const learningReqCancelledId = `p3-lreq-cancel-${runId}`;
  const collabCancelledId = `p3-collab-cancel-${runId}`;
  const matchCancelledId = `p3-match-cancel-${runId}`;

  const createdDocumentIds = [];
  const createdIntentIds = [];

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
          ETag: entry.etag || '"mock-etag-p3"',
          ChecksumSHA256: entry.checksumSha256,
          ServerSideEncryption: 'AES256',
        };
      }

      if (cmdName === 'DeleteObjectCommand') {
        if (failNextS3Delete) {
          failNextS3Delete = false;
          throw new Error('Simulated S3 DeleteObject failure');
        }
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
    assert.ok(env.DATABASE_URL, 'DATABASE_URL must be configured in backend/.env for live Neon tests.');
    savedAccessKey = process.env.AWS_ACCESS_KEY_ID;
    savedSecretKey = process.env.AWS_SECRET_ACCESS_KEY;

    setS3ClientForTests(createMockS3Client());
    serverInstance = await startHttpServer();
    baseUrl = serverInstance.baseUrl;

    // Seed isolated test users + collaborations directly in Neon
    await withTransaction(async (client) => {
      for (const u of [
        { id: studentAId, email: studentAEmail, memberId: studentAMemberId, name: 'P3 Student A', role: 'STUDENT', perms: [] },
        { id: studentBId, email: studentBEmail, memberId: studentBMemberId, name: 'P3 Student B', role: 'STUDENT', perms: [] },
        { id: studentCId, email: studentCEmail, memberId: studentCMemberId, name: 'P3 Student C', role: 'STUDENT', perms: [] },
        { id: adminId, email: adminEmail, memberId: adminMemberId, name: 'P3 Admin', role: 'ADMIN', perms: ['manage_resources'] },
      ]) {
        await client.query(
          `INSERT INTO users (
             id, email, member_id, name, avatar_initials, role, status,
             permissions, branch, semester, academic_year, must_change_password
           )
           VALUES ($1, $2, $3, $4, 'P3', $5, 'ACTIVE', $6, 'CSE', 6, '2025-26', FALSE)`,
          [u.id, u.email, u.memberId, u.name, u.role, u.perms]
        );
      }

      await client.query(
        `INSERT INTO peer_learning_requests (
           id, requester_id, subject_name, selected_topics, learning_goal,
           knowledge_level, learning_format, session_duration_minutes, status
         )
         VALUES ($1, $2, 'Distributed Systems', ARRAY['Raft'], 'Master consensus', 'Intermediate', 'Online', 60, 'MATCHED')`,
        [learningReqId, studentAId]
      );

      await client.query(
        `INSERT INTO peer_match_requests (
           id, requester_id, candidate_id, learning_request_id,
           compatibility_score, compatibility_band, status, note
         )
         VALUES ($1, $2, $3, $4, 92, 'High', 'Accepted', 'Phase 3 test match')`,
        [matchId, studentAId, studentBId, learningReqId]
      );

      await client.query(
        `INSERT INTO peer_collaborations (
           id, match_request_id, learning_request_id, requester_id, candidate_id,
           subject_name, topics, learning_goal, status
         )
         VALUES ($1, $2, $3, $4, $5, 'Distributed Systems', ARRAY['Raft'], 'Master consensus', 'Active')`,
        [collabId, matchId, learningReqId, studentAId, studentBId]
      );

      await client.query(
        `INSERT INTO peer_learning_requests (
           id, requester_id, subject_name, selected_topics, learning_goal,
           knowledge_level, learning_format, session_duration_minutes, status
         )
         VALUES ($1, $2, 'Cloud Native', ARRAY['S3'], 'Cancel cleanup check', 'Intermediate', 'Online', 60, 'MATCHED')`,
        [learningReqCancelledId, studentAId]
      );

      await client.query(
        `INSERT INTO peer_match_requests (
           id, requester_id, candidate_id, learning_request_id,
           compatibility_score, compatibility_band, status, note
         )
         VALUES ($1, $2, $3, $4, 88, 'High', 'Accepted', 'Phase 3 cancel test match')`,
        [matchCancelledId, studentAId, studentBId, learningReqCancelledId]
      );

      await client.query(
        `INSERT INTO peer_collaborations (
           id, match_request_id, learning_request_id, requester_id, candidate_id,
           subject_name, topics, learning_goal, status
         )
         VALUES ($1, $2, $3, $4, $5, 'Cloud Native', ARRAY['S3'], 'Cancel cleanup check', 'Active')`,
        [collabCancelledId, matchCancelledId, learningReqCancelledId, studentAId, studentBId]
      );
    });

    studentAToken = signLocalToken({
      id: studentAId,
      email: studentAEmail,
      memberId: studentAMemberId,
      role: 'STUDENT',
    }).token;

    studentBToken = signLocalToken({
      id: studentBId,
      email: studentBEmail,
      memberId: studentBMemberId,
      role: 'STUDENT',
    }).token;

    studentCToken = signLocalToken({
      id: studentCId,
      email: studentCEmail,
      memberId: studentCMemberId,
      role: 'STUDENT',
    }).token;

    adminToken = signLocalToken({
      id: adminId,
      email: adminEmail,
      memberId: adminMemberId,
      role: 'ADMIN',
    }).token;
  });

  after(async () => {
    setS3ClientForTests(null);
    setSecretsManagerClientForTests(null);
    invalidateDatabaseSecretCache();

    if (savedAccessKey === undefined) delete process.env.AWS_ACCESS_KEY_ID;
    else process.env.AWS_ACCESS_KEY_ID = savedAccessKey;
    if (savedSecretKey === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
    else process.env.AWS_SECRET_ACCESS_KEY = savedSecretKey;

    if (serverInstance) {
      await serverInstance.close();
    }

    try {
      if (createdDocumentIds.length > 0) {
        await query('DELETE FROM documents WHERE id = ANY($1)', [createdDocumentIds]);
      }
      if (createdIntentIds.length > 0) {
        await query('DELETE FROM pending_upload_intents WHERE id = ANY($1)', [createdIntentIds]);
      }
      await query(
        'DELETE FROM pending_upload_intents WHERE collaboration_id = ANY($1)',
        [[collabId, collabCancelledId]]
      );
      await query(
        'DELETE FROM documents WHERE collaboration_id = ANY($1)',
        [[collabId, collabCancelledId]]
      );
      await query(
        'DELETE FROM peer_collaborations WHERE id = ANY($1)',
        [[collabId, collabCancelledId]]
      );
      await query(
        'DELETE FROM peer_match_requests WHERE id = ANY($1)',
        [[matchId, matchCancelledId]]
      );
      await query(
        'DELETE FROM peer_learning_requests WHERE id = ANY($1)',
        [[learningReqId, learningReqCancelledId]]
      );
      const testUserIds = [studentAId, studentBId, studentCId, adminId];
      await query('DELETE FROM notifications WHERE user_id = ANY($1)', [testUserIds]);
      await query('DELETE FROM audit_logs WHERE actor_id = ANY($1)', [testUserIds]);
      await query('DELETE FROM users WHERE id = ANY($1)', [testUserIds]);
    } finally {
      await closePool();
    }
  });

  test('1. Env supports DATABASE_SECRET_ARN without DATABASE_URL, and resolveSslOption honors verify-full / verify-ca / require / disable', () => {
    // Spawn isolated Node check with empty DATABASE_URL and non-empty DATABASE_SECRET_ARN
    const envCheckScript = `
      const { env } = require('./dist/src/config/env.js');
      console.log(JSON.stringify({
        DATABASE_SECRET_ARN: env.DATABASE_SECRET_ARN,
        DATABASE_SSL: env.DATABASE_SSL,
        DATABASE_POOL_MODE: env.DATABASE_POOL_MODE,
        DATABASE_CONNECTION_TIMEOUT: env.DATABASE_CONNECTION_TIMEOUT,
        DATABASE_STATEMENT_TIMEOUT: env.DATABASE_STATEMENT_TIMEOUT,
        IS_LAMBDA: env.IS_LAMBDA
      }));
    `;
    const stdout = execFileSync(process.execPath, ['-e', envCheckScript], {
      cwd: path.resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_URL: '',
        DATABASE_URL_UNPOOLED: '',
        DATABASE_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:edudrishti/neon',
        AWS_LAMBDA_FUNCTION_NAME: 'edudrishti-test-lambda',
        DATABASE_SSL: '',
        DATABASE_POOL_MODE: 'pooled',
        DATABASE_CONNECTION_TIMEOUT: '20000',
        DATABASE_STATEMENT_TIMEOUT: '15000',
      },
      encoding: 'utf8',
    });
    const resolvedEnv = JSON.parse(stdout.trim());
    assert.equal(
      resolvedEnv.DATABASE_SECRET_ARN,
      'arn:aws:secretsmanager:us-east-1:123456789012:secret:edudrishti/neon'
    );
    assert.equal(resolvedEnv.DATABASE_SSL, 'verify-full');
    assert.equal(resolvedEnv.DATABASE_POOL_MODE, 'pooled');
    assert.equal(resolvedEnv.DATABASE_CONNECTION_TIMEOUT, 20000);
    assert.equal(resolvedEnv.DATABASE_STATEMENT_TIMEOUT, 15000);
    assert.equal(resolvedEnv.IS_LAMBDA, true);

    assert.equal(
      resolveSslOption('postgresql://u:p@ep-test.neon.tech/neondb', 'disable'),
      undefined
    );
    assert.deepEqual(
      resolveSslOption('postgresql://u:p@ep-test.neon.tech/neondb?sslmode=require', 'verify-full'),
      { rejectUnauthorized: true }
    );
    assert.deepEqual(
      resolveSslOption('postgresql://u:p@ep-test.neon.tech/neondb', 'verify-ca'),
      { rejectUnauthorized: true }
    );
    assert.deepEqual(
      resolveSslOption('postgresql://u:p@ep-test.neon.tech/neondb?sslmode=verify-full', 'require'),
      { rejectUnauthorized: true }
    );
    assert.deepEqual(
      resolveSslOption('postgresql://u:p@ep-test.neon.tech/neondb?sslmode=require', 'require'),
      { rejectUnauthorized: false }
    );
  });

  test('2. Live Neon connection succeeds with DATABASE_SSL=verify-full (rejectUnauthorized: true) and pool timeout options', async () => {
    const strictPool = createPool(env.DATABASE_URL, 2);
    try {
      assert.deepEqual(strictPool.options.ssl, { rejectUnauthorized: true });
      assert.equal(strictPool.options.connectionTimeoutMillis, env.DATABASE_CONNECTION_TIMEOUT);
      assert.equal(strictPool.options.statement_timeout, env.DATABASE_STATEMENT_TIMEOUT);

      const res = await strictPool.query('SELECT 1 AS ok, current_setting(\'statement_timeout\') AS stmt_timeout');
      assert.equal(res.rows[0].ok, 1);
      assert.ok(res.rows[0].stmt_timeout);
    } finally {
      await strictPool.end();
    }
  });

  test('3. 008 migration schema columns and constraints exist on live Neon', async () => {
    const docCols = await query(
      `SELECT column_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_name = 'documents'
         AND column_name IN ('collaboration_id', 'visibility', 'access_scope')`
    );
    const docColNames = new Set(docCols.rows.map((r) => r.column_name));
    assert.ok(docColNames.has('collaboration_id'));
    assert.ok(docColNames.has('visibility'));
    assert.ok(docColNames.has('access_scope'));

    const intentCols = await query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_name = 'pending_upload_intents'
         AND column_name IN ('collaboration_id', 'access_scope')`
    );
    const intentColNames = new Set(intentCols.rows.map((r) => r.column_name));
    assert.ok(intentColNames.has('collaboration_id'));
    assert.ok(intentColNames.has('access_scope'));

    const constraintsRes = await query(
      `SELECT conname, pg_get_constraintdef(oid) AS def
       FROM pg_constraint
       WHERE conname IN ('documents_category_check', 'pending_upload_intents_category_check')`
    );
    assert.equal(constraintsRes.rows.length, 2);
    for (const row of constraintsRes.rows) {
      assert.match(row.def, /COLLAB_FILE/);
    }
  });

  test('4. Secrets Manager resolver parses raw/JSON/structured secrets, caches TTL, invalidates on 28P01, never leaks secrets, and integrates with Lambda adapter', async () => {
    // Format verification
    assert.equal(
      parseDatabaseSecretPayload('postgresql://user1:pass1@ep-x.neon.tech/db?sslmode=require'),
      'postgresql://user1:pass1@ep-x.neon.tech/db?sslmode=require'
    );
    assert.equal(
      parseDatabaseSecretPayload(JSON.stringify({ DATABASE_URL: 'postgresql://u2:p2@ep-y.neon.tech/db' })),
      'postgresql://u2:p2@ep-y.neon.tech/db'
    );
    assert.equal(
      parseDatabaseSecretPayload(JSON.stringify({ databaseUrl: 'postgresql://u3:p3@ep-z.neon.tech/db' })),
      'postgresql://u3:p3@ep-z.neon.tech/db'
    );
    assert.equal(
      parseDatabaseSecretPayload(
        JSON.stringify({
          host: 'ep-structured.neon.tech',
          port: 5432,
          username: 'admin_user',
          password: 'p@ss/word#123',
          database: 'edudrishti',
          sslmode: 'verify-full',
        })
      ),
      'postgresql://admin_user:p%40ss%2Fword%23123@ep-structured.neon.tech:5432/edudrishti?sslmode=verify-full'
    );

    const secretSentinel = 'SuperSecretNeonPass#9876';
    const secretUri = `postgresql://neonuser:${encodeURIComponent(secretSentinel)}@ep-secret.neon.tech/neondb?sslmode=verify-full`;
    let getSecretCalls = 0;

    const mockSmClient = new SecretsManagerClient({
      region: 'us-east-1',
      credentials: { accessKeyId: 'mock', secretAccessKey: 'mock' },
    });
    mockSmClient.send = async (cmd) => {
      assert.equal(cmd.constructor.name, 'GetSecretValueCommand');
      getSecretCalls += 1;
      return {
        SecretString: JSON.stringify({ url: secretUri }),
      };
    };

    const capturedLogs = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    console.log = (m) => capturedLogs.push(String(m));
    console.warn = (m) => capturedLogs.push(String(m));
    console.error = (m) => capturedLogs.push(String(m));

    try {
      setSecretsManagerClientForTests(mockSmClient);
      invalidateDatabaseSecretCache();

      const arn = 'arn:aws:secretsmanager:us-east-1:123456789012:secret:neon-phase3';
      // Concurrent cold-start calls share 1 GetSecretValueCommand
      const [u1, u2, u3] = await Promise.all([
        resolveDatabaseUrlFromSecretsManager({ secretArn: arn }),
        resolveDatabaseUrlFromSecretsManager({ secretArn: arn }),
        resolveDatabaseUrlFromSecretsManager({ secretArn: arn }),
      ]);
      assert.equal(u1, secretUri);
      assert.equal(u2, secretUri);
      assert.equal(u3, secretUri);
      assert.equal(getSecretCalls, 1);

      // Subsequent call hits 5m cache
      const u4 = await resolveDatabaseUrlFromSecretsManager({ secretArn: arn });
      assert.equal(u4, secretUri);
      assert.equal(getSecretCalls, 1);

      // Invalidation clears cache -> next call re-fetches
      invalidateDatabaseSecretCache(arn);
      await resolveDatabaseUrlFromSecretsManager({ secretArn: arn });
      assert.equal(getSecretCalls, 2);

      // Error path must NEVER leak secrets
      mockSmClient.send = async () => ({ SecretString: 'not-a-valid-secret-payload' });
      invalidateDatabaseSecretCache(arn);
      await assert.rejects(
        () => resolveDatabaseUrlFromSecretsManager({ secretArn: arn }),
        (err) => {
          assert.equal(err.code, 'DATABASE_SECRET_INVALID');
          assert.equal(err.message.includes('not-a-valid-secret-payload'), false);
          return true;
        }
      );

      const allLogs = capturedLogs.join('\n');
      assert.equal(allLogs.includes(secretSentinel), false);
      assert.equal(allLogs.includes(secretUri), false);
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      console.error = origError;
      setSecretsManagerClientForTests(null);
      invalidateDatabaseSecretCache();
    }

    // Verify Lambda adapter invokes ensurePoolInitialized() cleanly when DATABASE_SECRET_ARN is set and DATABASE_URL is empty
    const adapterColdStartScript = `
      const assert = require('node:assert/strict');
      const pg = require('pg');
      const { SecretsManagerClient } = require('@aws-sdk/client-secrets-manager');
      const { setSecretsManagerClientForTests } = require('./dist/src/db/secrets.js');
      const { createLambdaHandler } = require('./dist/src/lambda/adapter.js');
      const express = require('express');

      let secretCalls = 0;
      let poolCreatedWith = null;
      const OrigPool = pg.Pool;
      pg.Pool = class SpyPool extends OrigPool {
        constructor(opts) {
          super(opts);
          poolCreatedWith = opts;
        }
        async query() { return { rows: [{ ok: 1 }], rowCount: 1 }; }
      };

      const sm = new SecretsManagerClient({ region: 'us-east-1', credentials: { accessKeyId: 'm', secretAccessKey: 'm' } });
      sm.send = async () => {
        secretCalls += 1;
        return { SecretString: 'postgresql://lambdauser:lambdapass@ep-lambda.neon.tech/neondb?sslmode=verify-full' };
      };
      setSecretsManagerClientForTests(sm);

      const app = express();
      app.get('/api/v1/subjects', (_req, res) => res.json({ ok: true }));
      const handler = createLambdaHandler(app);

      (async () => {
        // Zero pool or secret calls before first invocation
        assert.equal(secretCalls, 0);
        assert.equal(poolCreatedWith, null);

        const res = await handler({
          version: '2.0',
          rawPath: '/api/v1/subjects',
          headers: {},
          requestContext: { http: { method: 'GET', path: '/api/v1/subjects', sourceIp: '127.0.0.1' }, requestId: 'r1' }
        });
        assert.equal(res.statusCode, 200);
        assert.equal(secretCalls, 1);
        assert.equal(poolCreatedWith.max, 2);
        assert.deepEqual(poolCreatedWith.ssl, { rejectUnauthorized: true });
        console.log('LAMBDA_SECRET_ADAPTER_OK');
      })();
    `;
    const adapterOut = execFileSync(process.execPath, ['-e', adapterColdStartScript], {
      cwd: path.resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_URL: '',
        DATABASE_URL_UNPOOLED: '',
        DATABASE_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:lambda-cold-start',
        AWS_LAMBDA_FUNCTION_NAME: 'edudrishti-lambda-coldstart',
        DATABASE_SSL: 'verify-full',
      },
      encoding: 'utf8',
    });
    assert.match(adapterOut, /LAMBDA_SECRET_ADAPTER_OK/);
  });

  test('5. Transient retry behavior (2 retries) and non-retryable auth/validation error handling + tx rollback', async () => {
    // 5a. Subprocess mock pool verifying transient retry on query() and withTransaction() connect() + 28P01 cache invalidation
    const retryScript = `
      const assert = require('node:assert/strict');
      const { SecretsManagerClient } = require('@aws-sdk/client-secrets-manager');
      const { setSecretsManagerClientForTests, resolveDatabaseUrlFromSecretsManager } = require('./dist/src/db/secrets.js');
      const { ensurePoolInitialized, query, withTransaction, closePool } = require('./dist/src/db/pool.js');

      (async () => {
        const sm = new SecretsManagerClient({ region: 'us-east-1', credentials: { accessKeyId: 'm', secretAccessKey: 'm' } });
        let smFetchCount = 0;
        sm.send = async () => {
          smFetchCount += 1;
          return { SecretString: 'postgresql://u:p@ep-retry.neon.tech/neondb?sslmode=verify-full' };
        };
        setSecretsManagerClientForTests(sm);

        const pool = await ensurePoolInitialized();
        assert.equal(smFetchCount, 1);

        // Retry 2 times on transient errors (ECONNRESET, 57P03) and succeed on 3rd attempt
        let queryAttempts = 0;
        pool.query = async () => {
          queryAttempts += 1;
          if (queryAttempts === 1) {
            const e = new Error('Connection terminated unexpectedly');
            e.code = 'ECONNRESET';
            throw e;
          }
          if (queryAttempts === 2) {
            const e = new Error('cannot execute during startup');
            e.code = '57P03';
            throw e;
          }
          return { rows: [{ ok: 1 }], rowCount: 1 };
        };
        const r1 = await query('SELECT 1');
        assert.equal(r1.rows[0].ok, 1);
        assert.equal(queryAttempts, 3);

        // Never retry non-recoverable validation/constraint errors
        let constraintAttempts = 0;
        pool.query = async () => {
          constraintAttempts += 1;
          const e = new Error('duplicate key value');
          e.code = '23505';
          throw e;
        };
        await assert.rejects(() => query('INSERT INTO x VALUES (1)'), (err) => err.code === '23505');
        assert.equal(constraintAttempts, 1);

        // Retry initial connect() in withTransaction() before BEGIN
        let connectAttempts = 0;
        pool.connect = async () => {
          connectAttempts += 1;
          if (connectAttempts <= 2) {
            const e = new Error('read ETIMEDOUT');
            e.code = 'ETIMEDOUT';
            throw e;
          }
          return {
            query: async (sql) => ({ rows: sql === 'SELECT 42 AS v' ? [{ v: 42 }] : [], rowCount: 0 }),
            release: () => {},
            on: () => {},
          };
        };
        const txVal = await withTransaction(async (client) => {
          const res = await client.query('SELECT 42 AS v');
          return res.rows[0].v;
        });
        assert.equal(txVal, 42);
        assert.equal(connectAttempts, 3);

        // 28P01 auth error invalidates secret cache and is NOT retried
        let authAttempts = 0;
        pool.query = async () => {
          authAttempts += 1;
          const e = new Error('password authentication failed');
          e.code = '28P01';
          throw e;
        };
        await assert.rejects(() => query('SELECT 1'), (err) => err.code === '28P01');
        assert.equal(authAttempts, 1);

        // Secret cache was invalidated by 28P01 -> next secret resolution hits Secrets Manager again
        await resolveDatabaseUrlFromSecretsManager();
        assert.equal(smFetchCount, 2);

        await closePool();
        console.log('RETRY_AND_28P01_OK');
      })();
    `;
    const retryOut = execFileSync(process.execPath, ['-e', retryScript], {
      cwd: path.resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_URL: '',
        DATABASE_URL_UNPOOLED: '',
        DATABASE_SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:retry-test',
        DATABASE_SSL: 'verify-full',
      },
      encoding: 'utf8',
    });
    assert.match(retryOut, /RETRY_AND_28P01_OK/);

    // 5b. Live Neon transaction rollback leaves zero stray rows
    const rolledBackUserId = `p3-rb-${runId}`;
    await assert.rejects(
      () =>
        withTransaction(async (client) => {
          await client.query(
            `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, category)
             VALUES ($1, $2, 'Rollback Test', 'STUDENT', 'SHOULD_ROLLBACK', 'rollback-target', 'resource')`,
            [`audit-rb-${runId}`, rolledBackUserId]
          );
          throw new Error('Intentional rollback trigger');
        }),
      /Intentional rollback trigger/
    );
    const rbCheck = await query('SELECT id FROM audit_logs WHERE id = $1', [`audit-rb-${runId}`]);
    assert.equal(rbCheck.rows.length, 0);
  });

  test('6. S3 collaboration security: rejects path traversal, extension/MIME mismatch, oversize, non-participant (403), and ignores raw objectKey', async () => {
    // Path traversal blocked (400)
    for (const badName of ['../secret.pdf', 'folder/secret.pdf', 'bad\\path.pdf', 'null\0byte.pdf']) {
      const res = await api(baseUrl, '/api/v1/files/upload-url', {
        method: 'POST',
        token: studentAToken,
        body: {
          category: 'collaborations',
          collaborationId: collabId,
          fileName: badName,
          contentType: 'application/pdf',
          fileSizeBytes: 1024,
        },
      });
      assert.equal(res.status, 400, `Expected 400 for bad fileName ${JSON.stringify(badName)}`);
    }

    // Extension / MIME mismatch blocked (400)
    const extMismatch1 = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: 'notes.pdf',
        contentType: 'image/png',
        fileSizeBytes: 1024,
      },
    });
    assert.equal(extMismatch1.status, 400);
    assert.equal(extMismatch1.body.code, 'EXTENSION_MIME_MISMATCH');

    const extMismatch2 = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: 'payload.exe',
        contentType: 'application/pdf',
        fileSizeBytes: 1024,
      },
    });
    assert.equal(extMismatch2.status, 400);
    assert.equal(extMismatch2.body.code, 'EXTENSION_MIME_MISMATCH');

    // Oversized > 25 MB blocked (400)
    const oversized = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: 'huge.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 26 * 1024 * 1024,
      },
    });
    assert.equal(oversized.status, 400);

    // Non-participant Student C blocked (403)
    const nonPartUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentCToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: 'sneaky.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 1024,
      },
    });
    assert.equal(nonPartUpload.status, 403);
    assert.equal(nonPartUpload.body.code, 'COLLABORATION_PARTICIPANT_REQUIRED');

    // Client-supplied raw objectKey is ignored; server generates collaborations/<collabId>/<uuid>-<safeName>
    const clientHijackKey = 'pyqs/hijacked/evil.pdf';
    const presignRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: `Raft Notes ${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 2048,
        objectKey: clientHijackKey,
      },
    });
    assert.equal(presignRes.status, 201);
    const { intentId, objectKey, uploadHeaders } = presignRes.body.data;
    createdIntentIds.push(intentId);
    assert.notEqual(objectKey, clientHijackKey);
    assert.ok(objectKey.startsWith(`collaborations/${collabId}/`));
    assert.equal(uploadHeaders['x-amz-server-side-encryption'], 'AES256');

    const intentRow = await query(
      'SELECT category, collaboration_id, access_scope, status FROM pending_upload_intents WHERE id = $1',
      [intentId]
    );
    assert.equal(intentRow.rows[0]?.category, 'COLLAB_FILE');
    assert.equal(intentRow.rows[0]?.collaboration_id, collabId);
    assert.equal(intentRow.rows[0]?.access_scope, 'COLLABORATION_ONLY');
    assert.equal(intentRow.rows[0]?.status, 'PENDING');
  });

  test('7. Collaboration upload confirm -> access scope -> participant 200 / non-participant 403 -> Completed download -> transactional delete safety', async () => {
    const presignRes = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: `Consensus-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 4096,
      },
    });
    assert.equal(presignRes.status, 201);
    const { intentId, objectKey } = presignRes.body.data;
    createdIntentIds.push(intentId);

    // Confirm before S3 PUT fails with 400 UPLOAD_NOT_FOUND
    const missingS3Confirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: studentAToken,
      body: { intentId },
    });
    assert.equal(missingS3Confirm.status, 400);
    assert.equal(missingS3Confirm.body.code, 'UPLOAD_NOT_FOUND');

    // Simulate S3 upload
    mockS3Store.set(objectKey, {
      size: 4096,
      contentType: 'application/pdf',
      etag: '"collab-etag-1"',
    });

    // Non-participant cannot confirm
    const nonPartConfirm = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: studentCToken,
      body: { intentId },
    });
    assert.equal(nonPartConfirm.status, 403);

    // Participant Student A confirms
    const confirmRes = await api(baseUrl, '/api/v1/files/confirm-upload', {
      method: 'POST',
      token: studentAToken,
      body: { intentId },
    });
    assert.equal(confirmRes.status, 200);
    const doc = confirmRes.body.data.document;
    createdDocumentIds.push(doc.id);
    assert.equal(doc.category, 'COLLAB_FILE');
    assert.equal(doc.collaborationId, collabId);
    assert.equal(doc.visibility, 'COLLABORATION_ONLY');
    assert.equal(doc.accessScope, 'COLLABORATION_ONLY');

    const dbDoc = await query(
      'SELECT category, collaboration_id, visibility, access_scope FROM documents WHERE id = $1',
      [doc.id]
    );
    assert.equal(dbDoc.rows[0]?.category, 'COLLAB_FILE');
    assert.equal(dbDoc.rows[0]?.collaboration_id, collabId);
    assert.equal(dbDoc.rows[0]?.visibility, 'COLLABORATION_ONLY');
    assert.equal(dbDoc.rows[0]?.access_scope, 'COLLABORATION_ONLY');

    // Participant Student B can list, view metadata, and download (200)
    const partList = await api(
      baseUrl,
      `/api/v1/files?category=collaborations&collaborationId=${encodeURIComponent(collabId)}`,
      { token: studentBToken }
    );
    assert.equal(partList.status, 200);
    assert.equal(partList.body.data.items.some((i) => i.id === doc.id), true);

    const partMeta = await api(baseUrl, `/api/v1/files/${encodeURIComponent(doc.id)}`, {
      token: studentBToken,
    });
    assert.equal(partMeta.status, 200);

    const partDownload = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(doc.id)}/download`,
      { token: studentBToken }
    );
    assert.equal(partDownload.status, 200);
    assert.match(partDownload.body.data.downloadUrl, /X-Amz-Signature=/);

    // Non-participant Student C AND non-participant Admin blocked (403) on list/get/download/delete
    for (const nonPartToken of [studentCToken, adminToken]) {
      const l = await api(
        baseUrl,
        `/api/v1/files?collaborationId=${encodeURIComponent(collabId)}`,
        { token: nonPartToken }
      );
      assert.equal(l.status, 403);

      const generalList = await api(baseUrl, '/api/v1/files?category=collaborations', {
        token: nonPartToken,
      });
      assert.equal(generalList.status, 200);
      assert.equal(generalList.body.data.items.some((i) => i.id === doc.id), false);

      const g = await api(baseUrl, `/api/v1/files/${encodeURIComponent(doc.id)}`, {
        token: nonPartToken,
      });
      assert.equal(g.status, 403);

      const d = await api(
        baseUrl,
        `/api/v1/files/${encodeURIComponent(doc.id)}/download`,
        { token: nonPartToken }
      );
      assert.equal(d.status, 403);

      const del = await api(baseUrl, `/api/v1/files/${encodeURIComponent(doc.id)}`, {
        method: 'DELETE',
        token: nonPartToken,
      });
      assert.equal(del.status, 403);
    }

    // Paused collaboration still allows new uploads (201)
    const pauseRes = await api(baseUrl, `/api/v1/peer/collaborations/${encodeURIComponent(collabId)}`, {
      method: 'PATCH',
      token: studentAToken,
      body: { status: 'Paused' },
    });
    assert.equal(pauseRes.status, 200);
    const pausedUpload = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentBToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: `PausedNote-${runId}.txt`,
        contentType: 'text/plain',
        fileSizeBytes: 128,
      },
    });
    assert.equal(pausedUpload.status, 201);
    createdIntentIds.push(pausedUpload.body.data.intentId);

    // Completed collaboration: blocks new uploads (409), allows participant download/view (200)
    const completeRes = await api(baseUrl, `/api/v1/peer/collaborations/${encodeURIComponent(collabId)}`, {
      method: 'PATCH',
      token: studentAToken,
      body: { status: 'Completed' },
    });
    assert.equal(completeRes.status, 200);

    const completedUploadBlocked = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabId,
        fileName: 'after-complete.pdf',
        contentType: 'application/pdf',
        fileSizeBytes: 512,
      },
    });
    assert.equal(completedUploadBlocked.status, 409);
    assert.equal(completedUploadBlocked.body.code, 'COLLABORATION_NOT_ACTIVE');

    const completedDownloadOk = await api(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(doc.id)}/download`,
      { token: studentBToken }
    );
    assert.equal(completedDownloadOk.status, 200);

    // Upload deletion rollback safety: if S3 DeleteObject fails, DB row is preserved!
    failNextS3Delete = true;
    const failedDel = await api(baseUrl, `/api/v1/files/${encodeURIComponent(doc.id)}`, {
      method: 'DELETE',
      token: studentBToken,
    });
    assert.equal(failedDel.status, 500);
    const docStillInDb = await query('SELECT id FROM documents WHERE id = $1', [doc.id]);
    assert.equal(docStillInDb.rows.length, 1);
    assert.equal(mockS3Store.has(objectKey), true);

    // Successful DELETE by participant deletes both DB row and S3 object
    const okDel = await api(baseUrl, `/api/v1/files/${encodeURIComponent(doc.id)}`, {
      method: 'DELETE',
      token: studentBToken,
    });
    assert.equal(okDel.status, 200);
    assert.equal(okDel.body.data.deleted, true);
    const docAfterDel = await query('SELECT id FROM documents WHERE id = $1', [doc.id]);
    assert.equal(docAfterDel.rows.length, 0);
    assert.equal(mockS3Store.has(objectKey), false);

    // Cancelling a collaboration expires pending upload intents and cleans up S3
    const cancelPresign = await api(baseUrl, '/api/v1/files/upload-url', {
      method: 'POST',
      token: studentAToken,
      body: {
        category: 'collaborations',
        collaborationId: collabCancelledId,
        fileName: `PendingOnCancel-${runId}.pdf`,
        contentType: 'application/pdf',
        fileSizeBytes: 512,
      },
    });
    assert.equal(cancelPresign.status, 201);
    const cancelIntentId = cancelPresign.body.data.intentId;
    const cancelKey = cancelPresign.body.data.objectKey;
    createdIntentIds.push(cancelIntentId);
    mockS3Store.set(cancelKey, { size: 512, contentType: 'application/pdf' });

    const cancelCollabRes = await api(
      baseUrl,
      `/api/v1/peer/collaborations/${encodeURIComponent(collabCancelledId)}`,
      {
        method: 'PATCH',
        token: studentAToken,
        body: { status: 'Cancelled' },
      }
    );
    assert.equal(cancelCollabRes.status, 200);
    const cancelIntentAfter = await query(
      'SELECT status FROM pending_upload_intents WHERE id = $1',
      [cancelIntentId]
    );
    assert.equal(cancelIntentAfter.rows[0]?.status, 'EXPIRED');
    assert.equal(mockS3Store.has(cancelKey), false);
  });
});
