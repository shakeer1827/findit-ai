-- =============================================================================
-- FindIt AI - Initial Database Schema (PostgreSQL / Supabase)
-- Migration: 001_initial_schema.sql
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- -----------------------------------------------------------------------------
-- Enumerated Types
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM (
    'student_user',
    'finder',
    'institution_admin',
    'super_admin'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE item_lifecycle_status AS ENUM (
    'reported_lost',
    'reported_found',
    'searching_for_match',
    'potential_match_identified',
    'awaiting_ownership_verification',
    'awaiting_administrator_review',
    'ready_for_collection',
    'collection_scheduled',
    'successfully_recovered',
    'closed',
    'rejected_claim'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE handover_preference_type AS ENUM (
    'institution_office',
    'authorized_staff',
    'arrange_collection',
    'secure_channel'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE match_confidence_tier AS ENUM (
    'strong_potential',
    'possible',
    'low_confidence'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE access_module_type AS ENUM (
    'cctv',
    'kiosk',
    'bluetooth_gateway'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE approval_status AS ENUM (
    'pending',
    'approved',
    'rejected',
    'revoked'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 1. Institutions (Multi-Institution Network)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS institutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  institution_type TEXT NOT NULL DEFAULT 'college', -- college, university, school, mall, airport, railway, hospital, public_space, event
  domain TEXT,
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  address TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  contact_office_name TEXT NOT NULL DEFAULT 'Lost & Found Office',
  contact_office_email TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  allow_cross_institution_matching BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_institutions_code ON institutions(code);
CREATE INDEX IF NOT EXISTS idx_institutions_verified ON institutions(is_verified);

-- -----------------------------------------------------------------------------
-- 2. User Profiles (Linked to Supabase auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT, -- Protected by strict RLS; never publicly exposed
  role user_role NOT NULL DEFAULT 'student_user',
  primary_institution_id UUID REFERENCES institutions(id) ON DELETE SET NULL,
  avatar_url TEXT,
  theme_preference TEXT NOT NULL DEFAULT 'light' CHECK (theme_preference IN ('light', 'dark', 'system')),
  notification_preferences JSONB NOT NULL DEFAULT '{"in_app": true, "email": true, "match_alerts": true, "recovery_updates": true}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_institution ON profiles(primary_institution_id);

-- -----------------------------------------------------------------------------
-- 3. Institution Memberships
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS institution_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  member_role user_role NOT NULL DEFAULT 'student_user',
  department TEXT DEFAULT '',
  campus_id_masked TEXT DEFAULT '',
  status approval_status NOT NULL DEFAULT 'approved',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(institution_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_inst_members_user ON institution_members(user_id);
CREATE INDEX IF NOT EXISTS idx_inst_members_inst ON institution_members(institution_id);

-- -----------------------------------------------------------------------------
-- 4. Item Categories
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS item_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  icon_name TEXT NOT NULL DEFAULT 'package',
  description TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. Lost Items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lost_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT DEFAULT '',
  colour TEXT DEFAULT '',
  description TEXT NOT NULL,
  distinguishing_marks TEXT DEFAULT '',
  lost_date DATE NOT NULL,
  lost_time_approx TEXT DEFAULT '',
  location_name TEXT NOT NULL,
  building_or_zone TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  additional_info TEXT DEFAULT '',
  -- Stored securely; NEVER returned by public/claimant search endpoints
  private_verification_notes TEXT DEFAULT '',
  ai_extracted_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  cross_institution_searchable BOOLEAN NOT NULL DEFAULT TRUE,
  reported_via TEXT NOT NULL DEFAULT 'web' CHECK (reported_via IN ('web', 'voice', 'kiosk', 'qr')),
  status item_lifecycle_status NOT NULL DEFAULT 'reported_lost',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lost_items_user ON lost_items(user_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_inst ON lost_items(institution_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_status ON lost_items(status);
CREATE INDEX IF NOT EXISTS idx_lost_items_category ON lost_items(category);
CREATE INDEX IF NOT EXISTS idx_lost_items_date ON lost_items(lost_date DESC);

-- -----------------------------------------------------------------------------
-- 6. Found Items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS found_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  found_code TEXT NOT NULL UNIQUE,
  finder_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT DEFAULT '',
  colour TEXT DEFAULT '',
  description TEXT NOT NULL,
  distinguishing_marks TEXT DEFAULT '',
  found_date DATE NOT NULL,
  found_time_approx TEXT DEFAULT '',
  location_name TEXT NOT NULL,
  building_or_zone TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  handover_preference handover_preference_type NOT NULL DEFAULT 'institution_office',
  custody_location TEXT DEFAULT '',
  additional_info TEXT DEFAULT '',
  ai_extracted_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  cross_institution_searchable BOOLEAN NOT NULL DEFAULT TRUE,
  reported_via TEXT NOT NULL DEFAULT 'web' CHECK (reported_via IN ('web', 'voice', 'kiosk', 'qr', 'cctv')),
  status item_lifecycle_status NOT NULL DEFAULT 'reported_found',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_found_items_finder ON found_items(finder_id);
CREATE INDEX IF NOT EXISTS idx_found_items_inst ON found_items(institution_id);
CREATE INDEX IF NOT EXISTS idx_found_items_status ON found_items(status);
CREATE INDEX IF NOT EXISTS idx_found_items_category ON found_items(category);
CREATE INDEX IF NOT EXISTS idx_found_items_date ON found_items(found_date DESC);

-- -----------------------------------------------------------------------------
-- 7. Item Images & Visual Embeddings (OpenCLIP 512-d)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS item_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_type TEXT NOT NULL CHECK (item_type IN ('lost', 'found')),
  item_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  embedding vector(512),
  embedding_model TEXT DEFAULT '',
  dominant_colors JSONB NOT NULL DEFAULT '[]'::jsonb,
  detected_labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_item_images_lookup ON item_images(item_type, item_id);

-- -----------------------------------------------------------------------------
-- 8. Matching Engine Configurable Weights
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS matching_weights_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID REFERENCES institutions(id) ON DELETE CASCADE, -- NULL = platform default
  image_weight DOUBLE PRECISION NOT NULL DEFAULT 0.30,
  description_weight DOUBLE PRECISION NOT NULL DEFAULT 0.25,
  attributes_weight DOUBLE PRECISION NOT NULL DEFAULT 0.20,
  location_weight DOUBLE PRECISION NOT NULL DEFAULT 0.15,
  datetime_weight DOUBLE PRECISION NOT NULL DEFAULT 0.10,
  strong_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.78,
  possible_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.52,
  low_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.30,
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(institution_id)
);

-- -----------------------------------------------------------------------------
-- 9. Potential Matches
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS potential_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lost_item_id UUID NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  overall_score DOUBLE PRECISION NOT NULL CHECK (overall_score >= 0 AND overall_score <= 1),
  match_tier match_confidence_tier NOT NULL,
  signal_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  matching_reasons TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  conflicting_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  explanation TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'verified', 'dismissed', 'claimed')),
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(lost_item_id, found_item_id)
);

CREATE INDEX IF NOT EXISTS idx_potential_matches_lost ON potential_matches(lost_item_id);
CREATE INDEX IF NOT EXISTS idx_potential_matches_found ON potential_matches(found_item_id);
CREATE INDEX IF NOT EXISTS idx_potential_matches_score ON potential_matches(overall_score DESC);

-- -----------------------------------------------------------------------------
-- 10. Ownership Claims & Verification Questions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ownership_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID REFERENCES potential_matches(id) ON DELETE SET NULL,
  lost_item_id UUID REFERENCES lost_items(id) ON DELETE SET NULL,
  found_item_id UUID NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  verification_score DOUBLE PRECISION DEFAULT 0,
  ai_recommendation TEXT NOT NULL DEFAULT 'manual_review' CHECK (ai_recommendation IN ('likely_owner', 'manual_review', 'insufficient_match')),
  status TEXT NOT NULL DEFAULT 'awaiting_verification' CHECK (
    status IN ('awaiting_verification', 'awaiting_administrator_review', 'approved', 'rejected')
  ),
  admin_notes TEXT DEFAULT '',
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_claims_claimant ON ownership_claims(claimant_id);
CREATE INDEX IF NOT EXISTS idx_claims_inst ON ownership_claims(institution_id);
CREATE INDEX IF NOT EXISTS idx_claims_status ON ownership_claims(status);

CREATE TABLE IF NOT EXISTS verification_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id UUID NOT NULL REFERENCES ownership_claims(id) ON DELETE CASCADE,
  question_order INT NOT NULL DEFAULT 1,
  question_text TEXT NOT NULL,
  question_attribute TEXT NOT NULL DEFAULT 'general',
  claimant_answer TEXT DEFAULT '',
  match_confidence DOUBLE PRECISION,
  evaluator_notes TEXT DEFAULT '',
  answered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verif_questions_claim ON verification_questions(claim_id);

-- -----------------------------------------------------------------------------
-- 11. Recovery Records & Cross-Institution Transfers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recovery_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id UUID NOT NULL REFERENCES ownership_claims(id) ON DELETE RESTRICT,
  lost_item_id UUID REFERENCES lost_items(id) ON DELETE SET NULL,
  found_item_id UUID NOT NULL REFERENCES found_items(id) ON DELETE RESTRICT,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  finder_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  handled_by_admin_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  handover_method handover_preference_type NOT NULL DEFAULT 'institution_office',
  collection_location TEXT NOT NULL DEFAULT '',
  collection_scheduled_at TIMESTAMPTZ,
  confirmation_code TEXT NOT NULL,
  status item_lifecycle_status NOT NULL DEFAULT 'ready_for_collection',
  recovered_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recovery_owner ON recovery_records(owner_id);
CREATE INDEX IF NOT EXISTS idx_recovery_inst ON recovery_records(institution_id);

CREATE TABLE IF NOT EXISTS institution_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  target_institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  found_item_id UUID NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  lost_item_id UUID REFERENCES lost_items(id) ON DELETE SET NULL,
  requested_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'in_transit', 'received', 'handed_over', 'rejected')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 12. Notifications
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  related_entity_type TEXT DEFAULT '',
  related_entity_id UUID,
  link_path TEXT DEFAULT '/notifications',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  email_status TEXT NOT NULL DEFAULT 'not_requested' CHECK (email_status IN ('not_requested', 'sent', 'skipped_unconfigured', 'failed')),
  dedupe_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 13. QR Code Registrations & Scan Events
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  secure_token TEXT NOT NULL UNIQUE, -- Cryptographically unpredictable; never exposes user ID
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT DEFAULT '',
  colour TEXT DEFAULT '',
  description TEXT DEFAULT '',
  recovery_instructions TEXT DEFAULT 'Please hand over to the nearest institution Lost & Found desk.',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  scan_count INT NOT NULL DEFAULT 0,
  last_scanned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qr_token ON qr_registrations(secure_token);
CREATE INDEX IF NOT EXISTS idx_qr_user ON qr_registrations(user_id);

CREATE TABLE IF NOT EXISTS qr_scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_id UUID NOT NULL REFERENCES qr_registrations(id) ON DELETE CASCADE,
  scanner_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  found_location TEXT DEFAULT '',
  finder_note TEXT DEFAULT '',
  created_found_item_id UUID REFERENCES found_items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 14. Bluetooth / IoT Tracking
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bluetooth_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID REFERENCES institutions(id) ON DELETE SET NULL,
  device_name TEXT NOT NULL,
  tracker_type TEXT NOT NULL DEFAULT 'ble_tag',
  ble_identifier_hash TEXT NOT NULL,
  associated_item_name TEXT NOT NULL,
  connection_status TEXT NOT NULL DEFAULT 'disconnected' CHECK (connection_status IN ('connected', 'disconnected', 'simulated')),
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  battery_level INT CHECK (battery_level IS NULL OR (battery_level >= 0 AND battery_level <= 100)),
  last_seen_location TEXT DEFAULT '',
  last_seen_lat DOUBLE PRECISION,
  last_seen_lng DOUBLE PRECISION,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ble_user ON bluetooth_devices(user_id);

CREATE TABLE IF NOT EXISTS bluetooth_detection_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES bluetooth_devices(id) ON DELETE CASCADE,
  rssi INT,
  proximity_label TEXT NOT NULL DEFAULT 'unknown',
  location_name TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 15. College / Institution Management Hardware Access Requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS management_access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  module_type access_module_type NOT NULL,
  resource_name TEXT NOT NULL,
  location_description TEXT NOT NULL,
  justification TEXT NOT NULL,
  privacy_compliance_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  status approval_status NOT NULL DEFAULT 'pending',
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  review_notes TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mgmt_access_inst ON management_access_requests(institution_id, status);

-- -----------------------------------------------------------------------------
-- 16. CCTV Cameras & Unattended Item Detection Events
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cctv_cameras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  access_request_id UUID REFERENCES management_access_requests(id) ON DELETE SET NULL,
  camera_name TEXT NOT NULL,
  location_name TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  stream_protocol TEXT NOT NULL DEFAULT 'rtsp',
  stream_endpoint_masked TEXT DEFAULT '',
  is_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  mode TEXT NOT NULL DEFAULT 'unconnected' CHECK (mode IN ('unconnected', 'authorized_live', 'demo_sample')),
  last_analyzed_at TIMESTAMPTZ,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cctv_detection_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camera_id UUID NOT NULL REFERENCES cctv_cameras(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  detected_category TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  bounding_box JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_storage_path TEXT DEFAULT '',
  is_demo_sample BOOLEAN NOT NULL DEFAULT FALSE,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'converted_to_found', 'dismissed')),
  converted_found_item_id UUID REFERENCES found_items(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 17. Smart Kiosks
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kiosks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  access_request_id UUID REFERENCES management_access_requests(id) ON DELETE SET NULL,
  kiosk_name TEXT NOT NULL,
  building_location TEXT NOT NULL,
  is_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_authorization' CHECK (status IN ('pending_authorization', 'active', 'maintenance', 'offline')),
  auto_reset_seconds INT NOT NULL DEFAULT 60,
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 18. Multi-Agent Execution Logs & Security Audit Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_run_id UUID NOT NULL,
  trigger_type TEXT NOT NULL,
  item_type TEXT DEFAULT '',
  item_id UUID,
  agent_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'degraded', 'failed')),
  input_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT DEFAULT '',
  duration_ms INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_logs_run ON agent_execution_logs(pipeline_run_id);
CREATE INDEX IF NOT EXISTS idx_agent_logs_created ON agent_execution_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  institution_id UUID REFERENCES institutions(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- -----------------------------------------------------------------------------
-- Automatic updated_at Trigger + Auto-Profile Creation on Supabase Signup
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'institutions', 'profiles', 'lost_items', 'found_items',
    'potential_matches', 'ownership_claims', 'recovery_records',
    'institution_transfers', 'qr_registrations', 'bluetooth_devices',
    'management_access_requests', 'cctv_cameras', 'kiosks'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at_%I ON %I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_updated_at_%I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();', t, t);
  END LOOP;
END $$;

-- Automatically create a profile when a user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION handle_new_auth_user()
RETURNS TRIGGER AS $$
DECLARE
  requested_role TEXT;
  safe_role user_role;
  inst_id UUID;
BEGIN
  requested_role := COALESCE(NEW.raw_user_meta_data->>'role', 'student_user');
  -- Prevent self-escalation to super_admin via client signup metadata
  IF requested_role IN ('student_user', 'finder') THEN
    safe_role := requested_role::user_role;
  ELSE
    safe_role := 'student_user';
  END IF;

  BEGIN
    inst_id := NULLIF(NEW.raw_user_meta_data->>'institution_id', '')::UUID;
  EXCEPTION WHEN OTHERS THEN
    inst_id := NULL;
  END;

  INSERT INTO public.profiles (id, full_name, email, phone, role, primary_institution_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.email, ''),
    NULLIF(NEW.raw_user_meta_data->>'phone', ''),
    safe_role,
    inst_id
  )
  ON CONFLICT (id) DO NOTHING;

  IF inst_id IS NOT NULL THEN
    INSERT INTO public.institution_members (institution_id, user_id, member_role, status)
    VALUES (inst_id, NEW.id, safe_role, 'approved')
    ON CONFLICT (institution_id, user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_auth_user();
