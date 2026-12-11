# Neon-to-Lambda Connectivity Architecture

## 1. Overview

EduDrishti's four modular AWS Lambda functions connect directly to **external Neon Serverless PostgreSQL** over the public internet using strict **TLS (`DATABASE_SSL=verify-full`)** without VPC attachments, NAT Gateways, or Amazon RDS Proxy. Module import remains completely side-effect-free (no database TCP connections are opened at cold-start import time), while database credential resolution and `pg.Pool` initialization are handled lazily by [adapter.ts](../../../backend/src/lambda/adapter.ts), [secrets.ts](../../../backend/src/db/secrets.ts), and [pool.ts](../../../backend/src/db/pool.ts).

> [!IMPORTANT]
> **Permanent Database Decision:** Neon PostgreSQL is permanent. Lambda handlers never connect to Aurora, RDS, RDS Proxy, or DynamoDB.

---

## 2. Diagram #2: Lambda-to-Neon Database Connectivity

```mermaid
sequenceDiagram
  autonumber
  participant APIGW as API Gateway HTTP API ($default)
  participant Adapter as Lambda Adapter (adapter.ts)
  participant Secrets as Secrets Resolver (secrets.ts)
  participant AWS_SM as AWS Secrets Manager (Optional KMS)
  participant Pool as Pool Singleton (pool.ts)
  participant Neon as Neon PgBouncer (-pooler, TLS verify-full)

  APIGW->>Adapter: Invoke handler(event, context)
  Note over Adapter: Set context.callbackWaitsForEmptyEventLoop = false

  alt Route is OPTIONS or /health or /api/v1/health
    Adapter->>Adapter: Skip eager ensurePoolInitialized()
    Note over Adapter: /health checks DB only inside healthController.getHealth()
  else DATABASE_SECRET_ARN set and DATABASE_URL empty
    Adapter->>Pool: await ensurePoolInitialized()
    alt sharedPool already warm in container
      Pool-->>Adapter: Return existing sharedPool
    else Cold start or pool invalidated
      Pool->>Secrets: resolveDatabaseUrlFromSecretsManager()
      alt Cache hit (within 5-min TTL)
        Secrets-->>Pool: Return cached connectionString
      else Cache miss or expired
        Secrets->>AWS_SM: GetSecretValueCommand(SecretId: DATABASE_SECRET_ARN)
        AWS_SM-->>Secrets: SecretString / SecretBinary (raw URI or JSON)
        Secrets->>Secrets: parseDatabaseSecretPayload() + cache 5m TTL
        Secrets-->>Pool: Return connectionString
      end
      Pool->>Pool: createPool(connectionString, max=2)
      Pool-->>Adapter: Return sharedPool
    end
  end

  Adapter->>Neon: Execute Express route SQL via query() / withTransaction()
  Note over Pool,Neon: TLS { rejectUnauthorized: true }, statement_timeout=15000ms
  alt Auth failure SQLSTATE 28P01
    Pool->>Secrets: invalidateDatabaseSecretCache(DATABASE_SECRET_ARN)
    Pool->>Pool: closePool() so next invoke re-fetches secret
  else Transient error (ECONNRESET / EPIPE / ETIMEDOUT / 57P01 / 57P03)
    Pool->>Neon: Bounded 2-retry exponential backoff (75ms * 2^attempt + jitter)
  end
  Neon-->>Adapter: QueryResult rows
  Adapter-->>APIGW: LambdaStructuredResultV2 JSON response
```

---

## 3. Step-by-Step Connectivity Lifecycle

### 3.1 Modular Handler Entrypoints (Zero-Connect on Import)

Each of the four Lambda entrypoints under `backend/src/lambda/` builds a domain-scoped Express 5 application via `createApp()` and wraps it in `createLambdaHandler(app)` from [adapter.ts](../../../backend/src/lambda/adapter.ts):

| SAM Function Logical ID | Handler Export | Domain Scope |
| :--- | :--- | :--- |
| `AuthIdentityFunction` | `dist/src/lambda/authIdentityHandler.handler` | Health checks, closed-signup blocks, `/api/v1/auth/*`, `/api/v1/users/*`, `/api/v1/admin/*` |
| `AcademicsVaultFunction` | `dist/src/lambda/academicsVaultHandler.handler` | `/api/v1/academics/*`, `/api/v1/subjects*`, `/api/v1/pyqs*`, `/api/v1/resources*`, `/api/v1/notes-pool*`, `/api/v1/files*` |
| `GroupsCollabFunction` | `dist/src/lambda/groupsCollabHandler.handler` | `/api/v1/groups*`, `/api/v1/study-groups*`, `/api/v1/dashboard/*` |
| `PeerMatchingApiFunction` | `dist/src/lambda/peerMatchingApiHandler.handler` | `/api/v1/learning-opportunities*`, `/api/v1/peer/*`, `/api/v1/notifications*`, `/api/v1/tutors*`, `/api/v1/matching/*` |

Importing any handler file does **not** instantiate a `SecretsManagerClient` or open a PostgreSQL `pg.Pool` socket. This guarantees clean offline unit testing and avoids blocking module initialization.

### 3.2 Event Loop & Pre-Handler Initialization (`adapter.ts`)

When API Gateway HTTP API (`PayloadFormatVersion 2.0`) invokes `createLambdaHandler(app)`:

1. **Non-Blocking Freeze (`callbackWaitsForEmptyEventLoop = false`)**: When `context` is present, [adapter.ts](../../../backend/src/lambda/adapter.ts#L113-L115) sets `context.callbackWaitsForEmptyEventLoop = false` so AWS Lambda can freeze the execution environment immediately after returning the HTTP response without waiting for idle `pg.Pool` sockets to close.
2. **Selective Cold-Start Pool Hydration**: Before passing the synthetic `IncomingMessage` to Express, [adapter.ts](../../../backend/src/lambda/adapter.ts#L117-L148) checks:
   ```ts
   env.DATABASE_SECRET_ARN && !env.DATABASE_URL && method !== 'OPTIONS' && !isHealthRoute
   ```
   - `OPTIONS` preflight requests and `/health` or `/api/v1/health` skip eager `ensurePoolInitialized()`.
   - Note that `/health` and `/api/v1/health` execute `checkDbHealth()` inside [healthController.ts](../../../backend/src/controllers/healthController.ts), which safely returns `503 DATABASE_UNAVAILABLE` (`{ status: 'degraded', database: 'disconnected' }`) if neither `DATABASE_URL` nor `DATABASE_SECRET_ARN` is configured or if Neon is unreachable.
   - For all other requests when `DATABASE_SECRET_ARN` is configured and `DATABASE_URL` is absent, `adapter.ts` awaits `ensurePoolInitialized()`. If secret resolution fails, it returns a structured `503` JSON payload (`code: 'DATABASE_UNAVAILABLE'` or `AppError.code`) before Express runs.
   - When `DATABASE_URL` is already provided (such as development SAM deployments using `DatabaseUrl`), `ensurePoolInitialized()` runs lazily on the first `query()` or `withTransaction()` call with zero Secrets Manager overhead.

### 3.3 Single-Flight Pool Initialization & Secret Resolution

Inside [pool.ts](../../../backend/src/db/pool.ts#L168-L200), `ensurePoolInitialized()` coordinates concurrent callers within the same Lambda container:

1. If `sharedPool` already exists, it returns immediately.
2. If `poolInitPromise` is already in flight, concurrent requests await the same promise (`finally` resets `poolInitPromise = null`).
3. Otherwise, it resolves the connection string from `env.DATABASE_URL`, or if empty, calls `resolveDatabaseUrlFromSecretsManager()` in [secrets.ts](../../../backend/src/db/secrets.ts).
4. Inside `secrets.ts`, `inFlightResolutions` similarly deduplicates concurrent `GetSecretValueCommand` calls per `secretArn` and caches the parsed PostgreSQL URI in `secretCache` for `DEFAULT_DATABASE_SECRET_TTL_MS` (`300000` ms / 5 minutes).
5. `createPool(connectionString, maxConnections)` creates the `pg.Pool` with `max = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)` (`IS_LAMBDA` is `Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)` in [env.ts](../../../backend/src/config/env.ts#L75)).

### 3.4 Network Path, TLS Verification, and Timeouts

- **No VPC Attachment**: Lambdas run outside a VPC in AWS's default Lambda network, reaching Neon's public `-pooler` endpoint in `us-east-1` over HTTPS/TLS (`5432`) and reaching AWS Secrets Manager / KMS / S3 / Cognito directly without VPC Interface Endpoints or NAT Gateways.
- **Strict TLS (`verify-full`)**: In [env.ts](../../../backend/src/config/env.ts#L182-L186), `DATABASE_SSL` defaults to `'verify-full'` whenever `IS_LAMBDA` is true, `DATABASE_SECRET_ARN` is set, or the database host is non-local. In [pool.ts](../../../backend/src/db/pool.ts#L39-L72), `resolveSslOption()` returns `{ rejectUnauthorized: true }` for `'verify-full'` and `'verify-ca'`, validating Neon's WebPKI certificate chain.
- **Timeout Alignment**: API Gateway HTTP API / Lambda function timeout is `29` seconds ([template.yaml](../../../infrastructure/aws/template.yaml#L157)). `DATABASE_CONNECTION_TIMEOUT` defaults to `20000` ms (`20` seconds) and `DATABASE_STATEMENT_TIMEOUT` defaults to `15000` ms (`15` seconds), ensuring hung connections or runaway queries fail cleanly inside the `29s` Lambda execution budget.

---

## 4. IAM & CloudFormation Conditioning for Connectivity

In [template.yaml](../../../infrastructure/aws/template.yaml#L148-L171) and [api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml#L108-L133):

- **Environment Variable Switching**:
  - When `DatabaseSecretArn` is non-empty (`HasDatabaseSecretArn` condition is `true`), `Globals.Function.Environment.Variables.DATABASE_URL` is set to `!Ref AWS::NoValue`, preventing any plaintext fallback URI from being injected alongside `DATABASE_SECRET_ARN`.
  - All 4 Lambda functions receive `DATABASE_SECRET_ARN`, `DATABASE_SSL`, `DATABASE_POOL_MODE`, `DATABASE_CONNECTION_TIMEOUT`, `DATABASE_STATEMENT_TIMEOUT`, and `DB_POOL_MAX` (`2`).
- **Least-Privilege IAM Policies**:
  - Each of the 4 Lambda execution roles (`AuthIdentityRole`, `AcademicsVaultRole`, `GroupsCollabRole`, `PeerMatchingApiRole`) conditionally attaches `SecretsManagerAccess` (`secretsmanager:GetSecretValue` scoped strictly to `!Ref DatabaseSecretArn`) when `HasDatabaseSecretArn` is true.
  - Each role also conditionally attaches `KmsDecryptAccess` (`kms:Decrypt` scoped strictly to `!Ref KmsKeyArn`) when `HasKmsKeyArn` is true.
  - Reference policy template: [database-secrets-iam.json](../../../infrastructure/aws/policies/database-secrets-iam.json).
