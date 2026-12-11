# EduDrishti AWS Cost Considerations

> **Important Cost Disclaimer:** **No AWS service should be assumed permanently free.** Free-tier allowances (such as 12-month introductory offers or monthly request/GB thresholds) have strict usage caps, expiration terms, or associated infrastructure charges (data transfer, storage, KMS API calls, or VPC networking). Every cost dimension below reflects standard AWS `us-east-1` billing mechanics mapped to EduDrishti's verified architecture (`React 19` SPA, modular `Express`/Lambda `/api/v1` backend, PostgreSQL `001`–`007`, Cognito, S3, EventBridge/SQS). Exact monthly spend depends on active student/admin concurrency, document volume, and whether optional HA/perimeter services are enabled.

---

## 1. Service-by-Service Cost & Risk Analysis

### 1.1 Amazon Route 53
- **Why Needed:** Authoritative DNS resolution and alias records routing the custom EduDrishti domain to CloudFront and API Gateway endpoints.
- **Expected Usage:** 1 public hosted zone and low-to-moderate DNS query volume (hundreds of thousands to low millions of queries/month depending on TTL and campus user base).
- **Cost Drivers:** Fixed monthly fee per hosted zone, DNS queries per million (Alias queries to CloudFront/API Gateway are typically not billed per query, unlike standard records), and optional health checks.
- **Lower-Cost Alternatives:** Existing institutional DNS provider pointing CNAMEs to CloudFront/API Gateway (eliminating Route 53 hosted zone & health check fees), or omitting optional Route 53 health checks during pilot.
- **Recurring Cost Warnings:** Hosted zone fees and any configured Route 53 health checks accrue monthly regardless of traffic volume.

### 1.2 AWS Certificate Manager (ACM)
- **Why Needed:** Provisions and auto-renews TLSv1.2+ SSL/TLS certificates in `us-east-1` for CloudFront and API Gateway custom domains.
- **Expected Usage:** 1–2 public certificates covering the frontend and API subdomains.
- **Cost Drivers:** Public ACM certificates used with CloudFront and API Gateway carry **$0 certificate issuance fee**; costs arise only if Private CA (ACM PCA) were accidentally created (never needed here).
- **Lower-Cost Alternatives:** Public ACM certificates are already the lowest-cost standard option (avoid ACM Private CA completely).
- **Recurring Cost Warnings:** Do **not** provision an AWS Private Certificate Authority (ACM PCA), which carries a steep fixed monthly charge per CA even when idle; verify only **public** ACM certificates are used.

### 1.3 Amazon S3 — Frontend Hosting (`edudrishti-prod-frontend`)
- **Why Needed:** Stores the compiled static Vite bundle (`dist/`: `index.html`, hashed JS/CSS chunks, static assets) as a private origin behind CloudFront OAC.
- **Expected Usage:** Very small storage footprint (typically < 100 MB across a few retained release builds) and low origin-fetch `GET` volume because CloudFront caches `/assets/*` for 1 year (`max-age=31536000, immutable`).
- **Cost Drivers:** GB-month stored (`S3 Standard`), `PUT` requests during CI/CD deploys, and CloudFront origin-fetch `GET` requests for uncached `/index.html`.
- **Lower-Cost Alternatives:** Keep only the latest N release builds or clean stale hashed assets via lifecycle policy.
- **Recurring Cost Warnings:** Leaving historical deployment artifacts indefinitely or enabling S3 versioning without noncurrent-version expiration accumulates storage over time.

### 1.4 Amazon CloudFront
- **Why Needed:** Global/regional HTTPS CDN delivery, Origin Access Control (OAC) protection of `edudrishti-prod-frontend`, SPA `403/404 -> /index.html` fallback, `ResponseHeadersPolicy` enforcement, and `immutable` asset caching.
- **Expected Usage:** Moderate SPA page loads and static JS/CSS bundle transfers for campus students and admins.
- **Cost Drivers:** Outbound data transfer (GB out to internet), HTTPS request volume, CloudFront Functions / Lambda@Edge (avoided here by using native `ResponseHeadersPolicy` and custom error responses), and invalidations beyond monthly included quotas.
- **Lower-Cost Alternatives:** Configure Price Class 100 (North America/Europe) or regional edge matching target campus geography; invalidate only `/index.html` on deploy (not `/*`) because Vite hashes `/assets/*`.
- **Recurring Cost Warnings:** Invalidating `/*` on every CI/CD run or serving large documents through CloudFront without intentional caching rules drives unnecessary data-transfer and origin-fetch costs.

### 1.5 Amazon Cognito (`us-east-1_blt6qzv6M`)
- **Why Needed:** Existing identity provider powering OIDC Authorization Code + PKCE (`react-oidc-context`), `USER_PASSWORD_AUTH`, `NEW_PASSWORD_REQUIRED`, `ForgotPassword`, and admin user provisioning (`AdminCreateUser`, group sync).
- **Expected Usage:** Closed campus user base (students, admins, super admins; no public registration).
- **Cost Drivers:** Monthly Active Users (MAUs) above base included tier, Advanced Security Features (threat protection / compromised-credential detection, if enabled), and SMS-based MFA/OTP messages (if enabled).
- **Lower-Cost Alternatives:** Keep Cognito Essentials/Lite without paid Advanced Security add-ons during pilot, and use email-based OTP/TOTP apps instead of SMS MFA.
- **Recurring Cost Warnings:** Enabling Cognito Advanced Security Features or SMS MFA introduces significant per-MAU or per-SMS recurring fees; verify User Pool feature tier in AWS Console (not visible from repo).

### 1.6 Amazon API Gateway (HTTP API)
- **Why Needed:** Terminates HTTPS for `/api/v1/*`, validates Cognito JWTs at the edge via JWT Authorizer, enforces burst/rate throttling, and routes requests to the 4 synchronous Lambda functions.
- **Expected Usage:** Workspace hydration bursts (`Promise.all` across academics, PYQs, resources, notes, groups, tutors), CRUD actions, and **30-second frontend polling** of `GET /api/v1/notifications/unread-count` (`src/context/AppContext.tsx`).
- **Cost Drivers:** Total HTTP API requests (per million requests) and response payload data transfer. HTTP APIs are substantially cheaper per million requests than API Gateway REST APIs.
- **Lower-Cost Alternatives:** Keep HTTP API (rather than REST API unless private endpoints/WAF direct attachment are required); increase frontend notification polling interval from `30s` to `60s–120s` (or pause aggressively on background tabs—`visibilitychange` is already present) to cut steady-state request volume.
- **Recurring Cost Warnings:** Background 30-second polling from many concurrently open student browser tabs generates constant baseline API Gateway + Lambda invocation volume even when users are idle.

### 1.7 AWS Lambda (6 Modular Functions)
- **Why Needed:** Serverless compute for `auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn`, `peer-matching-worker-fn`, and `maintenance-expiry-fn`.
- **Expected Usage:** Burst-oriented campus traffic (class/exam peaks, upload confirmations, matching recomputations) and periodic scheduled maintenance.
- **Cost Drivers:** Request count, execution duration (GB-seconds based on configured memory: e.g., 256–512 MB), **VPC cold-start/DB query wait time**, and Provisioned Concurrency (if enabled).
- **Lower-Cost Alternatives:** Avoid Provisioned Concurrency during pilot; use ARM64 (`Graviton2`) runtimes for better price-performance; right-size memory (e.g., `256 MB` for `auth-identity-fn`, `512 MB` for `peer-matching-worker-fn`); keep polling intervals conservative.
- **Recurring Cost Warnings:** Enabling **Provisioned Concurrency** turns serverless pay-per-use Lambda into a 24/7 fixed hourly compute bill; slow DB connection setup or synchronous external calls directly inflate GB-second duration charges.

### 1.8 Amazon Aurora PostgreSQL Serverless v2
- **Why Needed:** Managed, Multi-AZ-capable PostgreSQL engine preserving all `001`–`007` schemas, foreign keys, `FOR UPDATE` row locks, transactions, and complex peer-matching SQL without redesigning to NoSQL.
- **Expected Usage:** Relational metadata, matching results, notifications, collaboration sessions, and audit logs (`0.5–4 ACU` scaling profile).
- **Cost Drivers:** **ACU-hours (`0.5 ACU` minimum floor billed 24/7 unless auto-paused)**, storage GB-month + I/O (Standard vs I/O-Optimized), backup storage exceeding 100% of DB size, and cross-AZ/snapshot replication.
- **Lower-Cost Alternatives:**
  - **Neon PostgreSQL** (already wired via `DATABASE_URL` / `DATABASE_URL_UNPOOLED` in `backend/src/config/env.ts`) with scale-to-zero for pilot/staging.
  - **Amazon RDS PostgreSQL Single-AZ (`db.t4g.micro` or `db.t4g.small`)** for predictable low-traffic workloads where Serverless v2's `0.5 ACU` floor exceeds a small fixed instance cost.
  - **Aurora Serverless v2 Auto-Pause (`0 ACU` minimum)** for non-production/staging environments (accepting multi-second wake latency on first query).
- **Recurring Cost Warnings:** **CRITICAL:** Aurora Serverless v2 with a `0.5 ACU` minimum **never scales to zero**—it bills `0.5 ACU` every hour of the month (730 hours/month) even with zero active users. Add I/O charges (on Aurora Standard) or higher storage rates (on Aurora I/O-Optimized) and backup retention overages.

### 1.9 Amazon RDS Proxy
- **Why Needed:** Pools and multiplexes PostgreSQL connections across concurrent Lambda execution environments so connection bursts do not exhaust Aurora `max_connections` (`pool.ts` currently uses `max: 10`).
- **Expected Usage:** Sits in front of Aurora PostgreSQL in private 2-AZ subnets for all 6 Lambda functions.
- **Cost Drivers:** **Billed hourly per vCPU of the underlying Aurora/RDS target capacity (with a minimum vCPU floor per proxy)**, 24/7 regardless of query volume.
- **Lower-Cost Alternatives:** In Pilot / Low-Traffic setups: omit RDS Proxy and connect Lambdas directly to **Neon `-pooler`** (PgBouncer built in) or to RDS `t4g` / Aurora with tuned `pg.Pool` `max: 1–2` per Lambda + Lambda reserved concurrency caps.
- **Recurring Cost Warnings:** **CRITICAL:** RDS Proxy carries an **always-on minimum hourly charge** even when idle at night or during semester breaks, making it disproportionately expensive relative to traffic in low-volume pilots.

### 1.10 AWS Secrets Manager
- **Why Needed:** Stores Aurora PostgreSQL credentials securely with automatic rotation and integrates natively with RDS Proxy so DB passwords never sit in Lambda env vars or Git.
- **Expected Usage:** 1–2 secrets (DB credentials, optional internal config) fetched on Lambda cold starts and cached in memory, plus automated rotation invocations.
- **Cost Drivers:** **Fixed monthly fee per secret** + per-10,000 API calls (`GetSecretValue`).
- **Lower-Cost Alternatives:** Cache secrets in Lambda global scope (reduces API calls dramatically), use RDS IAM Database Authentication (where supported, eliminating DB password secret storage for runtime Lambdas), or consolidate non-DB config into AWS Systems Manager Parameter Store (Standard parameters).
- **Recurring Cost Warnings:** Every separate secret stored in Secrets Manager accrues a fixed monthly charge even if never read; fetching secrets inside every request handler instead of caching at module init multiplies API call costs.

### 1.11 AWS KMS
- **Why Needed:** Encrypts Aurora storage/backups, SQS (`edudrishti-matching-queue` & DLQ), Secrets Manager, CloudWatch Log Groups, and optionally S3 documents (`SSE-KMS`).
- **Expected Usage:** Transparent envelope encryption for Aurora/Secrets/CloudWatch + per-message encryption/decryption for SQS (and S3 if upgraded from `AES256`).
- **Cost Drivers:** **Fixed monthly fee per Customer-Managed Key (CMK)** + per-10,000 KMS API requests (`GenerateDataKey`, `Decrypt`).
- **Lower-Cost Alternatives:** Use **AWS-managed keys** (`aws/rds`, `aws/sqs`, `aws/secretsmanager`) where custom key policies/cross-account sharing aren't required, and retain **SSE-S3 (`AES256`)** on `edudrishti-prod-documents` (already implemented in `s3Service.ts`) instead of SSE-KMS unless compliance mandates CMK audit trails; enable S3 Bucket Keys if SSE-KMS is adopted.
- **Recurring Cost Warnings:** Creating multiple CMKs (one per service/environment) adds fixed monthly key fees, and per-object SSE-KMS without S3 Bucket Keys increases KMS API call charges during bulk document reads/writes.

### 1.12 Amazon S3 — Documents Vault (`edudrishti-prod-documents`)
- **Why Needed:** Private object storage for PYQs, study resources, notes pool items, and study-group attachments (`<= 25 MB` per upload, 4 active prefixes).
- **Expected Usage:** Grow-over-time academic PDFs/docs/images uploaded directly via 300s presigned `PUT` and downloaded via 300s presigned `GET` (`inline`).
- **Cost Drivers:** Total GB stored, `PUT`/`GET`/`HEAD` requests (`confirmUpload` executes `HeadObjectCommand` per file), and **S3 outbound data transfer to the internet** when students download PDFs directly via presigned S3 URLs.
- **Lower-Cost Alternatives:** Enforce `docs/aws-s3-lifecycle.example.json` (7-day abort incomplete multipart uploads—already templated), transition archival PYQs older than 1–2 years to S3 Standard-IA / Intelligent-Tiering, and keep the 25 MB cap enforced in `filesService.ts`.
- **Recurring Cost Warnings:** Heavy PDF download traffic directly from S3 incurs standard AWS outbound data transfer rates per GB; uncleaned orphaned uploads (if `maintenance-expiry-fn` or 7-day multipart abort is omitted) waste storage.

### 1.13 Amazon EventBridge (Event Bus + Scheduler)
- **Why Needed:** Custom bus `edudrishti-bus` decouples `LearningOpportunityPublished`, `PeerProfileUpdated`, and `AvailabilityUpdated` from HTTP requests; EventBridge Scheduler triggers `maintenance-expiry-fn` (`cleanupAbandonedUploads`, `expireStaleOpportunities`, `expireStalePendingMatchRequests`).
- **Expected Usage:** Low-to-moderate domain events per student profile/opportunity edit + periodic cron schedules (e.g., every 15 minutes or hourly).
- **Cost Drivers:** Custom events published (`PutEvents` per million) and EventBridge Scheduler invocations per million.
- **Lower-Cost Alternatives:** Coalesce or debounce rapid profile updates on the backend before publishing, and run `maintenance-expiry-fn` hourly instead of every minute.
- **Recurring Cost Warnings:** Overly aggressive scheduler frequencies (e.g., every 1 minute) or noisy duplicate events multiply downstream SQS and Lambda database-wakeups.

### 1.14 Amazon SQS (`edudrishti-matching-queue` + `edudrishti-matching-dlq`)
- **Why Needed:** Buffers matching jobs, smooths traffic spikes, enforces `maxReceiveCount: 3` retries, and isolates poison messages into `edudrishti-matching-dlq`.
- **Expected Usage:** Proportional to published opportunities and profile/availability changes.
- **Cost Drivers:** SQS API requests (`SendMessage`, `ReceiveMessage`, `DeleteMessage`, including empty long-polling receives—which Lambda event-source mapping performs continuously under the hood).
- **Lower-Cost Alternatives:** Standard SQS queues (used here instead of higher-cost FIFO queues because `matching_results` upserts are idempotent via `ON CONFLICT`); keep batch size tuned (e.g., 5–10 messages) to reduce Lambda invocations.
- **Recurring Cost Warnings:** Misconfigured short-polling or tight retry loops on failing messages (without `maxReceiveCount: 3` DLQ cutoff) cause runaway SQS and Lambda costs.

### 1.15 Amazon CloudWatch (Logs, Metrics, Alarms & AWS X-Ray)
- **Why Needed:** Captures structured JSON logs (`backend/src/utils/logger.ts`), custom alarms (DLQ depth, Lambda errors, Aurora ACU/CPU), and distributed traces (AWS X-Ray).
- **Expected Usage:** Log line per HTTP request (`requestLoggerMiddleware`), error/security events, and Lambda platform `START/END/REPORT` logs.
- **Cost Drivers:** **Log ingestion (per GB ingested)**, **long-term log storage (per GB-month)**, CloudWatch Logs Insights queries, custom metrics, dashboard count, and X-Ray traces recorded/scanned.
- **Lower-Cost Alternatives:** Set explicit **Log Group retention policies** (14–30 days for non-audit operational logs, never "Never Expire"); ensure `IS_PRODUCTION` suppresses `DEBUG` logs (`logger.ts` already gates `level !== 'DEBUG' || !env.IS_PRODUCTION`); sample X-Ray traces (e.g., 5–10% baseline) rather than 100%; omit CloudWatch Dashboards and rely on targeted alarms.
- **Recurring Cost Warnings:** **CRITICAL:** Default CloudWatch Log Groups retain logs **forever**, creating ever-growing storage bills, and verbose JSON logging of large metadata objects inflates per-GB ingestion charges.

### 1.16 AWS CloudTrail
- **Why Needed:** Control-plane audit trail for IAM, Cognito Admin actions, Secrets Manager access, KMS, and optional S3 object-level data events.
- **Expected Usage:** Continuous management event logging; optional S3 data events on `edudrishti-prod-documents`.
- **Cost Drivers:** Additional trails beyond a single management-event trail, **S3 Data Events** (billed per 100,000 events—can grow rapidly if enabled on busy buckets), CloudTrail Insights, and S3/CloudWatch storage for trail logs.
- **Lower-Cost Alternatives:** Use one organization/account management-event trail; keep S3 object-level data events disabled during pilot (relying on PostgreSQL `audit_logs` + `pending_upload_intents` + S3 server access logs if needed) and enable CloudTrail S3 data events only when compliance requires it.
- **Recurring Cost Warnings:** Enabling CloudTrail **Data Events** or **CloudTrail Insights** on high-volume S3/Lambda workloads generates substantial per-event charges; trail S3 buckets also require lifecycle archival/expiration.

### 1.17 AWS WAF (WAFv2)
- **Why Needed:** Edge protection against OWASP Top 10 exploits, credential stuffing, and HTTP flood attacks (closing the current absence of `express-rate-limit`).
- **Expected Usage:** Attached to CloudFront distribution (`us-east-1`).
- **Cost Drivers:** **Fixed monthly fee per Web ACL**, **fixed monthly fee per rule / managed rule group**, plus per-million inspected web requests (and Bot Control / Captcha add-ons if enabled—avoid unless required).
- **Lower-Cost Alternatives:** During early Pilot / Low-Traffic, rely on **API Gateway HTTP API route throttling + CloudFront OAC + Cognito auth + strict CORS + `1mb` payload limits**, and add WAFv2 when opening to broader campus/public traffic or compliance review.
- **Recurring Cost Warnings:** **CRITICAL:** WAFv2 Web ACLs and each attached rule group charge **fixed monthly fees even with zero traffic**. Avoid WAF Bot Control unless automated scraping becomes a concrete issue.

### 1.18 NAT Gateway & VPC Endpoints
- **Why Needed:** VPC-attached Lambdas (required when connecting to private Aurora PostgreSQL + RDS Proxy) cannot reach public AWS endpoints (Cognito JWKS, Secrets Manager, EventBridge, S3) without either a **NAT Gateway** or **VPC Endpoints**.
- **Expected Usage:** Outbound HTTPS traffic from VPC Lambdas (`/.well-known/jwks.json` every 10 min per warm container, `AdminCreateUser`, `PutEvents`, `GetSecretValue`, S3 `HeadObject`).
- **Cost Drivers:**
  - **NAT Gateway:** **Fixed hourly charge per NAT Gateway (×2 for 2-AZ HA)** + per-GB data processed.
  - **Interface VPC Endpoints (PrivateLink):** **Fixed hourly charge per ENI per AZ** + per-GB processed (e.g., Secrets Manager, EventBridge, Cognito/STS).
  - **Gateway VPC Endpoint (S3):** **No hourly or per-GB endpoint fee** (only standard S3/data transfer rules apply).
- **Lower-Cost Alternatives:**
  - Always attach a **Gateway VPC Endpoint for S3** (avoids NAT per-GB fees for `academics-vault-fn` `HeadObject`/`ListObjects` traffic).
  - In **Pilot**, either deploy **1 NAT Gateway** in a single AZ (accepting single-AZ NAT failure risk) OR keep **non-VPC Neon PostgreSQL** over TLS during pilot so Lambdas require **zero NAT Gateways and zero Interface Endpoints**.
  - Compare 1 NAT Gateway vs 3+ Interface Endpoints: a single NAT Gateway often costs less in low-volume setups than provisioning separate PrivateLink Interface Endpoints for Secrets Manager + EventBridge + STS + CloudWatch Logs.
- **Recurring Cost Warnings:** **CRITICAL:** Running 2 NAT Gateways across 2 AZs plus multiple Interface VPC Endpoints creates a significant **fixed hourly networking baseline** even when application traffic is near zero.

### 1.19 Future Extension: Amazon SES & Amazon SNS (Phase 2+ Low Priority)
- **Why Needed:** Out-of-band delivery for `users.email_digest_enabled` (`001_initial_schema.sql`) and optional push/SMS alerts (`sesClient` exists only in legacy `backend/src/lib/awsClients.ts`).
- **Expected Usage:** Daily/weekly batch email digests and critical match/session alerts.
- **Cost Drivers:** SES emails sent per thousand + outbound attachment GB (plus optional dedicated IP monthly fees—**do not enable dedicated IPs** for low volume); SNS mobile push/HTTP notifications vs **SMS** (SMS varies sharply by country and is expensive).
- **Lower-Cost Alternatives:** Keep in-app PostgreSQL `notifications` + polling in Phase 1; add SES shared-pool email digests only in Phase 2+; avoid SMS notifications entirely unless required.
- **Recurring Cost Warnings:** Requesting SES dedicated IPs or enabling international SMS alerts via SNS introduces fixed monthly fees or high per-message costs.

---

## 2. Profile Comparison: Pilot Cost-Optimized vs. Full Production HA

| Dimension | Pilot / Low-Traffic Cost-Optimized Profile | Full Production HA Profile |
| :--- | :--- | :--- |
| **Target Use Case** | Campus pilot, QA/staging, or initial single-department rollout | Full university multi-semester production with SLA & compliance needs |
| **Frontend Hosting** | S3 (`edudrishti-prod-frontend`) + CloudFront OAC (Price Class 100) + public ACM | Same + Route 53 health checks (if needed) + strict CSP `ResponseHeadersPolicy` |
| **Edge Security** | API Gateway native throttling + CloudFront OAC + Cognito + strict CORS | **Add AWS WAFv2** (IP rate limit + OWASP Managed Rules) |
| **Compute (Lambda)** | 6 modular ARM64 Lambdas (no Provisioned Concurrency; 60s–120s notification poll) | 6 modular ARM64 Lambdas; optional tuned memory/concurrency caps |
| **Database** | **Option A:** Retain Neon PostgreSQL (scale-to-zero + built-in pooler) **OR Option B:** RDS PostgreSQL Single-AZ (`db.t4g.micro`) or Aurora Serverless v2 with Auto-Pause | **Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`, 2-AZ)** with automated PITR & KMS encryption |
| **Connection Pooling** | Omit RDS Proxy (Neon `-pooler` or direct `pg.Pool` `max: 1–2`) | **RDS Proxy (2-AZ)** + **Secrets Manager** 30-day auto-rotation |
| **VPC Networking** | Non-VPC Lambdas (with Neon TLS) OR 1-AZ NAT Gateway + S3 Gateway Endpoint | 2-AZ Private Subnets + 2 NAT Gateways (or NAT + Interface Endpoints) + S3 Gateway Endpoint |
| **Async Matching** | EventBridge + SQS (`maxReceiveCount: 3`) + DLQ + `peer-matching-worker-fn` + hourly `maintenance-expiry-fn` | Same + 15-min `maintenance-expiry-fn` + automated DLQ replay runbooks |
| **Encryption & Audit** | AWS-managed KMS keys + SSE-S3 `AES256` + `audit_logs` + 14-day CloudWatch Log retention + single management CloudTrail | Customer-managed KMS keys (optional SSE-KMS with S3 Bucket Keys) + X-Ray + 30–90 day CW Logs + CloudTrail (optional S3 data events) |
| **Primary Fixed-Cost Traps Avoided** | Avoids 24/7 Aurora `0.5 ACU` floor, RDS Proxy hourly fee, dual NAT Gateways, WAF base fee | Consciously trades higher fixed hourly floor for Multi-AZ HA, zero connection exhaustion, and WAF protection |

---

## 3. Cost Governance & Optimization Checklist

1. **Tag Every AWS Resource:** Enforce `Project=EduDrishti`, `Environment=prod|staging`, `Owner`, and `Component` tags in IaC for AWS Cost Explorer attribution.
2. **Set AWS Budgets & Billing Alarms:** Configure monthly spend thresholds (e.g., 50%, 80%, 100% of expected monthly budget) with anomaly detection alerts before launching production.
3. **Verify Aurora & RDS Proxy Sizing Before Provisioning:** Decide explicitly at Phase 2 deployment whether pilot traffic justifies Aurora `0.5 ACU` + RDS Proxy fixed hourly baseline vs. Neon or Single-AZ `db.t4g.micro`.
4. **Enforce Log & Multipart Cleanup:** Apply 14–30 day CloudWatch Logs retention on all 6 Lambda log groups and apply `docs/aws-s3-lifecycle.example.json` (7-day multipart upload abort) on `edudrishti-prod-documents`.
5. **Tune Frontend Polling (`AppContext.tsx`):** Review the `30,000 ms` `getUnreadNotificationCount` poll interval—doubling to `60,000 ms` cuts baseline idle API Gateway + Lambda requests by 50% with negligible UX impact.
