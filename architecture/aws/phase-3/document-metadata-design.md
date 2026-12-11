# EduDrishti Phase 3: Document Metadata Design

> **Database Architecture Note:** All document metadata tables, upload intents, academic references, study group links, and peer collaboration links reside in **Neon PostgreSQL** (schema migrations `001` through `008` executed via `backend/src/db/migrate.ts`). Amazon Aurora, RDS, RDS Proxy, and DynamoDB are not used.

---

## 1. Overview

EduDrishti models document storage metadata across two core Phase 3 tables — `documents` and `pending_upload_intents` — alongside three category-specific extension tables (`pyq_metadata`, `study_resource_metadata`, `notes_pool_items`). The schema is established incrementally across:
- [`backend/src/db/migrations/001_initial_schema.sql`](../../../backend/src/db/migrations/001_initial_schema.sql) — base `documents`, `pyq_metadata`, `study_resource_metadata`, `notes_pool_items`, `users`, `academic_years`, `branches`, `semesters`, `subjects`, `study_groups`.
- [`backend/src/db/migrations/003_phase3_s3_documents.sql`](../../../backend/src/db/migrations/003_phase3_s3_documents.sql) — S3 verification columns (`upload_status`, `checksum_sha256`, `etag`, `verified_at`), normalized FKs (`branch_id`, `semester_id`), indexes, and the `pending_upload_intents` table.
- [`backend/src/db/migrations/005_match_lifecycle_notifications_sessions.sql`](../../../backend/src/db/migrations/005_match_lifecycle_notifications_sessions.sql) — `peer_collaborations` table.
- [`backend/src/db/migrations/008_phase3_neon_s3_collaborations.sql`](../../../backend/src/db/migrations/008_phase3_neon_s3_collaborations.sql) — `collaboration_id`, `visibility`, `access_scope`, `COLLAB_FILE` category enum expansion, and `GROUP_FILE` access-scope backfill.

---

## 2. Mermaid Diagram #5: Database Document Metadata Relationship

```mermaid
erDiagram
  users {
    TEXT id PK
    TEXT cognito_sub
    TEXT email
    TEXT role
    TEXT status
  }

  academic_years {
    TEXT id PK
    TEXT label
    BOOLEAN is_current
    BOOLEAN is_active
  }

  branches {
    TEXT id PK
    TEXT code
    TEXT name
  }

  semesters {
    TEXT id PK
    INTEGER number
    TEXT label
    TEXT academic_year
  }

  subjects {
    TEXT id PK
    TEXT code
    TEXT name
    TEXT branch_id FK
    TEXT semester_id FK
  }

  study_groups {
    TEXT id PK
    TEXT name
    TEXT subject_id FK
    TEXT creator_id FK
    TEXT status
  }

  peer_collaborations {
    TEXT id PK
    TEXT requester_id FK
    TEXT candidate_id FK
    TEXT subject_id FK
    TEXT status
  }

  pending_upload_intents {
    TEXT id PK
    TEXT object_key UK
    TEXT bucket_name
    TEXT category
    TEXT original_filename
    TEXT expected_mime_type
    BIGINT expected_size_bytes
    TEXT checksum_sha256
    TEXT uploaded_by FK
    TEXT group_id FK
    TEXT collaboration_id FK
    TEXT access_scope
    TEXT academic_year
    TEXT branch
    INTEGER semester
    TEXT subject_id FK
    TEXT status
    TIMESTAMPTZ expires_at
  }

  documents {
    TEXT id PK
    TEXT original_filename
    TEXT object_key UK
    TEXT bucket_name
    BIGINT file_size_bytes
    TEXT mime_type
    TEXT uploaded_by FK
    TEXT category
    TEXT approval_status
    TEXT upload_status
    TEXT checksum_sha256
    TEXT etag
    TIMESTAMPTZ verified_at
    TEXT academic_year
    TEXT branch
    TEXT branch_id FK
    INTEGER semester
    TEXT semester_id FK
    TEXT subject_id FK
    TEXT group_id FK
    TEXT collaboration_id FK
    TEXT visibility
    TEXT access_scope
  }

  pyq_metadata {
    TEXT id PK
    TEXT document_id UK
    TEXT title
    TEXT academic_year
    TEXT branch
    INTEGER semester
    TEXT subject_code
    TEXT exam_type
  }

  study_resource_metadata {
    TEXT id PK
    TEXT document_id UK
    TEXT title
    TEXT resource_type
    TEXT branch
    INTEGER semester
    TEXT subject_code
  }

  notes_pool_items {
    TEXT id PK
    TEXT document_id UK
    TEXT title
    TEXT branch
    INTEGER semester
    TEXT subject_code
    INTEGER upvotes
  }

  users ||--o{ documents : "uploaded_by (SET NULL)"
  users ||--o{ pending_upload_intents : "uploaded_by (SET NULL)"
  branches ||--o{ subjects : "branch_id (RESTRICT)"
  semesters ||--o{ subjects : "semester_id (RESTRICT)"
  branches ||--o{ documents : "branch_id (SET NULL)"
  semesters ||--o{ documents : "semester_id (SET NULL)"
  subjects ||--o{ documents : "subject_id (SET NULL)"
  subjects ||--o{ pending_upload_intents : "subject_id (SET NULL)"
  study_groups ||--o{ documents : "group_id (SET NULL)"
  study_groups ||--o{ pending_upload_intents : "group_id (CASCADE)"
  peer_collaborations ||--o{ documents : "collaboration_id (SET NULL)"
  peer_collaborations ||--o{ pending_upload_intents : "collaboration_id (CASCADE)"
  academic_years ||--o{ semesters : "academic_year label"
  academic_years ||--o{ documents : "academic_year label"
  documents ||--o| pyq_metadata : "document_id (CASCADE)"
  documents ||--o| study_resource_metadata : "document_id (CASCADE)"
  documents ||--o| notes_pool_items : "document_id (CASCADE)"
```

> **Schema Note on `academic_years`:** `academic_years` (`001_initial_schema.sql`) defines the valid academic year labels (`label TEXT NOT NULL UNIQUE`). In `documents`, `pending_upload_intents`, `semesters`, and `pyq_metadata`, `academic_year` is stored as a `TEXT` label column (logical reference) rather than an enforced SQL `FOREIGN KEY` constraint, whereas `users`, `branches`, `semesters`, `subjects`, `study_groups`, and `peer_collaborations` have explicit `REFERENCES` foreign keys.

---

## 3. Table Schemas & Constraints

### 3.1 `documents` (Migrations `001` + `003` + `008`)

| Column | Type & Constraints | Origin Migration | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | `001` | Application ID (`doc-<uuid>`) |
| `original_filename` | `TEXT NOT NULL` | `001` | Original uploaded filename for display and `Content-Disposition` |
| `object_key` | `TEXT NOT NULL UNIQUE` | `001` | Server-generated S3 object key under one of the 5 prefixes |
| `bucket_name` | `TEXT NOT NULL` | `001` | Target S3 bucket (`DocumentsBucketName` / `AWS_S3_BUCKET`) |
| `file_size_bytes` | `BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0)` | `001` | Verified object byte length from S3 `HeadObjectCommand` |
| `mime_type` | `TEXT NOT NULL DEFAULT 'application/pdf'` | `001` | Normalized verified MIME type from S3 `HeadObjectCommand` |
| `uploaded_by` | `TEXT REFERENCES users(id) ON DELETE SET NULL` | `001` | Uploader user ID |
| `category` | `TEXT NOT NULL CHECK (category IN ('PYQ', 'STUDY_RESOURCE', 'RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE', 'OTHER'))` | `001` / `008` | Document category (`008` added `RESOURCE` and `COLLAB_FILE`) |
| `approval_status` | `TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED'))` | `001` | Moderation state |
| `upload_status` | `TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (upload_status IN ('PENDING_UPLOAD', 'CONFIRMED', 'EXPIRED', 'FAILED'))` | `003` | Upload verification lifecycle state |
| `checksum_sha256` | `TEXT` | `003` | Verified SHA-256 hex digest |
| `etag` | `TEXT` | `003` | S3 `ETag` returned by `HeadObjectCommand` |
| `verified_at` | `TIMESTAMPTZ` | `003` | Timestamp when S3 object passed `HeadObjectCommand` checks |
| `academic_year` | `TEXT` | `001` | Academic year label (e.g., `'2025-26'`) |
| `branch` | `TEXT` | `001` | Branch code/name text |
| `branch_id` | `TEXT REFERENCES branches(id) ON DELETE SET NULL` | `003` | Normalized FK to `branches` (resolved via `resolveBranchIdSafely`) |
| `semester` | `INTEGER CHECK (semester IS NULL OR (semester BETWEEN 1 AND 12))` | `001` | Semester number (`1..12`) |
| `semester_id` | `TEXT REFERENCES semesters(id) ON DELETE SET NULL` | `003` | Normalized FK to `semesters` (resolved via `resolveSemesterIdSafely`) |
| `subject_id` | `TEXT REFERENCES subjects(id) ON DELETE SET NULL` | `001` | Normalized FK to `subjects` |
| `subject_name` | `TEXT` | `001` | Subject display name |
| `subject_code` | `TEXT` | `001` | Subject code |
| `exam_type` | `TEXT` | `001` | PYQ exam type (`Mid-Semester`, `End-Semester`, `Supplementary`, `Quiz`) |
| `group_id` | `TEXT REFERENCES study_groups(id) ON DELETE SET NULL` | `001` | Owning study group for `GROUP_FILE` documents |
| `collaboration_id` | `TEXT REFERENCES peer_collaborations(id) ON DELETE SET NULL` | `008` | Owning peer collaboration for `COLLAB_FILE` documents |
| `visibility` | `TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'))` | `008` | Visibility scope (backfilled to `'GROUP_ONLY'` for existing `GROUP_FILE` rows) |
| `access_scope` | `TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'))` | `008` | Authoritative access scope enforced alongside `category` |
| `upload_timestamp` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | `001` | Upload timestamp |
| `created_at`, `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | `001` | Audit timestamps (`trg_documents_updated_at` executes `set_updated_at()`) |

### 3.2 `pending_upload_intents` (Migrations `003` + `008`)

| Column | Type & Constraints | Origin Migration | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | `003` | Intent ID (`intent-<uuid>`) |
| `object_key` | `TEXT NOT NULL UNIQUE` | `003` | Server-generated S3 object key reserved for upload |
| `bucket_name` | `TEXT NOT NULL` | `003` | Target S3 bucket |
| `category` | `TEXT NOT NULL CHECK (category IN ('PYQ', 'RESOURCE', 'STUDY_RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE'))` | `003` / `008` | Intent category (`008` added `STUDY_RESOURCE` and `COLLAB_FILE`) |
| `original_filename` | `TEXT NOT NULL` | `003` | Sanitized-checked original filename |
| `expected_mime_type` | `TEXT NOT NULL` | `003` | Normalized MIME type bound to the presigned `PUT` signature |
| `expected_size_bytes` | `BIGINT NOT NULL CHECK (expected_size_bytes > 0)` | `003` | Declared byte size (or `25 MB` cap if omitted) |
| `checksum_sha256` | `TEXT` | `003` | Optional client WebCrypto SHA-256 digest |
| `uploaded_by` | `TEXT REFERENCES users(id) ON DELETE SET NULL` | `003` | Requesting user ID (verified on `confirm-upload`) |
| `group_id` | `TEXT REFERENCES study_groups(id) ON DELETE CASCADE` | `003` | Target group for `GROUP_FILE` |
| `collaboration_id` | `TEXT REFERENCES peer_collaborations(id) ON DELETE CASCADE` | `008` | Target collaboration for `COLLAB_FILE` |
| `access_scope` | `TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'))` | `008` | Resolved access scope (`GROUP_ONLY` / `COLLABORATION_ONLY` / `PUBLIC`) |
| `academic_year`, `branch`, `semester`, `subject_name`, `subject_code`, `exam_type` | `TEXT` / `INTEGER` | `003` | Deferred metadata copied to `documents` on confirmation |
| `subject_id` | `TEXT REFERENCES subjects(id) ON DELETE SET NULL` | `003` | Target subject ID |
| `status` | `TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED'))` | `003` | Reservation lifecycle state |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | `003` | `NOW() + INTERVAL '15 minutes'` |
| `created_at`, `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | `003` | Audit timestamps (`trg_pending_uploads_updated_at`) |

### 3.3 Category Extension Tables (`001_initial_schema.sql`)

- **`pyq_metadata`:** `id`, `document_id` (`UNIQUE REFERENCES documents(id) ON DELETE CASCADE`), `title`, `academic_year`, `branch`, `semester`, `subject`, `subject_code`, `exam_type` (`Mid-Semester | End-Semester | Supplementary | Quiz`).
- **`study_resource_metadata`:** `id`, `document_id` (`UNIQUE REFERENCES documents(id) ON DELETE CASCADE`), `title`, `description`, `resource_type` (`Notes | PDF Guide | Lab Manual | Question Bank`), `branch`, `semester`, `subject`, `subject_code`.
- **`notes_pool_items`:** `id`, `document_id` (`UNIQUE REFERENCES documents(id) ON DELETE CASCADE`), `title`, `summary`, `branch`, `semester`, `subject`, `subject_code`, `tags TEXT[]`, `upvotes INTEGER CHECK (upvotes >= 0)`.

---

## 4. Category, Scope & Visibility Mapping

Defined in [`backend/src/services/s3Service.ts`](../../../backend/src/services/s3Service.ts) and [`backend/src/services/filesService.ts`](../../../backend/src/services/filesService.ts):

- `PYQ` (`pyqs/`) -> `access_scope = 'PUBLIC'`, `visibility = 'PUBLIC'`
- `STUDY_RESOURCE` (`study-resources/`) -> `access_scope = 'PUBLIC'`, `visibility = 'PUBLIC'`
- `NOTES_POOL` (`notes-pool/`) -> `access_scope = 'PUBLIC'`, `visibility = 'PUBLIC'`
- `GROUP_FILE` (`group-attachments/`) -> `access_scope = 'GROUP_ONLY'`, `visibility = 'GROUP_ONLY'`
- `COLLAB_FILE` (`collaborations/`) -> `access_scope = 'COLLABORATION_ONLY'`, `visibility = 'COLLABORATION_ONLY'`

Migration `008_phase3_neon_s3_collaborations.sql` also idempotently backfills existing `GROUP_FILE` rows from `'PUBLIC'` to `'GROUP_ONLY'`.

---

## 5. Indexes Across `documents` and `pending_upload_intents`

| Table | Index Name | Definition / Columns | Origin | Primary Query Pattern Supported |
| :--- | :--- | :--- | :--- | :--- |
| `documents` | `documents_object_key_key` | `UNIQUE (object_key)` | `001` | Collision-free S3 key mapping & lookup |
| `documents` | `idx_documents_category_status` | `(category, approval_status)` | `001` | Public vault & moderation filtering |
| `documents` | `idx_documents_branch_semester` | `(branch, semester)` | `001` | Academic branch/semester filtering |
| `documents` | `idx_documents_subject_id` | `(subject_id)` | `001` | Subject-scoped document queries |
| `documents` | `idx_documents_uploaded_by` | `(uploaded_by)` | `001` | User upload lookups |
| `documents` | `idx_documents_group_id` | `(group_id)` | `001` | Group attachment lookup & deletion |
| `documents` | `idx_documents_group_created` | `(group_id, created_at DESC)` | `003` | Paginated group attachment feeds |
| `documents` | `idx_documents_uploader_created` | `(uploaded_by, created_at DESC)` | `003` | User's recent uploads |
| `documents` | `idx_documents_approval_created` | `(approval_status, created_at DESC)` | `003` | Moderation queue sorting |
| `documents` | `idx_documents_collaboration_created` | `(collaboration_id, created_at DESC)` | `008` | Collaboration shared document list (`listCollaborationFiles`) |
| `documents` | `idx_documents_access_scope` | `(access_scope, category, approval_status)` | `008` | Access-scope + approval filtered listings |
| `pending_upload_intents` | `pending_upload_intents_object_key_key` | `UNIQUE (object_key)` | `003` | Fallback `confirm-upload` lookup by `objectKey` |
| `pending_upload_intents` | `idx_pending_uploads_status_expires` | `(status, expires_at)` | `003` | `cleanupAbandonedUploads` (`SKIP LOCKED`) expired sweep |
| `pending_upload_intents` | `idx_pending_uploads_user` | `(uploaded_by, status)` | `003` | Per-user pending upload lookups |
| `pending_upload_intents` | `idx_pending_uploads_collab` | `(collaboration_id, status)` | `008` | Expiring pending intents when a collaboration is cancelled |
