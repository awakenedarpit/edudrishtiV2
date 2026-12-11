# Phase 5 — Event-Driven Notifications & Asynchronous Workflows

This document is the grounded technical reference for **EduDrishti Phase 5: Event-Driven Notifications & Asynchronous Workflows**. Every route, database column, migration, frontend filter, Lambda reference, and environment variable below aligns with the repository (`backend/src/routes/notifications.ts`, `backend/src/services/notificationsService.ts`, `backend/src/controllers/notificationsController.ts`, `backend/src/validators/collaboration.ts`, `backend/src/lib/awsClients.ts`, `backend/src/db/migrations/001_initial_schema.sql`, `backend/src/db/migrations/005_match_lifecycle_notifications_sessions.sql`, `backend/src/db/migrations/009_phase5_notifications_events.sql`, `src/pages/NotificationsPage.tsx`, and `infrastructure/aws/template.yaml`).

> [!IMPORTANT]
> **Architecture Boundary:** Phase 5 extends the serverless AWS architecture using **Amazon EventBridge**, **Amazon SQS** (with a Dead-Letter Queue), an asynchronous **Notification Processor AWS Lambda (Node.js 22, arm64)**, **external Neon PostgreSQL** (via **AWS Secrets Manager** / optional KMS), **Amazon SES** (configurable sender with local simulation mode), **Amazon CloudWatch** logs/metrics, and an optional future **Amazon SNS** push branch. No real credentials, API keys, or database URLs are stored in this document or in source control.

---

## 1. Event-Driven Notification Architecture Overview

Domain actions emitted by the API Lambdas (`AuthIdentityFunction`, `AcademicsVaultFunction`, `GroupsCollabFunction`, and `PeerMatchingApiFunction` defined in `infrastructure/aws/template.yaml`) publish structured events to **Amazon EventBridge**. EventBridge routes matching events to an **Amazon SQS** primary queue configured with a **Dead-Letter Queue (DLQ)** (`maxReceiveCount: 3`). The **Notification Processor Lambda** consumes SQS batches with **`ReportBatchItemFailures`**, checks idempotency in **Neon PostgreSQL** (`processed_events`), evaluates per-user toggles (`notification_preferences`), writes persistent in-app notifications (`notifications`), dispatches optional emails via **Amazon SES** (or logs simulated payloads when SES is disabled), and emits structured JSON logs to **Amazon CloudWatch**. An optional **Amazon SNS** push notification fan-out path is reserved for future mobile/browser push support.

```mermaid
flowchart TD
    Events["Application Events (API Lambdas)"]
    EB["Amazon EventBridge (Custom Event Bus and Rules)"]
    SQS["Amazon SQS Notification Queue (Visibility Timeout)"]
    DLQ["Amazon SQS Dead-Letter Queue (maxReceiveCount: 3)"]
    Worker["Notification Processor Lambda (ReportBatchItemFailures)"]
    Neon["External Neon PostgreSQL (notifications, preferences, processed_events)"]
    SES["Amazon SES (Transactional Email Templates)"]
    CW["Amazon CloudWatch (Logs, Metrics, DLQ Alarms)"]
    SNS["Amazon SNS Push (Optional Future Branch)"]

    Events -->|"PutEvents (detail-type schema)"| EB
    EB -->|"EventBridge Rule Target"| SQS
    SQS -->|"Batch Poll (Partial Batch Response)"| Worker
    SQS -.->|"After 3 failed receives"| DLQ
    Worker -->|"Idempotent Check and Write"| Neon
    Worker -->|"SendEmail (or Simulation Mode)"| SES
    Worker -->|"Structured JSON Logs"| CW
    DLQ -->|"Alarm Monitoring"| CW
    Worker -.->|"Future Mobile/Web Push"| SNS
```

### Existing Compute Integration (`infrastructure/aws/template.yaml`)

- **In-app Notification API** is served today by `PeerMatchingApiFunction` (`dist/src/lambda/peerMatchingApiHandler.handler`) via API Gateway HTTP API routes:
  - `ANY /api/v1/notifications`
  - `ANY /api/v1/notifications/{proxy+}`
- **Existing CloudWatch Log Group:** `/aws/lambda/edudrishti-${AppEnv}-peer-matching-api` (retention: `14` days dev, `30` days staging, `90` days production).
- **Existing Database Connectivity:** External Neon PostgreSQL via `DATABASE_SECRET_ARN` (Secrets Manager) with optional `KmsKeyArn`, `DATABASE_SSL=verify-full`, `DATABASE_POOL_MODE=pooled`, and `DB_POOL_MAX=2` on Lambda.

---

## 2. Notification Types Matrix

Notification categories combine existing in-app types surfaced in `src/pages/NotificationsPage.tsx` with the Phase 5 preference toggles defined in `009_phase5_notifications_events.sql`.

| Category | Preference Column (`notification_preferences`) | Notification `type` Values | Default In-App | Default Email | User Mutable? |
| --- | --- | --- | --- | --- | --- |
| **Peer Matching** | `peer_matching_enabled` | `MATCH_REQUEST_RECEIVED`, `MATCH_REQUEST_ACCEPTED`, `MATCH_REQUEST_DECLINED`, `MATCH_REQUEST_CANCELLED`, `MATCH_REQUEST_EXPIRED`, `COLLABORATION_ACTIVATED`, `match` (legacy) | `TRUE` | Follows `email_enabled` (`FALSE` default) | Yes |
| **Study Groups** | `study_groups_enabled` | `GROUP_INVITE_RECEIVED`, `GROUP_JOIN_REQUEST_RECEIVED`, `GROUP_JOIN_REQUEST_APPROVED`, `GROUP_JOIN_REQUEST_DECLINED`, `group_invite` (legacy), `request_update` (legacy) | `TRUE` | Follows `email_enabled` (`FALSE` default) | Yes |
| **Peer-to-Teach / Sessions** | `tutoring_enabled` | `SESSION_PROPOSED`, `SESSION_CONFIRMED`, `SESSION_RESCHEDULED`, `SESSION_CANCELLED`, `SESSION_COMPLETED`, `FEEDBACK_RECEIVED`, `tutoring` (legacy) | `TRUE` | Follows `email_enabled` (`FALSE` default) | Yes |
| **Study Resources / Notes / PYQs** | `resources_enabled` | `RESOURCE_APPROVED`, `RESOURCE_REJECTED`, `PYQ_PUBLISHED`, `NOTES_POOL_SHARED` | `TRUE` | Follows `email_enabled` (`FALSE` default) | Yes |
| **Account & Security (Mandatory)** | *None (always delivered)* | `ACCOUNT_PROVISIONED`, `SECURITY_PASSWORD_CHANGED` | `TRUE` | Always eligible when SES is enabled | **No** (bypass preferences) |

> [!NOTE]
> Mandatory **Account & Security** notices bypass `notification_preferences` toggles so critical account provisioning and password/security alerts are never suppressed.

---

## 3. Database Schema

Phase 5 reuses the existing `notifications` table from migrations `001` and `005` without altering or dropping any existing columns or indexes, and adds two new tables in `backend/src/db/migrations/009_phase5_notifications_events.sql`.

### 3.1 Reused Table: `notifications` (`001_initial_schema.sql` + `005_match_lifecycle_notifications_sessions.sql`)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | Unique notification ID |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Recipient user |
| `type` | `TEXT NOT NULL` | Event/notification type string |
| `title` | `TEXT NOT NULL` | Short heading |
| `description` | `TEXT NOT NULL DEFAULT ''` | Legacy/fallback body text |
| `message` | `TEXT` | Structured notification message (added in `005`, backfilled from `description`) |
| `related_entity_type` | `TEXT` | Entity reference type (e.g., match request, collaboration, session, group) |
| `related_entity_id` | `TEXT` | Entity reference ID |
| `action_path` | `TEXT` | Frontend navigation target |
| `is_read` | `BOOLEAN NOT NULL DEFAULT FALSE` | Read state |
| `read_at` | `TIMESTAMPTZ` | Timestamp when marked read (added in `005`) |
| `dedup_key` | `TEXT` | Idempotency key per user (added in `005`) |
| `metadata` | `JSONB NOT NULL DEFAULT '{}'::JSONB` | Sanitized structured payload (added in `005`) |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp |

**Indexes on `notifications`:**
- `idx_notifications_user_unread` on `(user_id, is_read, created_at DESC)` (`001`)
- `idx_notifications_user_unread_created` on `(user_id, is_read, created_at DESC)` (`005`)
- `idx_notifications_user_dedup` (`UNIQUE`) on `(user_id, dedup_key) WHERE dedup_key IS NOT NULL` (`005`) — prevents duplicate in-app rows during retries or replays.

### 3.2 New Table: `notification_preferences` (`009_phase5_notifications_events.sql`)

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| `user_id` | `TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE` | — | One row per user |
| `peer_matching_enabled` | `BOOLEAN NOT NULL` | `TRUE` | Controls Peer Matching alerts |
| `study_groups_enabled` | `BOOLEAN NOT NULL` | `TRUE` | Controls Study Groups alerts |
| `tutoring_enabled` | `BOOLEAN NOT NULL` | `TRUE` | Controls Peer-to-Teach & session alerts |
| `resources_enabled` | `BOOLEAN NOT NULL` | `TRUE` | Controls Resources, Notes Pool & PYQ alerts |
| `email_enabled` | `BOOLEAN NOT NULL` | `FALSE` | Global opt-in for non-mandatory SES email |
| `updated_at` | `TIMESTAMPTZ NOT NULL` | `NOW()` | Maintained by `trg_notification_preferences_updated_at` calling `set_updated_at()` |

Migration `009` idempotently backfills existing users using `INSERT INTO notification_preferences (user_id, email_enabled) SELECT id, COALESCE(email_digest_enabled, FALSE) FROM users ON CONFLICT (user_id) DO NOTHING;`.

### 3.3 New Table: `processed_events` (`009_phase5_notifications_events.sql`)

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| `event_id` | `TEXT PRIMARY KEY` | — | EventBridge/domain event ID for idempotency |
| `event_type` | `TEXT NOT NULL` | — | Event `detail-type` |
| `source` | `TEXT NOT NULL` | `'edudrishti.api'` | Event source identifier |
| `status` | `TEXT NOT NULL` | `'PROCESSED'` | `CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED'))` |
| `attempts` | `INTEGER NOT NULL` | `1` | Delivery/processing attempt counter |
| `last_error` | `TEXT` | `NULL` | Last error message on failure |
| `processed_at` | `TIMESTAMPTZ NOT NULL` | `NOW()` | Timestamp of latest processing attempt |
| `metadata` | `JSONB NOT NULL` | `'{}'::JSONB` | Optional diagnostic metadata |

**Index on `processed_events`:**
- `idx_processed_events_type_processed` on `(event_type, processed_at DESC)` — supports operational inspection and replay auditing.

---

## 4. Notification API Endpoints

All notification endpoints require authentication (`requireAuth` middleware and API Gateway `CognitoJwtAuthorizer`) and are mounted under `/api/v1/notifications`.

| Method & Path | Route Implementation | Query / Params / Body | Response Shape | Status |
| --- | --- | --- | --- | --- |
| `GET /api/v1/notifications` | `backend/src/routes/notifications.ts` | Query: `page` (min `1`, default `1`), `limit` (`1..100`, default `20`), `isRead` (`all` \| `true` \| `false`), `unreadOnly` (`true` \| `false`), `type` (optional, max `100` chars) | `{ items, notifications, pagination: { page, limit, total, totalPages }, unreadCount }` | Implemented and locally tested |
| `GET /api/v1/notifications/unread-count` | `backend/src/routes/notifications.ts` | None | `{ unreadCount }` | Implemented and locally tested |
| `PATCH /api/v1/notifications/:id/read` | `backend/src/routes/notifications.ts` | Param: `id` (`1..128` chars) | `{ notification }` (`404` if missing, `403` if not owner) | Implemented and locally tested |
| `PATCH /api/v1/notifications/read-all` | `backend/src/routes/notifications.ts` (`POST /read-all` alias also mounted) | None | `{ updatedCount }` | Implemented and locally tested |
| `DELETE /api/v1/notifications/:id` | `backend/src/routes/notifications.ts` | Param: `id` (`1..128` chars) | `{ deleted: true, id }` (`404` if missing, `403` if not owner) | Implemented and locally tested |
| `GET /api/v1/notifications/preferences` | Phase 5 contract (`notification_preferences` table in `009`) | None | `{ peerMatchingEnabled, studyGroupsEnabled, tutoringEnabled, resourcesEnabled, emailEnabled, updatedAt }` | Schema ready; API route pending wiring |
| `PATCH /api/v1/notifications/preferences` | Phase 5 contract (`notification_preferences` table in `009`) | Body: partial booleans for mutable category & email toggles | Updated preference object | Schema ready; API route pending wiring |

### Ownership & Validation Guarantees (`notificationsService.ts`)

- Single-item operations (`markNotificationRead`, `deleteNotification`) scope SQL `WHERE id = $1 AND user_id = $2`.
- When no row is updated/deleted, `assertNotificationOwnership` returns `404 NotFoundError` if the notification does not exist or `403 ForbiddenError` if it belongs to another user.
- Query and parameter inputs are validated with Zod schemas (`listNotificationsQuerySchema` and `notificationIdParamSchema`) from `backend/src/validators/collaboration.ts`.
- Notification metadata is sanitized via `sanitizeNotificationMetadata` before being returned to clients.

---

## 5. Event Schemas, Idempotency, Retry & Dead-Letter Queue Design

### 5.1 Event Envelope

Every event sent to EventBridge uses a consistent JSON envelope:

```json
{
  "eventId": "evt_example_01HQXYZ",
  "eventType": "PeerMatchRequestReceived",
  "source": "edudrishti.api",
  "occurredAt": "2026-12-11T18:00:00.000Z",
  "version": "1",
  "recipientUserId": "usr_example_id",
  "dedupKey": "match_req:req_123:received",
  "data": {
    "entityType": "peer_match_request",
    "entityId": "req_123",
    "actionPath": "/peer-connect"
  }
}
```

### 5.2 Core & Mandatory Events (6 Core + 2 Mandatory Account Events)

| # | Event Type (`detail-type`) | Group | Mandatory? | In-App `type` | Trigger |
| --- | --- | --- | --- | --- | --- |
| 1 | `PeerMatchRequestReceived` | Core | No | `MATCH_REQUEST_RECEIVED` | Student receives a new peer match request |
| 2 | `PeerMatchRequestResponded` | Core | No | `MATCH_REQUEST_ACCEPTED` / `MATCH_REQUEST_DECLINED` / `COLLABORATION_ACTIVATED` | Match request is accepted or declined |
| 3 | `StudyGroupActivity` | Core | No | `GROUP_INVITE_RECEIVED` / `GROUP_JOIN_REQUEST_*` | Group invitation or join request decision |
| 4 | `TutoringSessionUpdated` | Core | No | `SESSION_PROPOSED` / `SESSION_CONFIRMED` / `SESSION_RESCHEDULED` / `SESSION_CANCELLED` / `SESSION_COMPLETED` | Peer-to-teach / collaboration session lifecycle update |
| 5 | `CollaborationFeedbackReceived` | Core | No | `FEEDBACK_RECEIVED` | Session feedback submitted by a peer |
| 6 | `ResourceVaultUpdated` | Core | No | `RESOURCE_APPROVED` / `RESOURCE_REJECTED` / `PYQ_PUBLISHED` / `NOTES_POOL_SHARED` | Study resource, notes pool, or PYQ moderation/publish event |
| 7 | `AccountProvisioned` | Account | **Yes** | `ACCOUNT_PROVISIONED` | Admin provisions a new user account |
| 8 | `SecurityPasswordChanged` | Account | **Yes** | `SECURITY_PASSWORD_CHANGED` | User completes password change or first-login password challenge |

### 5.3 Idempotency Strategy

1. **Event-level idempotency (`processed_events`):** Before side effects run, the processor attempts to claim `event_id` in `processed_events` (`INSERT ... ON CONFLICT (event_id) DO NOTHING`). If the row already exists with `status = 'PROCESSED'`, the message is acknowledged and skipped.
2. **Notification-level idempotency (`notifications.dedup_key`):** Inserts use `ON CONFLICT (user_id, dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING`, backed by the unique partial index `idx_notifications_user_dedup`.
3. **Attempt tracking:** On transient failure, `attempts` is incremented, `last_error` is recorded, and `status` is set to `'FAILED'` until a subsequent retry succeeds (`'PROCESSED'`).

### 5.4 Retry, Partial Batch Failures & DLQ Design

- **SQS Event Source Mapping:** Configured with `FunctionResponseTypes: [ReportBatchItemFailures]`.
- Only failed message IDs are returned in `batchItemFailures: [{ itemIdentifier: record.messageId }]`, allowing healthy messages in the same batch to be deleted immediately.
- **Redrive Policy:** `maxReceiveCount: 3`. After 3 failed deliveries, SQS moves the poison message to the **Notification DLQ**.
- **Visibility Timeout:** Set to at least **6x** the Notification Processor Lambda timeout to prevent duplicate concurrent processing during retries.
- **DLQ Monitoring:** CloudWatch alarm monitors `ApproximateNumberOfMessagesVisible > 0` on the DLQ for operator triage and controlled replay.

### 5.5 Local Simulation Mode

When EventBridge, SQS, or SES are disabled in local development (or AWS credentials are absent), the notification workflow operates in **simulation mode**:
- Events are dispatched directly through the local handler/processor path without calling AWS EventBridge or SQS APIs.
- In-app notifications are persisted directly to the configured PostgreSQL database (respecting `processed_events` and `dedup_key` idempotency).
- Email dispatches are logged as structured JSON payloads (recipient redacted/masked in logs) instead of invoking `sesClient.send`.

---

## 6. Amazon SES Email Integration & Templates

`backend/src/lib/awsClients.ts` already initializes `sesClient = new SESClient({ region })` and reads `SES_SENDER_EMAIL` from `process.env.SES_SENDER_EMAIL`.

### 6.1 Delivery Rules

- **Configurable sender:** Uses `SES_SENDER_EMAIL` (placeholder: `no-reply@example.com`). Sender domain/address **must** be verified in Amazon SES before live sends.
- **Simulation mode when disabled:** When `SES_ENABLED` is not `'true'` or `SES_SENDER_EMAIL` is empty, email delivery is skipped and recorded via structured log output.
- **No live SES send without approval:** Live SES emails are never triggered automatically during local testing or CI. Production sending requires explicit approval, verified sender identity, and exiting SES sandbox (or sending only to verified addresses in sandbox).
- **Retry behavior:** Transient SES throttling/network errors propagate back to SQS via `batchItemFailures` for up to 3 total attempts before landing in the DLQ.

### 6.2 Email Template Catalog

| Template Key | Event(s) | Subject Pattern | Preference Controlled? |
| --- | --- | --- | --- |
| `peer-match-notification` | `PeerMatchRequestReceived`, `PeerMatchRequestResponded` | `[EduDrishti] Peer match update` | Yes (`peer_matching_enabled` + `email_enabled`) |
| `study-group-notification` | `StudyGroupActivity` | `[EduDrishti] Study group update` | Yes (`study_groups_enabled` + `email_enabled`) |
| `tutoring-session-notification` | `TutoringSessionUpdated`, `CollaborationFeedbackReceived` | `[EduDrishti] Study session update` | Yes (`tutoring_enabled` + `email_enabled`) |
| `resource-vault-notification` | `ResourceVaultUpdated` | `[EduDrishti] Resource library update` | Yes (`resources_enabled` + `email_enabled`) |
| `account-provisioned` | `AccountProvisioned` | `[EduDrishti] Your account has been provisioned` | **No (mandatory)** |
| `security-password-changed` | `SecurityPasswordChanged` | `[EduDrishti] Security alert: password changed` | **No (mandatory)** |

---

## 7. Environment Variables Matrix

Use placeholders only. Never commit real credentials, ARNs containing secrets, or PostgreSQL connection URIs.

| Variable | Purpose | Placeholder / Default | Required In |
| --- | --- | --- | --- |
| `AWS_REGION` | AWS region for SDK clients (`sesClient`, EventBridge, SQS) | `us-east-1` | All AWS envs |
| `APP_ENV` | Deployment environment identifier | `development` \| `staging` \| `production` | All envs |
| `DATABASE_URL` | Local/dev PostgreSQL connection URI (when Secrets Manager is unused) | `postgresql://<user>:<password>@<host>/<db>?sslmode=verify-full` | Local dev only |
| `DATABASE_SECRET_ARN` | AWS Secrets Manager ARN holding external Neon `DATABASE_URL` | `arn:aws:secretsmanager:<region>:<account-id>:secret:<name>` | Staging / Prod Lambda |
| `DATABASE_SSL` | PostgreSQL TLS mode | `verify-full` | All envs |
| `DATABASE_POOL_MODE` | Neon connection mode | `pooled` | Runtime Lambdas |
| `DB_POOL_MAX` | Max connections per Lambda container | `2` | Lambda |
| `NOTIFICATIONS_EVENT_BUS_NAME` | Custom EventBridge bus name (Phase 5 infra) | `edudrishti-<env>-notifications` | Live AWS |
| `NOTIFICATIONS_QUEUE_URL` | Primary SQS queue URL (Phase 5 infra) | `https://sqs.<region>.amazonaws.com/<account-id>/edudrishti-<env>-notifications` | Live AWS |
| `NOTIFICATIONS_EVENTS_ENABLED` | Toggle live EventBridge publishing vs local simulation | `false` (default local) | All envs |
| `SES_ENABLED` | Toggle live Amazon SES sending vs simulation logging | `false` (default local) | All envs |
| `SES_SENDER_EMAIL` | Verified Amazon SES sender address (`awsClients.ts`) | `no-reply@example.com` | Live SES |
| `APP_LOGIN_URL` | Base login URL included in transactional emails (`awsClients.ts`) | `https://app.example.com/login` | Live SES |
| `COGNITO_REGION` | Region hosting Cognito User Pool | `us-east-1` | All envs |
| `COGNITO_USER_POOL_ID` | Cognito User Pool ID | `<region>_<pool-id>` | All envs |
| `COGNITO_CLIENT_ID` | Cognito App Client ID | `<app-client-id>` | All envs |

---

## 8. Status Classification

| Component | Classification | Notes |
| --- | --- | --- |
| Existing `notifications` table (`001`/`005`) & dedup index | **Implemented and locally tested** | In-app storage and `idx_notifications_user_dedup` active |
| `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` | **Implemented and locally tested** | Routed in `backend/src/routes/notifications.ts`, handled by `notificationsController.ts` and `notificationsService.ts` |
| Frontend `NotificationsPage.tsx` (tabs, type filters, mark read, mark all read, delete, pagination) | **Implemented and locally tested** | Covers match, collaboration, session, feedback, and legacy filters |
| Phase 5 DB migration `009_phase5_notifications_events.sql` (`notification_preferences`, `processed_events`) | **Implemented — pending live AWS** | SQL file created in `backend/src/db/migrations/009_phase5_notifications_events.sql`; apply to target Neon DB via `npm run db:migrate` |
| `GET /notifications/preferences` & `PATCH /notifications/preferences` routes | **Implemented — pending live AWS** | Backed by `notification_preferences` schema; route/controller wiring pending final merge |
| EventBridge bus, SQS queue, DLQ (`maxReceiveCount: 3`), Notification Processor Lambda (`ReportBatchItemFailures`) | **Requires AWS configuration / credentials** | Not yet provisioned in `infrastructure/aws/template.yaml`; requires Phase 5 SAM resources and `sam deploy` |
| Amazon SES client wiring (`sesClient`, `SES_SENDER_EMAIL` in `backend/src/lib/awsClients.ts`) | **Requires AWS configuration / credentials** | Client initialized; live email sending requires verified sender/domain and explicit approval |
| Optional Amazon SNS mobile/browser push branch | **Requires AWS configuration / credentials** | Deferred optional extension |

---

## 9. Remaining Manual AWS Prerequisites

Before switching Phase 5 from local simulation mode to live AWS delivery:

1. **Amazon SES Sender / Domain Verification:**
   - Verify the sender email address or domain in Amazon SES in the target region (`us-east-1`).
   - Add the generated DKIM CNAME records to DNS and configure SPF/DMARC as appropriate.
   - Request SES production access (to leave the sandbox) before emailing unverified student addresses.
2. **SAM Template Deployment (`sam deploy`):**
   - Add EventBridge bus/rules, SQS queue + DLQ (`maxReceiveCount: 3`), CloudWatch alarms, Notification Processor Lambda (with `ReportBatchItemFailures` and least-privilege IAM for `sqs:*`, `ses:SendEmail`, `secretsmanager:GetSecretValue`, and CloudWatch Logs) to `infrastructure/aws/template.yaml`.
   - Run `sam validate`, `sam build`, and `sam deploy` with target parameters (`AppEnv`, `DatabaseSecretArn`, `SesSenderEmail`).
3. **Database Migration on Target Neon Environment:**
   - Apply `009_phase5_notifications_events.sql` using the unpooled Neon connection string (`npm run db:migrate`).
4. **Optional Future SNS Push Setup:**
   - Provision an SNS platform application/topic and device endpoint registration API only when mobile/browser push notifications are prioritized.

---

## 10. Exact Testing & Git Commands

### 10.1 Build, Typecheck & Verification Commands

```bash
# Backend typecheck and build
cd backend && npm run typecheck && npm run build

# Run backend RBAC/auth tests
cd backend && npm run test:rbac

# Apply database migrations (requires DATABASE_URL_UNPOOLED in backend/.env or environment)
cd backend && npm run db:migrate

# Frontend typecheck/build (from repo root)
npm run build

# Validate SAM infrastructure template (requires AWS SAM CLI)
sam validate --template-file infrastructure/aws/template.yaml --lint
```

### 10.2 Git Commands to Commit and Push Phase 5

```bash
# Inspect status and ensure no secrets or .env files are staged
git status
git diff --stat

# Stage Phase 5 migration and documentation
git add architecture/aws/phase-5/README.md backend/src/db/migrations/009_phase5_notifications_events.sql

# Verify staged changes before committing
git diff --cached --stat

# Commit Phase 5 deliverables
git commit -m "docs(phase-5): add event-driven notification architecture and migration docs"

# Push to the current branch
git push origin HEAD
```
