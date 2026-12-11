-- =============================================================================
-- EduDrishti Phase 3 Migration: S3 Document Verification & Pending Upload Intents
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend documents table with S3 verification & academic reference metadata
-- -----------------------------------------------------------------------------
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS upload_status TEXT NOT NULL DEFAULT 'CONFIRMED'
  CHECK (upload_status IN ('PENDING_UPLOAD', 'CONFIRMED', 'EXPIRED', 'FAILED'));

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT;

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS etag TEXT;

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS semester_id TEXT REFERENCES semesters(id) ON DELETE SET NULL;

UPDATE documents
SET verified_at = COALESCE(verified_at, created_at)
WHERE upload_status = 'CONFIRMED'
  AND verified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_documents_group_created
  ON documents (group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_uploader_created
  ON documents (uploaded_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_approval_created
  ON documents (approval_status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Pending Upload Intents (S3 presigned upload tracking prior to verification)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pending_upload_intents (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  bucket_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('PYQ', 'RESOURCE', 'NOTES_POOL', 'GROUP_FILE')),
  original_filename TEXT NOT NULL,
  expected_mime_type TEXT NOT NULL,
  expected_size_bytes BIGINT NOT NULL CHECK (expected_size_bytes > 0),
  checksum_sha256 TEXT,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  group_id TEXT REFERENCES study_groups(id) ON DELETE CASCADE,
  academic_year TEXT,
  branch TEXT,
  semester INTEGER,
  subject_name TEXT,
  subject_code TEXT,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  exam_type TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pending_uploads_status_expires
  ON pending_upload_intents (status, expires_at);

CREATE INDEX IF NOT EXISTS idx_pending_uploads_user
  ON pending_upload_intents (uploaded_by, status);

DROP TRIGGER IF EXISTS trg_pending_uploads_updated_at ON pending_upload_intents;
CREATE TRIGGER trg_pending_uploads_updated_at
  BEFORE UPDATE ON pending_upload_intents
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
