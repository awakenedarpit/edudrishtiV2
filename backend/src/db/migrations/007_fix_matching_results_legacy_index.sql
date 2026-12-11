-- =============================================================================
-- EduDrishti Phase 7 Migration: Scope idx_matching_results_legacy_pair to legacy rows
-- =============================================================================
-- Replaces the partial unique index on (student_id, matched_student_id) so that
-- opportunity-scoped rows (opportunity_id IS NOT NULL, learning_request_id IS NULL)
-- do not collide with legacy profile-to-profile rows.

DROP INDEX IF EXISTS idx_matching_results_legacy_pair;

CREATE UNIQUE INDEX IF NOT EXISTS idx_matching_results_legacy_pair
  ON matching_results (student_id, matched_student_id)
  WHERE learning_request_id IS NULL AND opportunity_id IS NULL;
