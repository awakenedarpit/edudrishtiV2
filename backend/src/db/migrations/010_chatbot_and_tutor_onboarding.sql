-- =============================================================================
-- EduDrishti Phase 6 Migration: AI Study Chatbot & Tutor Onboarding / Assessment
-- =============================================================================
-- Forward-only, idempotent migration. Does NOT alter or drop existing
-- `peer_learning_profiles` or `tutoring_requests` tables.

-- -----------------------------------------------------------------------------
-- 1. Chat Sessions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cognito_sub TEXT,
  title TEXT NOT NULL DEFAULT 'New Study Chat',
  subject_context TEXT,
  learning_level TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_updated
  ON chat_sessions (user_id, updated_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Chat Messages
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  context_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  model_provider TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created
  ON chat_messages (session_id, created_at ASC);

-- -----------------------------------------------------------------------------
-- 3. Tutor Profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutor_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  cognito_sub TEXT,
  peer_learning_profile_id TEXT REFERENCES peer_learning_profiles(id) ON DELETE SET NULL,
  qualification TEXT NOT NULL DEFAULT '',
  experience_summary TEXT NOT NULL DEFAULT '',
  academic_levels TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  preferred_languages TEXT[] NOT NULL DEFAULT ARRAY['English']::TEXT[],
  tutoring_mode TEXT NOT NULL DEFAULT 'BOTH' CHECK (tutoring_mode IN ('INDIVIDUAL', 'GROUP', 'BOTH')),
  bio TEXT NOT NULL DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'RETAKE_REQUIRED')),
  is_discoverable BOOLEAN NOT NULL DEFAULT FALSE,
  verified_qualification_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutor_profiles_status_discoverable
  ON tutor_profiles (approval_status, is_discoverable);

-- -----------------------------------------------------------------------------
-- 4. Tutor Subjects
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutor_subjects (
  id TEXT PRIMARY KEY,
  tutor_profile_id TEXT NOT NULL REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  topics TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  academic_level TEXT NOT NULL DEFAULT 'Undergraduate',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tutor_profile_id, subject_name)
);

-- -----------------------------------------------------------------------------
-- 5. Tutor Assessments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutor_assessments (
  id TEXT PRIMARY KEY,
  tutor_profile_id TEXT NOT NULL REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  topics TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  academic_level TEXT NOT NULL,
  question_count INTEGER NOT NULL CHECK (question_count BETWEEN 5 AND 10),
  passing_score_percent NUMERIC(5,2) NOT NULL DEFAULT 70,
  review_score_percent NUMERIC(5,2) NOT NULL DEFAULT 55,
  score_percent NUMERIC(5,2),
  correct_count INTEGER,
  total_count INTEGER,
  topic_summary JSONB NOT NULL DEFAULT '[]'::JSONB,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'PASSED', 'REVIEW_REQUIRED', 'FAILED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutor_assessments_profile_subject_attempt
  ON tutor_assessments (tutor_profile_id, subject_name, attempt_number DESC);

-- -----------------------------------------------------------------------------
-- 6. Assessment Questions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assessment_questions (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES tutor_assessments(id) ON DELETE CASCADE,
  question_order INTEGER NOT NULL,
  topic TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'Medium',
  question_text TEXT NOT NULL,
  options JSONB NOT NULL,
  correct_option_index INTEGER NOT NULL CHECK (correct_option_index >= 0),
  explanation TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (assessment_id, question_order)
);

-- -----------------------------------------------------------------------------
-- 7. Assessment Responses
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assessment_responses (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES tutor_assessments(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  selected_option_index INTEGER NOT NULL CHECK (selected_option_index >= 0),
  is_correct BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (assessment_id, question_id)
);

-- -----------------------------------------------------------------------------
-- 8. Tutor Applications
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tutor_applications (
  id TEXT PRIMARY KEY,
  tutor_profile_id TEXT NOT NULL UNIQUE REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  cognito_sub TEXT,
  latest_assessment_id TEXT REFERENCES tutor_assessments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'RETAKE_REQUIRED')),
  assessment_summary JSONB NOT NULL DEFAULT '{}'::JSONB,
  qualification_summary TEXT NOT NULL DEFAULT '',
  applicant_notes TEXT NOT NULL DEFAULT '',
  admin_notes TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutor_applications_status_submitted
  ON tutor_applications (status, submitted_at DESC);

-- -----------------------------------------------------------------------------
-- Attach existing set_updated_at() trigger safely if present in schema
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'set_updated_at'
      AND n.nspname = current_schema()
  ) THEN
    DROP TRIGGER IF EXISTS trg_chat_sessions_updated_at ON chat_sessions;
    CREATE TRIGGER trg_chat_sessions_updated_at
      BEFORE UPDATE ON chat_sessions
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();

    DROP TRIGGER IF EXISTS trg_tutor_profiles_updated_at ON tutor_profiles;
    CREATE TRIGGER trg_tutor_profiles_updated_at
      BEFORE UPDATE ON tutor_profiles
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();

    DROP TRIGGER IF EXISTS trg_tutor_subjects_updated_at ON tutor_subjects;
    CREATE TRIGGER trg_tutor_subjects_updated_at
      BEFORE UPDATE ON tutor_subjects
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();

    DROP TRIGGER IF EXISTS trg_tutor_applications_updated_at ON tutor_applications;
    CREATE TRIGGER trg_tutor_applications_updated_at
      BEFORE UPDATE ON tutor_applications
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();
  END IF;
END;
$$;
