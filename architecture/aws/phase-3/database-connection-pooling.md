# Database Connection Pooling & Resilience

## 1. Overview

EduDrishti connects permanently to **Neon Serverless PostgreSQL** (no Aurora, RDS, or RDS Proxy) using `node-postgres` (`pg` `8.23.1`) managed by [pool.ts](../../../backend/src/db/pool.ts). The pooling layer is designed to serve both:
- **Long-lived Node.js / Render processes** ([server.ts](../../../backend/src/server.ts)) handling concurrent HTTP traffic.
- **Short-lived / warm-reused AWS Lambda containers** ([adapter.ts](../../../backend/src/lambda/adapter.ts)) where horizontal scaling multiplies active pools across isolated execution environments.

---

## 2. Neon PgBouncer (`-pooler`) vs. Direct Unpooled Endpoints

| Parameter / Mode | Neon Endpoint Pattern | Use Case & Constraints |
| :--- | :--- | :--- |
| **`DATABASE_URL` (`DATABASE_POOL_MODE=pooled`)** | `postgresql://<user>:<password>@ep-xxxx-pooler.<region>.aws.neon.tech/<db>?sslmode=require` | **Runtime queries & transactions**: Routes through Neon's managed PgBouncer transaction pooler, multiplexing many Lambda/Render client connections onto bounded backend PostgreSQL server processes. |
| **`DATABASE_URL_UNPOOLED` (`direct`)** | `postgresql://<user>:<password>@ep-xxxx.<region>.aws.neon.tech/<db>?sslmode=require` | **Migrations & seeding**: Used by [migrate.ts](../../../backend/src/db/migrate.ts) (`createPool(connectionString, 2)`) and [seed.ts](../../../backend/src/db/seed.ts) to execute DDL (`CREATE TABLE`, `ALTER TABLE`, triggers, indexes) safely outside transaction-level pooling. |

All application queries in `backend/src/services/*` use parameterized SQL (`$1`, `$2`) and explicit `BEGIN`/`COMMIT`/`ROLLBACK` blocks via `withTransaction()`, avoiding session-scoped `SET` state or prepared-statement pinning issues under PgBouncer transaction pooling.

---

## 3. Singleton `pg.Pool` Lifecycle Across Render & Lambda

### 3.1 Singleton & Single-Flight Initialization

[pool.ts](../../../backend/src/db/pool.ts) maintains module-scoped state:
- `sharedPool: Pool | null = null`
- `poolInitPromise: Promise<Pool> | null = null`

`ensurePoolInitialized()` ensures at most **one `pg.Pool` instance per Node.js process / warm Lambda container**:
1. If `sharedPool` exists, it returns immediately.
2. If `poolInitPromise` is already running, concurrent callers share the same initialization promise.
3. Otherwise, it resolves the connection string from `env.DATABASE_URL` or (when empty) `resolveDatabaseUrlFromSecretsManager()`, computes `maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)`, and creates `sharedPool`.
4. `getPool()` provides synchronous access only when `env.DATABASE_URL` is already set; if `DATABASE_SECRET_ARN` is used without `DATABASE_URL`, callers must initialize via `ensurePoolInitialized()` (handled automatically by `query()`, `withTransaction()`, and `adapter.ts`).

### 3.2 `DB_POOL_MAX` Sizing (`2` in Lambda vs. `10` in Render/Local)

In [env.ts](../../../backend/src/config/env.ts#L75), `IS_LAMBDA` is `Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)`.
- **AWS Lambda (`DB_POOL_MAX=2`)**: Configured explicitly via `EnvConfigMap.DbPoolMax: '2'` in [template.yaml](../../../infrastructure/aws/template.yaml#L130-L142) and defaulted to `2` in `pool.ts` when `IS_LAMBDA` is true. Because a single Lambda execution environment processes one invocation at a time (and up to 2 connections cover parallel queries inside a single request without starving Neon's pooler across concurrent containers), keeping `max = 2` prevents connection exhaustion during traffic bursts.
- **Render / Local Express Server (`max = 10`)**: When `AWS_LAMBDA_FUNCTION_NAME` is absent and `DB_POOL_MAX` is unset, `pool.ts` defaults to `10`. On shutdown (`SIGINT` / `SIGTERM`), [server.ts](../../../backend/src/server.ts#L29) calls `closePool()` to drain `sharedPool.end()` cleanly.
- **Lambda Freeze Optimization**: [adapter.ts](../../../backend/src/lambda/adapter.ts#L114) sets `context.callbackWaitsForEmptyEventLoop = false`, allowing Lambda to freeze the container immediately after sending the response while keeping `sharedPool` warm for subsequent invocations.

---

## 4. Pool Configuration, TLS (`verify-full`), and Timeouts

`createPool(connectionString, max = 10)` in [pool.ts](../../../backend/src/db/pool.ts#L74-L115) configures:

| `pg.Pool` Option | Configured Value / Source | Purpose |
| :--- | :--- | :--- |
| `ssl` | `resolveSslOption(connectionString)` | Enforces `DATABASE_SSL` (`verify-full` by default on Lambda/Secrets Manager/non-local hosts). |
| `max` | `env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)` (or `2` in `migrate.ts`) | Bounds active sockets per process/container. |
| `idleTimeoutMillis` | `15000` (15 seconds) | Closes idle sockets promptly before Neon's idle disconnect window. |
| `connectionTimeoutMillis` | `env.DATABASE_CONNECTION_TIMEOUT` (default `20000` ms, range `1000`–`120000`) | Covers Neon cold compute wakeup latency within the `29s` Lambda timeout. |
| `statement_timeout` | `env.DATABASE_STATEMENT_TIMEOUT` (default `15000` ms, range `1000`–`120000`) | Aborts runaway SQL statements at PostgreSQL session startup/query level. |
| `keepAlive` | `true` | Enables TCP keepalives on pooled sockets. |
| `keepAliveInitialDelayMillis` | `10000` (10 seconds) | Detects half-open TCP drops early across NAT/Lambda freeze-thaw boundaries. |

### 4.1 TLS Verification Logic (`resolveSslOption`)

`resolveSslOption(connectionString, sslModeOverride?)` in [pool.ts](../../../backend/src/db/pool.ts#L39-L72) follows this precedence:

1. Explicit `sslModeOverride` argument (used in tests or custom callers).
2. `env.DATABASE_SSL` when `env.DATABASE_SSL_EXPLICIT` is `true` (explicitly provided in `process.env`).
3. URI `sslmode=disable` parameter.
4. Auto-disable for `localhost` / `127.0.0.1` / `::1` when no `sslmode` is specified and `!env.IS_LAMBDA`.
5. Fallback to `env.DATABASE_SSL` (which defaults to `'verify-full'` in [env.ts](../../../backend/src/config/env.ts#L182-L186) whenever `IS_LAMBDA` is true, `DATABASE_SECRET_ARN` is non-empty, or the host is non-local).

Mapping to `node-postgres` SSL objects:
- `'disable'` -> `undefined` (plaintext local TCP only).
- `'verify-full'` or `'verify-ca'` -> `{ rejectUnauthorized: true }` (verified against live Neon WebPKI certificates).
- `'require'` -> `{ rejectUnauthorized: true }` if the URI itself contains `sslmode=verify-full`, otherwise `{ rejectUnauthorized: false }`.

### 4.2 Socket Error Listeners & Redaction

To prevent Neon idle disconnects or mid-query `ECONNRESET` events from crashing Node.js with unhandled `'error'` events:
- `pool.on('error', ...)` logs `DB_POOL_IDLE_ERROR`.
- `pool.on('connect', ...)` tracks each `PoolClient` in a `WeakSet` and attaches `client.on('error', ...)` logging `DB_CLIENT_ERROR`.
- `sanitizeDbErrorMessage()` strips credentials (`postgresql://[REDACTED]@`) before logging or returning `checkDbHealth()` error messages.

---

## 5. Bounded 2-Retry Exponential Backoff & `28P01` Cache Invalidation

### 5.1 Transient Error Classification (`isTransientConnectionError`)

`isTransientConnectionError(err)` in [pool.ts](../../../backend/src/db/pool.ts#L117-L143) explicitly distinguishes recoverable network/compute wakeup errors from non-recoverable application or credential errors:

- **Never retried**:
  - `28P01` (invalid password / authentication failure) and `28000` (invalid authorization specification)
  - `22*` (data exception), `23*` (integrity constraint violation), `42*` (syntax error or access rule violation)
- **Retried (bounded to 2 retries)**:
  - Error codes: `ECONNRESET`, `EPIPE`, `ETIMEDOUT`, `57P01` (admin shutdown), `57P03` (cannot connect now)
  - Message patterns: `/ECONNRESET|EPIPE|ETIMEDOUT|Connection terminated unexpectedly|Client has encountered a connection error|Endpoint is starting|compute.*starting|timeout exceeded when trying to connect/i`

### 5.2 Exponential Backoff Formula

- `TRANSIENT_MAX_RETRIES = 2`
- `TRANSIENT_BASE_DELAY_MS = 75`
- `getBackoffDelayMs(attempt)` = `75 * 2 ** attempt + Math.floor(Math.random() * 25)`:
  - Retry 1 (`attempt = 0`): `75–99 ms`
  - Retry 2 (`attempt = 1`): `150–174 ms`

Where retries apply:
- **`query()`**: Retries the query up to 2 times (`DB_QUERY_RETRY` warning logged) when `isTransientConnectionError(err)` is true.
- **`withTransaction()`**: Retries `pool.connect()` + `BEGIN` up to 2 times (`DB_TX_CONNECT_RETRY` warning logged) **before** `BEGIN` succeeds (releasing broken candidate sockets with `candidate.release(true)`). Once `BEGIN` succeeds and `fn(client)` runs, mid-transaction errors are **not** blindly retried; instead `ROLLBACK` is executed, `discardClient` is set if transient or rollback failed, and `client.release(discardClient)` discards broken sockets.

### 5.3 Authentication Failure (`28P01`) Cache Invalidation

When PostgreSQL returns SQLSTATE `28P01` inside `query()` or `withTransaction()`:
1. `handleDatabaseAuthFailure(err)` calls `invalidateDatabaseSecretCache(env.DATABASE_SECRET_ARN || undefined)` in [secrets.ts](../../../backend/src/db/secrets.ts) so stale rotated credentials are evicted immediately rather than waiting for the 5-minute TTL.
2. If `env.DATABASE_SECRET_ARN && !env.DATABASE_URL`, it calls `await closePool()` so the next request re-runs `ensurePoolInitialized()`, fetches the refreshed Neon secret from AWS Secrets Manager, and builds a fresh `pg.Pool` with updated credentials.
