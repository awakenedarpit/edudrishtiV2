# EduDrishti AWS Production Architecture Blueprint

## Executive Summary

This directory defines the target production AWS architecture blueprint for **EduDrishti**, an academic collaboration, study resource vault, and peer-learning platform. The blueprint translates the existing repository—currently running as a React 19 + Vite single-page application (`vercel.json`) backed by an Express 5 + PostgreSQL (`/api/v1`) API (`render.yaml`, Neon PostgreSQL) with Amazon Cognito and Amazon S3 integrations—into a production-grade, serverless-first AWS deployment in **`us-east-1`**.

The design preserves EduDrishti's existing domain model, deterministic peer-matching scoring engine (`smart-peer-connect-v1`), PostgreSQL schema (`001`–`007` migrations), Cognito User Pool (`us-east-1_blt6qzv6M`), and S3 direct-to-bucket presigned upload workflow while closing production gaps in compute packaging, connection pooling, VPC isolation, asynchronous event processing, edge security, and observability.

> [!NOTE]
> **Blueprint Scope & Phase 1 Boundaries:** This documentation set is an architectural specification based strictly on repository inspection. No AWS infrastructure has been provisioned, no application code outside `architecture/aws/` has been modified, and the asynchronous matching worker and SNS/SES notification dispatchers are documented as target Phase 2+ implementation components rather than active Phase 1 code.

### Target Architecture at a Glance

| Layer | Target AWS Services (`us-east-1`) | Key Blueprint Identifiers |
| :--- | :--- | :--- |
| **Frontend Edge & Hosting** | Amazon Route 53, AWS Certificate Manager (ACM in `us-east-1`), AWS WAF, Amazon CloudFront (OAC + `ResponseHeadersPolicy`), Amazon S3 | Private S3 bucket `edudrishti-prod-frontend`, SPA fallback `403/404 -> /index.html (200)` |
| **Identity & Access** | Amazon Cognito (existing pool) + API Gateway Cognito JWT Authorizer + Lambda RBAC verification | User Pool `us-east-1_blt6qzv6M`, App Client `4cef2pvemeh3a2i8dfcibadum9` (`react-oidc-context` PKCE, zero public signup) |
| **API & Compute** | Amazon API Gateway HTTP API (`/api/v1`) + 6 modular AWS Lambda functions (Node.js / TypeScript) | Sync: `auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn`; Async/Cron: `peer-matching-worker-fn`, `maintenance-expiry-fn` |
| **Async Matching & Scheduling** | Amazon EventBridge + Amazon SQS (+ DLQ) + EventBridge Scheduler | Event bus `edudrishti-bus`, queue `edudrishti-matching-queue` + `edudrishti-matching-dlq` (`maxReceiveCount: 3`) |
| **Database & Secrets** | Amazon Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`), Amazon RDS Proxy, AWS Secrets Manager, AWS KMS | 2-AZ isolated private VPC subnets, `001`–`007` schema preserved unchanged |
| **Document Storage** | Amazon S3 private vault (Block All Public Access, SSE-S3 `AES256`) | Prod bucket `edudrishti-prod-documents` (current dev bucket `edudrishti-dev-documents-267191325747-us-east-1-an`) |
| **Observability & Audit** | Amazon CloudWatch Logs, AWS X-Ray, AWS CloudTrail, PostgreSQL `audit_logs` | JSON log redaction (`utils/logger.ts`) + `requestId` correlation |
| **Future Notifications Extension** | Amazon SNS, Amazon SES, `notification-dispatch-fn` | Low-priority future extension; NOT implemented in Phase 1 (Phase 1 uses PostgreSQL `notifications` + 30s frontend polling) |

---

## Architecture Document Index

All 11 blueprint documents in `architecture/aws/`:

| # | Document | Focus Area | Diagrams |
| :--- | :--- | :--- | :--- |
| 1 | [README.md](./README.md) | Executive summary, document index, repository baseline, AWS Console assumptions, and Phase 2+ roadmap | — |
| 2 | [overall-architecture.md](./overall-architecture.md) | End-to-end synchronous & event-driven architecture, service responsibilities, and sync vs async breakdown | Diagram #1: Overall AWS Production Architecture |
| 3 | [frontend-architecture.md](./frontend-architecture.md) | Vite SPA build, private S3 + CloudFront OAC, Route 53/ACM, `vercel.json` header/cache mapping, Cognito PKCE & XHR uploads | Diagram #2: Frontend Hosting, Delivery & Deployment Flow |
| 4 | [backend-architecture.md](./backend-architecture.md) | Express-to-Lambda modularization (6 functions), sync vs async operation matrix, `app.ts`/`pool.ts` adaptations | Diagram #3: Backend API Gateway and Modular Lambda Architecture |
| 5 | [database-architecture.md](./database-architecture.md) | Aurora PostgreSQL Serverless v2, 2-AZ VPC networking, RDS Proxy pooling, Secrets Manager rotation, Neon migration, `001`–`007` table inventory | Diagram #4: Database and S3 Storage Architecture |
| 6 | [storage-architecture.md](./storage-architecture.md) | Private S3 document vault, prefix layout, 300s presigned PUT/GET + `HeadObject` + SHA-256 verification, CORS/IAM/lifecycle | Diagram #4: Database and S3 Storage Architecture |
| 7 | [authentication-architecture.md](./authentication-architecture.md) | Cognito PKCE & IDP flows, API Gateway JWT Authorizer, `auth.ts` defense-in-depth checks, `LOCAL_JWT_SECRET` transition, 3-role RBAC | Diagram #5: Authentication and Authorization Flow |
| 8 | [peer-matching-architecture.md](./peer-matching-architecture.md) | Unified learning opportunities, 8-factor deterministic engine (`25/20/15/15/10/5/5/5`), EventBridge + SQS + DLQ async pipeline | Diagram #6: Unified Peer Matching Event Architecture |
| 9 | [security-architecture.md](./security-architecture.md) | Edge WAF/headers, per-Lambda least-privilege IAM, KMS/TLS/Secrets Manager, CloudTrail/CloudWatch, threat mitigation matrix | Diagram #7: Security and Monitoring Architecture |
| 10 | [cost-considerations.md](./cost-considerations.md) | Service-by-service cost drivers, recurring cost warnings (`0.5 ACU`, RDS Proxy, NAT Gateway, WAF), Pilot vs Production profiles | — |
| 11 | [architecture-decisions.md](./architecture-decisions.md) | Architecture Decision Records (ADR-001 through ADR-007) covering compute, database, auth, storage, and async matching | — |

---

## Repository Baseline Summary

The target AWS architecture is anchored directly to the verified state of `/Users/user/EduDrishti`:

### Frontend (`src/`, `package.json`, `vite.config.ts`, `vercel.json`)
- **Framework & Tooling:** React `19.3.1`, React Router `7.18.7`, Vite `8.4.0`, Tailwind CSS v4 (`@tailwindcss/vite`). Static build outputs to `dist/` via `npm run build`.
- **Authentication Client:** `oidc-client-ts` `3.5.0` and `react-oidc-context` `3.3.1` wrap `<App />` in `src/main.tsx` using Authorization Code + PKCE (`response_type: 'code'`, `scope: 'phone openid email'`). Direct Cognito IDP calls (`USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH`, `NEW_PASSWORD_REQUIRED`, `ForgotPassword`, `ConfirmForgotPassword`, `ChangePassword`) are implemented in `src/services/cognitoAuth.ts`.
- **Authorization & Routing:** `src/App.tsx` defines `PublicAuthRoute`, `StudentRoute`, `AdminRoute`, `SuperAdminRoute`, `RootRedirect`, `UnauthorizedPortalScreen`, and `AccountDeactivatedScreen`. There is **no public registration or signup route**.
- **API & Upload Client:** `src/services/apiClient.ts` targets `${awsEnvConfig.apiBaseUrl}/api/v1` with `Authorization: Bearer <token>`, unwraps `{ success: true, data }`, computes client-side SHA-256 via WebCrypto (`computeFileSha256`), and performs direct S3 uploads via `XMLHttpRequest` `PUT` (`uploadFileToPresignedUrl`) forwarding `x-amz-server-side-encryption: AES256`.
- **Workspace Hydration & Polling:** `src/context/AppContext.tsx` verifies sessions via `/api/v1/auth/me`, hydrates workspace state with parallel requests (`hydrateAwsWorkspace`), and polls `/notifications` unread count every `30,000 ms` (plus on `focus` and `visibilitychange`).

### Backend (`backend/src/`)
- **Active API Runtime:** Express `5.3.0`, `pg` `8.23.1`, `zod` `4.6.7`, `helmet` `9.0.0`, `cors` `2.8.6`, and AWS SDK v3 (`@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-ses`).
- **Modular Structure:** `backend/src/routes/index.ts` exposes `GET /health`, explicit public-signup blocks (`POST /register` and `POST /signup` returning `403 PUBLIC_REGISTRATION_DISABLED`), and 15 domain route modules backed by 13 controllers and 15 services.
- **Legacy vs Active Compute:** `backend/src/handlers/` and `backend/src/lib/` contain legacy DynamoDB Lambda handlers (`APIGatewayProxyStructuredResultV2`). The active Express + PostgreSQL `/api/v1` application (`backend/src/app.ts`) currently has **no Lambda adapter** (`serverless-http` or `@vendia/serverless-express` is not installed) and runs as a long-lived Node HTTP server (`backend/src/server.ts`).
- **Synchronous Operations Requiring Offload:** `learningOpportunitiesService.ts` and `peerConnectService.ts` currently invoke `computeAndPersistOpportunityRecommendations`, `expireStaleOpportunities`, and `expireStalePendingMatchRequests` synchronously during HTTP requests; `filesService.ts` lazily invokes `cleanupAbandonedUploads` (max 25 rows) during upload URL requests.
- **Notifications:** `notificationsService.ts` and `common.ts:createNotification` persist in-app notifications in PostgreSQL with `dedup_key` idempotency (`ON CONFLICT DO NOTHING`) and metadata redaction; SES/SNS dispatch is not wired into `/api/v1` (`sesClient` exists only in legacy `backend/src/lib/awsClients.ts`).

### Database (`backend/src/db/migrations/001`–`007`)
- **Migrations:** Seven sequential SQL migrations (`001_initial_schema.sql` through `007_fix_matching_results_legacy_index.sql`) executed transactionally by `backend/src/db/migrate.ts` over `DATABASE_URL_UNPOOLED` and tracked by SHA-256 in `schema_migrations`.
- **Data Model:** Covers identity & RBAC (`users`, `revoked_tokens`, `audit_logs`), academics (`academic_years`, `branches`, `semesters`, `subjects`, `subject_topics`), collaboration (`study_groups`, `group_memberships`, `group_join_requests`), S3 document vault (`documents`, `pending_upload_intents`, `pyq_metadata`, `study_resource_metadata`, `notes_pool_items`), unified peer matching & sessions (`peer_learning_profiles`, `peer_availability_slots`, `peer_learning_requests`, `learning_opportunities`, `matching_results`, `peer_match_requests`, `peer_blocks`, `peer_collaborations`, `peer_collaboration_sessions`, `peer_collaboration_feedback`, legacy `tutoring_requests`), and in-app `notifications`.
- **Connection & TLS Baseline:** `backend/src/db/pool.ts` configures `pg.Pool` (`max: 10`, `idleTimeoutMillis: 15000`, `connectionTimeoutMillis: 20000`, `keepAlive: true`) with transient error retries (`ECONNRESET`, `EPIPE`, `ETIMEDOUT`, `57P01`) and currently sets `ssl: { rejectUnauthorized: false }` for non-local hosts—an item targeted for hardening with the RDS CA bundle in AWS.

---

## Unverified AWS Console & Environment Assumptions

Repository inspection alone cannot confirm live AWS account settings. Before executing IaC or deploying workloads, platform engineers must verify the following in the target AWS account (`us-east-1`):

1. **Amazon Cognito User Pool (`us-east-1_blt6qzv6M`) & App Client (`4cef2pvemeh3a2i8dfcibadum9`):**
   - Configured Allowed Callback URLs and Allowed Sign-out URLs for production CloudFront/Route 53 origins.
   - Enabled authentication flows (`ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, `ALLOW_USER_SRP_AUTH`) matching `src/services/cognitoAuth.ts`.
   - User Pool groups (`SUPER_ADMIN`, `ADMIN`, `STUDENT`) and custom attributes (`custom:role`, `custom:memberId`) expected by `backend/src/middleware/auth.ts` and `adminService.ts`.
   - Hosted UI domain (`VITE_COGNITO_DOMAIN`) configuration and self-registration disabled at the Cognito pool level (`AllowAdminCreateUserOnly: true`).
2. **Amazon S3 Buckets (`edudrishti-dev-documents-267191325747-us-east-1-an` / `edudrishti-prod-documents`):**
   - Whether Block All Public Access, `BucketOwnerEnforced` object ownership, SSE-S3 `AES256` default encryption, CORS rules (`docs/aws-s3-cors.example.json`), and 7-day incomplete multipart abort lifecycle rules (`docs/aws-s3-lifecycle.example.json`) are applied on the live dev bucket.
3. **IAM Roles & Policies:**
   - Whether existing IAM users or Lambda/EC2 execution roles align with the 4-prefix scoping in `docs/aws-s3-iam-policy.example.json` (`pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/`) and Cognito admin provisioning permissions.
4. **Networking, Edge & Certificates:**
   - Status of any existing VPC, private/public subnets, NAT Gateways, security groups, Route 53 hosted zone, ACM certificate in `us-east-1`, or CloudFront distribution (`VITE_CLOUDFRONT_DOMAIN`).
5. **Runtime Environment Secrets:**
   - Actual values inside `.env` and `backend/.env` (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `LOCAL_JWT_SECRET`, `AWS_S3_BUCKET`, `FRONTEND_ORIGIN`, `ALLOWED_ORIGINS`) were intentionally not read or printed.

---

## Recommended Phase 2+ Migration Sequence

To transition from the current deployment footprint (`vercel.json` + Express/Render + Neon PostgreSQL) to the full AWS production architecture without service disruption:

1. **Phase 1 — Foundation, Secrets & IaC Baseline (Pre-Cutover):**
   - Audit and codify the unverified Cognito (`us-east-1_blt6qzv6M`), Route 53, ACM (`us-east-1`), and S3 configurations in Infrastructure as Code (AWS CDK or Terraform).
   - Provision the 2-AZ VPC, private DB/compute subnets, RDS Proxy, Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`), KMS keys, and Secrets Manager rotation.
   - Provision `edudrishti-prod-documents` (and verify dev bucket alignment) with Block Public Access, CORS, SSE-S3 `AES256`, and lifecycle policies.
2. **Phase 2 — Frontend Edge Cutover & Database Migration:**
   - Provision `edudrishti-prod-frontend` + CloudFront OAC + `ResponseHeadersPolicy` + AWS WAF, and validate SPA `403/404 -> /index.html (200)` routing and Cognito callback URLs.
   - Perform `pg_dump` / `pg_restore` from Neon to Aurora PostgreSQL, run `backend/src/db/migrate.ts` to verify `001`–`007` checksums in `schema_migrations`, and update `backend/src/db/pool.ts` to enforce `rejectUnauthorized: true` with the RDS CA bundle.
3. **Phase 3 — Modular Lambda Compute & API Gateway Cutover:**
   - Adapt `backend/src/app.ts` (e.g., `serverless-http` or modular router entrypoints) into the 4 synchronous Lambdas (`auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn`) behind API Gateway HTTP API (`/api/v1`) with Cognito JWT Authorizer.
   - Retire legacy DynamoDB handlers (`backend/src/handlers/`) and migrate production auth strictly to Cognito RS256 (deprecating `LOCAL_JWT_SECRET` / `/auth/local-login` in production).
   - Enable structured CloudWatch correlation (`requestId` in `utils/logger.ts`), X-Ray tracing, and CloudTrail auditing.
4. **Phase 4 — Event-Driven Matching & Scheduled Maintenance:**
   - Provision EventBridge (`edudrishti-bus`), SQS (`edudrishti-matching-queue` + `edudrishti-matching-dlq`), `peer-matching-worker-fn`, and `maintenance-expiry-fn`.
   - Offload `computeAndPersistOpportunityRecommendations` from synchronous HTTP requests to EventBridge/SQS and move `cleanupAbandonedUploads`, `expireStaleOpportunities`, and `expireStalePendingMatchRequests` onto EventBridge Scheduler.
5. **Phase 5 — Future Notification Extensions (Optional):**
   - Implement `notification-dispatch-fn` subscribed to EventBridge/SQS and wired to Amazon SES (for `email_digest_enabled` users) and Amazon SNS (for push/mobile alerts), complementing the existing PostgreSQL `notifications` feed.
