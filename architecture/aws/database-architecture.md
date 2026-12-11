# EduDrishti AWS Database Architecture

## 1. Executive Summary

EduDrishti's entire active domain model relies on **28 relational PostgreSQL tables** (plus `schema_migrations`) defined across `backend/src/db/migrations/001` through `007`. The application enforces strict foreign-key integrity, transactional locking (`FOR UPDATE` and `FOR UPDATE SKIP LOCKED`), partial unique indexes, `CHECK` constraints, `updated_at` triggers, and multi-table joins across academics, document moderation, S3 upload intents, study groups, peer matching, collaborations, sessions, notifications, and immutable audit logs.

In AWS production (`us-east-1`), EduDrishti preserves **100% of the existing PostgreSQL schema (`001`–`007`) without any schema redesign or DynamoDB migration**, running on **Amazon Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`)** inside isolated 2-AZ private VPC subnets, fronted by **Amazon RDS Proxy** and **AWS Secrets Manager**.

---

## 2. Aurora PostgreSQL Serverless v2 Evaluation

### 2.1 Why Aurora PostgreSQL Serverless v2 Fits EduDrishti

| Requirement | Repository Fact (`001`–`007` & Services) | Aurora Serverless v2 (`0.5–4 ACU`) Capability |
| --- | --- | --- |
| **Zero Schema Rewrite** | 7 transactional SQL migrations (`backend/src/db/migrations/001`–`007`), `pg` parameterized SQL queries across 15 services | Wire-compatible PostgreSQL engine; executes all existing SQL, `UUID`/`TEXT` PKs, `JSONB`, `TEXT[]`, partial unique indexes, and `set_updated_at()` triggers unchanged |
| **Strict ACID & Concurrency Locks** | `withTransaction()` (`pool.ts`), `FOR UPDATE` in `peerConnectService.ts` capacity checks & `filesService.ts:confirmUpload`, `FOR UPDATE SKIP LOCKED` in `cleanupAbandonedUploads` | Full MVCC + row-level locking on Aurora Writer instance |
| **Bursty Campus Traffic** | Daytime classes/exam prep spikes vs. quiet overnight periods; 30s notification polling in `AppContext.tsx` | Fine-grained scaling in `0.5 ACU` increments up to `4 ACU` without instance replacement |
| **Multi-AZ Resilience** | Shared academic & matching state | Storage automatically replicated 6 ways across 3 AZs; reader/failover instance across 2 AZs for HA |

### 2.2 Baseline ACU Sizing & Cost Trade-Off Note

- **Production HA Profile**: `0.5 ACU` minimum capacity (approx. 1 GiB RAM per 0.5 ACU) scaling to `4 ACU` maximum. Note that `0.5 ACU` runs continuously (`24/7` hourly ACU charges) unless Aurora Serverless v2 auto-pause (`minCapacity: 0`, supported on newer Aurora PostgreSQL versions with cold-resume delay) is enabled for non-production environments.
- **Pilot / Low-Traffic Alternative**: For early pilot or staging environments where `0.5 ACU` + RDS Proxy baseline hourly cost is too high, **Amazon RDS for PostgreSQL Single-AZ (`db.t4g.micro`)** or keeping **Neon PostgreSQL** temporarily are viable lower-cost options (detailed in [cost-considerations.md](./cost-considerations.md)).

---

## 3. VPC & 2-AZ Private Subnet Networking

All database and compute resources operate inside a dedicated VPC spanning **2 Availability Zones (`us-east-1a`, `us-east-1b`)**:

1. **Private Isolated DB Subnets (2 AZs)**:
   - Host the Aurora PostgreSQL Serverless v2 cluster (Writer + optional Reader) and DB Subnet Group.
   - No route to an Internet Gateway (`IGW`) and `PubliclyAccessible = false`.
2. **Private App/Proxy Subnets (2 AZs)**:
   - Host **Amazon RDS Proxy** ENIs and all **6 VPC-attached Lambda functions**.
3. **Security Group Chaining (Zero CIDR `0.0.0.0/0` Ingress)**:
   - `sg-lambda`: Outbound `5432` to `sg-rds-proxy`; outbound `443` for AWS APIs (S3 Gateway Endpoint, VPC Interface Endpoints / NAT).
   - `sg-rds-proxy`: Inbound `5432` **only** from `sg-lambda`; outbound `5432` to `sg-aurora`.
   - `sg-aurora`: Inbound `5432` **only** from `sg-rds-proxy` (plus a temporary/bastion or CI migration runner rule when executing `DATABASE_URL_UNPOOLED` migrations directly against the writer endpoint).

---

## 4. Lambda + RDS Proxy Connection Pooling Analysis

### 4.1 Current Neon Setup vs. AWS Aurora + RDS Proxy

In the current codebase (`backend/src/config/env.ts`, `backend/src/db/pool.ts`, `backend/src/db/migrate.ts`):

- **`DATABASE_URL` (Neon `-pooler`)**: Used by `getPool()` at runtime (`max: 10`, `idleTimeoutMillis: 15000`, `connectionTimeoutMillis: 20000`, `keepAlive: true`, `keepAliveInitialDelayMillis: 10000`). Includes retry logic (`isTransientConnectionError`) for `ECONNRESET`, `EPIPE`, `ETIMEDOUT`, and `57P01` caused by Neon idle disconnects.
- **`DATABASE_URL_UNPOOLED` (Direct Neon Endpoint)**: Used exclusively by `backend/src/db/migrate.ts` (`createPool(connectionString, 2)`) and `backend/src/db/seed.ts` for DDL migrations and seeding, bypassing transaction pooling limits.
- **Current TLS Gap**: `resolveSslOption()` in `backend/src/db/pool.ts` currently returns `{ rejectUnauthorized: false }` for all non-local SSL connections.

### 4.2 Target AWS Pooling & `pool.ts` Adaptation

| Aspect | Current (Neon + Express Server) | Target (Aurora + RDS Proxy + Lambda) |
| --- | --- | --- |
| **Runtime Endpoint (`DATABASE_URL`)** | Neon `-pooler` connection string | **RDS Proxy endpoint** (multiplexes hundreds of concurrent Lambda connections into a bounded Aurora connection pool) |
| **Migration Endpoint (`DATABASE_URL_UNPOOLED`)** | Direct Neon endpoint | **Aurora Cluster Writer Endpoint** (direct TCP `5432` from CI/CD migration task or admin Lambda inside VPC, bypassing RDS Proxy for DDL) |
| **`pg.Pool` `max` Setting** | `max: 10` per Node process | Tune to **`max: 1` or `max: 2`** per Lambda container (`DB_POOL_MAX` env var), since each Lambda handles one invocation at a time and concurrency scales horizontally |
| **TLS Certificate Verification** | `{ rejectUnauthorized: false }` | **`{ rejectUnauthorized: true, ca: fs.readFileSync(...) }`** using the AWS RDS Global CA bundle (`rds-ca-rsa2048-g1` / `global-bundle.pem`) |
| **Idle / Keepalive Timeouts** | `idleTimeoutMillis: 15000`, `connectionTimeoutMillis: 20000` | Keep short idle timeouts (`5000`–`15000 ms`) and transient error retry (`isTransientConnectionError`) for graceful Lambda freeze/thaw socket recovery |

### 4.3 RDS Proxy Pinning Considerations

RDS Proxy operates at transaction-level multiplexing unless a session is "pinned" (e.g., via session-level `SET` commands, prepared statements across connections, or advisory locks). Inspection of `backend/src/db/pool.ts` and services confirms:
- Queries use standard parameterized `pool.query(text, params)` (`$1`, `$2`) and explicit `BEGIN`/`COMMIT`/`ROLLBACK` inside `withTransaction()`.
- Avoid session-level `SET` variables on pooled connections so RDS Proxy does not pin connections unnecessarily and maintains maximum multiplexing efficiency.

---

## 5. Secrets Manager & Credential Rotation

- **Zero Static DB Passwords**: Database master/app credentials are stored in **AWS Secrets Manager** (`edudrishti/prod/aurora-app-credentials`), encrypted with a customer-managed or AWS-managed **KMS key**.
- **RDS Proxy Integration**: RDS Proxy retrieves the Aurora credentials from Secrets Manager and authenticates incoming Lambda connections (via Secrets Manager credentials or IAM DB Authentication).
- **Automatic Rotation**: Enable Secrets Manager **30-day or 60-day automatic rotation** using the AWS-managed PostgreSQL single-user or alternating-user rotation Lambda inside the VPC. Because RDS Proxy reads the updated secret version seamlessly and Lambdas refresh secrets on cache expiry/auth failure, rotation incurs zero downtime.

---

## 6. Neon to Aurora Migration & Backup Strategy

### 6.1 Migration Plan (`pg_dump` / `pg_restore` + `001`–`007`)

Because the schema requires **zero redesign**, migrating data from Neon to Aurora PostgreSQL is straightforward:

1. **Provision & Verify Schema**:
   - Provision Aurora PostgreSQL Serverless v2 (matching PostgreSQL major version compatible with Neon) in private VPC subnets.
   - Option A (Clean Schema + Data): Run `backend/src/db/migrate.ts` against the Aurora Writer Endpoint (`DATABASE_URL_UNPOOLED`) to apply `001`–`007` and record SHA-256 checksums in `schema_migrations`, or dump/restore directly from Neon.
   - Option B (Full Cutover via `pg_dump` / `pg_restore`): During a brief maintenance window, take a consistent logical backup from Neon using `DATABASE_URL_UNPOOLED` (`pg_dump --format=custom --no-owner --no-privileges`) and restore into Aurora Writer (`pg_restore --no-owner --no-privileges --role=...`), preserving `schema_migrations` checksums and all existing rows.
2. **Validate Integrity**:
   - Run `backend/src/db/migrate.ts` against Aurora Writer to confirm all 7 migrations (`001`–`007`) report as `skipped` with matching SHA-256 checksums.
   - Verify row counts across `users`, `academic_years`, `branches`, `semesters`, `subjects`, `study_groups`, `documents`, `learning_opportunities`, and `peer_collaborations`.
3. **Cutover**:
   - Switch `DATABASE_URL` in Secrets Manager / Lambda config to the RDS Proxy endpoint and verify `/api/v1/health` (`checkDbHealth()` executes `SELECT 1 AS ok`).

### 6.2 Backups, Point-in-Time Recovery (PITR) & Environment Separation

- **Automated Backups & PITR**: Enable Aurora continuous automated backups with a **7–35 day retention period** (minimum 14–30 days recommended for production), allowing **Point-in-Time Recovery (PITR)** down to the second into a new Aurora cluster without affecting live traffic.
- **Deletion Protection & Snapshot Retention**: Enable `DeletionProtection: true` on the production Aurora cluster and take manual pre-migration snapshots before executing any future `008+` SQL migrations.
- **Staging vs. Production Separation**:
  - Maintain strict isolation between `staging` and `production` via separate Aurora clusters (or separate VPCs/AWS accounts), separate Secrets Manager secrets (`edudrishti/staging/...` vs. `edudrishti/prod/...`), and separate S3 document buckets (`edudrishti-dev-documents-267191325747-us-east-1-an` vs. `edudrishti-prod-documents`).
  - Staging can run a lower-cost `db.t4g.micro` or auto-pausing serverless config while running identical `001`–`007` migrations.

---

## 7. Complete Inventory of Preserved PostgreSQL Tables (`001`–`007`)

All **28 application tables** and **1 migration tracking table** (plus the shared `set_updated_at()` trigger function from `001`) carry forward unchanged to Amazon Aurora PostgreSQL:

| Migration | Table Name | Key Relationships & Constraints Preserved | Notable Indexes & Triggers |
| --- | --- | --- | --- |
| `migrate.ts` | `schema_migrations` | PK `version`, `filename`, SHA-256 `checksum`, `applied_at` | Tracks idempotent `001`–`007` execution |
| `001` | `users` | PK `id`; unique `cognito_sub`, `email`, `member_id`; `role`, `status`, `permissions` | `idx_users_email_lower`, `idx_users_member_id_upper`, `idx_users_role_status`, `idx_users_branch_semester`, `trg_users_updated_at` |
| `001` | `academic_years` | PK `id`; academic calendar records | `trg_academic_years_updated_at` |
| `001` | `branches` | PK `id`; department/branch catalog | `idx_branches_active`, `trg_branches_updated_at` |
| `001` | `semesters` | PK `id`; semester number & labels | `trg_semesters_updated_at` |
| `001`, `002` | `subjects` | FKs `branch_id -> branches` (`RESTRICT`), `semester_id -> semesters` (`RESTRICT`) | `idx_subjects_branch_semester`, `idx_subjects_semester_id`, `idx_subjects_branch_sem_code_lower` (`002`), `idx_subjects_branch_sem_name_lower` (`002`), `trg_subjects_updated_at` |
| `001`, `002` | `study_groups` | FKs `subject_id -> subjects` (`SET NULL`), `creator_id -> users` (`SET NULL`); `status`, `join_policy` (`002`) | `idx_study_groups_branch_semester`, `idx_study_groups_subject_id`, `idx_study_groups_creator_id`, `idx_study_groups_status_policy` (`002`), `trg_study_groups_updated_at` |
| `001` | `group_memberships` | FKs `group_id -> study_groups` (`CASCADE`), `user_id -> users` (`CASCADE`); `UNIQUE (group_id, user_id)` | `idx_group_memberships_user_id` |
| `001` | `group_join_requests` | FKs `group_id` (`CASCADE`), `user_id` (`CASCADE`), `reviewed_by -> users` (`SET NULL`); `UNIQUE (group_id, user_id)` | `idx_group_join_requests_group_status`, `idx_group_join_requests_user_id`, `trg_group_join_requests_updated_at` |
| `001`, `004`, `006` | `peer_learning_profiles` | FK `user_id -> users` (`UNIQUE`, `CASCADE`); `discoverable`, `teach_topics`, `learn_topics`, `reliability_score` (`004`); `max_active_collaborations`, `learn_topics_structured` (`006`) | `idx_peer_profiles_available`, `idx_peer_profiles_discoverable` (`004`), `trg_peer_learning_profiles_updated_at` |
| `001` | `tutoring_requests` | FKs `tutor_profile_id -> peer_learning_profiles` (`CASCADE`), `student_id -> users` (`CASCADE`) | `idx_tutoring_requests_tutor_status`, `idx_tutoring_requests_student_id`, `trg_tutoring_requests_updated_at` |
| `001`, `004`, `006`, `007` | `matching_results` | FKs `student_id -> users` (`CASCADE`), `matched_student_id -> users` (`CASCADE`), `learning_request_id -> peer_learning_requests` (`CASCADE`), `opportunity_id`, `target_opportunity_id`; `criterion_scores`, `explanation_reasons`, `limitation_notes`, `compatibility_band`, `algorithm_version`, `calculated_at` | `idx_matching_results_student_score`, `idx_matching_results_legacy_pair` (scoped in `007`), `idx_matching_results_request_candidate`, `trg_matching_results_updated_at` |
| `001`, `003` | `documents` | FKs `uploaded_by -> users` (`SET NULL`), `subject_id -> subjects` (`SET NULL`), `group_id -> study_groups` (`SET NULL`), `branch_id -> branches` (`SET NULL`, `003`), `semester_id -> semesters` (`SET NULL`, `003`); unique `object_key`; `upload_status`, `checksum_sha256`, `etag`, `verified_at` (`003`) | `idx_documents_group_created`, `idx_documents_uploader_created`, `idx_documents_approval_created`, `trg_documents_updated_at` |
| `001` | `pyq_metadata` | FK `document_id -> documents` (`UNIQUE`, `CASCADE`) | Filter indexes, `trg_pyq_metadata_updated_at` |
| `001` | `study_resource_metadata` | FK `document_id -> documents` (`UNIQUE`, `CASCADE`) | Filter indexes, `trg_study_resource_metadata_updated_at` |
| `001` | `notes_pool_items` | FK `document_id -> documents` (`UNIQUE`, `CASCADE`) | Filter indexes, `trg_notes_pool_items_updated_at` |
| `001`, `005` | `notifications` | FK `user_id -> users` (`CASCADE`); `message`, `related_entity_type`, `related_entity_id`, `read_at`, `dedup_key`, `metadata` (`005`) | `idx_notifications_user_unread`, `idx_notifications_user_dedup` (`005`), `idx_notifications_user_unread_created` (`005`) |
| `001` | `audit_logs` | Immutable security/admin/resource activity records | `idx_audit_logs_*` |
| `001` | `revoked_tokens` | Revoked JWT tracking keyed by `jti:` or `sha256:` with expiration timestamp | `idx_revoked_tokens_expires_at` |
| `003` | `pending_upload_intents` | FKs `uploaded_by -> users` (`SET NULL`), `group_id -> study_groups` (`CASCADE`), `subject_id -> subjects` (`SET NULL`); unique `object_key`; `15m` TTL | `idx_pending_uploads_status_expires`, `idx_pending_uploads_user`, `trg_pending_uploads_updated_at` |
| `004` | `peer_availability_slots` | FK `user_id -> users` (`CASCADE`); recurring weekly availability windows & timezones | `idx_peer_availability_user_day`, `trg_peer_availability_slots_updated_at` |
| `004` | `peer_learning_requests` | FKs `requester_id -> users` (`CASCADE`), `subject_id -> subjects` (`SET NULL`) | `idx_peer_requests_requester_status`, `trg_peer_learning_requests_updated_at` |
| `004`, `005`, `006` | `peer_match_requests` | FKs `requester_id`, `candidate_id`, `learning_request_id`, `opportunity_id`, `target_opportunity_id`; `CHECK (requester_id <> candidate_id)`; `expires_at` (`005`), `chk_*_source_ref` (`006`) | `idx_peer_match_unique_pending`, `idx_peer_match_requests_pending_expires` (`005`), `trg_peer_match_requests_updated_at` |
| `004` | `peer_blocks` | FKs `blocker_id -> users`, `blocked_id -> users`; `UNIQUE (blocker_id, blocked_id)`, `CHECK (blocker_id <> blocked_id)` | Bidirectional exclusion filter in matching |
| `005`, `006` | `peer_collaborations` | FKs `match_request_id` (`UNIQUE`, `CASCADE`), `learning_request_id` (`CASCADE`), `requester_id`, `candidate_id`, `subject_id`, `opportunity_id`, `target_opportunity_id` (`006`) | `trg_peer_collaborations_updated_at` |
| `005` | `peer_collaboration_sessions` | FKs `collaboration_id` (`CASCADE`), `proposed_by`, `responded_by`; `CHECK (end_at > start_at)` | `trg_peer_collaboration_sessions_updated_at` |
| `005` | `peer_collaboration_feedback` | FKs `collaboration_id` (`CASCADE`), `reviewer_id`, `reviewee_id`; `UNIQUE (collaboration_id, reviewer_id)`, `CHECK (reviewer_id <> reviewee_id)` | Updates `reliability_score`; `trg_peer_collaboration_feedback_updated_at` |
| `006` | `subject_topics` | FK `subject_id -> subjects` (`CASCADE`); `UNIQUE (subject_id, slug)`; seeded topics | `idx_subject_topics_subject` |
| `006` | `learning_opportunities` | FKs `student_id` (`CASCADE`), `subject_id` (`SET NULL`), `reverse_subject_id` (`SET NULL`), `legacy_learning_request_id` (`UNIQUE`, `SET NULL`); backfilled from `peer_learning_requests` | `idx_learning_opps_*`, `trg_learning_opportunities_updated_at` |
