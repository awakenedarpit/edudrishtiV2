-- =============================================================================
-- EduDrishti Phase 5 Migration: Notification Preferences & Processed Events
-- =============================================================================
-- Forward-only, idempotent migration. Does NOT alter or drop any existing
-- `notifications` columns or indexes.

-- -----------------------------------------------------------------------------
-- 1. Notification Preferences (per-user channel & category toggles)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  peer_matching_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  study_groups_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tutoring_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  resources_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Attach existing set_updated_at() trigger safely if present in schema
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'set_updated_at'
      AND n.nspname = current_schema()
  ) THEN
    DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON notification_preferences;
    CREATE TRIGGER trg_notification_preferences_updated_at
      BEFORE UPDATE ON notification_preferences
      FOR EACH ROW
      EXECUTE FUNCTION set_updated_at();
  END IF;
END;
$$;

-- Idempotently backfill preferences for existing users
INSERT INTO notification_preferences (user_id, email_enabled)
SELECT id, COALESCE(email_digest_enabled, FALSE)
FROM users
ON CONFLICT (user_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Processed Events (idempotent EventBridge / SQS notification processing)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS processed_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'edudrishti.api',
  status TEXT NOT NULL DEFAULT 'PROCESSED' CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB
);

CREATE INDEX IF NOT EXISTS idx_processed_events_type_processed
  ON processed_events (event_type, processed_at DESC);
