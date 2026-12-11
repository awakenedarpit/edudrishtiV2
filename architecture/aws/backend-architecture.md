# EduDrishti AWS Backend Architecture

## 1. Executive Summary

EduDrishti's active backend (`backend/src/`) is a TypeScript Express `5.3.0` + PostgreSQL (`pg` `8.23.1`) REST application mounted under `/api/v1` (plus `GET /health`). While the repository contains legacy DynamoDB Lambda handlers under `backend/src/handlers/` and `backend/src/lib/`, those handlers predate the PostgreSQL `/api/v1` application and are retired in this blueprint.

In the AWS production architecture (`us-east-1`), the Express `/api/v1` monolith is transitioned to **Amazon API Gateway HTTP API** routing to **4 modular synchronous AWS Lambda functions** (`auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn`) plus **2 asynchronous/scheduled Lambda functions** (`peer-matching-worker-fn` and `maintenance-expiry-fn`). This 6-function topology preserves the existing Express middleware, Zod validators, controllers, and PostgreSQL services while eliminating synchronous request blocking during peer matching and lazy database cleanup.

---

## 2. Express-to-Lambda Transition Analysis

### 2.1 Current Repository Baseline

From repository inspection (`backend/package.json`, `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/routes/index.ts`):

- **Active Runtime**: Node.js + Express `5.3.0`, `pg` `8.23.1`, `zod` `4.6.7`, `helmet` `9.0.0`, `cors` `2.8.6`, and AWS SDK v3 (`@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`).
- **HTTP Entrypoint**: `backend/src/app.ts` exports `createApp()` mounting `helmet()`, allowlisted `cors()`, `express.json({ limit: '1mb' })`, `requestLoggerMiddleware`, `GET /health`, `/api/v1`, `notFoundHandler`, and `errorHandler`. `backend/src/server.ts` binds a long-lived HTTP server with `SIGINT`/`SIGTERM` `closePool()`.
- **Route Surface**: `backend/src/routes/index.ts` mounts 15 route modules backed by 13 controllers and 15 services.
- **No Active Lambda Adapter**: `serverless-http` (or `@vendia/serverless-express`) is not yet installed for `app.ts`. The legacy `backend/src/handlers/*.ts` (`academics.ts`, `adminUsers.ts`, `auth.ts`, `collaboration.ts`, `dashboard.ts`, `pyqs.ts`, `resources.ts`) and `backend/src/lib/*.ts` target DynamoDB (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`) and are **not** used by `/api/v1`.

### 2.2 Why 6 Modular Functions Beats 1-Lambda-per-Endpoint and Monolithic Bloat

| Topology Option | Cold-Start & Bundle Profile | IAM Least Privilege | Maintenance & Migration Effort | Verdict |
| --- | --- | --- | --- | --- |
| **1 Lambda per Endpoint** (50+ functions) | Severe cold-start sprawl across infrequently called admin/detail routes; low warm-container reuse | Granular, but high IAM/CloudFormation resource sprawl | High boilerplate; breaks Express router/middleware cohesion | **Rejected** |
| **Single Monolithic Lambda** (1 function for all `/api/v1`) | Larger bundle containing all controllers, validators, Cognito SDK, S3 SDK, and matching engine; long-running matching blocks shared concurrency scaling | Coarse single IAM role combining Cognito Admin, S3 write/delete, and EventBridge permissions | Minimal code change, but weak blast-radius isolation | **Rejected** |
| **6 Modular Domain Lambdas** (4 Sync + 2 Async/Maintenance) | Balanced warm-pool reuse per domain; smaller per-domain tree-shaken bundles; async matching isolated from API latency | Clean per-function IAM roles (only `auth-identity-fn` holds Cognito Admin perms; only `academics-vault-fn` holds S3 vault perms) | Directly reuses existing Express routers via `serverless-http` or modular router entrypoints | **Selected** |

### 2.3 Retiring Legacy DynamoDB Handlers

The legacy files in `backend/src/handlers/` and `backend/src/lib/` (`awsClients.ts`, `authMiddleware.ts`, `audit.ts`, `http.ts`, `s3Presign.ts`) must be retired during Phase 2 implementation rather than deployed alongside `/api/v1`. All active data models, RBAC (`users.role`, `users.permissions`), S3 upload intents, and peer matching live exclusively in the PostgreSQL `/api/v1` service layer.

---

## 3. Modular Lambda Function Inventory & Route Ownership

Amazon API Gateway HTTP API (`$default` stage or `/api/v1` stage) terminates requests, enforces the Cognito JWT Authorizer on protected routes, and forwards proxy events (`payloadFormatVersion: "2.0"`) to the 4 synchronous domain Lambdas.

### 3.1 Synchronous API Functions (4)

| Lambda Function | API Gateway Route Prefixes | Existing Express Routers / Controllers | Primary Dependencies & IAM Scope |
| --- | --- | --- | --- |
| `auth-identity-fn` | `/api/v1/health`, `/health`, `/api/v1/register`, `/api/v1/signup`, `/api/v1/auth/*`, `/api/v1/users/me`, `/api/v1/admin/admins*`, `/api/v1/admin/students*`, `/api/v1/admin/audit-logs*` | `healthController`, `blockPublicRegistration`, `routes/auth.ts`, `routes/users.ts`, `routes/admin.ts` | Aurora PostgreSQL (via RDS Proxy), Secrets Manager, Cognito IDP (`AdminCreateUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminDisableUser`, `AdminEnableUser`) |
| `academics-vault-fn` | `/api/v1/academics/*`, `/api/v1/subjects/*`, `/api/v1/pyqs/*`, `/api/v1/resources/*`, `/api/v1/notes-pool/*`, `/api/v1/files/*` | `routes/academics.ts`, `routes/subjects.ts`, `routes/pyqs.ts`, `routes/resources.ts`, `routes/notesPool.ts`, `routes/files.ts` | Aurora PostgreSQL (via RDS Proxy), Private S3 Vault (`edudrishti-prod-documents` scoped to `pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`) |
| `groups-collab-fn` | `/api/v1/groups/*`, `/api/v1/study-groups/*`, `/api/v1/dashboard/*` | `routes/groups.ts`, `routes/dashboard.ts` | Aurora PostgreSQL (via RDS Proxy) |
| `peer-matching-api-fn` | `/api/v1/learning-opportunities/*`, `/api/v1/peer/*`, `/api/v1/tutors*`, `/api/v1/matching/*`, `/api/v1/notifications/*` | `routes/learningOpportunities.ts`, `routes/peer.ts`, `routes/peerLearning.ts`, `routes/notifications.ts` | Aurora PostgreSQL (via RDS Proxy), Amazon EventBridge (`events:PutEvents` to `edudrishti-bus`) |

### 3.2 Asynchronous & Scheduled Functions (2)

| Lambda Function | Event Source | Existing Service Logic Reused | Responsibility |
| --- | --- | --- | --- |
| `peer-matching-worker-fn` | Amazon SQS (`edudrishti-matching-queue` + `edudrishti-matching-dlq`) fed by EventBridge (`edudrishti-bus`) | `backend/src/services/matchingEngine.ts` (`smart-peer-connect-v1`) + `computeAndPersistOpportunityRecommendations` in `learningOpportunitiesService.ts` | Consumes `LearningOpportunityPublished`, `PeerProfileUpdated`, and `AvailabilityUpdated` events; runs deterministic 8-factor scoring; idempotently upserts `matching_results` and creates `notifications` |
| `maintenance-expiry-fn` | Amazon EventBridge Scheduler (periodic cron, e.g., every 5–15 minutes) | `cleanupAbandonedUploads` (`filesService.ts`), `expireStaleOpportunities` (`learningOpportunitiesService.ts`), `expireStalePendingMatchRequests` (`peerConnectService.ts`) | Sweeps expired `pending_upload_intents` (and deletes orphaned S3 objects), expires stale `learning_opportunities`, expires stale `peer_match_requests`, and prunes expired `revoked_tokens` |

---

## 4. Synchronous vs. Asynchronous Operation Matrix

Currently, `learningOpportunitiesService.ts` and `peerConnectService.ts` call `computeAndPersistOpportunityRecommendations()`, `expireStaleOpportunities()`, and `expireStalePendingMatchRequests()` synchronously inside HTTP request handlers, and `filesService.ts:requestUploadUrl()` performs a lazy `cleanupAbandonedUploads({ maxRows: 25 })` inline. Separating these operations removes tail-latency spikes from API responses.

| Operation | Current Behavior (Express Monolith) | Target AWS Execution Mode | Trigger / Queue |
| --- | --- | --- | --- |
| Cognito JWT verification, `/auth/me`, `/users/me`, admin user provisioning | Synchronous HTTP | **Synchronous** (`auth-identity-fn`) | API Gateway HTTP API |
| Presigned S3 upload URL generation (`POST /files/upload-url`, `POST /*/upload-url`) | Synchronous HTTP + inline lazy `cleanupAbandonedUploads` | **Synchronous** URL/intent creation (`academics-vault-fn`); cleanup moved to **Async** | API Gateway (upload intent); EventBridge Scheduler (cleanup) |
| Upload verification (`HeadObjectCommand`) & `documents` confirmation | Synchronous HTTP (`confirmUpload`) | **Synchronous** (`academics-vault-fn`) | API Gateway HTTP API |
| Presigned S3 download URL generation (`GET /files/:id/download`) | Synchronous HTTP | **Synchronous** (`academics-vault-fn`) | API Gateway HTTP API |
| Study groups, memberships, join requests, dashboards | Synchronous HTTP | **Synchronous** (`groups-collab-fn`) | API Gateway HTTP API |
| Opportunity create/update/publish, peer profile & availability save | Synchronous HTTP + inline `computeAndPersistOpportunityRecommendations` | **Synchronous** DB write + `PutEvents` (`peer-matching-api-fn`); scoring moved to **Async** | EventBridge `edudrishti-bus` -> SQS `edudrishti-matching-queue` -> `peer-matching-worker-fn` |
| Match request creation/acceptance (`POST /peer/matches`, `PATCH /peer/matches/:id`) | Synchronous HTTP (`FOR UPDATE` capacity check + collaboration creation) | **Synchronous** (`peer-matching-api-fn`) | API Gateway HTTP API (ensures real-time capacity/block invariants) |
| Collaboration session scheduling & feedback (`reliability_score` update) | Synchronous HTTP | **Synchronous** (`peer-matching-api-fn`) | API Gateway HTTP API |
| In-app notification listing & 30s frontend unread-count polling | Synchronous HTTP (`GET /notifications/unread-count`) | **Synchronous** (`peer-matching-api-fn`) | API Gateway HTTP API |
| Stale `pending_upload_intents`, `learning_opportunities`, `peer_match_requests` expiration | Lazy inline on read/write requests | **Asynchronous Scheduled** (`maintenance-expiry-fn`) | EventBridge Scheduler |
| Email digests / push delivery (`email_digest_enabled`) | Not wired in `/api/v1` (legacy `sesClient` unused) | **Future Low-Priority Async Extension** (`SNS / SES / notification-dispatch-fn`) | Not implemented in Phase 1 |

---

## 5. Backend Adaptation Requirements (Phase 2+)

No application files are modified in this Phase 1 blueprint; when implementing Phase 2+, the following targeted adaptations are required:

1. **Modular Express Router Entrypoints (`backend/src/app.ts`)**:
   - Refactor `createApp()` into a shared base Express factory (`helmet()`, allowlisted `cors()`, `express.json({ limit: '1mb' })`, `requestLoggerMiddleware`, `notFoundHandler`, `errorHandler`) that accepts a domain router subset, and wrap each of the 4 synchronous entrypoints with `serverless-http` (or native API Gateway v2 handler adapters).
   - Keep `backend/src/server.ts` intact for local Express development (`npm run dev`).
   - Preserve `POST /api/v1/register` and `POST /api/v1/signup` returning `403 PUBLIC_REGISTRATION_DISABLED` via `blockPublicRegistration` in `auth-identity-fn`.
2. **PostgreSQL Pool & TLS Hardening (`backend/src/db/pool.ts`)**:
   - Configure `env.DATABASE_URL` to point to the **RDS Proxy** endpoint (and `DATABASE_URL_UNPOOLED` to the direct Aurora writer endpoint for `migrate.ts` / `seed.ts`).
   - Change `resolveSslOption()` from `{ rejectUnauthorized: false }` to `{ rejectUnauthorized: true, ca: rdsCaBundle }` using the AWS RDS CA certificate bundle.
   - Tune `getPool()` `max` from `10` down to `1`–`2` per Lambda container so concurrent Lambdas do not exhaust RDS Proxy or Aurora connections.
3. **Secrets Manager & Configuration (`backend/src/config/env.ts`)**:
   - Inject DB credentials via AWS Secrets Manager (resolved at Lambda cold start or via the AWS Parameters and Secrets Lambda Extension) rather than static `.env` files.
   - Retain `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `AWS_S3_BUCKET`, `ALLOWED_ORIGINS`, and `COGNITO_PROVISIONING_ENABLED` via Lambda environment variables / SSM Parameter Store.
4. **EventBridge Publisher Integration (`peer-matching-api-fn`)**:
   - Add `@aws-sdk/client-eventbridge` to publish `LearningOpportunityPublished`, `PeerProfileUpdated`, and `AvailabilityUpdated` events to `edudrishti-bus` after the PostgreSQL transaction commits (replacing inline `computeAndPersistOpportunityRecommendations` calls on HTTP writes).
   - Optionally expose a read-only `calculating` / `calculatedAt` indicator on `/learning-opportunities/:id/recommendations` while async SQS processing finishes.
5. **Correlation IDs & Distributed Tracing (`backend/src/utils/logger.ts`)**:
   - `LogContext` in `backend/src/utils/logger.ts` already defines `requestId?: string`, but `requestLoggerMiddleware` does not currently populate it. Populate `requestId` from API Gateway `x-amzn-requestid` / `requestContext.requestId` (or `randomUUID()` fallback) and propagate it into CloudWatch Logs and EventBridge event `detail.correlationId`.
   - Enable AWS X-Ray active tracing on API Gateway HTTP API and all 6 Lambda functions to trace API -> RDS Proxy -> Aurora and API -> EventBridge -> SQS -> Worker latency.
6. **VPC Attachment & Cold-Start Considerations**:
   - All 6 Lambdas run inside private VPC subnets (2 AZs) to reach RDS Proxy over private networking.
   - `auth-identity-fn` (Cognito IDP JWKS/Admin calls), `academics-vault-fn` (S3 presigning/HeadObject), and `peer-matching-api-fn` (EventBridge `PutEvents`) reach AWS APIs via **S3 Gateway Endpoint** (no VPC endpoint hourly or per-GB fee; standard S3 storage, request, and data-transfer pricing still applies) and **NAT Gateway or VPC Interface Endpoints** (Cognito IDP requires public egress via NAT Gateway as it has no PrivateLink endpoint; S3 uses Gateway Endpoint; EventBridge/Secrets Manager/SQS can use Interface Endpoints or NAT).

---

## 6. Mermaid Diagram #3: Backend API Gateway and Modular Lambda Architecture

```mermaid
flowchart LR
  cf["CloudFront + WAF Edge"] --> apigw["Amazon API Gateway HTTP API (/api/v1)"]
  apigw --> jwtAuth["Cognito JWT Authorizer (Pool us-east-1_blt6qzv6M)"]

  jwtAuth --> fnAuth["Lambda: auth-identity-fn (/auth/*, /users/me, /admin/*, /health)"]
  jwtAuth --> fnVault["Lambda: academics-vault-fn (/academics/*, /subjects/*, /pyqs/*, /resources/*, /notes-pool/*, /files/*)"]
  jwtAuth --> fnGroups["Lambda: groups-collab-fn (/groups/*, /study-groups/*, /dashboard/*)"]
  jwtAuth --> fnMatchApi["Lambda: peer-matching-api-fn (/learning-opportunities/*, /peer/*, /tutors*, /matching/*, /notifications/*)"]

  fnAuth --> cognito["Amazon Cognito IDP"]
  fnVault --> s3Vault["Private S3 Vault (edudrishti-prod-documents)"]
  fnMatchApi --> ebBus["Amazon EventBridge (edudrishti-bus)"]

  ebBus --> sqsQueue["Amazon SQS (edudrishti-matching-queue)"]
  sqsQueue -.-> sqsDlq["Dead-Letter Queue (edudrishti-matching-dlq)"]
  sqsQueue --> fnWorker["Lambda: peer-matching-worker-fn (matchingEngine.ts)"]

  ebSched["EventBridge Scheduler (Periodic Cleanup & Expiry)"] --> fnMaint["Lambda: maintenance-expiry-fn"]
  fnMaint --> s3Vault

  fnAuth --> rdsProxy["Amazon RDS Proxy (Private VPC Subnets)"]
  fnVault --> rdsProxy
  fnGroups --> rdsProxy
  fnMatchApi --> rdsProxy
  fnWorker --> rdsProxy
  fnMaint --> rdsProxy

  rdsProxy --> aurora["Amazon Aurora PostgreSQL Serverless v2 (0.5-4 ACU)"]
  secrets["AWS Secrets Manager (DB Credentials & Rotation)"] -.-> rdsProxy
  cwXray["CloudWatch Logs & AWS X-Ray (requestId Correlation)"] -.-> apigw
```
