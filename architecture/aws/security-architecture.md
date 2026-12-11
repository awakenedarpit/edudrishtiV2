# EduDrishti AWS Security Architecture

> **Scope & Baseline:** This document defines the target defense-in-depth AWS security architecture for EduDrishti in `us-east-1`, grounded in the verified repository baseline (`React 19.3.1` + Vite frontend, `Express 5.3.0` `/api/v1` backend, PostgreSQL migrations `001`–`007`, Amazon Cognito User Pool `us-east-1_blt6qzv6M`, and S3 presigned document workflows). No AWS resources are provisioned by this blueprint.

---

## 1. Security Principles & Defense-in-Depth Overview

EduDrishti handles university academic materials, closed-portal student/admin identities, private study-group attachments, peer-matching profiles, and administrative audit trails. The target AWS architecture enforces **zero implicit trust** across five concentric layers:

1. **Edge & Transport Layer:** Amazon Route 53, AWS Certificate Manager (ACM TLSv1.2+), Amazon CloudFront with Origin Access Control (OAC), `ResponseHeadersPolicy`, and AWS WAFv2.
2. **API & Identity Perimeter:** Amazon API Gateway HTTP API with a Cognito JWT Authorizer validating `us-east-1_blt6qzv6M` tokens before compute invocation, paired with strict CORS origin allowlisting.
3. **Compute & Application Authorization Layer:** Six modular AWS Lambda functions with per-function least-privilege IAM execution roles, defense-in-depth JWT verification, PostgreSQL-authoritative RBAC (`SUPER_ADMIN`, `ADMIN`, `STUDENT`), `revoked_tokens` enforcement, and `blockPublicRegistration` (`403 PUBLIC_REGISTRATION_DISABLED`).
4. **Storage & Event Layer:** Private S3 buckets (`edudrishti-prod-frontend`, `edudrishti-prod-documents`) with `BlockPublicAccess`, `BucketOwnerEnforced`, `AES256` server-side encryption, 300-second presigned URLs, `HeadObject` + SHA-256 confirmation, and KMS-encrypted EventBridge/SQS messaging.
5. **Data, Secrets & Audit Layer:** Amazon Aurora PostgreSQL Serverless v2 in isolated 2-AZ private VPC subnets behind RDS Proxy, AWS Secrets Manager automatic credential rotation, TLSv1.2+ with RDS CA verification, immutable `audit_logs`, structured JSON CloudWatch Logs with redaction, and AWS CloudTrail.

### Mermaid Diagram #7: Security and Monitoring Architecture

```mermaid
flowchart TD
    Client["Student or Admin Browser (React 19 SPA)"]

    subgraph EdgeLayer["Edge and Perimeter Security (us-east-1)"]
        R53["Route 53 DNS + ACM TLSv1.2+"]
        WAF["AWS WAFv2 (OWASP Managed Rules + IP Rate Limit)"]
        CF["CloudFront Distribution (OAC + ResponseHeadersPolicy)"]
        S3FE["S3 Frontend Bucket edudrishti-prod-frontend (Private)"]
        Cognito["Amazon Cognito User Pool us-east-1_blt6qzv6M (PKCE / JWKS)"]
    end

    subgraph ApiCompute["API Gateway and Least-Privilege Lambdas"]
        APIGW["API Gateway HTTP API /api/v1 (Cognito JWT Authorizer + Throttling)"]
        AuthFn["auth-identity-fn (Cognito Admin Role)"]
        VaultFn["academics-vault-fn (4-Prefix S3 Role)"]
        GroupsFn["groups-collab-fn (DB-Only Role)"]
        PeerApiFn["peer-matching-api-fn (EventBridge PutEvents Role)"]
        WorkerFn["peer-matching-worker-fn (SQS Consumer Role)"]
        MaintFn["maintenance-expiry-fn (Scheduler Expiry Role)"]
    end

    subgraph AsyncStorage["Async Bus and Private Document Vault"]
        EB["EventBridge edudrishti-bus"]
        SQS["SQS edudrishti-matching-queue + DLQ (KMS Encrypted)"]
        S3Docs["S3 Documents Bucket edudrishti-prod-documents (Block Public Access + AES256)"]
    end

    subgraph DataSecrets["Isolated VPC Data Layer (2-AZ Private Subnets)"]
        Proxy["RDS Proxy (TLS + IAM/Secrets Auth)"]
        Aurora["Aurora PostgreSQL Serverless v2 (KMS Encrypted Storage)"]
        Secrets["AWS Secrets Manager (Auto-Rotated DB Credentials)"]
        KMS["AWS KMS (Customer/AWS Managed Keys)"]
    end

    subgraph AuditMonitor["Observability, Audit and Governance"]
        CW["CloudWatch Logs, Alarms and AWS X-Ray (JSON Redaction + requestId)"]
        CT["AWS CloudTrail (IAM, S3, Secrets, KMS Control-Plane Audit)"]
        AuditTbl["PostgreSQL audit_logs and revoked_tokens"]
    end

    Client -->|"HTTPS TLSv1.2+"| R53
    R53 --> WAF
    WAF --> CF
    CF -->|"OAC Signed Fetch"| S3FE
    Client <-->|"OIDC PKCE + USER_PASSWORD_AUTH"| Cognito
    Client -->|"Bearer JWT + CORS"| APIGW
    APIGW -->|"JWKS Check"| Cognito

    APIGW --> AuthFn
    APIGW --> VaultFn
    APIGW --> GroupsFn
    APIGW --> PeerApiFn

    AuthFn -->|"AdminCreateUser / Group Sync"| Cognito
    VaultFn -->|"300s Presigned PUT/GET + HeadObject"| S3Docs
    Client -->|"Direct XHR PUT (AES256) / GET"| S3Docs
    PeerApiFn -->|"events:PutEvents"| EB
    EB --> SQS
    SQS --> WorkerFn

    AuthFn --> Proxy
    VaultFn --> Proxy
    GroupsFn --> Proxy
    PeerApiFn --> Proxy
    WorkerFn --> Proxy
    MaintFn --> Proxy

    Proxy --> Aurora
    Proxy --> Secrets
    Secrets --> KMS
    Aurora --> KMS
    SQS --> KMS

    AuthFn --> AuditTbl
    AuthFn --> CW
    VaultFn --> CW
    GroupsFn --> CW
    PeerApiFn --> CW
    WorkerFn --> CW
    MaintFn --> CW
    CW --> KMS
    APIGW --> CT
    Cognito --> CT
    S3Docs --> CT
    Secrets --> CT
```

---

## 2. Edge, Transport & API Layer Security

### 2.1 Route 53, ACM & CloudFront OAC
- **DNS & TLS:** Custom domain DNS hosted in Amazon Route 53 resolves to CloudFront and API Gateway custom endpoints using **AWS Certificate Manager (ACM)** certificates in `us-east-1` with minimum security policy **`TLSv1.2_2021`** (rejecting TLS 1.0/1.1 and weak ciphers).
- **Origin Access Control (OAC):** `edudrishti-prod-frontend` has S3 `BlockPublicAccess` enabled (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`) and `BucketOwnerEnforced`. Its bucket policy grants `s3:GetObject` exclusively to the CloudFront service principal (`cloudfront.amazonaws.com`) conditioned on `AWS:SourceArn` matching the distribution ARN.
- **SPA Routing Security:** Custom error responses map `403` and `404` from S3 to `/index.html` (`HTTP 200`) so private bucket structure is never exposed via S3 XML error payloads.

### 2.2 CloudFront `ResponseHeadersPolicy` (Hardening `vercel.json`)
The current repository defines browser security headers in `vercel.json` (plus `helmet` `9.0.0` in `backend/src/app.ts`). In AWS, CloudFront enforces these headers at the edge on every frontend response:

| Header | `vercel.json` Baseline | Target AWS CloudFront `ResponseHeadersPolicy` | Security Purpose |
| :--- | :--- | :--- | :--- |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | `max-age=31536000; includeSubDomains; preload` | Forces HTTPS across subdomains and prevents protocol downgrade. |
| `X-Content-Type-Options` | `nosniff` | `nosniff` | Prevents MIME-type sniffing on HTML/JS/CSS assets. |
| `X-Frame-Options` | `DENY` | `DENY` | Blocks clickjacking via `<iframe>` embedding. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | `strict-origin-when-cross-origin` | Prevents leaking query parameters or OIDC callback fragments cross-origin. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | `camera=(), microphone=(), geolocation=()` | Disables unused browser hardware APIs. |
| `Content-Security-Policy` | *Not present in `vercel.json`* | Explicit CSP restricting `default-src 'self'`, `script-src 'self'`, `connect-src 'self' https://cognito-idp.us-east-1.amazonaws.com <cognito-domain> <api-gateway-origin> https://edudrishti-prod-documents.s3.us-east-1.amazonaws.com`, `frame-ancestors 'none'`, `object-src 'none'` | Mitigates XSS impact and prevents unauthorized exfiltration targets (closing current `vercel.json` CSP gap). |

### 2.3 AWS WAFv2 & API Rate Limiting (Closing Current `express-rate-limit` Gap)
Inspection of `backend/package.json` and `backend/src/app.ts` shows **no rate-limiting middleware** (`express-rate-limit` is absent) beyond `express.json({ limit: '1mb' })`. To close this gap without adding fragile in-memory Express counters across stateless Lambdas:
- **AWS WAFv2 on CloudFront:**
  - **IP Rate-Based Rule:** Throttles burst requests per client IP (stricter thresholds on `/api/v1/auth/*` login/password-reset paths if routed through CloudFront, or via API Gateway route throttling).
  - **AWS Managed Rule Groups:** `AWSManagedRulesCommonRuleSet` (OWASP Top 10 XSS/SQLi/header anomalies), `AWSManagedRulesKnownBadInputsRuleSet`, and `AWSManagedRulesAmazonIpReputationList`.
- **API Gateway HTTP API Native Throttling:** Configures stage and per-route `ThrottlingRateLimit` and `ThrottlingBurstLimit` (e.g., tighter limits on `POST /api/v1/auth/local-login`, `POST /api/v1/files/upload-url`, and `POST /api/v1/learning-opportunities` to prevent presigned-URL spam and matching queue flooding).
- **Optional CloudFront-Fronted API Pattern:** If WAFv2 inspection is required on `/api/v1/*` directly (since WAFv2 attaches natively to CloudFront, REST API, and ALB rather than HTTP API directly), route `/api/v1/*` through a second CloudFront behavior with an injected secret origin header verified by API Gateway/Lambda, or upgrade API Gateway to REST API where WAF compliance is mandatory.

### 2.4 API Gateway Cognito JWT Authorizer & Backend Defense-in-Depth
- **Gateway Authorizer:** API Gateway HTTP API verifies Cognito JWT RS256 signatures against `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M/.well-known/jwks.json`, `iss`, `exp`, and `aud`/`client_id` (`4cef2pvemeh3a2i8dfcibadum9`) before invoking protected Lambdas. Public `GET /api/v1/health` and closed-registration reject routes (`POST /api/v1/register`, `POST /api/v1/signup`) remain unauthenticated (with `register`/`signup` immediately returning `403 PUBLIC_REGISTRATION_DISABLED`).
- **Lambda Verification Preserved (`backend/src/middleware/auth.ts`):** Even behind API Gateway's authorizer, Lambdas MUST continue running `authenticateRequest` / `verifyJwtToken` because API Gateway's stateless JWT check cannot query PostgreSQL for:
  1. `revoked_tokens` (`isTokenRevoked` checking `jti:` or `sha256:` before `expires_at_ms`).
  2. Authoritative `users` row lookup (`cognito_sub = $1 OR id = $1` or `LOWER(email)` with `cognito_sub` backfill).
  3. Account suspension (`status = 'ACTIVE'`, rejecting `INACTIVE`/`SUSPENDED` immediately even if Cognito access token hasn't expired).
  4. Authoritative DB `role` (`SUPER_ADMIN`, `ADMIN`, `STUDENT`) and granular `permissions` (`manage_students`, `manage_admins`, `manage_pyqs`, `manage_resources`, `manage_academics`, `view_audit_logs`), guaranteeing **zero trust in frontend or token role claims**.
- **Retiring `LOCAL_JWT_SECRET` in Production:** Currently `backend/src/config/env.ts` allows `LOCAL_JWT_SECRET` (with a random fallback) and `auth.ts` accepts `HS256` tokens with `iss='edudrishti-local'` for `/api/v1/auth/local-login`. In production AWS, `/api/v1/auth/local-login` and `HS256` verification MUST be disabled or gated strictly to non-production local environments (`NODE_ENV !== 'production'`), enforcing Cognito RS256 tokens exclusively.

---

## 3. IAM Least Privilege & Modular Lambda Roles

Every Lambda function runs under its own dedicated IAM execution role. **No function receives `AdministratorAccess`, `AmazonS3FullAccess`, `AmazonCognitoPowerUser`, or wildcard `*` resource permissions.** All roles share only scoped `logs:CreateLogStream` and `logs:PutLogEvents` on their specific `/aws/lambda/<function-name>` CloudWatch Log Group, VPC ENI permissions (`ec2:CreateNetworkInterface`, `ec2:DescribeNetworkInterfaces`, `ec2:DeleteNetworkInterface`) for VPC-attached DB access, `xray:PutTraceSegments`/`xray:PutTelemetryRecords`, and `secretsmanager:GetSecretValue` + `kms:Decrypt` scoped strictly to the single Aurora DB secret ARN.

| Lambda Function | Owned Routes / Triggers | Scoped Service Permissions (Least Privilege) | Explicitly Denied / Excluded |
| :--- | :--- | :--- | :--- |
| **`auth-identity-fn`** | `/health`, `/auth/*`, `/users/me`, `/admin/admins`, `/admin/students`, `/admin/audit-logs` | `cognito-idp:AdminCreateUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminDisableUser`, `AdminEnableUser` scoped strictly to `arn:aws:cognito-idp:us-east-1:<acct>:userpool/us-east-1_blt6qzv6M`. | No S3 bucket access, no `events:PutEvents`, no SQS access, no `DeleteUserPool`. |
| **`academics-vault-fn`** | `/academics/*`, `/subjects/*`, `/pyqs/*`, `/resources/*`, `/notes-pool/*`, `/files/*` | S3 policy modeled directly on `docs/aws-s3-iam-policy.example.json`: `s3:ListBucket` on `arn:aws:s3:::edudrishti-prod-documents` with `StringLike` `s3:prefix` limited to `pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`; plus `s3:PutObject`, `s3:GetObject`, `s3:HeadObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` on those 4 prefix ARNs (plus `collaboration-attachments/*` only if activated in Phase 2+). | No Cognito Admin actions, no access to `edudrishti-prod-frontend`, no EventBridge/SQS. |
| **`groups-collab-fn`** | `/groups/*`, `/study-groups/*`, `/dashboard/*` | VPC ENI + Secrets Manager DB secret read + CloudWatch Logs/X-Ray only. | No S3, no Cognito Admin, no EventBridge, no SQS. |
| **`peer-matching-api-fn`** | `/learning-opportunities/*`, `/peer/*`, `/tutors*`, `/matching/*`, `/notifications/*` | `events:PutEvents` scoped strictly to `arn:aws:events:us-east-1:<acct>:event-bus/edudrishti-bus` (plus DB/VPC/Logs). | No S3, no Cognito Admin, no SQS read/delete. |
| **`peer-matching-worker-fn`** | SQS trigger from `edudrishti-matching-queue` | `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:GetQueueAttributes`, `sqs:ChangeMessageVisibility` scoped strictly to `edudrishti-matching-queue` ARN + `kms:Decrypt` on SQS KMS key. | No S3, no Cognito Admin, no `events:PutEvents` (prevents recursive event loops). |
| **`maintenance-expiry-fn`** | EventBridge Scheduler cron trigger | DB/VPC/Logs + scoped `s3:DeleteObject` / `s3:AbortMultipartUpload` on the 4 document vault prefixes if orphan cleanup extends beyond DB `pending_upload_intents`. Invoked solely by `scheduler.amazonaws.com` with `AWS:SourceArn`. | No Cognito Admin, no SQS, no public API Gateway invoke permission. |

> **Credential Handling Note:** `backend/src/services/s3Service.ts` (`hasAwsCredentials()`) already detects `AWS_EXECUTION_ENV` / IAM execution role credentials automatically. In AWS Lambda, static `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` environment variables MUST NOT be set; all SDK v3 clients (`@aws-sdk/client-s3`, `@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-eventbridge`) obtain ephemeral STS credentials from the Lambda execution role.

---

## 4. Storage, Network, Data & Secrets Protection

### 4.1 Private S3 Vault Controls (`edudrishti-prod-documents`)
- **Zero Public Access:** `BlockAllPublicAccess = true`, `BucketOwnerEnforced` (ACLs disabled), and bucket policy explicitly denying any request where `aws:SecureTransport == "false"`.
- **Upload Validation (`filesService.ts` & `s3Service.ts`):**
  - Authorization & study-group membership checked **before** issuing a `300s` presigned `PutObjectCommand`.
  - Enforces `MAX_FILE_SIZE_BYTES` (`25 MB`) and strict MIME allowlists (PDF-only for `pyqs`; 9 allowed document/image MIME types for other categories).
  - UUID-prefixed sanitized object keys under the 4 active prefixes prevent path traversal and filename collisions.
  - `pending_upload_intents` (`15m` TTL) tracks in-flight uploads; `confirmUpload` runs `HeadObjectCommand` to verify S3 object existence, byte size, MIME type, and optional WebCrypto SHA-256 checksum, **deleting the S3 object immediately** and marking the intent `FAILED` if verification mismatches.
  - `docs/aws-s3-lifecycle.example.json` aborts incomplete multipart uploads after 7 days.
- **CORS Hardening (`docs/aws-s3-cors.example.json`):** Restricts `AllowedMethods` to `PUT`, `GET`, `HEAD`, exposes `ETag` and `x-amz-checksum-sha256`, and in production MUST replace the placeholder `https://<your-vercel-app>.vercel.app` origin strictly with the production CloudFront origin(s).

### 4.2 VPC Network Isolation & Security Groups
- **No Public Database Endpoint:** Aurora PostgreSQL Serverless v2 cluster and RDS Proxy reside inside **isolated private subnets across 2 Availability Zones** (`us-east-1a`, `us-east-1b`) with no route to an Internet Gateway.
- **Security Group Chaining:**
  - `sg-aurora-db`: Inbound TCP `5432` **only** from `sg-rds-proxy` (and an ephemeral CI/bastion migration SG exclusively for `backend/src/db/migrate.ts` using unpooled connections). Outbound none required.
  - `sg-rds-proxy`: Inbound TCP `5432` **only** from `sg-lambda-vpc`. Outbound TCP `5432` **only** to `sg-aurora-db`.
  - `sg-lambda-vpc`: No inbound rules. Outbound TCP `5432` to `sg-rds-proxy`, TCP `443` via **Gateway VPC Endpoint for S3** (zero NAT charge) and NAT Gateway / Interface Endpoints for Cognito JWKS, Secrets Manager, and EventBridge.

### 4.3 Secrets Management & Encryption at Rest / In Transit
- **AWS Secrets Manager Rotation:** Aurora master and application database credentials live in Secrets Manager with automatic rotation enabled (e.g., every 30 days) via a Lambda rotation function. RDS Proxy pulls credentials directly from Secrets Manager, or Lambdas fetch and cache the secret per execution environment (`secretsmanager:GetSecretValue`) rather than embedding static `DATABASE_URL` credentials in CloudFormation/Terraform state or Lambda env vars.
- **AWS KMS Encryption at Rest:**
  - **Aurora PostgreSQL:** Encrypted at rest using KMS (data volumes, automated backups, snapshots, and read replicas).
  - **SQS (`edudrishti-matching-queue` + `edudrishti-matching-dlq`):** Server-side encryption enabled with KMS (`KmsMasterKeyId`).
  - **Secrets Manager & CloudWatch Logs:** Encrypted with KMS CMK/AWS-managed keys.
  - **S3 Documents (`edudrishti-prod-documents`):** Uses **SSE-S3 (`AES256`)** as currently coded in `s3Service.ts` (`ServerSideEncryption: 'AES256'`) and `src/services/apiClient.ts` (`x-amz-server-side-encryption: AES256`). If institutional policy requires customer-managed key audit logs per object decrypt, upgrade `s3Service.ts` and `apiClient.ts` to **SSE-KMS (`aws:kms`)** with a KMS key policy scoped to `academics-vault-fn` and presigned uploaders.
- **TLS in Transit (`backend/src/db/pool.ts` Upgrade):** Currently `resolveSslOption()` in `backend/src/db/pool.ts` returns `{ rejectUnauthorized: false }` for non-local PostgreSQL hosts. For AWS Aurora / RDS Proxy, **this MUST be upgraded to `{ rejectUnauthorized: true, ca: fs.readFileSync(...) }`** bundled with the AWS RDS global/regional CA certificate bundle (`rds-ca-rsa2048-g1` / `global-bundle.pem`), paired with `rds.force_ssl = 1` on the Aurora cluster parameter group and `RequireTLS = true` on RDS Proxy.

---

## 5. Auditability, Logging & Monitoring

1. **Immutable Application Audit Trail (`audit_logs`):**
   - `backend/src/services/common.ts` (`writeAuditLog`) records `actor_id`, `actor_name`, `actor_role`, `action`, `target`, `category`, and JSONB `metadata` into PostgreSQL `audit_logs` (`001_initial_schema.sql`).
   - Read access is restricted via `/api/v1/admin/audit-logs` behind `requirePermission('view_audit_logs')`. To harden immutability, revoke `UPDATE`/`DELETE` privileges on `audit_logs` from the runtime application DB role.
2. **Structured CloudWatch Logs & Redaction (`backend/src/utils/logger.ts`):**
   - `AppLogger` emits single-line JSON (`timestamp`, `level`, `event`, `message`, `actorId`, `actorRole`, `method`, `path`, `statusCode`, `durationMs`, `ip`, `meta`).
   - `SENSITIVE_KEY_PATTERN` and `sanitizeString()` automatically redact keys matching `password|passcode|secret|token|authorization|cookie|hash|credential|database_url|connectionstring|private_key|access_key`, `Bearer <jwt>` headers, and `postgresql://...` URIs.
   - `DEBUG` logs are suppressed when `IS_PRODUCTION` is true.
   - **Required Enhancement:** `LogContext.requestId` exists in `logger.ts` (`line 14`) but is not yet populated by `requestLoggerMiddleware`. In Lambda, inject `context.awsRequestId` and API Gateway `requestContext.requestId` (plus `_X_AMZN_TRACE_ID` for **AWS X-Ray** correlation) into every log line.
3. **AWS CloudTrail:**
   - Multi-region trail delivering management events (IAM role updates, Cognito `AdminCreateUser`/`AdminDisableUser`, Secrets Manager rotations/reads, KMS key policy changes, API Gateway stage updates) and optional S3 data events (`PutObject`/`GetObject`/`DeleteObject` on `edudrishti-prod-documents`) into an immutable, KMS-encrypted S3 audit bucket with log-file integrity validation enabled.
4. **CloudWatch Alarms:**
   - Alert on: `edudrishti-matching-dlq` `ApproximateNumberOfMessagesVisible > 0`, Lambda `Errors` / `Throttles`, API Gateway `5XXError` spikes, RDS Proxy `DatabaseConnectionsBorrowLatency`, Aurora `CPUUtilization` / ACU ceiling hits, and WAF `BlockedRequests` surges.

---

## 6. Threat & Risk Mitigation Matrix

| Threat / Vulnerability | Current Repo State (`#206`) | Target AWS Mitigation | Residual Risk / Follow-Up |
| :--- | :--- | :--- | :--- |
| **Token Replay / Post-Logout Reuse** | `revoked_tokens` checks `jti:` / `sha256:` on logout (`auth.ts`, `authService.ts`); Cognito tokens remain valid at gateway until `exp` without DB check. | API Gateway Cognito JWT Authorizer verifies signature/expiry; Lambda `auth.ts` continues enforcing `revoked_tokens` and `status = 'ACTIVE'` on every request; TLSv1.2+ prevents sniffing. | `maintenance-expiry-fn` must periodically purge expired rows from `revoked_tokens` (`idx_revoked_tokens_expires_at`). |
| **Privilege Escalation / Forged Role Claims** | Frontend checks routes via `App.tsx`, while backend `auth.ts` ignores token role claims and queries `users` table; `register`/`signup` return `403`. | Retain zero-trust DB lookup (`cognito_sub` / `LOWER(email)`), `requireRole`, `requirePermission`, and `blockPublicRegistration`; isolate `cognito-idp:Admin*` permissions strictly to `auth-identity-fn`. | Verify Cognito User Pool self-registration is disabled in AWS Console (unverified in repo). |
| **Brute-Force / API Flood / DoS** | `express-rate-limit` is absent; only `express.json({ limit: '1mb' })` exists (`app.ts`). | AWS WAFv2 IP rate-based rules + AWS Managed Rules + API Gateway route-level burst/rate throttling + `1mb` JSON body cap. | Tune rate thresholds on `/auth/*` and `/files/upload-url` during load testing. |
| **Stale Match & Double-Booking Races** | `FOR UPDATE` row locks in `peerConnectService.ts` / `collaborationService.ts` prevent concurrent over-capacity acceptance. | Preserve PostgreSQL `FOR UPDATE` locks and revalidation of opportunity `status`, `max_active_collaborations`, and `peer_blocks` inside `POST /peer/matches` even when recommendations are computed asynchronously. | Eventual consistency window (seconds) between publish and worker completion handled gracefully by synchronous revalidation. |
| **CORS Abuse & Cross-Site Attacks** | `app.ts` uses `ALLOWED_ORIGINS` allowlist; `vercel.json` sets HSTS/X-Frame-Options/nosniff but lacks CSP; `docs/aws-s3-cors.example.json` has placeholder Vercel origin. | Narrow `ALLOWED_ORIGINS` and S3 CORS strictly to CloudFront domain(s); enforce `Content-Security-Policy` + `X-Frame-Options: DENY` via CloudFront `ResponseHeadersPolicy`. | Audit `ALLOWED_ORIGINS` before go-live to remove `localhost` origins in production. |
| **Malicious / Oversized File Uploads** | `25 MB` cap, category MIME whitelist, `15m` `pending_upload_intents`, `HeadObjectCommand` + optional SHA-256 check, auto-delete on mismatch (`filesService.ts`). | Keep full `HeadObject` + SHA-256 gate, enforce `AES256` bucket policy, 7-day multipart abort lifecycle, and least-privilege 4-prefix S3 IAM policy. | Consider adding asynchronous S3 malware scanning (e.g., GuardDuty Malware Protection for S3) in Phase 2+. |
| **Database TLS MitM** | `pool.ts` sets `ssl: { rejectUnauthorized: false }` for remote hosts. | Upgrade `pool.ts` to `rejectUnauthorized: true` with AWS RDS CA bundle + `rds.force_ssl = 1` + RDS Proxy `RequireTLS`. | Must update CA bundle before AWS RDS certificate expiry cycles. |
| **Credential Exposure in Logs / Env** | `logger.ts` redacts sensitive keys/URIs; `requestId` unused; `.env` stores DB URL. | Move DB creds to Secrets Manager with auto-rotation; wire `awsRequestId` / X-Ray trace IDs; disable `LOCAL_JWT_SECRET` HS256 fallback in production. | Rotate any developer credentials previously used during local/Neon setup before cutover. |
