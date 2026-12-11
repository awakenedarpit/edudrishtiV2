-- =============================================================================
-- EduDrishti Phase 2 Migration: Scoped Subject Uniqueness & Study Group Policy
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Subjects: Replace global code uniqueness with branch + semester scoped uniqueness
-- -----------------------------------------------------------------------------
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_code_key;
DROP INDEX IF EXISTS subjects_code_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subjects_branch_sem_code_lower
  ON subjects (branch_id, semester_number, LOWER(code));

CREATE UNIQUE INDEX IF NOT EXISTS idx_subjects_branch_sem_name_lower
  ON subjects (branch_id, semester_number, LOWER(name));

-- -----------------------------------------------------------------------------
-- 2. Study Groups: Add lifecycle status and join policy
-- -----------------------------------------------------------------------------
ALTER TABLE study_groups
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE'
  CHECK (status IN ('ACTIVE', 'ARCHIVED'));

ALTER TABLE study_groups
  ADD COLUMN IF NOT EXISTS join_policy TEXT NOT NULL DEFAULT 'OPEN'
  CHECK (join_policy IN ('OPEN', 'RESTRICTED'));

CREATE INDEX IF NOT EXISTS idx_study_groups_status_policy
  ON study_groups (status, join_policy);
