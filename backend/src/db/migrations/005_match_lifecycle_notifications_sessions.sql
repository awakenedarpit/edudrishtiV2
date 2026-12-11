-- =============================================================================
-- EduDrishti Phase 5 Migration: Match Lifecycle, Notifications, Collaborations & Sessions
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend notifications table with structured delivery, entity refs & dedup
-- -----------------------------------------------------------------------------
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS message TEXT;

UPDATE notifications
SET message = description
WHERE message IS NULL;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS related_entity_type TEXT;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS related_entity_id TEXT;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

UPDATE notifications
SET read_at = created_at
WHERE is_read = TRUE
  AND read_at IS NULL;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS dedup_key TEXT;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_dedup
  ON notifications (user_id, dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON notifications (user_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Extend peer_match_requests with expiration tracking
-- -----------------------------------------------------------------------------
ALTER TABLE peer_match_requests
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days');

CREATE INDEX IF NOT EXISTS idx_peer_match_requests_pending_expires
  ON peer_match_requests (status, expires_at)
  WHERE status = 'Pending';

-- -----------------------------------------------------------------------------
-- 3. Peer collaborations created when match requests are accepted
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_collaborations (
  id TEXT PRIMARY KEY,
  match_request_id TEXT NOT NULL UNIQUE REFERENCES peer_match_requests(id) ON DELETE CASCADE,
  learning_request_id TEXT NOT NULL REFERENCES peer_learning_requests(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  topics TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  learning_goal TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Paused', 'Completed', 'Cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (requester_id <> candidate_id)
);

CREATE INDEX IF NOT EXISTS idx_peer_collaborations_requester_status
  ON peer_collaborations (requester_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_peer_collaborations_candidate_status
  ON peer_collaborations (candidate_id, status, updated_at DESC);

DROP TRIGGER IF EXISTS trg_peer_collaborations_updated_at ON peer_collaborations;
CREATE TRIGGER trg_peer_collaborations_updated_at
  BEFORE UPDATE ON peer_collaborations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Peer collaboration sessions (scheduling, confirmation & rescheduling)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_collaboration_sessions (
  id TEXT PRIMARY KEY,
  collaboration_id TEXT NOT NULL REFERENCES peer_collaborations(id) ON DELETE CASCADE,
  proposed_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject_topic TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  format TEXT NOT NULL,
  location_or_link TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Proposed' CHECK (status IN ('Proposed', 'Confirmed', 'Reschedule Requested', 'Declined', 'Cancelled', 'Completed')),
  responded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  reschedule_note TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_peer_sessions_collab_start
  ON peer_collaboration_sessions (collaboration_id, start_at DESC);

CREATE INDEX IF NOT EXISTS idx_peer_sessions_status_window
  ON peer_collaboration_sessions (status, start_at, end_at);

DROP TRIGGER IF EXISTS trg_peer_collaboration_sessions_updated_at ON peer_collaboration_sessions;
CREATE TRIGGER trg_peer_collaboration_sessions_updated_at
  BEFORE UPDATE ON peer_collaboration_sessions
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Peer collaboration feedback & reliability tracking
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_collaboration_feedback (
  id TEXT PRIMARY KEY,
  collaboration_id TEXT NOT NULL REFERENCES peer_collaborations(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  attended BOOLEAN NOT NULL DEFAULT TRUE,
  helpfulness_tags TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (collaboration_id, reviewer_id),
  CHECK (reviewer_id <> reviewee_id)
);

CREATE INDEX IF NOT EXISTS idx_peer_feedback_reviewee
  ON peer_collaboration_feedback (reviewee_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_peer_collaboration_feedback_updated_at ON peer_collaboration_feedback;
CREATE TRIGGER trg_peer_collaboration_feedback_updated_at
  BEFORE UPDATE ON peer_collaboration_feedback
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
