-- =============================================================================
-- EduDrishti Initial PostgreSQL Schema (Neon)
-- =============================================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. Users & Identity Directory
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  cognito_sub TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  member_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_initials TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'STUDENT')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  permissions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  branch TEXT,
  semester INTEGER CHECK (semester IS NULL OR (semester BETWEEN 1 AND 12)),
  academic_year TEXT,
  password_hash TEXT,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  bio TEXT NOT NULL DEFAULT '',
  study_mode TEXT CHECK (study_mode IS NULL OR study_mode IN ('Online', 'In-Person', 'Hybrid')),
  subjects TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  skills TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  study_preferences TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  availability_slots TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  is_tutor BOOLEAN NOT NULL DEFAULT FALSE,
  notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_digest_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_member_id_upper ON users (UPPER(member_id));
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, status);
CREATE INDEX IF NOT EXISTS idx_users_branch_semester ON users (branch, semester);

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Academic Structure: Years, Branches, Semesters, Subjects
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academic_years (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL UNIQUE,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_academic_years_updated_at ON academic_years;
CREATE TRIGGER trg_academic_years_updated_at
  BEFORE UPDATE ON academic_years
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  department_head TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_branches_active ON branches (is_active);

DROP TRIGGER IF EXISTS trg_branches_updated_at ON branches;
CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON branches
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS semesters (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 12),
  label TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_semesters_updated_at ON semesters;
CREATE TRIGGER trg_semesters_updated_at
  BEFORE UPDATE ON semesters
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  semester_id TEXT NOT NULL REFERENCES semesters(id) ON DELETE RESTRICT,
  semester_number INTEGER NOT NULL CHECK (semester_number BETWEEN 1 AND 12),
  credits INTEGER NOT NULL DEFAULT 4 CHECK (credits > 0),
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subjects_branch_semester ON subjects (branch_id, semester_number);
CREATE INDEX IF NOT EXISTS idx_subjects_semester_id ON subjects (semester_id);

DROP TRIGGER IF EXISTS trg_subjects_updated_at ON subjects;
CREATE TRIGGER trg_subjects_updated_at
  BEFORE UPDATE ON subjects
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Study Groups, Memberships & Join Requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS study_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT '',
  study_mode TEXT NOT NULL DEFAULT 'Hybrid' CHECK (study_mode IN ('Online', 'In-Person', 'Hybrid')),
  location_or_link TEXT NOT NULL DEFAULT '',
  max_members INTEGER NOT NULL DEFAULT 10 CHECK (max_members BETWEEN 2 AND 100),
  branch TEXT,
  semester INTEGER CHECK (semester IS NULL OR (semester BETWEEN 1 AND 12)),
  tags TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  next_session TEXT NOT NULL DEFAULT '',
  creator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_groups_branch_semester ON study_groups (branch, semester);
CREATE INDEX IF NOT EXISTS idx_study_groups_subject_id ON study_groups (subject_id);
CREATE INDEX IF NOT EXISTS idx_study_groups_creator_id ON study_groups (creator_id);

DROP TRIGGER IF EXISTS trg_study_groups_updated_at ON study_groups;
CREATE TRIGGER trg_study_groups_updated_at
  BEFORE UPDATE ON study_groups
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS group_memberships (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (member_role IN ('CREATOR', 'MODERATOR', 'MEMBER')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_memberships_user_id ON group_memberships (user_id);

CREATE TABLE IF NOT EXISTS group_join_requests (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_join_requests_group_status ON group_join_requests (group_id, status);
CREATE INDEX IF NOT EXISTS idx_group_join_requests_user_id ON group_join_requests (user_id);

DROP TRIGGER IF EXISTS trg_group_join_requests_updated_at ON group_join_requests;
CREATE TRIGGER trg_group_join_requests_updated_at
  BEFORE UPDATE ON group_join_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Peer Learning, Tutoring Requests & Smart Matching
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS peer_learning_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  subjects TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  expertise TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  availability TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  rating NUMERIC(3, 2) NOT NULL DEFAULT 5.00 CHECK (rating >= 0 AND rating <= 5),
  sessions_completed INTEGER NOT NULL DEFAULT 0 CHECK (sessions_completed >= 0),
  hourly_note TEXT NOT NULL DEFAULT '',
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_peer_profiles_available ON peer_learning_profiles (is_available);

DROP TRIGGER IF EXISTS trg_peer_learning_profiles_updated_at ON peer_learning_profiles;
CREATE TRIGGER trg_peer_learning_profiles_updated_at
  BEFORE UPDATE ON peer_learning_profiles
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS tutoring_requests (
  id TEXT PRIMARY KEY,
  tutor_profile_id TEXT NOT NULL REFERENCES peer_learning_profiles(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  topic TEXT NOT NULL,
  preferred_time TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Accepted', 'Declined', 'Completed', 'Cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutoring_requests_tutor_status ON tutoring_requests (tutor_profile_id, status);
CREATE INDEX IF NOT EXISTS idx_tutoring_requests_student_id ON tutoring_requests (student_id);

DROP TRIGGER IF EXISTS trg_tutoring_requests_updated_at ON tutoring_requests;
CREATE TRIGGER trg_tutoring_requests_updated_at
  BEFORE UPDATE ON tutoring_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS matching_results (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  matched_student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  compatibility_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (compatibility_score >= 0 AND compatibility_score <= 100),
  subject_overlap_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (subject_overlap_score >= 0 AND subject_overlap_score <= 100),
  availability_overlap_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (availability_overlap_score >= 0 AND availability_overlap_score <= 100),
  shared_subjects TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  matching_availability TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  match_reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'SUGGESTED' CHECK (status IN ('SUGGESTED', 'CONNECTED', 'DISMISSED')),
  is_sample_data BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, matched_student_id)
);

CREATE INDEX IF NOT EXISTS idx_matching_results_student_score ON matching_results (student_id, compatibility_score DESC);

DROP TRIGGER IF EXISTS trg_matching_results_updated_at ON matching_results;
CREATE TRIGGER trg_matching_results_updated_at
  BEFORE UPDATE ON matching_results
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Documents (S3 Object Metadata), PYQs, Study Resources & Notes Pool
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  original_filename TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  bucket_name TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('PYQ', 'STUDY_RESOURCE', 'NOTES_POOL', 'GROUP_FILE', 'OTHER')),
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  academic_year TEXT,
  branch TEXT,
  semester INTEGER CHECK (semester IS NULL OR (semester BETWEEN 1 AND 12)),
  subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
  subject_name TEXT,
  subject_code TEXT,
  exam_type TEXT,
  group_id TEXT REFERENCES study_groups(id) ON DELETE SET NULL,
  upload_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_category_status ON documents (category, approval_status);
CREATE INDEX IF NOT EXISTS idx_documents_branch_semester ON documents (branch, semester);
CREATE INDEX IF NOT EXISTS idx_documents_subject_id ON documents (subject_id);
CREATE INDEX IF NOT EXISTS idx_documents_uploaded_by ON documents (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_documents_group_id ON documents (group_id);

DROP TRIGGER IF EXISTS trg_documents_updated_at ON documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON documents
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS pyq_metadata (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  branch TEXT NOT NULL,
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 12),
  subject TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('Mid-Semester', 'End-Semester', 'Supplementary', 'Quiz')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pyq_metadata_filters ON pyq_metadata (branch, semester, academic_year, exam_type);
CREATE INDEX IF NOT EXISTS idx_pyq_metadata_subject_code ON pyq_metadata (subject_code);

DROP TRIGGER IF EXISTS trg_pyq_metadata_updated_at ON pyq_metadata;
CREATE TRIGGER trg_pyq_metadata_updated_at
  BEFORE UPDATE ON pyq_metadata
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS study_resource_metadata (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  resource_type TEXT NOT NULL CHECK (resource_type IN ('Notes', 'PDF Guide', 'Lab Manual', 'Question Bank')),
  branch TEXT NOT NULL,
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 12),
  subject TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_resource_filters ON study_resource_metadata (branch, semester, resource_type);
CREATE INDEX IF NOT EXISTS idx_study_resource_subject_code ON study_resource_metadata (subject_code);

DROP TRIGGER IF EXISTS trg_study_resource_metadata_updated_at ON study_resource_metadata;
CREATE TRIGGER trg_study_resource_metadata_updated_at
  BEFORE UPDATE ON study_resource_metadata
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS notes_pool_items (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  branch TEXT NOT NULL,
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 12),
  subject TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  upvotes INTEGER NOT NULL DEFAULT 0 CHECK (upvotes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notes_pool_filters ON notes_pool_items (branch, semester, upvotes DESC);

DROP TRIGGER IF EXISTS trg_notes_pool_items_updated_at ON notes_pool_items;
CREATE TRIGGER trg_notes_pool_items_updated_at
  BEFORE UPDATE ON notes_pool_items
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Notifications, Audit Logs & Revoked JWT Tokens
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  action_path TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  category TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_category ON audit_logs (category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs (actor_id);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_key TEXT PRIMARY KEY,
  user_id TEXT,
  expires_at_ms BIGINT NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires_at ON revoked_tokens (expires_at_ms);
