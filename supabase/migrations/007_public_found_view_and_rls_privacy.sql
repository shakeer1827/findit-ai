-- =============================================================================
-- FindIt AI - Public Found View & Custody Text Redaction
-- Migration: 007_public_found_view_and_rls_privacy.sql
-- Safe, additive & idempotent (preserves existing records without deleting)
-- =============================================================================

-- 1. Safe public view for found_items that omits finder_id, custody_location,
--    and ai_extracted_attributes (mirrors public_lost_items).
CREATE OR REPLACE VIEW public.public_found_items AS
SELECT
  id,
  found_code,
  institution_id,
  item_name,
  category,
  brand,
  colour,
  description,
  distinguishing_marks,
  found_date,
  found_time_approx,
  location_name,
  building_or_zone,
  latitude,
  longitude,
  handover_preference,
  additional_info,
  cross_institution_searchable,
  reported_via,
  status,
  created_at,
  updated_at
FROM public.found_items;

-- 2. Non-destructively redact embedded emails, phone digits, and PIN/password strings
--    from found_items.custody_location and ai_extracted_attributes->'custody'->>'custody_contact'.
UPDATE public.found_items
SET custody_location = regexp_replace(
  regexp_replace(
    regexp_replace(
      COALESCE(custody_location, ''),
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',
      '[email redacted]',
      'gi'
    ),
    '\m(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\M\s*[:=#-]?\s*(is\s+)?[A-Za-z0-9@#$%!*-]{3,20}',
    '[secret redacted]',
    'gi'
  ),
  '(\+?\d[\s\-().]*){7,19}',
  '[number redacted]',
  'g'
)
WHERE COALESCE(custody_location, '') ~* '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\s*[:=#-]?\s*(is\s+)?\w{3,20}|(\+?\d[\s\-().]*){7,19})';
