# Phase 3 Secrets Management Architecture

> [!IMPORTANT]
> **Permanent Database Decision:** EduDrishti permanently uses external **Neon Serverless PostgreSQL** over TLS (`DATABASE_SSL=verify-full`). **Amazon Aurora, Amazon RDS, and RDS Proxy are not used.** AWS Secrets Manager is used solely to store and lazily resolve the external Neon PostgreSQL connection credentials in AWS Lambda environments.

---

## 1. Overview

In Phase 2, AWS Lambda deployments passed the Neon PostgreSQL connection string directly via the `NoEcho` CloudFormation parameter `DatabaseUrl`. In Phase 3, EduDrishti adds native **AWS Secrets Manager** integration (`DATABASE_SECRET_ARN`) so production Lambda functions never require plaintext `DATABASE_URL` values in CloudFormation parameters or Lambda environment variable configuration, while preserving full backward compatibility with Render (`DATABASE_URL`) and local development (`backend/.env`).

Key implementation files:
- Secrets Manager resolver & cache: [backend/src/db/secrets.ts](../../../backend/src/db/secrets.ts)
- Lazy pool initialization & auth-failure invalidation: [backend/src/db/pool.ts](../../../backend/src/db/pool.ts)
- Environment validation: [backend/src/config/env.ts](../../../backend/src/config/env.ts)
- Lambda cold-start pre-initialization: [backend/src/lambda/adapter.ts](../../../backend/src/lambda/adapter.ts)
- Redacting structured logger: [backend/src/utils/logger.ts](../../../backend/src/utils/logger.ts)
- Conditional SAM IAM & environment configuration: [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml), [infrastructure/aws/backend/api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml)
- Scoped reference IAM policy: [infrastructure/aws/policies/database-secrets-iam.json](../../../infrastructure/aws/policies/database-secrets-iam.json)

---

## 2. Runtime Secret Resolution Flow (`backend/src/db/secrets.ts`)

### 2.1 Lazy Client & Zero Cold-Start Overhead

[backend/src/db/secrets.ts](../../../backend/src/db/secrets.ts) uses `@aws-sdk/client-secrets-manager` (`SecretsManagerClient` and `GetSecretValueCommand`):

- **Lazy client instantiation:** `getSecretsManagerClient()` creates `new SecretsManagerClient({ region: env.AWS_REGION })` only on the first secret fetch—never at module import time.
- **Offline testability:** `setSecretsManagerClientForTests(client)` allows unit/integration suites (`backend/tests/phase3-neon-s3.test.mjs`) to inject a mock `SecretsManagerClient` without network calls or live AWS credentials.
- **Non-DB route isolation:** In [backend/src/lambda/adapter.ts](../../../backend/src/lambda/adapter.ts), `createLambdaHandler()` checks:
  ```ts
  if (
    env.DATABASE_SECRET_ARN &&
    !env.DATABASE_URL &&
    method !== 'OPTIONS' &&
    !isHealthRoute
  ) {
    await ensurePoolInitialized();
  }
  ```
  - `OPTIONS` CORS preflight requests and `/health` / `/api/v1/health` skip pre-handler initialization. (Note: `/health` still evaluates `checkDbHealth()`, which calls `query('SELECT 1 AS ok')` and handles failures gracefully as `503 DATABASE_UNAVAILABLE`.)
  - When `DATABASE_URL` is already provided (local dev or Render), `ensurePoolInitialized()` uses `env.DATABASE_URL` directly without calling Secrets Manager.

### 2.2 5-Minute TTL Cache & Concurrent Cold-Start Deduplication

`resolveDatabaseUrlFromSecretsManager(options?)` maintains two module-level maps keyed by `secretArn`:

1. **`secretCache` (`Map<string, CachedDatabaseSecret>`)**:
   - Stores `{ connectionString, expiresAtMs }`.
   - Default TTL is `DEFAULT_DATABASE_SECRET_TTL_MS = 5 * 60 * 1000` (5 minutes / `300,000 ms`), configurable via `options?.ttlMs`.
   - When `options?.forceRefresh` is not `true` and `cached.expiresAtMs > Date.now()`, the cached URI is returned immediately without an AWS API call.
2. **`inFlightResolutions` (`Map<string, Promise<string>>`)**:
   - Deduplicates concurrent calls for the same `secretArn` (for example, parallel requests arriving during a cold start before `secretCache` is populated), ensuring only one `GetSecretValueCommand` request is sent to AWS Secrets Manager.
   - Cleaned up in a `finally` block regardless of success or failure.

### 2.3 Supported Secret Payload Formats

`resolveDatabaseUrlFromSecretsManager()` accepts both `response.SecretString` and binary `response.SecretBinary` (decoded as UTF-8). `parseDatabaseSecretPayload(rawSecret)` supports three payload formats:

| Format | Example Shape | Validation / Behavior |
| :--- | :--- | :--- |
| **1. Raw PostgreSQL URI** | `postgresql://<user>:<password>@ep-xxxx-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require` | Validated with `isPostgresUri()` (`postgres://` or `postgresql://` with a non-empty hostname). |
| **2. JSON Object with URI Key** | `{ "DATABASE_URL": "postgresql://..." }` | Checks keys in priority order: `DATABASE_URL`, `databaseUrl`, `url`, `connectionString`, `database_url`. |
| **3. Structured JSON Credentials** | `{ "host": "ep-xxxx-pooler.us-east-1.aws.neon.tech", "port": 5432, "username": "<user>", "password": "<password>", "database": "neondb", "sslmode": "verify-full" }` | Built by `buildConnectionStringFromStructuredSecret()`. Accepts `username` or `user`, `database` or `dbname` or `db`, optional integer/numeric `port` (`1..65535`), and optional `sslmode`. Encodes username, password, database name, and `sslmode` with `encodeURIComponent()` so special characters in passwords (`@`, `/`, `#`, `%`) do not break URI parsing. |

Empty, non-object JSON, or malformed payloads throw `ServiceUnavailableError` with code `DATABASE_SECRET_INVALID` without including the raw secret payload in the error message.

---

## 3. Automatic Cache Invalidation on Auth Failure (`28P01`)

If Neon credentials are rotated in both Neon and AWS Secrets Manager while warm Lambda containers still hold the previous 5-minute cached connection string or `pg.Pool`, PostgreSQL rejects authentication with SQLSTATE **`28P01`** (`invalid_password`).

[backend/src/db/pool.ts](../../../backend/src/db/pool.ts) handles this automatically:

1. `isTransientConnectionError()` explicitly excludes `28P01` and `28000` so invalid credentials are never blindly retried in a tight loop.
2. Both `query()` and `withTransaction()` invoke `await handleDatabaseAuthFailure(err)` on errors:
   - `isAuthFailureError(err)` checks `err.code === '28P01'`.
   - Calls `invalidateDatabaseSecretCache(env.DATABASE_SECRET_ARN || undefined)` to purge the stale cached URI from `secretCache`.
   - When `env.DATABASE_SECRET_ARN && !env.DATABASE_URL`, calls `await closePool()` to tear down the `sharedPool` built with the old password.
3. On the next invocation, `ensurePoolInitialized()` calls `resolveDatabaseUrlFromSecretsManager()` to fetch the rotated secret from Secrets Manager and builds a fresh `pg.Pool`.

---

## 4. Conditional SAM Configuration & Least-Privilege IAM

### 4.1 CloudFormation Parameters & Conditions

In [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml) and [infrastructure/aws/backend/api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml):

- **Parameters:**
  - `DatabaseSecretArn` (`String`, default `''`): Optional ARN of the Secrets Manager secret holding the Neon connection string.
  - `KmsKeyArn` (`String`, default `''`): Optional KMS customer-managed key (CMK) ARN if the secret (or S3 objects) uses a CMK instead of the default AWS-managed key.
  - `DatabaseUrl` (`String`, `NoEcho: true`, default `''`): Fallback URI only when `DatabaseSecretArn` is empty.
- **Conditions:**
  ```yaml
  HasDatabaseSecretArn: !Not [!Equals [!Ref DatabaseSecretArn, '']]
  HasKmsKeyArn: !Not [!Equals [!Ref KmsKeyArn, '']]
  ```
- **Environment Variable Injection (`Globals.Function.Environment.Variables`):**
  ```yaml
  DATABASE_URL: !If
    - HasDatabaseSecretArn
    - !Ref AWS::NoValue
    - !Ref DatabaseUrl
  DATABASE_SECRET_ARN: !Ref DatabaseSecretArn
  ```
  When `DatabaseSecretArn` is provided, `DATABASE_URL` is completely omitted (`AWS::NoValue`) from all 4 Lambda function configurations.

### 4.2 Scoped IAM Policies (Zero Wildcards)

Each of the 4 Lambda execution roles (`AuthIdentityRole`, `AcademicsVaultRole`, `GroupsCollabRole`, `PeerMatchingApiRole`) conditionally attaches two inline policies in SAM:

1. **`SecretsManagerAccess`** (only created when `HasDatabaseSecretArn` is `true`):
   - Action: `secretsmanager:GetSecretValue`
   - Resource: `!Ref DatabaseSecretArn` (exact single secret ARN—never `*`).
2. **`KmsDecryptAccess`** (only created when `HasKmsKeyArn` is `true`):
   - Action: `kms:Decrypt`
   - Resource: `!Ref KmsKeyArn` (exact single KMS key ARN—never `*`).

The standalone reference policy [infrastructure/aws/policies/database-secrets-iam.json](../../../infrastructure/aws/policies/database-secrets-iam.json) mirrors this exact least-privilege structure:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadScopedNeonDatabaseSecret",
      "Effect": "Allow",
      "Action": [
        "secretsmanager:GetSecretValue"
      ],
      "Resource": [
        "arn:aws:secretsmanager:us-east-1:<AWS_ACCOUNT_ID>:secret:edudrishti/<APP_ENV>/neon-database-url-<SECRET_ID>"
      ]
    },
    {
      "Sid": "DecryptWithScopedKmsKeyOptional",
      "Effect": "Allow",
      "Action": [
        "kms:Decrypt"
      ],
      "Resource": [
        "arn:aws:kms:us-east-1:<AWS_ACCOUNT_ID>:key/<KMS_KEY_ID>"
      ]
    }
  ]
}
```

---

## 5. Zero Secret Logging Guarantees

EduDrishti enforces defense-in-depth across every layer that touches database credentials:

| Layer | Protection Mechanism | Observed Implementation |
| :--- | :--- | :--- |
| **Secrets Resolver** | Never logs `SecretString`, `SecretBinary`, or parsed URIs. `DB_SECRET_RESOLVED` logs only `{ hasCachedValue: true, ttlMs }`; `DB_SECRET_FETCH_FAILED` logs only `{ errorName }`. | [backend/src/db/secrets.ts](../../../backend/src/db/secrets.ts) |
| **PostgreSQL Pool** | `sanitizeDbErrorMessage()` rewrites `postgres(ql)://[^@\s]+@` to `postgresql://[REDACTED]@` before logging pool, client, retry, rollback, or health-check errors. | [backend/src/db/pool.ts](../../../backend/src/db/pool.ts) |
| **Structured Logger** | `sanitizeString()` strips `Bearer <jwt>` and `postgres(ql)://...@` substrings; `redactLogValue()` replaces any key matching `/(password\|passcode\|secret\|token\|authorization\|cookie\|hash\|credential\|database_url\|connectionstring\|private_key\|access_key)/i` with `"[REDACTED]"`. | [backend/src/utils/logger.ts](../../../backend/src/utils/logger.ts) |
| **HTTP Error Responses** | `adapter.ts` and `errorHandler.ts` return structured error codes (`DATABASE_SECRET_INVALID`, `DATABASE_SECRET_UNAVAILABLE`, `DATABASE_UNAVAILABLE`) and suppress unhandled error details and stack traces when `NODE_ENV=production`. | [backend/src/middleware/errorHandler.ts](../../../backend/src/middleware/errorHandler.ts), [backend/src/lambda/adapter.ts](../../../backend/src/lambda/adapter.ts) |
| **Git & Templates** | `backend/.env` is gitignored; `backend/.env.example`, `infrastructure/aws/parameters/*.json`, and `infrastructure/aws/policies/*.json` contain placeholders only. | [backend/.env.example](../../../backend/.env.example), [infrastructure/aws/parameters/production.json](../../../infrastructure/aws/parameters/production.json) |
