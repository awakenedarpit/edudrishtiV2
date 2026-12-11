# Overall AWS Production Architecture

## Overview

The EduDrishti AWS Production Architecture deploys a unified, serverless-first web application in **`us-east-1`** (with global CloudFront edge delivery and ACM edge certificates provisioned in **`us-east-1`**). It preserves the repository's existing React 19 SPA, Express `/api/v1` domain contracts, PostgreSQL `001`–`007` relational data model, deterministic peer-matching engine (`smart-peer-connect-v1`), Amazon Cognito User Pool (`us-east-1_blt6qzv6M`), and direct-to-S3 presigned upload pattern while introducing clear separation between synchronous user-facing APIs and asynchronous event-driven matching and maintenance workloads.

---

## Mermaid Diagram #1: Overall AWS Production Architecture

```mermaid
flowchart TD
    User["Student or Admin Browser (React 19 SPA)"]

    subgraph Edge["Edge Delivery and DNS (us-east-1)"]
        R53["Amazon Route 53 (DNS)"]
        ACM["AWS Certificate Manager (TLS us-east-1)"]
        WAF["AWS WAF (Rate Limit and OWASP Rules)"]
        CF["Amazon CloudFront (OAC and ResponseHeadersPolicy)"]
        S3FE["Amazon S3 (edudrishti-prod-frontend)"]
    end

    subgraph Identity["Identity and API Entry"]
        Cognito["Amazon Cognito (Pool us-east-1_blt6qzv6M, Client 4cef2pvemeh3a2i8dfcibadum9)"]
        APIGW["Amazon API Gateway HTTP API (/api/v1 and Cognito JWT Authorizer)"]
    end

    subgraph Compute["Modular AWS Lambda Compute (VPC Private Subnets)"]
        AuthFn["auth-identity-fn (/auth, /users/me, /admin, /health)"]
        VaultFn["academics-vault-fn (/academics, /subjects, /pyqs, /resources, /notes-pool, /files)"]
        GroupsFn["groups-collab-fn (/groups, /study-groups, /dashboard)"]
        MatchApiFn["peer-matching-api-fn (/learning-opportunities, /peer, /tutors, /matching, /notifications)"]
    end

    subgraph AsyncBus["Asynchronous Matching and Maintenance"]
        EB["Amazon EventBridge (edudrishti-bus)"]
        Sched["EventBridge Scheduler (Periodic Expiry and Cleanup)"]
        SQS["Amazon SQS (edudrishti-matching-queue)"]
        DLQ["Amazon SQS DLQ (edudrishti-matching-dlq)"]
        MatchWorker["peer-matching-worker-fn (matchingEngine.ts)"]
        MaintFn["maintenance-expiry-fn (Abandoned Uploads and Stale Matches)"]
    end

    subgraph DataLayer["Data, Secrets and Vault (us-east-1)"]
        Proxy["Amazon RDS Proxy (Connection Pooling and IAM/Secrets Auth)"]
        Aurora["Amazon Aurora PostgreSQL Serverless v2 (2-AZ Private Subnets, Migrations 001-007)"]
        Secrets["AWS Secrets Manager (DB Credentials and Rotation)"]
        KMS["AWS KMS (Encryption Keys)"]
        S3Docs["Amazon S3 Private Vault (edudrishti-prod-documents, SSE-S3 AES256)"]
    end

    subgraph Observability["Observability and Audit"]
        CW["Amazon CloudWatch Logs and Alarms"]
        XRay["AWS X-Ray Tracing"]
        CT["AWS CloudTrail"]
    end

    subgraph FutureExt["Future Low-Priority Extension (Not Implemented in Phase 1)"]
        NotifyFn["notification-dispatch-fn (Planned Phase 2+)"]
        SES["Amazon SES (Email Digests)"]
        SNS["Amazon SNS (Push Alerts)"]
    end

    User --> R53
    R53 --> CF
    ACM -.-> CF
    WAF --> CF
    CF -->|OAC GetObject| S3FE

    User -->|OIDC PKCE or IDP Auth| Cognito
    User -->|HTTPS Bearer JWT /api/v1| APIGW
    APIGW -.->|Validate JWKS| Cognito
    User -->|Presigned PUT and GET 300s| S3Docs

    APIGW --> AuthFn
    APIGW --> VaultFn
    APIGW --> GroupsFn
    APIGW --> MatchApiFn

    AuthFn -->|Cognito Admin APIs| Cognito
    VaultFn -->|Presign and HeadObject| S3Docs

    AuthFn --> Proxy
    VaultFn --> Proxy
    GroupsFn --> Proxy
    MatchApiFn --> Proxy

    MatchApiFn -->|PutEvents| EB
    EB -->|Rule Routing| SQS
    SQS -->|Batch Trigger| MatchWorker
    SQS -.->|After maxReceiveCount 3| DLQ
    MatchWorker --> Proxy

    Sched -->|Scheduled Trigger| MaintFn
    MaintFn --> Proxy
    MaintFn -->|Delete Expired Objects| S3Docs

    Proxy --> Aurora
    Secrets -->|DB Credentials| Proxy
    KMS -.-> Aurora
    KMS -.-> SQS
    KMS -.-> Secrets

    AuthFn -.-> CW
    VaultFn -.-> CW
    GroupsFn -.-> CW
    MatchApiFn -.-> CW
    MatchWorker -.-> CW
    MaintFn -.-> CW
    APIGW -.-> XRay
    S3Docs -.-> CT

    EB -.->|Future Rule| NotifyFn
    NotifyFn -.-> SES
    NotifyFn -.-> SNS
```

---

## Service Responsibility Matrix

| Service | Blueprint Identifier / Configuration | Primary Responsibility |
| :--- | :--- | :--- |
| **Amazon Route 53** | Custom domain A/AAAA alias records | Routes user traffic to CloudFront (SPA) and API Gateway custom domain (`/api/v1`). |
| **AWS Certificate Manager** | Edge certificate in `us-east-1` | Provides TLS 1.2+ certificates for CloudFront and regional API Gateway endpoints. |
| **AWS WAF** | Attached to CloudFront (and optionally API edge) | Rate-limiting and AWS Managed OWASP rules, closing the current absence of `express-rate-limit` in Express. |
| **Amazon CloudFront** | OAC + `ResponseHeadersPolicy` + `403/404 -> /index.html (200)` | Serves static Vite bundle from private S3, enforces security headers matching `vercel.json`, caches `/assets/*`. |
| **Amazon S3 (Frontend)** | `edudrishti-prod-frontend` (private, Block Public Access) | Stores compiled Vite `dist/` artifacts (`index.html`, `/assets/*`). Accessible only via CloudFront OAC. |
| **Amazon Cognito** | Pool `us-east-1_blt6qzv6M`, Client `4cef2pvemeh3a2i8dfcibadum9` | Issues OIDC PKCE and IDP RS256 tokens; admin-only user creation (`COGNITO_PROVISIONING_ENABLED`, no self-signup). |
| **API Gateway HTTP API** | `/api/v1` + Cognito JWT Authorizer | Terminates API HTTPS, performs edge JWT validation, throttles bursts, and routes paths to the 4 sync Lambdas. |
| **Sync Lambdas (4)** | `auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn` | Execute `/api/v1` Express routes, DB RBAC (`users.status = 'ACTIVE'`, `revoked_tokens`), S3 presigning, and event publishing. |
| **Amazon EventBridge** | Custom bus `edudrishti-bus` + EventBridge Scheduler | Decouples opportunity/profile mutations from match scoring and schedules periodic expiry/cleanup tasks. |
| **Amazon SQS + DLQ** | `edudrishti-matching-queue` + `edudrishti-matching-dlq` | Buffers matching jobs with retry (`maxReceiveCount: 3`) and isolates poison messages for inspection/replay. |
| **Async Lambdas (2)** | `peer-matching-worker-fn`, `maintenance-expiry-fn` | Runs `matchingEngine.ts` asynchronously into `matching_results`; runs periodic upload/opportunity/match expiry jobs. |
| **Amazon RDS Proxy** | VPC-internal proxy in 2 AZs | Pools connections across concurrent Lambda invocations, preventing Aurora `max_connections` exhaustion. |
| **Aurora PostgreSQL** | Serverless v2 (`0.5–4 ACU`), 2-AZ private subnets | Primary relational store preserving all `001`–`007` tables, FKs, `FOR UPDATE` locks, `audit_logs`, and `notifications`. |
| **AWS Secrets Manager** | Encrypted DB secret + automatic rotation | Stores Aurora master/app credentials consumed by RDS Proxy and migration tooling (zero hardcoded credentials). |
| **Amazon S3 (Documents)** | `edudrishti-prod-documents` (dev: `edudrishti-dev-documents-267191325747-us-east-1-an`) | Private binary vault for `pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/` accessed via 300s presigned URLs. |
| **AWS KMS** | Customer-managed / AWS-managed CMKs | Encrypts Aurora storage, SQS queues, Secrets Manager secrets, and CloudWatch Log Groups at rest. |
| **CloudWatch / X-Ray / CloudTrail** | Structured JSON logs + `requestId` + traces + control-plane audit | Centralizes redacted logs (`utils/logger.ts`), distributed traces across API Gateway/Lambda/RDS, and IAM/S3 API auditing. |
| **Future SNS / SES** | `notification-dispatch-fn` + Amazon SES + Amazon SNS | **Not implemented in Phase 1.** Planned Phase 2+ extension for `email_digest_enabled` email digests and mobile/web push. |

---

## Synchronous vs. Asynchronous Flow Breakdown

### 1. Synchronous User-Facing Flows

Synchronous paths require immediate request-response feedback in the browser and remain behind API Gateway HTTP API:

1. **SPA Delivery & Route Hydration:**
   - `Browser -> Route 53 -> CloudFront (OAC) -> S3 (edudrishti-prod-frontend)`.
   - Deep links (such as `/student/peer-connect` or `/admin/users`) hit S3 OAC, receive `403`/`404`, and CloudFront returns `/index.html` with HTTP `200` so React Router (`src/App.tsx`) resolves the route client-side.
2. **Authentication & Session Verification:**
   - **PKCE / Direct IDP:** `Browser -> Cognito (us-east-1_blt6qzv6M)` exchanges authorization code + PKCE verifier (or `USER_PASSWORD_AUTH` credentials) for `id_token`, `access_token`, and `refresh_token`.
   - **API Verification:** `Browser -> API Gateway (JWT Authorizer) -> auth-identity-fn (/api/v1/auth/me)`. `auth-identity-fn` validates token revocation (`revoked_tokens`), resolves the authoritative database user in Aurora via `cognito_sub` or `LOWER(email)` (with `cognito_sub` backfill), and enforces `status = 'ACTIVE'` and portal RBAC before returning workspace hydration permissions.
3. **Academic Vault & Direct S3 Upload/Download:**
   - **Upload Intent:** `Browser -> academics-vault-fn (POST /api/v1/files/presign-upload)` validates RBAC, group membership, `25 MB` max file size (`MAX_FILE_SIZE_BYTES`), and MIME type, inserts a `15m` row into `pending_upload_intents`, and returns a `300s` presigned `PutObjectCommand` URL (`ServerSideEncryption: 'AES256'`).
   - **Direct Binary Transfer:** `Browser -> S3 (edudrishti-prod-documents)` executes `XMLHttpRequest` `PUT` directly to S3 with progress tracking (`uploadFileToPresignedUrl`). No binary bytes pass through API Gateway or Lambda.
   - **Verification & Commit:** `Browser -> academics-vault-fn (POST /api/v1/files/confirm-upload)` runs `HeadObjectCommand` against S3 to verify existence, byte size, MIME type, and optional SHA-256 checksum, then atomically marks the intent `CONFIRMED` and creates the `documents` + category metadata rows inside an Aurora transaction.
   - **Download:** `Browser -> academics-vault-fn` verifies `assertCanViewFile` and returns a `300s` presigned `GetObjectCommand` URL (`ResponseContentDisposition: inline`) for direct S3 retrieval.
4. **Study Groups, Admin Management & Match Acceptance:**
   - `groups-collab-fn` and `auth-identity-fn` handle transactional CRUD, `group_join_requests`, `audit_logs`, and Cognito admin provisioning (`AdminCreateUser` / `AdminAddUserToGroup`).
   - `peer-matching-api-fn` handles synchronous match request submission (`POST /api/v1/peer/matches`), collaboration acceptance (`FOR UPDATE` capacity revalidation against `max_active_collaborations`), session scheduling, and collaboration feedback (`reliability_score`).

### 2. Asynchronous & Scheduled Flows

Workloads that do not need to block the HTTP response—or that currently cause latency spikes inside synchronous handlers—are decoupled onto EventBridge and SQS:

1. **Event-Driven Peer Matching (`EventBridge -> SQS -> peer-matching-worker-fn`):**
   - **Current Baseline:** `learningOpportunitiesService.ts` and `peerConnectService.ts` call `computeAndPersistOpportunityRecommendations` synchronously inside HTTP requests.
   - **Target AWS Flow:** When a student creates or updates a learning opportunity, peer profile, or availability slot, `peer-matching-api-fn` commits the state to Aurora PostgreSQL and emits a domain event (`LearningOpportunityPublished`, `PeerProfileUpdated`, `AvailabilityUpdated`) to **EventBridge (`edudrishti-bus`)**.
   - **Queueing & Execution:** EventBridge routes matching events to **SQS (`edudrishti-matching-queue`)**. `peer-matching-worker-fn` consumes batches, loads eligible candidates from Aurora via RDS Proxy, executes the pure TypeScript `matchingEngine.ts` (`25/20/15/15/10/5/5/5` weights, direct & reciprocal scoring), and performs idempotent upserts into `matching_results`.
   - **Failure Isolation:** Failed messages retry up to `maxReceiveCount: 3` before moving to `edudrishti-matching-dlq`, triggering a CloudWatch Alarm without impacting API availability.
2. **Scheduled Maintenance & Expiration (`EventBridge Scheduler -> maintenance-expiry-fn`):**
   - **Current Baseline:** `cleanupAbandonedUploads` (max 25 rows), `expireStaleOpportunities`, and `expireStalePendingMatchRequests` execute lazily during unrelated HTTP requests.
   - **Target AWS Flow:** EventBridge Scheduler triggers `maintenance-expiry-fn` on fixed intervals (e.g., every 15 minutes) to expire stale `pending_upload_intents`, delete orphaned S3 objects if present, mark expired `learning_opportunities`, and expire timed-out `peer_match_requests`.
3. **Notification Delivery (Phase 1 vs. Future Phase 2+):**
   - **Phase 1 (Active Behavior):** Notifications are written transactionally to PostgreSQL `notifications` with `dedup_key` idempotency (`ON CONFLICT DO NOTHING`) and surfaced to the frontend via REST pagination and `30,000 ms` polling in `src/context/AppContext.tsx`.
   - **Future Low-Priority Extension (Phase 2+):** `notification-dispatch-fn` can subscribe to `edudrishti-bus` events to dispatch **Amazon SES** emails (honoring `email_digest_enabled` on user profiles) and **Amazon SNS** push notifications without altering the synchronous API path.
