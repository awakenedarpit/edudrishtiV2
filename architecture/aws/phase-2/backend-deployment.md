# Phase 2 Backend Deployment Guide (Express 5 Modular Lambdas + SAM)

## 1. Overview

In Phase 2, the active Express `5.3.0` + PostgreSQL (`/api/v1`) backend is compiled to CommonJS JavaScript (`backend/dist/`) and packaged by AWS SAM into **4 modular AWS Lambda functions** (`nodejs22.x`, `arm64`, `512 MB`, `29s` timeout) behind **Amazon API Gateway HTTP API (`EduDrishtiHttpApi`)**.

Key backend & IaC source files:
- SAM root template & config: [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml), [infrastructure/aws/samconfig.toml.example](../../../infrastructure/aws/samconfig.toml.example)
- Modular backend reference & specs: [infrastructure/aws/backend/api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml), [infrastructure/aws/functions/lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json)
- Express Lambda adapter & handlers: [adapter.ts](../../../backend/src/lambda/adapter.ts), [authIdentityHandler.ts](../../../backend/src/lambda/authIdentityHandler.ts), [academicsVaultHandler.ts](../../../backend/src/lambda/academicsVaultHandler.ts), [groupsCollabHandler.ts](../../../backend/src/lambda/groupsCollabHandler.ts), [peerMatchingApiHandler.ts](../../../backend/src/lambda/peerMatchingApiHandler.ts)
- Core app, routes, env, pool, logger: [app.ts](../../../backend/src/app.ts), [routes/index.ts](../../../backend/src/routes/index.ts), [env.ts](../../../backend/src/config/env.ts), [pool.ts](../../../backend/src/db/pool.ts), [logger.ts](../../../backend/src/utils/logger.ts)

---

## 2. Compile the TypeScript Backend

`infrastructure/aws/template.yaml` points each Lambda's `CodeUri` to `../../backend` and invokes compiled handlers under `dist/src/lambda/<handler>.handler`. You **must** compile TypeScript before `sam build`:

```bash
cd /Users/user/EduDrishti/backend

# 1. Install dependencies (including TypeScript devDependencies needed for tsc)
npm ci --include=dev

# 2. Typecheck and emit CommonJS output to backend/dist/
npm run typecheck
npm run build
```

Verify the compiled handler entrypoints exist:
- `backend/dist/src/lambda/authIdentityHandler.js`
- `backend/dist/src/lambda/academicsVaultHandler.js`
- `backend/dist/src/lambda/groupsCollabHandler.js`
- `backend/dist/src/lambda/peerMatchingApiHandler.js`

> [!TIP]
> **Lean Production Packaging:** Before running `sam build` in CI/CD, you can run `npm prune --omit=dev` in `backend/` (after `npm run build` succeeds) so `devDependencies` (`typescript`, `@types/*`) are excluded from the Lambda ZIP artifact. Re-run `npm ci --include=dev` if running TypeScript checks afterward.

---

## 3. SAM Packaging & Deployment

### 3.1 Prepare Configuration (Never Commit Secrets)

Copy [samconfig.toml.example](../../../infrastructure/aws/samconfig.toml.example) to `infrastructure/aws/samconfig.toml` (gitignored if you add real overrides, or pass `DatabaseUrl` strictly via CLI `--parameter-overrides` / environment variables):

- Development parameters reference: [infrastructure/aws/parameters/development.json](../../../infrastructure/aws/parameters/development.json)
- Production parameters reference: [infrastructure/aws/parameters/production.json](../../../infrastructure/aws/parameters/production.json)

### 3.2 Validate & Build

```bash
cd /Users/user/EduDrishti/infrastructure/aws

# Validate SAM template syntax (and cfn-lint if installed)
sam validate --template-file template.yaml --region us-east-1

# Package CodeUri (../../backend) for all 4 Lambdas
sam build --template-file template.yaml --cached --parallel
```

### 3.3 Deploy Development or Production Stack (Human-Approved)

Pass `DatabaseUrl` securely at deploy time without writing plaintext credentials to git-tracked files:

```bash
# Example: Development stack
sam deploy \
  --config-file samconfig.toml \
  --config-env development \
  --parameter-overrides \
    "AppEnv=development" \
    "DocumentsBucketName=edudrishti-dev-documents" \
    "AllowedOrigins=http://localhost:5173,http://localhost:4173" \
    "DatabaseUrl=${EDUDRISHTI_DEV_DATABASE_URL}"

# Example: Production stack
sam deploy \
  --config-file samconfig.toml \
  --config-env production \
  --parameter-overrides \
    "AppEnv=production" \
    "DocumentsBucketName=edudrishti-prod-documents" \
    "AllowedOrigins=https://app.edudrishti.example.com" \
    "CustomDomainName=app.edudrishti.example.com" \
    "AcmCertificateArn=arn:aws:acm:us-east-1:<ACCOUNT_ID>:certificate/<CERT_ID>" \
    "DatabaseUrl=${EDUDRISHTI_PROD_DATABASE_URL}"
```

> [!NOTE]
> **Two-Pass CORS Update on First CloudFront Deploy:** If `CustomDomainName` is empty on your initial deploy, `FrontendDistribution.DomainName` (`https://<dist>.cloudfront.net`) is only known after the stack finishes. Once `FrontendUrl` is output, update `AllowedOrigins` in a follow-up `sam deploy` to include that exact `https://<dist>.cloudfront.net` origin, and update Cognito callback URLs accordingly.

---

## 4. Modular Lambda Handler Architecture

### 4.1 Zero-Dependency Express 5 Adapter (`adapter.ts`)

Instead of adding an external Express wrapper dependency, [backend/src/lambda/adapter.ts](../../../backend/src/lambda/adapter.ts) exports `createLambdaHandler(app: Express): APIGatewayProxyHandlerV2`:
1. Sets `context.callbackWaitsForEmptyEventLoop = false` so warm Lambda containers reuse the pooled PostgreSQL connection across invocations without hanging until socket idle timeout.
2. Converts `APIGatewayProxyEventV2` (`rawPath`, `rawQueryString` / `queryStringParameters`, lowercase `headers`, `cookies`, `body` with `isBase64Encoded`, `requestContext.http.method/sourceIp`, and `requestContext.requestId`) into Node `IncomingMessage` + `ServerResponse` streams piped through Express 5 (`app(req, res)`).
3. Captures response headers, `set-cookie` arrays (`cookies` and `multiValueHeaders`), and automatically base64-encodes binary responses (`isBinaryResponse`).

### 4.2 The 4 Modular Synchronous Lambdas

`backend/src/app.ts` exports `createApp(mountRoutes?: (v1Router: Router) => void)` while preserving `createApp()` (mounting all 15 routers via `mountAllV1Routes`) for local `server.ts`. Each Lambda entrypoint mounts **only** its domain slice via [backend/src/routes/index.ts](../../../backend/src/routes/index.ts):

| SAM Logical ID | Function Name Pattern | Compiled Handler | Route Mount Helper | Least-Privilege IAM Policy |
| :--- | :--- | :--- | :--- | :--- |
| `AuthIdentityFunction` | `edudrishti-${AppEnv}-auth-identity` | `dist/src/lambda/authIdentityHandler.handler` | `mountAuthIdentityRoutes` | [auth-identity-iam.json](../../../infrastructure/aws/policies/auth-identity-iam.json) — CloudWatch Logs + Cognito Admin (`AdminCreateUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminEnableUser`, `AdminDisableUser`, `AdminGetUser`, `AdminUpdateUserAttributes`) scoped to `userpool/${CognitoUserPoolId}` |
| `AcademicsVaultFunction` | `edudrishti-${AppEnv}-academics-vault` | `dist/src/lambda/academicsVaultHandler.handler` | `mountAcademicsVaultRoutes` | [academics-vault-iam.json](../../../infrastructure/aws/policies/academics-vault-iam.json) — CloudWatch Logs + S3 `ListBucket`/`PutObject`/`GetObject`/`HeadObject`/`DeleteObject`/`AbortMultipartUpload` scoped strictly to `pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*` on `${DocumentsBucketName}` |
| `GroupsCollabFunction` | `edudrishti-${AppEnv}-groups-collab` | `dist/src/lambda/groupsCollabHandler.handler` | `mountGroupsCollabRoutes` | [groups-collab-iam.json](../../../infrastructure/aws/policies/groups-collab-iam.json) — CloudWatch Logs only (no S3, no Cognito Admin) |
| `PeerMatchingApiFunction` | `edudrishti-${AppEnv}-peer-matching-api` | `dist/src/lambda/peerMatchingApiHandler.handler` | `mountPeerMatchingApiRoutes` | [peer-matching-api-iam.json](../../../infrastructure/aws/policies/peer-matching-api-iam.json) — CloudWatch Logs only in Phase 2 (EventBridge `PutEvents` deferred to Phase 3) |

*(Note: `backend/src/lambda/fullApiHandler.ts` also exists as an emergency/local compatibility fallback mounting `mountAllV1Routes`, not wired in `template.yaml`.)*

---

## 5. Lazy DB Pool Tuning (`DB_POOL_MAX`) & Cold-Start Behavior

In [backend/src/db/pool.ts](../../../backend/src/db/pool.ts) and [backend/src/config/env.ts](../../../backend/src/config/env.ts):
- **Zero Connection at Cold-Start Import:** `sharedPool` is initialized lazily inside `getPool()`. Importing any handler or invoking non-DB routes (`POST /api/v1/register`, `OPTIONS` preflight, unauthenticated `401` rejections) opens **zero** PostgreSQL sockets.
- **Lambda Pool Cap (`DB_POOL_MAX`)**:
  ```ts
  const maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10);
  ```
  `env.IS_LAMBDA` evaluates `Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)`. In `infrastructure/aws/template.yaml`, `EnvConfigMap` sets `DB_POOL_MAX: '2'` across `development`, `staging`, and `production` so concurrent Lambda execution environments do not exhaust upstream pooled PostgreSQL connections.
- **Transient Retry & Idle Resilience:** `pool.ts` retains `idleTimeoutMillis: 15000`, `connectionTimeoutMillis: 20000`, `keepAlive: true`, per-client socket error handlers, and automatic single-retry on transient reset codes (`ECONNRESET`, `EPIPE`, `ETIMEDOUT`, `57P01`).

---

## 6. CloudWatch Log Groups & Structured Correlation

All 5 Phase 2 CloudWatch Log Groups are explicitly managed in `template.yaml` with environment-tiered retention (`14` days in `development`, `30` days in `staging`, `90` days in `production`):

| Resource | Log Group Name |
| :--- | :--- |
| API Gateway Access Logs | `/aws/apigateway/edudrishti-${AppEnv}-http-api` |
| `AuthIdentityFunction` | `/aws/lambda/edudrishti-${AppEnv}-auth-identity` |
| `AcademicsVaultFunction` | `/aws/lambda/edudrishti-${AppEnv}-academics-vault` |
| `GroupsCollabFunction` | `/aws/lambda/edudrishti-${AppEnv}-groups-collab` |
| `PeerMatchingApiFunction` | `/aws/lambda/edudrishti-${AppEnv}-peer-matching-api` |

In [backend/src/utils/logger.ts](../../../backend/src/utils/logger.ts):
- `requestLoggerMiddleware` populates `requestId` in precedence order: `req.requestId` -> `x-request-id` -> `x-amzn-trace-id` -> `req.apiGatewayRequestId` (`event.requestContext.requestId`) -> `randomUUID()`.
- Single-line JSON logs emit `timestamp`, `level`, `event`, `message`, `requestId`, `method`, `path`, `statusCode`, `durationMs`, `ip`, `actorId`, and `actorRole`, while `redactLogValue` strips JWT Bearer strings, `postgresql://...@` credentials, and sensitive keys (`password`, `secret`, `token`, `authorization`, `cookie`, `database_url`, etc.).
- `DEBUG` level logs are suppressed when `NODE_ENV === 'production'` (`staging` and `production` SAM environments).
