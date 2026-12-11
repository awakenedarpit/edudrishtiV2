# Phase 3 Testing & Offline Validation Guide

> [!IMPORTANT]
> **Permanent Database & Offline Boundary:** All live PostgreSQL integration tests target **Neon Serverless PostgreSQL** (never Aurora, RDS, or RDS Proxy). All AWS SAM, IAM, Lambda, and RBAC compatibility checks can be validated completely offline without deploying any AWS infrastructure.

---

## 1. Prerequisites & Database Migrations (`npm run db:migrate`)

All backend `.mjs` test suites import compiled CommonJS modules from `backend/dist/src/`. Compile TypeScript before running any test suite.

### 1.1 Compile Backend & Apply Neon SQL Migrations

[backend/src/db/migrate.ts](../../../backend/src/db/migrate.ts) connects using `env.DATABASE_URL_UNPOOLED || env.DATABASE_URL` (direct unpooled Neon connection recommended for DDL), ensures `schema_migrations` exists, computes SHA-256 checksums for `001`–`008` in [backend/src/db/migrations/](../../../backend/src/db/migrations/), and executes each unapplied `.sql` file inside a `BEGIN` / `COMMIT` transaction.

```bash
cd /Users/user/EduDrishti/backend

# 1. Install dependencies (including TypeScript devDependencies)
npm ci --include=dev

# 2. Typecheck & compile TypeScript -> backend/dist/
npm run typecheck
npm run build

# 3. Apply migrations 001 through 008 to Neon (requires DATABASE_URL_UNPOOLED or DATABASE_URL in backend/.env)
npm run db:migrate

# Optional: idempotently seed academic catalog & starter entities
npm run db:seed
```

*(Migration `008_phase3_neon_s3_collaborations.sql` adds `collaboration_id`, `visibility`, `access_scope`, and `COLLAB_FILE` check constraints/indexes on `documents` and `pending_upload_intents`.)*

---

## 2. Backend Test Suites (35 Tests Across 4 Suites)

### 2.1 Phase 3 Neon SSL, Secrets Manager, Retry & S3 Collaboration Suite (7 Tests)

File: [backend/tests/phase3-neon-s3.test.mjs](../../../backend/tests/phase3-neon-s3.test.mjs)  
**Requirements:** Valid `DATABASE_URL` in `backend/.env` (live Neon); S3 and Secrets Manager are mocked in-process via `setS3ClientForTests()` and `setSecretsManagerClientForTests()`.

```bash
cd /Users/user/EduDrishti/backend
node --test tests/phase3-neon-s3.test.mjs
```

| Test # | Verified Behavior |
| :--- | :--- |
| **1** | `env.ts` accepts empty `DATABASE_URL` when `DATABASE_SECRET_ARN` is set (`IS_LAMBDA=true`), and `resolveSslOption()` honors `verify-full`, `verify-ca`, `require` (including `sslmode=verify-full`), and `disable`. |
| **2** | Live Neon connection succeeds with `DATABASE_SSL=verify-full` (`{ rejectUnauthorized: true }`) and verifies `connectionTimeoutMillis` + `statement_timeout`. |
| **3** | Live Neon schema verification confirms `008` migration columns (`collaboration_id`, `visibility`, `access_scope`) and `COLLAB_FILE` check constraints exist on `documents` and `pending_upload_intents`. |
| **4** | `secrets.ts` parses raw URI, JSON URI (`DATABASE_URL`, `databaseUrl`, `url`), and structured JSON credentials (`encodeURIComponent`), deduplicates concurrent cold-start calls, caches for 5m TTL, invalidates via `invalidateDatabaseSecretCache()`, never leaks secrets in errors/logs, and integrates with `adapter.ts`. |
| **5** | `pool.ts` executes bounded 2-retry exponential backoff on transient errors (`ECONNRESET`, `57P03`, `ETIMEDOUT`) in `query()` and `withTransaction()` pre-`BEGIN` `connect()`, does not retry `23505` or `28P01`, invalidates secret cache on `28P01`, and rolls back failed live Neon transactions cleanly. |
| **6** | `collaborations` S3 upload security: rejects path traversal (`../`, `/`, `\`, `\0`), extension/MIME mismatch (`EXTENSION_MIME_MISMATCH`), oversize (`> 25 MB`), and non-participants (`403 COLLABORATION_PARTICIPANT_REQUIRED`); ignores client-supplied `objectKey` and generates `collaborations/<collabId>/<uuid>-<safeName>` with `COLLABORATION_ONLY` access scope. |
| **7** | End-to-end collaboration lifecycle: missing S3 confirm fails (`400 UPLOAD_NOT_FOUND`), participant confirm persists `COLLABORATION_ONLY`, participant downloads (`200`), non-participant student and non-participant admin are blocked (`403`) on list/get/download/delete, `Paused` allows uploads while `Completed` blocks new uploads (`409`) and preserves download (`200`), `deleteFileById` rolls back DB delete when S3 `DeleteObjectCommand` fails (`500`), successful delete removes both DB + S3, and cancelling a collaboration expires pending intents and deletes S3 objects. |

*(The `after()` hook cleans up all `p3-*` test users, collaborations, intents, documents, notifications, and audit logs from Neon and closes the pool.)*

### 2.2 V1 Express + Live Neon + Mocked S3 + RBAC Suite (10 Tests)

File: [backend/tests/v1-neon-s3.test.mjs](../../../backend/tests/v1-neon-s3.test.mjs)  
**Requirements:** Valid `DATABASE_URL` in `backend/.env` (live Neon); S3 and Cognito JWKS are mocked in-process (`setS3ClientForTests()`, `setJwksFetcherForTests()`).

```bash
cd /Users/user/EduDrishti/backend
node --test tests/v1-neon-s3.test.mjs
```

Covers 10 end-to-end scenarios:
1. `/api/v1/health` reporting connected Neon DB and runtime metadata.
2. Disabled public registration (`403`).
3. Neon Super Admin bootstrap CLI + `NEW_PASSWORD_REQUIRED` + `/auth/me` + RS256 Cognito JWKS verification.
4. Admin governance, Last-Super-Admin `409` protection, student provisioning, and RBAC.
5. Live Neon persistence across academics, study groups, join requests, notifications, matching, and server restart.
6. S3 presigned upload/confirm/download/delete + missing credentials (`503 S3_NOT_CONFIGURED`) + unauthorized rejection.
7. Dashboards, audit logs, password change, and logout token revocation (`revoked_tokens`).
8. Phase 2 `/users/me` alias, `/subjects` CRUD/PUT, duplicate `409`, and cross-branch same code.
9. Phase 2 `/study-groups` & `/groups` routes, `joinPolicy`, capacity/shrink/leave guards, archive, and DB pool restart.
10. Phase 3 `HeadObject` verification, `cleanupAbandonedUploads`, `GET /files` pagination & RBAC, `group-attachments`, and approval moderation.

### 2.3 Offline Lambda & API Gateway HTTP API v2 Compatibility Suite (6 Tests)

File: [backend/tests/lambda-sam-compat.test.mjs](../../../backend/tests/lambda-sam-compat.test.mjs)  
**Requirements:** **100% offline** (spies/mocks `pg.Pool`; requires no Neon connection or AWS credentials).

```bash
cd /Users/user/EduDrishti/backend
node --test tests/lambda-sam-compat.test.mjs
```

Verifies 6 scenarios across all 4 compiled handlers (`authIdentityHandler`, `academicsVaultHandler`, `groupsCollabHandler`, `peerMatchingApiHandler`):
1. Zero DB connection opened on module import and `IS_LAMBDA` defaults resolved.
2. Non-DB routes (`POST /api/v1/register`, `OPTIONS` CORS, unauthenticated `401`, domain `404` isolation) execute without instantiating `pg.Pool`.
3. `GET /api/v1/health` returns `200` across all 4 handlers and initializes lazy pool with `max: 2` (`DB_POOL_MAX=2`).
4. Signed JWT resolves RBAC via offline pool (`STUDENT` `403` on `/admin/students`, `ADMIN` `403` on `/admin/admins`).
5. Domain route isolation across `academicsVaultHandler`, `groupsCollabHandler`, and `peerMatchingApiHandler`.
6. `adapter.ts` fidelity: base64 request bodies, cookies, `multiValueHeaders`, binary responses (`isBase64Encoded: true`), and `requestId` structured logging without JWT token leakage.

### 2.4 Offline Local RBAC & Auth Security Suite (12 Scenarios)

File: [backend/tests/rbac-auth.test.mjs](../../../backend/tests/rbac-auth.test.mjs)  
**Requirements:** **100% offline** (isolated temporary JSON DB via `createLocalServer()` + generated 2048-bit RSA JWK).

```bash
cd /Users/user/EduDrishti/backend
npm run test:rbac
# or directly (after npm run build):
node --test tests/rbac-auth.test.mjs
```

Runs `Scenario 1` through `Scenario 12`: zero hardcoded users, disabled public registration (`403`), Super Admin CLI bootstrap + `NEW_PASSWORD_REQUIRED`, invalid/tampered JWT rejection (`401`), 3-portal isolation (`PORTAL_UNAUTHORIZED`), account deactivation (`ACCOUNT_DEACTIVATED`), logout token revocation (`TOKEN_REVOKED`), self-profile role-elevation blocking (`ROLE_ELEVATION_FORBIDDEN`), student vs admin RBAC, Last-Super-Admin `409` protection, and Cognito RS256 JWKS verification + header-spoofing immunity + zero plaintext password logging.

### 2.5 Combined Backend Verification Command

```bash
cd /Users/user/EduDrishti/backend
npm run typecheck && npm run build
node --test tests/phase3-neon-s3.test.mjs tests/lambda-sam-compat.test.mjs tests/rbac-auth.test.mjs
# Plus full V1 live Neon regression suite:
node --test tests/v1-neon-s3.test.mjs
```

---

## 3. Frontend Lint, Typecheck & Build

Reference: [package.json](../../../package.json) (`oxlint`, `typescript`, `vite`).

```bash
cd /Users/user/EduDrishti

# 1. Lint with oxlint
npm run lint

# 2. Strict TypeScript check
npx tsc --noEmit

# 3. Typecheck + production Vite bundle -> dist/
npm run build
```

Verify `dist/index.html` and `dist/assets/*.js` / `dist/assets/*.css` are emitted with zero errors.

---

## 4. Offline SAM, YAML, JSON & IAM Validation (No Live AWS Deploy)

Run these commands from `/Users/user/EduDrishti` to validate all Infrastructure-as-Code templates, parameter files, and least-privilege IAM policies offline:

```bash
cd /Users/user/EduDrishti

# 1. Parse all JSON configs, parameter files, and IAM policy documents
node -e '
  const fs = require("fs");
  const files = [
    "infrastructure/aws/functions/lambda-specs.json",
    "infrastructure/aws/parameters/development.json",
    "infrastructure/aws/parameters/production.json",
    "infrastructure/aws/policies/database-secrets-iam.json",
    "infrastructure/aws/policies/auth-identity-iam.json",
    "infrastructure/aws/policies/academics-vault-iam.json",
    "infrastructure/aws/policies/groups-collab-iam.json",
    "infrastructure/aws/policies/peer-matching-api-iam.json",
    "infrastructure/aws/policies/frontend-oac-bucket-policy.json"
  ];
  for (const f of files) {
    JSON.parse(fs.readFileSync(f, "utf8"));
    console.log("OK:", f);
  }
'

# 2. Parse CloudFormation/SAM YAML templates (supports !Ref, !Sub, !GetAtt, !If, !FindInMap)
ruby -ryaml -e '
  %w[
    infrastructure/aws/template.yaml
    infrastructure/aws/backend/api-gateway-lambdas.yaml
    infrastructure/aws/frontend/s3-cloudfront.yaml
  ].each { |f| YAML.unsafe_load(File.read(f)); puts "OK: #{f}" }
'

# 3. Parse TOML SAM config example
python3 -c 'import tomllib; tomllib.load(open("infrastructure/aws/samconfig.toml.example","rb")); print("OK: samconfig.toml.example")'

# 4. If AWS SAM CLI is installed on the workstation/CI runner:
# sam validate --template-file infrastructure/aws/template.yaml --lint --region us-east-1
```

### 4.1 Offline IAM & Security Hygiene Checklist

- [ ] **Zero wildcard IAM resources:** Check `infrastructure/aws/template.yaml`, `infrastructure/aws/backend/api-gateway-lambdas.yaml`, and `infrastructure/aws/policies/*.json` to confirm `"Resource": "*"` / `Resource: '*'` does not appear.
- [ ] **5-prefix S3 scoping:** Confirm `AcademicsVaultRole` and [academics-vault-iam.json](../../../infrastructure/aws/policies/academics-vault-iam.json) include all 5 prefixes (`pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`, `collaborations/*`).
- [ ] **Conditional Secrets Manager & KMS IAM:** Confirm `HasDatabaseSecretArn` and `HasKmsKeyArn` guard `SecretsManagerAccess` and `KmsDecryptAccess` across all 4 Lambda roles, and `Globals.Function.Environment.Variables.DATABASE_URL` resolves to `AWS::NoValue` when `HasDatabaseSecretArn` is true.
- [ ] **Zero committed secrets:** Confirm no real `postgresql://` passwords, `AKIA...` keys, or real `LOCAL_JWT_SECRET` strings exist in `infrastructure/`, `architecture/`, `backend/.env.example`, or `.env.example`.
