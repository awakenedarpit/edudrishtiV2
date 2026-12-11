# Database Schema and Migrations (`001`–`008`)

## 1. Overview

EduDrishti maintains **28 relational application tables** plus **1 migration tracking table** (`schema_migrations`) in **Neon Serverless PostgreSQL** (permanent database; no Aurora, RDS, or DynamoDB). All schema evolution is managed via forward-only, transactionally applied SQL files in `backend/src/db/migrations/` executed by [migrate.ts](../../../backend/src/db/migrate.ts).

---

## 2. Migration Runner (`backend/src/db/migrate.ts`)

### 2.1 Execution Behavior

- **Unpooled Direct Connection**: `runMigrations()` resolves `env.DATABASE_URL_UNPOOLED || env.DATABASE_URL` ([migrate.ts](../../../backend/src/db/migrate.ts#L29)) and instantiates a dedicated short-lived pool via `createPool(connectionString, 2)`. DDL migrations target Neon's **direct unpooled endpoint** (`DATABASE_URL_UNPOOLED`) to bypass PgBouncer transaction-pooling limitations.
- **Directory Resolution**: `resolveMigrationsDir()` searches `__dirname/migrations`, `<backendRoot>/src/db/migrations`, and `process.cwd()/src/db/migrations`, then filters `*.sql` files sorted lexicographically (`a.localeCompare(b)`).
- **Tracking Table (`schema_migrations`)**:
  ```sql
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ```
- **Per-Migration Atomicity & Checksum Verification**:
  - For each `.sql` file, `version` is derived by stripping `.sql` and `checksum` is computed via SHA-256 (`createHash('sha256').update(sql, 'utf8').digest('hex')`).
  - If `version` already exists in `schema_migrations`, execution is skipped; if the stored checksum differs from the file on disk, `migrate.ts` logs `DB_MIGRATION_CHECKSUM_MISMATCH` as a warning and still skips re-execution (never mutating or rolling back applied history).
  - Unapplied migrations run inside an explicit `BEGIN` -> `client.query(sql)` -> `INSERT INTO schema_migrations` -> `COMMIT` block, with `ROLLBACK` on error, and `directPool.end()` in `finally`.

### 2.2 Non-Destructive Forward-Only Workflow

All migrations (`001`–`008`) adhere to forward-only additive rules safe for live Neon databases:
- Use `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, and `ON CONFLICT ... DO NOTHING` for idempotency.
- When updating constraints (`002`, `004`, `006`, `007`, `008`), drop and recreate only the specific constraint/index cleanly inside the transaction or guard with `DO $$ ... EXCEPTION WHEN duplicate_object THEN NULL; END $$;`.
- Backfill existing rows safely (`003` backfills `verified_at`; `005` backfills `notifications.message` and `read_at`; `006` backfills `learning_opportunities` and links; `008` backfills `GROUP_FILE` rows from `PUBLIC` to `GROUP_ONLY`).
- Never drop production tables or columns destructively during automated startup (`npm run db:migrate && npm run start` in [render.yaml](../../../render.yaml#L10)).

---

## 3. Migration History (`001` through `008`)

| Migration File | Summary of Schema Changes |
| :--- | :--- |
| [001_initial_schema.sql](../../../backend/src/db/migrations/001_initial_schema.sql) | Defines `set_updated_at()` trigger function and creates 18 foundational tables across users/identity, academic structure, study groups, peer learning/matching, S3 document vault metadata, notifications, audit logs, and `revoked_tokens`. |
| [002_phase2_subjects_groups.sql](../../../backend/src/db/migrations/002_phase2_subjects_groups.sql) | Replaces global `subjects.code` uniqueness (`subjects_code_key`) with branch + semester scoped case-insensitive unique indexes (`idx_subjects_branch_sem_code_lower`, `idx_subjects_branch_sem_name_lower`); adds `status` (`ACTIVE`, `ARCHIVED`) and `join_policy` (`OPEN`, `RESTRICTED`) to `study_groups` with `idx_study_groups_status_policy`. |
| [003_phase3_s3_documents.sql](../../../backend/src/db/migrations/003_phase3_s3_documents.sql) | Extends `documents` with `upload_status` (`PENDING_UPLOAD`, `CONFIRMED`, `EXPIRED`, `FAILED`), `checksum_sha256`, `etag`, `verified_at`, `branch_id` FK, `semester_id` FK, and 3 query indexes; creates `pending_upload_intents` table with expiration tracking. |
| [004_smart_peer_connect.sql](../../../backend/src/db/migrations/004_smart_peer_connect.sql) | Extends `peer_learning_profiles` (discovery, `teach_topics` JSONB, `learn_topics`, knowledge level, methods, languages, formats, reliability metrics); creates `peer_availability_slots`, `peer_learning_requests`, `peer_match_requests`, `peer_blocks`; extends `matching_results` with `learning_request_id`, `criterion_scores`, explanations, and partial unique indexes. |
| [005_match_lifecycle_notifications_sessions.sql](../../../backend/src/db/migrations/005_match_lifecycle_notifications_sessions.sql) | Extends `notifications` (`message`, `related_entity_type`, `related_entity_id`, `read_at`, `dedup_key` partial unique index, `metadata` JSONB); adds `expires_at` to `peer_match_requests`; creates `peer_collaborations`, `peer_collaboration_sessions`, and `peer_collaboration_feedback`. |
| [006_unified_learning_opportunities.sql](../../../backend/src/db/migrations/006_unified_learning_opportunities.sql) | Creates `subject_topics` (with idempotent seed topics) and `learning_opportunities` (`LOOKING_TO_LEARN`, `AVAILABLE_TO_TEACH`, `MUTUAL_LEARNING`); extends `peer_learning_profiles` (`max_active_collaborations`, `learn_topics_structured`); backfills `peer_learning_requests` into `learning_opportunities` and links `matching_results`, `peer_match_requests`, and `peer_collaborations` (`opportunity_id`, `target_opportunity_id`, `DIRECT`/`RECIPROCAL`). |
| [007_fix_matching_results_legacy_index.sql](../../../backend/src/db/migrations/007_fix_matching_results_legacy_index.sql) | Replaces `idx_matching_results_legacy_pair` on `matching_results (student_id, matched_student_id)` with `WHERE learning_request_id IS NULL AND opportunity_id IS NULL` so opportunity-scoped rows do not collide with legacy profile-to-profile rows. |
| [008_phase3_neon_s3_collaborations.sql](../../../backend/src/db/migrations/008_phase3_neon_s3_collaborations.sql) | Extends `documents` with `collaboration_id` (`REFERENCES peer_collaborations(id) ON DELETE SET NULL`), `visibility`, `access_scope` (`PUBLIC`, `GROUP_ONLY`, `COLLABORATION_ONLY`, `PRIVATE`), and `COLLAB_FILE` / `RESOURCE` category support; backfills existing `GROUP_FILE` rows to `GROUP_ONLY`; extends `pending_upload_intents` with `collaboration_id` (`ON DELETE CASCADE`), `access_scope`, and `COLLAB_FILE` / `STUDY_RESOURCE` category support. |

---

## 4. Complete Table, Foreign Key, Constraint & Index Inventory

### 4.1 Identity, Audit & Security (`001`)

| Table | Primary Key & Unique Constraints | Key `CHECK` Constraints & Foreign Keys | Indexes & Triggers |
| :--- | :--- | :--- | :--- |
| `users` | PK `id`; `UNIQUE` on `cognito_sub`, `email`, `member_id` | `role IN ('SUPER_ADMIN', 'ADMIN', 'STUDENT')`, `status IN ('ACTIVE', 'INACTIVE')`, `semester BETWEEN 1 AND 12`, `study_mode IN ('Online', 'In-Person', 'Hybrid')` | `idx_users_email_lower` (`LOWER(email)`), `idx_users_member_id_upper` (`UPPER(member_id)`), `idx_users_role_status`, `idx_users_branch_semester`; `trg_users_updated_at` |
| `audit_logs` | PK `id` | Append-only `metadata JSONB` | `idx_audit_logs_created_at`, `idx_audit_logs_category`, `idx_audit_logs_actor_id` |
| `revoked_tokens` | PK `token_key` | Stores JWT revocation keys until `expires_at_ms` | `idx_revoked_tokens_expires_at` |

### 4.2 Academic Hierarchy (`001`, `002`, `006`)

| Table | Primary Key & Unique Constraints | Key `CHECK` Constraints & Foreign Keys | Indexes & Triggers |
| :--- | :--- | :--- | :--- |
| `academic_years` | PK `id`; `UNIQUE (label)` | `is_current`, `is_active` booleans | `trg_academic_years_updated_at` |
| `branches` | PK `id`; `UNIQUE (code)` | `is_active` boolean | `idx_branches_active`; `trg_branches_updated_at` |
| `semesters` | PK `id`; `UNIQUE (number)` | `number BETWEEN 1 AND 12` | `trg_semesters_updated_at` |
| `subjects` | PK `id` (global `subjects_code_key` dropped in `002`) | FKs: `branch_id -> branches(id) ON DELETE RESTRICT`, `semester_id -> semesters(id) ON DELETE RESTRICT`; `semester_number BETWEEN 1 AND 12`, `credits > 0` | `idx_subjects_branch_semester`, `idx_subjects_semester_id`, `idx_subjects_branch_sem_code_lower` (unique), `idx_subjects_branch_sem_name_lower` (unique); `trg_subjects_updated_at` |
| `subject_topics` (`006`) | PK `id`; `UNIQUE (subject_id, slug)` | FK: `subject_id -> subjects(id) ON DELETE CASCADE` | `idx_subject_topics_subject` |

### 4.3 Study Groups (`001`, `002`)

| Table | Primary Key & Unique Constraints | Key `CHECK` Constraints & Foreign Keys | Indexes & Triggers |
| :--- | :--- | :--- | :--- |
| `study_groups` | PK `id` | FKs: `subject_id -> subjects(id) ON DELETE SET NULL`, `creator_id -> users(id) ON DELETE SET NULL`; `study_mode IN ('Online', 'In-Person', 'Hybrid')`, `max_members BETWEEN 2 AND 100`, `semester BETWEEN 1 AND 12`, `status IN ('ACTIVE', 'ARCHIVED')` (`002`), `join_policy IN ('OPEN', 'RESTRICTED')` (`002`) | `idx_study_groups_branch_semester`, `idx_study_groups_subject_id`, `idx_study_groups_creator_id`, `idx_study_groups_status_policy` (`002`); `trg_study_groups_updated_at` |
| `group_memberships` | PK `id`; `UNIQUE (group_id, user_id)` | FKs: `group_id -> study_groups(id) ON DELETE CASCADE`, `user_id -> users(id) ON DELETE CASCADE`; `member_role IN ('CREATOR', 'MODERATOR', 'MEMBER')` | `idx_group_memberships_user_id` |
| `group_join_requests` | PK `id`; `UNIQUE (group_id, user_id)` | FKs: `group_id -> study_groups(id) ON DELETE CASCADE`, `user_id -> users(id) ON DELETE CASCADE`, `reviewed_by -> users(id) ON DELETE SET NULL`; `status IN ('PENDING', 'APPROVED', 'REJECTED')` | `idx_group_join_requests_group_status`, `idx_group_join_requests_user_id`; `trg_group_join_requests_updated_at` |

### 4.4 S3 Document Vault & Metadata (`001`, `003`, `008`)

| Table | Primary Key & Unique Constraints | Key `CHECK` Constraints & Foreign Keys | Indexes & Triggers |
| :--- | :--- | :--- | :--- |
| `documents` | PK `id`; `UNIQUE (object_key)` | FKs: `uploaded_by -> users(id) ON DELETE SET NULL`, `subject_id -> subjects(id) ON DELETE SET NULL`, `group_id -> study_groups(id) ON DELETE SET NULL`, `branch_id -> branches(id) ON DELETE SET NULL` (`003`), `semester_id -> semesters(id) ON DELETE SET NULL` (`003`), `collaboration_id -> peer_collaborations(id) ON DELETE SET NULL` (`008`). `CHECK`: `file_size_bytes >= 0`, `category IN ('PYQ', 'STUDY_RESOURCE', 'RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE', 'OTHER')` (`008`), `approval_status IN ('PENDING', 'APPROVED', 'REJECTED')`, `upload_status IN ('PENDING_UPLOAD', 'CONFIRMED', 'EXPIRED', 'FAILED')` (`003`), `visibility` & `access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE')` (`008`). | `idx_documents_category_status`, `idx_documents_branch_semester`, `idx_documents_subject_id`, `idx_documents_uploaded_by`, `idx_documents_group_id`, `idx_documents_group_created` (`003`), `idx_documents_uploader_created` (`003`), `idx_documents_approval_created` (`003`), `idx_documents_collaboration_created` (`008`), `idx_documents_access_scope` (`008`); `trg_documents_updated_at` |
| `pending_upload_intents` (`003`, `008`) | PK `id`; `UNIQUE (object_key)` | FKs: `uploaded_by -> users(id) ON DELETE SET NULL`, `group_id -> study_groups(id) ON DELETE CASCADE`, `subject_id -> subjects(id) ON DELETE SET NULL`, `collaboration_id -> peer_collaborations(id) ON DELETE CASCADE` (`008`). `CHECK`: `expected_size_bytes > 0`, `category IN ('PYQ', 'RESOURCE', 'STUDY_RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE')` (`008`), `status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED')`, `access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE')` (`008`). | `idx_pending_uploads_status_expires`, `idx_pending_uploads_user`, `idx_pending_uploads_collab` (`008`); `trg_pending_uploads_updated_at` |
| `pyq_metadata` | PK `id`; `UNIQUE (document_id)` | FK: `document_id -> documents(id) ON DELETE CASCADE`; `semester BETWEEN 1 AND 12`, `exam_type IN ('Mid-Semester', 'End-Semester', 'Supplementary', 'Quiz')` | `idx_pyq_metadata_filters`, `idx_pyq_metadata_subject_code`; `trg_pyq_metadata_updated_at` |
| `study_resource_metadata` | PK `id`; `UNIQUE (document_id)` | FK: `document_id -> documents(id) ON DELETE CASCADE`; `semester BETWEEN 1 AND 12`, `resource_type IN ('Notes', 'PDF Guide', 'Lab Manual', 'Question Bank')` | `idx_study_resource_filters`, `idx_study_resource_subject_code`; `trg_study_resource_metadata_updated_at` |
| `notes_pool_items` | PK `id`; `UNIQUE (document_id)` | FK: `document_id -> documents(id) ON DELETE CASCADE`; `semester BETWEEN 1 AND 12`, `upvotes >= 0` | `idx_notes_pool_filters`; `trg_notes_pool_items_updated_at` |

### 4.5 Smart Peer Connect, Collaborations, Sessions & Notifications (`001`, `004`, `005`, `006`, `007`)

| Table | Primary Key & Unique Constraints | Key `CHECK` Constraints & Foreign Keys | Indexes & Triggers |
| :--- | :--- | :--- | :--- |
| `peer_learning_profiles` | PK `id`; `UNIQUE (user_id)` | FK: `user_id -> users(id) ON DELETE CASCADE`; `rating BETWEEN 0 AND 5`, `sessions_completed >= 0`, `current_knowledge_level IN ('Beginner', 'Intermediate', 'Advanced')` (`004`), `max_active_collaborations BETWEEN 1 AND 50` (`006`) | `idx_peer_profiles_available`, `idx_peer_profiles_discoverable` (`004`); `trg_peer_learning_profiles_updated_at` |
| `tutoring_requests` | PK `id` | FKs: `tutor_profile_id -> peer_learning_profiles(id) ON DELETE CASCADE`, `student_id -> users(id) ON DELETE CASCADE`; `status IN ('Pending', 'Accepted', 'Declined', 'Completed', 'Cancelled')` | `idx_tutoring_requests_tutor_status`, `idx_tutoring_requests_student_id`; `trg_tutoring_requests_updated_at` |
| `peer_availability_slots` (`004`) | PK `id` | FK: `user_id -> users(id) ON DELETE CASCADE`; `day_of_week BETWEEN 0 AND 6`, `start_minute BETWEEN 0 AND 1439`, `end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute` | `idx_peer_availability_user_day`; `trg_peer_availability_slots_updated_at` |
| `peer_learning_requests` (`004`) | PK `id` | FKs: `requester_id -> users(id) ON DELETE CASCADE`, `subject_id -> subjects(id) ON DELETE SET NULL`; `knowledge_level`, `session_duration_minutes BETWEEN 15 AND 240`, `status IN ('OPEN', 'MATCHED', 'CLOSED', 'CANCELLED')` | `idx_peer_requests_requester_status`; `trg_peer_learning_requests_updated_at` |
| `learning_opportunities` (`006`) | PK `id`; `UNIQUE (legacy_learning_request_id)` | FKs: `student_id -> users(id) ON DELETE CASCADE`, `subject_id`, `reverse_subject_id -> subjects(id) ON DELETE SET NULL`, `legacy_learning_request_id -> peer_learning_requests(id) ON DELETE SET NULL`; `opportunity_type IN ('LOOKING_TO_LEARN', 'AVAILABLE_TO_TEACH', 'MUTUAL_LEARNING')`, `status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'FULFILLED', 'EXPIRED', 'CANCELLED')` | `idx_learning_opps_student_type_status`, `idx_learning_opps_discovery`, `idx_learning_opps_subject_status`; `trg_learning_opportunities_updated_at` |
| `matching_results` (`001`, `004`, `006`, `007`) | PK `id` | FKs: `student_id`, `matched_student_id -> users(id) ON DELETE CASCADE`, `learning_request_id -> peer_learning_requests(id) ON DELETE CASCADE`, `opportunity_id -> learning_opportunities(id) ON DELETE CASCADE`, `target_opportunity_id -> learning_opportunities(id) ON DELETE SET NULL`; `recommendation_type IN ('DIRECT', 'RECIPROCAL')` | `idx_matching_results_student_score`, `idx_matching_results_legacy_pair` (`007`), `idx_matching_results_request_candidate` (`004`), `idx_matching_results_opp_candidate` (`006`); `trg_matching_results_updated_at` |
| `peer_match_requests` (`004`, `005`, `006`) | PK `id` | FKs: `requester_id`, `candidate_id -> users(id) ON DELETE CASCADE`, `learning_request_id -> peer_learning_requests(id) ON DELETE CASCADE` (nullable in `006`), `opportunity_id -> learning_opportunities(id) ON DELETE CASCADE`, `target_opportunity_id -> learning_opportunities(id) ON DELETE SET NULL`; `requester_id <> candidate_id`, `chk_peer_match_requests_source_ref` (`006`), `status IN ('Pending', 'Accepted', 'Declined', 'Cancelled', 'Expired')` | `idx_peer_match_unique_pending`, `idx_peer_match_unique_pending_opp`, `idx_peer_match_requests_candidate_status`, `idx_peer_match_requests_learning_request_status`, `idx_peer_match_requests_opportunity_status`, `idx_peer_match_requests_pending_expires`; `trg_peer_match_requests_updated_at` |
| `peer_blocks` (`004`) | PK `id`; `UNIQUE (blocker_id, blocked_id)` | FKs: `blocker_id`, `blocked_id -> users(id) ON DELETE CASCADE`; `blocker_id <> blocked_id` | Unique `(blocker_id, blocked_id)` |
| `peer_collaborations` (`005`, `006`) | PK `id`; `UNIQUE (match_request_id)` | FKs: `match_request_id -> peer_match_requests(id) ON DELETE CASCADE`, `learning_request_id -> peer_learning_requests(id) ON DELETE CASCADE` (nullable in `006`), `requester_id`, `candidate_id -> users(id) ON DELETE CASCADE`, `subject_id -> subjects(id) ON DELETE SET NULL`, `opportunity_id`, `target_opportunity_id -> learning_opportunities(id) ON DELETE SET NULL`; `requester_id <> candidate_id`, `status IN ('Active', 'Paused', 'Completed', 'Cancelled')`, `collaboration_mode IN ('DIRECT', 'RECIPROCAL')`, `chk_peer_collaborations_source_ref` | `idx_peer_collaborations_requester_status`, `idx_peer_collaborations_candidate_status`, `idx_peer_collaborations_opportunity`; `trg_peer_collaborations_updated_at` |
| `peer_collaboration_sessions` (`005`) | PK `id` | FKs: `collaboration_id -> peer_collaborations(id) ON DELETE CASCADE`, `proposed_by -> users(id) ON DELETE CASCADE`, `responded_by -> users(id) ON DELETE SET NULL`; `end_at > start_at`, `status IN ('Proposed', 'Confirmed', 'Reschedule Requested', 'Declined', 'Cancelled', 'Completed')` | `idx_peer_sessions_collab_start`, `idx_peer_sessions_status_window`; `trg_peer_collaboration_sessions_updated_at` |
| `peer_collaboration_feedback` (`005`) | PK `id`; `UNIQUE (collaboration_id, reviewer_id)` | FKs: `collaboration_id -> peer_collaborations(id) ON DELETE CASCADE`, `reviewer_id`, `reviewee_id -> users(id) ON DELETE CASCADE`; `rating BETWEEN 1 AND 5`, `reviewer_id <> reviewee_id` | `idx_peer_feedback_reviewee`; `trg_peer_collaboration_feedback_updated_at` |
| `notifications` (`001`, `005`) | PK `id` | FK: `user_id -> users(id) ON DELETE CASCADE` | `idx_notifications_user_unread`, `idx_notifications_user_dedup` (unique `WHERE dedup_key IS NOT NULL`), `idx_notifications_user_unread_created` |
