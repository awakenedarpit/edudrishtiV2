-- =============================================================================
-- EduDrishti Phase 3 Migration: Neon S3 Collaborations & Access Scope Metadata
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend documents table with collaboration_id, visibility, access_scope,
--    and COLLAB_FILE category support
-- -----------------------------------------------------------------------------
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS collaboration_id TEXT REFERENCES peer_collaborations(id) ON DELETE SET NULL;

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'PUBLIC'
  CHECK (visibility IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'));

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS access_scope TEXT NOT NULL DEFAULT 'PUBLIC'
  CHECK (access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'));

ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_category_check;
ALTER TABLE documents
  ADD CONSTRAINT documents_category_check
  CHECK (category IN ('PYQ', 'STUDY_RESOURCE', 'RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE', 'OTHER'));

-- Idempotently backfill existing GROUP_FILE rows from PUBLIC -> GROUP_ONLY
UPDATE documents
SET visibility = 'GROUP_ONLY',
    access_scope = 'GROUP_ONLY'
WHERE category = 'GROUP_FILE'
  AND access_scope = 'PUBLIC';

CREATE INDEX IF NOT EXISTS idx_documents_collaboration_created
  ON documents (collaboration_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_access_scope
  ON documents (access_scope, category, approval_status);

-- -----------------------------------------------------------------------------
-- 2. Extend pending_upload_intents table with collaboration_id, access_scope,
--    and COLLAB_FILE category support
-- -----------------------------------------------------------------------------
ALTER TABLE pending_upload_intents
  ADD COLUMN IF NOT EXISTS collaboration_id TEXT REFERENCES peer_collaborations(id) ON DELETE CASCADE;

ALTER TABLE pending_upload_intents
  ADD COLUMN IF NOT EXISTS access_scope TEXT NOT NULL DEFAULT 'PUBLIC'
  CHECK (access_scope IN ('PUBLIC', 'GROUP_ONLY', 'COLLABORATION_ONLY', 'PRIVATE'));

ALTER TABLE pending_upload_intents DROP CONSTRAINT IF EXISTS pending_upload_intents_category_check;
ALTER TABLE pending_upload_intents
  ADD CONSTRAINT pending_upload_intents_category_check
  CHECK (category IN ('PYQ', 'RESOURCE', 'STUDY_RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'COLLAB_FILE'));

CREATE INDEX IF NOT EXISTS idx_pending_uploads_collab
  ON pending_upload_intents (collaboration_id, status);
