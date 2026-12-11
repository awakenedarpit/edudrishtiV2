# Phase 3 Error Handling & Reliability Architecture

> [!IMPORTANT]
> **Permanent Database Decision:** EduDrishti permanently uses **Neon Serverless PostgreSQL** over TLS (`DATABASE_SSL=verify-full`) with PgBouncer `-pooler` multiplexing—**no Aurora, RDS, or RDS Proxy** is used. Reliability mechanisms are specifically tuned for serverless Neon compute wake-ups, short-lived Lambda execution environments, and direct browser-to-S3 presigned transfers.

---

## 1. PostgreSQL Pool Timeouts & Socket Resilience (`backend/src/db/pool.ts`)

In [backend/src/db/pool.ts](../../../backend/src/db/pool.ts), `createPool(connectionString, max)` configures `pg.Pool` with bounded timeouts and crash prevention for serverless PostgreSQL connections:

| Pool Option | Value / Source | Reliability Purpose |
| :--- | :--- | :--- |
| `max` | `env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)` | Caps concurrent sockets per Lambda container (`2`) or Render/local process (`10`). |
| `connectionTimeoutMillis` | `env.DATABASE_CONNECTION_TIMEOUT` (default `20000` ms, range `1000`–`120000`) | Allows sufficient time for a scaled-to-zero Neon compute endpoint to wake and complete TLS handshake without prematurely failing cold-start requests. |
| `statement_timeout` | `env.DATABASE_STATEMENT_TIMEOUT` (default `15000` ms, range `1000`–`120000`) | Terminates runaway SQL queries well inside the 29-second Lambda timeout (`Timeout: 29` in `template.yaml`) and API Gateway integration limit. |
| `idleTimeoutMillis` | `15000` ms | Closes idle pool clients promptly so unused sockets are not held across long idle periods. |
| `keepAlive` | `true` (`keepAliveInitialDelayMillis: 10000`) | Detects dead NAT/TCP connections early. |
| `ssl` | `resolveSslOption(connectionString)` | Defaults to `{ rejectUnauthorized: true }` (`verify-full`) for non-local/Lambda hosts; disables TLS only for local non-Lambda dev unless explicitly configured. |

### 1.1 Unhandled Socket Error Protection

Unexpected Neon idle TLS disconnects (`ECONNRESET`) emit asynchronous `'error'` events on `pg.Pool` or checked-out `PoolClient` instances, which would crash Node.js if unhandled:
- `pool.on('error', ...)` logs `DB_POOL_IDLE_ERROR` with `sanitizeDbErrorMessage(err.message)`.
- `pool.on('connect', client => ...)` tracks each new client in a `WeakSet<PoolClient>` and attaches `client.on('error', ...)` logging `DB_CLIENT_ERROR` with sanitized error messages.

---

## 2. Bounded Transient Retry & Exponential Backoff

[backend/src/db/pool.ts](../../../backend/src/db/pool.ts) implements bounded retries for transient network and Neon compute wake-up failures:

- **Retry budget:** `TRANSIENT_MAX_RETRIES = 2` (maximum 3 total attempts).
- **Backoff schedule:** `getBackoffDelayMs(attempt) = TRANSIENT_BASE_DELAY_MS * 2 ** attempt + jitter`, where `TRANSIENT_BASE_DELAY_MS = 75` and `jitter = Math.floor(Math.random() * 25)`:
  - Attempt 1 retry delay: `75–99 ms`
  - Attempt 2 retry delay: `150–174 ms`
- **Where retries apply:**
  1. `query()` retries `pool.query(text, params)` on transient errors.
  2. `withTransaction()` retries **only** the initial `pool.connect()` + `BEGIN` step before invoking the callback `fn(client)` (releasing broken candidate sockets with `candidate.release(true)`). It never retries mid-transaction after partial writes.

### 2.1 Retryable vs Non-Retryable Classification (`isTransientConnectionError`)

| Category | Matched Codes / Patterns | Retried? | Handling |
| :--- | :--- | :--- | :--- |
| **Transient network / Neon wake-up** | Codes `ECONNRESET`, `EPIPE`, `ETIMEDOUT`, `57P01` (`admin_shutdown`), `57P03` (`cannot_connect_now`); messages matching `ECONNRESET`, `EPIPE`, `ETIMEDOUT`, `Connection terminated unexpectedly`, `Client has encountered a connection error`, `Endpoint is starting`, `compute.*starting`, `timeout exceeded when trying to connect` | **Yes** (up to 2 retries) | Logs `DB_QUERY_RETRY` or `DB_TX_CONNECT_RETRY` with sanitized error and sleeps backoff delay. |
| **Auth failure** | `28P01` (`invalid_password`), `28000` | **No** | `28P01` calls `handleDatabaseAuthFailure()` -> `invalidateDatabaseSecretCache()` + `closePool()` (when using `DATABASE_SECRET_ARN`), then rethrows immediately. |
| **Data / Integrity / Syntax** | `22*` (data exception), `23*` (e.g. `23505` unique violation, `23503` FK violation), `42*` (syntax/undefined object) | **No** | Rethrown immediately and mapped cleanly by `mapPgError()`. |

---

## 3. Transactional Safety & S3 Consistency

### 3.1 `withTransaction()` Guarantees (`backend/src/db/pool.ts`)

1. Acquires a client and executes `BEGIN` (with transient connect retry).
2. Runs `await fn(client)` and executes `COMMIT`.
3. On any error thrown inside `fn(client)` or `COMMIT`:
   - Calls `handleDatabaseAuthFailure(err)` (for `28P01`).
   - Marks `discardClient = true` if `isTransientConnectionError(err)` is true.
   - Executes `ROLLBACK` (if `ROLLBACK` itself fails, sets `discardClient = true` and logs `DB_ROLLBACK_ERROR`).
   - Always releases the client in `finally { client.release(discardClient); }`, destroying broken sockets instead of returning them to the pool.

### 3.2 `deleteFileById()` S3-Before-COMMIT Consistency (`backend/src/services/filesService.ts`)

Deleting a stored document coordinates Neon metadata and S3 object deletion inside `withTransaction()`:

1. `SELECT * FROM documents WHERE id = $1 FOR UPDATE` locks the document row.
2. Verifies RBAC / ownership / collaboration-participant / group-creator permissions.
3. Executes `DELETE FROM documents WHERE id = $1 RETURNING id` and writes the `audit_logs` row using the transaction `client`.
4. Executes `await deleteS3Object(...)` **inside the transaction callback right before `COMMIT`**:
   - If the PostgreSQL `DELETE` or permission check fails, `deleteS3Object` never runs—preventing silent deletion of S3 objects while DB rows remain.
   - If `deleteS3Object` throws (e.g. S3 outage or IAM denial), `withTransaction()` executes `ROLLBACK`, restoring both the `documents` row and the `audit_logs` record so metadata and S3 storage stay synchronized.

*(Verified by Test #7 in `backend/tests/phase3-neon-s3.test.mjs`, where a simulated `DeleteObjectCommand` failure returns `500` and preserves both the `documents` row and the S3 object.)*

### 3.3 Collaboration Deletion & Cancellation Cleanup (`backend/src/services/collaborationService.ts`)

- **`deleteCollaboration()`**: Locks the `peer_collaborations` row (`FOR UPDATE`), collects S3 keys from `documents` and `pending_upload_intents`, deletes DB rows and writes the audit log inside `withTransaction()`, and then runs best-effort `cleanupS3ObjectsByBucket()` (`deleteS3ObjectsBatch`).
- **`updateCollaborationStatus(..., 'Cancelled')`**: Cancels open sessions and updates `PENDING` intents in `pending_upload_intents` to `'EXPIRED'` (`RETURNING object_key, bucket_name`) inside `withTransaction()`, then runs best-effort `cleanupS3ObjectsByBucket()` to delete abandoned S3 objects (logging `COLLAB_S3_CLEANUP_FAILED` on S3 errors without rolling back the cancellation).

---

## 4. Pending Upload Intent Expiration & Cleanup (`backend/src/services/filesService.ts`)

Three-step S3 uploads prevent orphan database records or unverified S3 objects:

1. **Intent creation (`requestUploadUrl`)**:
   - Inserts into `pending_upload_intents` with `status = 'PENDING'` and `expires_at = NOW() + INTERVAL '15 minutes'`.
   - **Never** inserts into `documents` until `confirmUpload()` verifies the object in S3.
   - Triggers a lazy, non-blocking sweep `cleanupAbandonedUploads({ maxRows: 25 })` (warnings logged as `LAZY_CLEANUP_FAILED` if S3 cleanup fails).
2. **Verification (`confirmUpload`)**:
   - Rejects non-`PENDING` intents (`400 VALIDATION_ERROR`).
   - If `expires_at <= NOW()`, performs `safeDeleteS3Object()`, marks the intent `'EXPIRED'`, and returns `400`.
   - Calls `headS3Object()` (`HeadObjectCommand`): if the object was never uploaded (`404`/`NotFound`/`NoSuchKey`), throws `400 UPLOAD_NOT_FOUND`.
   - Validates size (`1..MAX_FILE_SIZE_BYTES`, 25 MB), allowed MIME type for the category, expected MIME match, and optional SHA-256 checksum; on mismatch, calls `safeDeleteS3Object()`, marks intent `'FAILED'`, and throws `400 ValidationError`.
   - Atomically transitions `status = 'PENDING' -> 'CONFIRMED'` inside `withTransaction()` (`409 UPLOAD_INTENT_CONFLICT` if already claimed concurrently) before inserting into `documents` and category metadata tables.
3. **Explicit admin sweep (`POST /api/v1/files/cleanup-abandoned`)**:
   - Available to `SUPER_ADMIN` and `ADMIN`, selecting up to `maxRows` (`1..500`, default `100`) expired `PENDING` intents using `FOR UPDATE SKIP LOCKED`, marking them `'EXPIRED'`, and batch-deleting S3 keys via `deleteS3ObjectsBatch()` (chunks of `1000` for `DeleteObjectsCommand`).
4. **S3 bucket lifecycle rule**:
   - [docs/aws-s3-lifecycle.example.json](../../../docs/aws-s3-lifecycle.example.json) configures `AbortIncompleteMultipartUpload` after `7` days on the documents vault bucket.

---

## 5. Error Propagation Without Credential Leakage

1. **Typed Error Hierarchy ([backend/src/utils/errors.ts](../../../backend/src/utils/errors.ts))**:
   - `AppError` subclasses (`BadRequestError` 400, `ValidationError` 400, `UnauthorizedError` 401, `ForbiddenError` 403, `NotFoundError` 404, `ConflictError` 409, `TooManyRequestsError` 429, `ServiceUnavailableError` 503, `InternalServerError` 500).
   - `mapPgError(err)` maps SQLSTATE codes (`23505` -> `409 DUPLICATE_RESOURCE`, `23503` -> `400 FOREIGN_KEY_VIOLATION`, `23502` -> `400 MISSING_REQUIRED_FIELD`, `23514` -> `400 CHECK_CONSTRAINT_VIOLATION`, `22P02` -> `400 INVALID_INPUT_SYNTAX`, `57P01`/`57P02`/`57P03`/`08000`/`08003`/`08006` -> `503 DATABASE_UNAVAILABLE`, others -> `500 INTERNAL_SERVER_ERROR`) without exposing raw SQL queries or connection URIs.
2. **Global Express Error Handler ([backend/src/middleware/errorHandler.ts](../../../backend/src/middleware/errorHandler.ts))**:
   - Handles `ZodError` (`400 VALIDATION_ERROR`), malformed JSON `SyntaxError` (`400 INVALID_JSON`), `AppError`, `isPgError()`, and unhandled errors.
   - Logs `401`/`403` via `logger.security(...)` and `>= 500` via `logger.error(...)`.
   - When `env.IS_PRODUCTION` is `true`, unhandled errors suppress stack traces in logs and return `'An unexpected server error occurred.'` to clients.
3. **Credential Sanitization ([backend/src/utils/logger.ts](../../../backend/src/utils/logger.ts), [backend/src/db/pool.ts](../../../backend/src/db/pool.ts), [backend/src/db/secrets.ts](../../../backend/src/db/secrets.ts))**:
   - `sanitizeDbErrorMessage()` and `logger.ts` `sanitizeString()` mask `postgres(ql)://[^@\s]+@` as `postgresql://[REDACTED]@` and Bearer JWTs as `Bearer [REDACTED]`.
   - `redactLogValue()` recursively redacts keys matching `SENSITIVE_KEY_PATTERN` (`password`, `secret`, `token`, `authorization`, `cookie`, `database_url`, `connectionstring`, etc.).

---

## 6. Non-DB Route & Health Endpoint Resilience

1. **Lambda Adapter Cold-Start & Non-DB Isolation ([backend/src/lambda/adapter.ts](../../../backend/src/lambda/adapter.ts))**:
   - Sets `context.callbackWaitsForEmptyEventLoop = false` on every invocation so warm Lambdas return immediately without waiting on pooled Neon sockets.
   - Skips `ensurePoolInitialized()` when `method === 'OPTIONS'` or `isHealthRoute` (`/health` or `/api/v1/health`), and performs zero DB/Secrets Manager initialization at module import time.
   - If `ensurePoolInitialized()` throws on a DB-backed route (for example, `DATABASE_SECRET_UNAVAILABLE` or `DATABASE_SECRET_INVALID`), `adapter.ts` returns a clean JSON response with `statusCode` (`503` for `ServiceUnavailableError`), `code`, and `message` rather than crashing the Lambda handler.
2. **Health Controller Degraded Mode ([backend/src/controllers/healthController.ts](../../../backend/src/controllers/healthController.ts))**:
   - `GET /health` and `GET /api/v1/health` call `checkDbHealth()` (`SELECT 1 AS ok`) and `isS3Configured()`.
   - `checkDbHealth()` catches all connection/secret errors, sanitizes the message, and returns `{ ok: false, latencyMs, error }`.
   - When `dbHealth.ok === false`, `getHealth()` responds with HTTP **`503 DATABASE_UNAVAILABLE`** and payload `{ status: 'degraded', service: 'edudrishti-backend', database: 'disconnected', dbLatencyMs, s3Configured, s3Bucket, cognitoPoolId }`.
   - When Neon is connected and S3 credentials are absent, `getHealth()` responds with HTTP **`200`** and `s3Configured: false`, allowing non-S3 endpoints to operate without disruption while S3 presign routes explicitly return `503 S3_NOT_CONFIGURED`.
