-- =============================================================================
-- EduDrishti Phase 4 Migration: Smart Peer Connect & Availability Matching
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend peer_learning_profiles with discovery, topic, and reliability fields
-- -----------------------------------------------------------------------------
ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS discoverable BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS learning_intro TEXT NOT NULL DEFAULT '';

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS teach_topics JSONB NOT NULL DEFAULT '[]'::JSONB;

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS learn_topics TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS current_knowledge_level TEXT NOT NULL DEFAULT 'Intermediate'
  CHECK (current_knowledge_level IN ('Beginner', 'Intermediate', 'Advanced'));

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS preferred_learning_methods TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS languages TEXT[] NOT NULL DEFAULT ARRAY['English']::TEXT[];

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS preferred_formats TEXT[] NOT NULL DEFAULT ARRAY['Online']::TEXT[];

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS reliability_score NUMERIC(5,2);

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS completed_collaborations INTEGER NOT NULL DEFAULT 0;

ALTER TABLE peer_learning_profiles
  ADD COLUMN IF NOT EXISTS declined_or_cancelled_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_peer_profiles_discoverable
  ON peer_learning_profiles (discoverable, is_available);

-- -----------------------------------------------------------------------------
-- 2. Structured weekly availability slots per user
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_availability_slots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_minute SMALLINT NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute SMALLINT NOT NULL CHECK (end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_peer_availability_user_day
  ON peer_availability_slots (user_id, day_of_week, is_active);

DROP TRIGGER IF EXISTS trg_peer_availability_slots_updated_at ON peer_availability_slots;
CREATE TRIGGER trg_peer_availability_slots_updated_at
  BEFORE UPDATE ON peer_availability_slots
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Peer learning requests created by students seeking collaborators
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_learning_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  subject_code TEXT,
  selected_topics TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  learning_goal TEXT NOT NULL,
  knowledge_level TEXT NOT NULL CHECK (knowledge_level IN ('Beginner', 'Intermediate', 'Advanced')),
  preferred_methods TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  preferred_language TEXT NOT NULL DEFAULT 'English',
  learning_format TEXT NOT NULL,
  mandatory_format BOOLEAN NOT NULL DEFAULT TRUE,
  session_duration_minutes INTEGER NOT NULL CHECK (session_duration_minutes BETWEEN 15 AND 240),
  availability_preferences JSONB NOT NULL DEFAULT '[]'::JSONB,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'MATCHED', 'CLOSED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_peer_requests_requester_status
  ON peer_learning_requests (requester_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_peer_learning_requests_updated_at ON peer_learning_requests;
CREATE TRIGGER trg_peer_learning_requests_updated_at
  BEFORE UPDATE ON peer_learning_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Extend matching_results for request-scoped scoring & explainability
-- -----------------------------------------------------------------------------
ALTER TABLE matching_results
  DROP CONSTRAINT IF EXISTS matching_results_student_id_matched_student_id_key;
DROP INDEX IF EXISTS matching_results_student_id_matched_student_id_key;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS learning_request_id TEXT REFERENCES peer_learning_requests(id) ON DELETE CASCADE;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS criterion_scores JSONB NOT NULL DEFAULT '{}'::JSONB;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS explanation_reasons TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS limitation_notes TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS compatibility_band TEXT;

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS algorithm_version TEXT NOT NULL DEFAULT 'smart-peer-connect-v1';

ALTER TABLE matching_results
  ADD COLUMN IF NOT EXISTS calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_matching_results_legacy_pair
  ON matching_results (student_id, matched_student_id)
  WHERE learning_request_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_matching_results_request_candidate
  ON matching_results (learning_request_id, matched_student_id)
  WHERE learning_request_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. Peer match invitations / requests between requester and candidate
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_match_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  learning_request_id TEXT NOT NULL REFERENCES peer_learning_requests(id) ON DELETE CASCADE,
  compatibility_score INTEGER NOT NULL CHECK (compatibility_score BETWEEN 0 AND 100),
  compatibility_band TEXT NOT NULL,
  criterion_scores JSONB NOT NULL DEFAULT '{}'::JSONB,
  explanation_reasons TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Accepted', 'Declined', 'Cancelled', 'Expired')),
  note TEXT NOT NULL DEFAULT '',
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (requester_id <> candidate_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_match_unique_pending
  ON peer_match_requests (requester_id, candidate_id, learning_request_id)
  WHERE status = 'Pending';

CREATE INDEX IF NOT EXISTS idx_peer_match_requests_candidate_status
  ON peer_match_requests (candidate_id, status);

CREATE INDEX IF NOT EXISTS idx_peer_match_requests_learning_request_status
  ON peer_match_requests (learning_request_id, status);

DROP TRIGGER IF EXISTS trg_peer_match_requests_updated_at ON peer_match_requests;
CREATE TRIGGER trg_peer_match_requests_updated_at
  BEFORE UPDATE ON peer_match_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Peer blocks to exclude blocked pairs from matching and requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_blocks (
  id TEXT PRIMARY KEY,
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
