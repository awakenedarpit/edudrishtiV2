# EduDrishti AWS Architecture Decision Records (ADRs)

> **Context:** These Architecture Decision Records document the major architectural choices for migrating EduDrishti from its current mixed development setup (`Vercel`-configured React 19 SPA, `Render`-oriented `Express 5.3.0` backend, Neon PostgreSQL, legacy unused DynamoDB handlers in `backend/src/handlers/`, and AWS Cognito/S3 hooks) to a cohesive, production-grade AWS architecture in `us-east-1`. All repository claims reflect the verified codebase baseline (`#206`).

---

## ADR-001: Amazon S3 + CloudFront (with OAC) for React Frontend Hosting

- **Status:** Proposed (Target Production Blueprint)
- **Context:**
  - EduDrishti's frontend is a static client-side Single Page Application built with React `19.3.1`, React Router `7.18.7`, Vite `8.4.0`, and Tailwind v4 (`package.json`), outputting static bundles to `dist/` via `npm run build`.
  - Currently, `vercel.json` handles SPA rewrites (`/(.*) -> /index.html`), browser security headers (`HSTS`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`), and asset cache headers (`index.html` no-cache; `/assets/*` 1-year `immutable`).
  - `src/config/awsConfig.ts` already anticipates CloudFront via `VITE_CLOUDFRONT_DOMAIN` and `buildCloudFrontUrl()`.
- **Decision:**
  - Host the compiled `dist/` bundle in a **private Amazon S3 bucket (`edudrishti-prod-frontend`)** fronted by **Amazon CloudFront** with **Origin Access Control (OAC)**, **Route 53**, **ACM TLSv1.2+**, SPA fallback (`403`/`404 -> /index.html` with `HTTP 200`), and a CloudFront `ResponseHeadersPolicy` replicating `vercel.json` headers plus CSP.
- **Alternatives Considered:**
  1. **Vercel (current `vercel.json` target):** Minimal setup for Vite SPAs, but splits hosting/billing/security governance outside AWS and lacks native integration with AWS WAFv2, CloudTrail, and unified VPC/IAM IaC.
  2. **Amazon EC2 + Application Load Balancer (ALB):** Requires managing OS patching, Nginx/web server containers, and fixed 24/7 EC2 + ALB hourly fees for serving pure static files.
  3. **AWS Amplify Hosting:** Convenient managed Git CI/CD for SPAs, but abstracts away fine-grained CloudFront OAC, WAFv2 attachment, custom `ResponseHeadersPolicy` parity with `vercel.json`, and IaC portability compared to explicit S3 + CloudFront.
- **Trade-offs & Consequences:**
  - **Pros:** High CDN edge performance, zero server management, complete parity with `vercel.json` caching/headers, native AWS WAFv2 and OAC security, and very low idle cost.
  - **Cons / Mitigations:** Requires explicit IaC setup for OAC, custom `403/404 -> /index.html` error responses (which can mask true missing-asset 404s unless `/assets/*` behavior is separated or monitored), and CI/CD S3 sync + selective `/index.html` CloudFront invalidation.

---

## ADR-002: Amazon API Gateway HTTP API + Modular AWS Lambda (6 Functions) for Express Backend Execution

- **Status:** Proposed (Target Production Blueprint)
- **Context:**
  - The active backend in `backend/src/app.ts` is an `Express 5.3.0` TypeScript application exposing `/health` and `/api/v1` across 15 route modules, 13 controllers, and 15 services—yet it currently has **no Lambda adapter** (`serverless-http` / `@vendia/serverless-express` is not installed) and targets long-lived Node HTTP hosting (`backend/src/server.ts`, `render.yaml`).
  - Meanwhile, `backend/src/handlers/` contains 7 legacy DynamoDB Lambda handlers (`APIGatewayProxyStructuredResultV2`) disconnected from the active PostgreSQL `/api/v1` routes.
  - `learningOpportunitiesService.ts`, `peerConnectService.ts`, and `filesService.ts` currently execute heavy matching recomputations and cleanup sweeps synchronously inside HTTP handlers.
- **Decision:**
  - Retire `render.yaml` and the legacy DynamoDB `backend/src/handlers/` modules. Expose `/api/v1` through **Amazon API Gateway HTTP API** with a Cognito JWT Authorizer, routing to **4 modular synchronous Lambda functions** (wrapping existing Express route groups via `serverless-http` or modular Express sub-apps) plus **2 asynchronous/scheduled Lambda functions**:
    1. `auth-identity-fn` (`/auth/*`, `/users/me`, `/admin/*`, `/health`)
    2. `academics-vault-fn` (`/academics/*`, `/subjects/*`, `/pyqs/*`, `/resources/*`, `/notes-pool/*`, `/files/*`)
    3. `groups-collab-fn` (`/groups/*`, `/study-groups/*`, `/dashboard/*`)
    4. `peer-matching-api-fn` (`/learning-opportunities/*`, `/peer/*`, `/tutors*`, `/matching/*`, `/notifications/*`)
    5. `peer-matching-worker-fn` (SQS consumer for async matching)
    6. `maintenance-expiry-fn` (EventBridge Scheduler for cleanup/expiry)
- **Alternatives Considered:**
  1. **Amazon ECS Fargate / App Runner (containerized Express):** Avoids Lambda cold starts, VPC ENI considerations, and `serverless-http` adaptation, and preserves `server.ts` long-lived pooling. However, Fargate requires 24/7 container tasks for baseline availability (higher idle cost for bursty campus traffic) and separate worker scheduling.
  2. **Amazon EC2:** Highest operational burden (OS patching, ASG, ALB, process supervision, TLS management).
  3. **Render (`render.yaml`):** Keeps deployment outside AWS VPC/IAM perimeter, lacking native RDS Proxy private networking and IAM role credentials (`s3Service.hasAwsCredentials()`).
  4. **1-Lambda-per-Endpoint vs. 1 Monolithic Express Lambda:** 1-Lambda-per-endpoint (~40+ functions) creates severe cold-start sprawl, deployment bloat, and IAM boilerplate; 1 single monolithic Lambda forces Cognito Admin permissions (`auth-identity-fn`) and S3 write permissions (`academics-vault-fn`) onto every unrelated endpoint, violating least privilege.
- **Trade-offs & Consequences:**
  - **Pros:** Enforces domain-aligned IAM least privilege, scales to zero between campus peaks, leverages existing Express controllers/validators/services with minimal rewrite, and cleanly separates sync APIs from async workers.
  - **Cons / Mitigations:** Requires adding `serverless-http` (or modular Lambda entrypoints), injecting API Gateway `requestId` into `logger.ts`, tuning `pg.Pool` (`pool.ts`) with RDS Proxy, and managing cold starts (mitigated by ARM64 packaging and thin domain bundles).

---

## ADR-003: PostgreSQL Over Amazon DynamoDB as Primary Database

- **Status:** Accepted / Preserved from Active Codebase
- **Context:**
  - Legacy code in `backend/src/handlers/` and `backend/src/lib/awsClients.ts` (`@aws-sdk/client-dynamodb`) targeted DynamoDB, whereas the active production-aligned backend uses PostgreSQL exclusively across **7 transactional SQL migrations (`001`–`007`)**.
  - Core workflows rely heavily on relational integrity and transactional concurrency:
    - Multi-table foreign keys (`RESTRICT`, `CASCADE`, `SET NULL`) connecting `users`, `branches`, `semesters`, `subjects`, `study_groups`, `group_memberships`, `documents`, `pyq_metadata`, `study_resource_metadata`, `notes_pool_items`, `learning_opportunities`, `matching_results`, `peer_match_requests`, `peer_collaborations`, `peer_collaboration_sessions`, and `peer_collaboration_feedback`.
    - Row-level pessimistic locking (`SELECT ... FOR UPDATE` and `FOR UPDATE SKIP LOCKED`) verified across `collaborationService.ts`, `peerConnectService.ts`, `learningOpportunitiesService.ts`, `groupsService.ts`, `filesService.ts`, `vaultService.ts`, `academicsService.ts`, `adminService.ts`, `authService.ts`, and `peerLearningService.ts` to prevent double-booking, capacity overflow, and duplicate upload confirmation.
    - Complex multi-criteria filtering, partial unique indexes (`004`, `006`, `007`), `CHECK` constraints (`requester_id <> candidate_id`, `end_at > start_at`), and `ON CONFLICT` idempotency (`notifications.dedup_key`, `matching_results`).
- **Decision:**
  - Standardize permanently on **PostgreSQL** as the sole primary database, preserving the `001`–`007` schema intact and formally retiring all legacy DynamoDB handlers (`backend/src/handlers/` and DynamoDB dependencies).
- **Alternatives Considered:**
  1. **Amazon DynamoDB:** Offers single-digit ms key-value scaling and native pay-per-request pricing, but cannot natively execute ad-hoc multi-table joins (e.g., `subjects` + `branches` + `semesters` + `documents` filters), `CHECK` constraints, or cross-entity `FOR UPDATE` transactional locks without complex single-table denormalization and fragile multi-item transaction rewrites.
- **Trade-offs & Consequences:**
  - **Pros:** Zero schema redesign, preserves full ACID integrity and existing tested SQL logic, avoids rebuilding 15 backend services, and supports rich analytical/matching queries.
  - **Cons / Mitigations:** Requires VPC networking, connection pooling (RDS Proxy or Neon `-pooler`) for Lambda concurrency, and careful vertical/ACU capacity management compared to serverless DynamoDB.

---

## ADR-004: Amazon Aurora PostgreSQL (Serverless v2 + RDS Proxy) for Production

- **Status:** Proposed (with Pilot Alternative Documented)
- **Context:**
  - Currently, `backend/src/config/env.ts` and `backend/src/db/pool.ts` connect to Neon PostgreSQL using `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (for `migrate.ts`), with `max: 10`, `idleTimeoutMillis: 15000`, and `ssl: { rejectUnauthorized: false }` plus transient retry handling (`ECONNRESET`, `57P01`).
  - Moving compute into AWS Lambda introduces bursty concurrent execution environments that can rapidly exhaust PostgreSQL `max_connections` if each container opens a `max: 10` pool directly.
- **Decision:**
  - Target **Amazon Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`)** in isolated 2-AZ private VPC subnets fronted by **Amazon RDS Proxy** and **AWS Secrets Manager** (auto-rotated credentials), upgrading `backend/src/db/pool.ts` to `rejectUnauthorized: true` with the AWS RDS CA bundle and Lambda-appropriate `max` pool sizing (e.g., `1–2` per Lambda behind RDS Proxy).
  - Recognize **Neon PostgreSQL** or **RDS Single-AZ `db.t4g.micro`** (without RDS Proxy) as valid **Pilot / Low-Traffic Cost-Optimized** stepping stones before enabling full 2-AZ Aurora + RDS Proxy.
- **Alternatives Considered:**
  1. **Continue External Neon PostgreSQL in Production:** Retains scale-to-zero and built-in PgBouncer pooling with lower pilot cost, but introduces cross-cloud internet latency (`Lambda -> public internet -> Neon`), splits security/compliance governance outside AWS VPCs, and lacks native AWS Secrets Manager/RDS Proxy/CloudTrail integration.
  2. **Self-Managed PostgreSQL on EC2:** Lower raw compute cost at steady scale, but requires manual failover, WAL/PITR backup management, OS/DB patching, and high operational risk.
  3. **Amazon RDS PostgreSQL Single-AZ (`db.t4g`):** Cheaper fixed cost than Aurora `0.5 ACU` + RDS Proxy for tiny steady loads, but lacks Multi-AZ storage resilience, sub-second ACU burst scaling for exam/registration spikes, and instant failover.
- **Trade-offs & Consequences:**
  - **Pros:** Native AWS VPC isolation, Multi-AZ storage durability, automated PITR backups, elastic ACU scaling during campus peaks, and connection multiplexing via RDS Proxy preventing Lambda connection exhaustion.
  - **Cons / Mitigations:** Significant baseline hourly cost (`0.5 ACU` floor + RDS Proxy hourly vCPU fee + VPC NAT/endpoint costs). Mitigate in staging/pilot using auto-pause/Neon/`t4g` and enforce `migrate.ts` unpooled execution against the cluster writer endpoint directly (bypassing RDS Proxy for DDL locks).

---

## ADR-005: EventBridge + SQS (+ DLQ) for Asynchronous Peer Matching

- **Status:** Proposed (Phase 2 Implementation Target)
- **Context:**
  - `matchingEngine.ts` (`smart-peer-connect-v1`) is already pure deterministic TypeScript with zero DB/network side effects (`MATCHING_WEIGHTS`: `25/20/15/15/10/5/5/5 = 100`, `DIRECT` + `RECIPROCAL` scoring).
  - Currently, `learningOpportunitiesService.ts` and `peerConnectService.ts` call `computeAndPersistOpportunityRecommendations`, `expireStaleOpportunities`, and `expireStalePendingMatchRequests` **synchronously** inside HTTP request handlers, increasing request latency and coupling API availability to full candidate pool scoring.
- **Decision:**
  - Keep `matchingEngine.ts` unchanged and offload matching recomputation to an event-driven pipeline: `peer-matching-api-fn` publishes domain events (`LearningOpportunityPublished`, `PeerProfileUpdated`, `AvailabilityUpdated`) to **Amazon EventBridge (`edudrishti-bus`)**, which routes matching rules to **Amazon SQS (`edudrishti-matching-queue`)** with `maxReceiveCount: 3` redrive into **Dead-Letter Queue (`edudrishti-matching-dlq`)**, consumed by **`peer-matching-worker-fn`** performing idempotent `ON CONFLICT` upserts into `matching_results`.
  - Keep stale recommendation revalidation (`status`, `max_active_collaborations`, `peer_blocks`, `FOR UPDATE` locking) synchronous inside `POST /api/v1/peer/matches`.
- **Alternatives Considered:**
  1. **Keep Synchronous Calculation Inside HTTP Requests:** Zero new infrastructure, but risks API Gateway timeout (29s/30s limits) as candidate pools grow and blocks user responses on background recomputations for other peers.
  2. **Amazon SNS-Only Fan-out to Lambda:** Lacks durable queue buffering, backpressure/concurrency throttling (`reservedConcurrency` / SQS batching), and native visibility-timeout retry + DLQ inspection workflows that SQS provides.
  3. **AWS Step Functions:** Adds orchestration state-machine cost and complexity unnecessary for a single deterministic TypeScript scoring pass + PostgreSQL upsert.
- **Trade-offs & Consequences:**
  - **Pros:** Fast, responsive HTTP APIs; resilient automatic retries and DLQ capture for failed jobs; controlled DB write concurrency via SQS batch/concurrency tuning; preserves existing `matchingEngine.ts` verbatim.
  - **Cons / Mitigations:** Introduces brief eventual consistency (typically seconds) between publishing an opportunity and seeing ranked `matching_results`. Mitigated by frontend optimistic states/short-lived polling and mandatory synchronous revalidation on `POST /peer/matches`.

---

## ADR-006: Retain Existing Amazon Cognito (`us-east-1_blt6qzv6M`)

- **Status:** Accepted / Preserved from Active Codebase
- **Context:**
  - EduDrishti already integrates **Amazon Cognito User Pool `us-east-1_blt6qzv6M`** and App Client **`4cef2pvemeh3a2i8dfcibadum9`** across both tiers:
    - Frontend (`src/main.tsx`, `src/config/awsConfig.ts`, `src/services/cognitoAuth.ts`): `react-oidc-context` Authorization Code + PKCE (`code`, `phone openid email`) plus direct Cognito IDP `InitiateAuth` (`USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH`), `RespondToAuthChallenge` (`NEW_PASSWORD_REQUIRED`), `ForgotPassword`, and `ChangePassword`.
    - Backend (`backend/src/middleware/auth.ts`, `adminService.ts`, `scripts/bootstrap-neon-super-admin.ts`): RS256 JWKS verification, `cognito_sub` / `LOWER(email)` lookup with backfill, and optional `AdminCreateUser` / `AdminAddUserToGroup` / `AdminDisableUser` provisioning sync.
  - Public registration is explicitly disabled (`blockPublicRegistration` -> `403`, no signup route in `App.tsx`).
- **Decision:**
  - **Retain existing Amazon Cognito (`us-east-1_blt6qzv6M`)** as the sole identity provider for production, pairing API Gateway's native Cognito JWT Authorizer with backend `auth.ts` DB verification (`revoked_tokens`, `status = 'ACTIVE'`, DB RBAC), while deprecating `LOCAL_JWT_SECRET` / `/api/v1/auth/local-login` HS256 fallback in production builds.
- **Alternatives Considered:**
  1. **Auth0 / Clerk / Third-Party IdP:** Adds external per-MAU vendor cost, requires rewriting `cognitoAuth.ts`, `oidc-client-ts` config, and `adminService.ts` Cognito Admin SDK calls, and loses native zero-code API Gateway JWT Authorizer integration.
  2. **Custom JWT-Only Auth (`LOCAL_JWT_SECRET` + `password_hash`):** Places password lifecycle, MFA, brute-force lockout, token key rotation, and recovery flows entirely on custom application code (`common.ts` `scryptSync`), losing Cognito's managed OIDC PKCE and compliance guarantees.
- **Trade-offs & Consequences:**
  - **Pros:** Zero migration disruption for existing users/pool (`us-east-1_blt6qzv6M`), native API Gateway authorizer support, managed PKCE + password challenge flows, and consolidated AWS billing/IAM/CloudTrail governance.
  - **Cons / Mitigations:** Cognito User Pool settings (callback URLs, enabled auth flows, group mappings) cannot be verified from the repo alone and must be audited in AWS Console prior to CloudFront domain cutover; backend must keep querying PostgreSQL `users` so Cognito claims never override DB `role`/`status`.

---

## ADR-007: Private S3 Storage + Short-Lived Presigned URLs for Document Vault

- **Status:** Accepted / Preserved from Active Codebase
- **Context:**
  - EduDrishti stores student/admin PDFs, PYQs, study resources, notes pool items, and study-group attachments up to **25 MB (`MAX_FILE_SIZE_BYTES`)** across 4 prefixes (`pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/`).
  - `backend/src/services/s3Service.ts`, `filesService.ts`, and `src/services/apiClient.ts` already implement a two-phase presigned flow: `300s` `PutObjectCommand` (`ServerSideEncryption: 'AES256'`), browser `XMLHttpRequest` `PUT` with upload progress, `15m` `pending_upload_intents`, `HeadObjectCommand` verification (size, MIME, optional WebCrypto SHA-256 checksum), and `300s` `GetObjectCommand` (`inline`) downloads.
- **Decision:**
  - **Retain private S3 storage (`edudrishti-prod-documents`) + short-lived (300s) presigned PUT/GET URLs** enforced by `pending_upload_intents`, `HeadObjectCommand` verification, `BlockAllPublicAccess`, `BucketOwnerEnforced`, `SSE-S3 AES256`, and 7-day multipart abort lifecycle (`docs/aws-s3-lifecycle.example.json`).
- **Alternatives Considered:**
  1. **Backend-Proxied Multipart Uploads (`API Gateway -> Lambda -> S3`):** Hits API Gateway payload limits (10 MB) and Lambda synchronous payload limits (6 MB), doubles bandwidth cost, increases Lambda GB-second duration, and removes native browser XHR progress tracking.
  2. **Public S3 Bucket (or Unauthenticated CloudFront Static Downloads):** Exposes private study-group attachments (`group-attachments/<groupId>/`) and unapproved/pending resources to anyone with a URL, bypassing `assertCanViewFile` RBAC checks.
  3. **PostgreSQL `bytea` Blobs:** Bloats Aurora PostgreSQL storage (much higher $/GB than S3), slows backups/snapshots/queries, and exhausts RDS Proxy/Lambda memory on 25 MB transfers.
- **Trade-offs & Consequences:**
  - **Pros:** Keeps binary payloads completely off API Gateway, Lambda, and Aurora; enforces per-request RBAC and cryptographic/size verification (`HeadObject` + SHA-256) before publishing metadata to `documents`; supports smooth XHR upload progress in React.
  - **Cons / Mitigations:** Requires accurate S3 bucket CORS (`docs/aws-s3-cors.example.json` updated for CloudFront origin), careful cleanup of abandoned intents/objects (`cleanupAbandonedUploads` moved to `maintenance-expiry-fn` + 7-day multipart lifecycle), and short `300s` URL lifetimes so leaked presigned links expire rapidly.
