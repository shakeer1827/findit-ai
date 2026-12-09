-- =============================================================================
-- FindIt AI - Privacy Scrubbing & Active Claim Uniqueness Guards
-- Migration: 006_privacy_redaction_and_claim_guards.sql
-- Safe, non-destructive redaction on existing reports + duplicate-claim archival
-- =============================================================================

-- 1. Redact embedded emails, phone sequences, card digits, and explicit PIN/password strings
--    from existing lost_items & found_items public text fields without deleting any reports.
UPDATE lost_items
SET
  description = regexp_replace(
    regexp_replace(
      regexp_replace(
        COALESCE(description, ''),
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
  ),
  distinguishing_marks = regexp_replace(
    regexp_replace(
      regexp_replace(
        COALESCE(distinguishing_marks, ''),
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
WHERE
  COALESCE(description, '') ~* '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\s*[:=#-]?\s*(is\s+)?\w{3,20}|(\+?\d[\s\-().]*){7,19})'
  OR COALESCE(distinguishing_marks, '') ~* '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\s*[:=#-]?\s*(is\s+)?\w{3,20}|(\+?\d[\s\-().]*){7,19})';

UPDATE found_items
SET
  description = regexp_replace(
    regexp_replace(
      regexp_replace(
        COALESCE(description, ''),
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
  ),
  distinguishing_marks = regexp_replace(
    regexp_replace(
      regexp_replace(
        COALESCE(distinguishing_marks, ''),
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
WHERE
  COALESCE(description, '') ~* '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\s*[:=#-]?\s*(is\s+)?\w{3,20}|(\+?\d[\s\-().]*){7,19})'
  OR COALESCE(distinguishing_marks, '') ~* '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(pin|passcode|password|lock\s*code|unlock\s*code|cvv)\s*[:=#-]?\s*(is\s+)?\w{3,20}|(\+?\d[\s\-().]*){7,19})';

-- 2. Safely resolve older duplicate active claims for the same (claimant_id, found_item_id)
--    before creating a partial unique index (keeps the highest-priority / newest claim active).
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY claimant_id, found_item_id
      ORDER BY
        CASE status
          WHEN 'approved' THEN 1
          WHEN 'awaiting_administrator_review' THEN 2
          ELSE 3
        END,
        created_at DESC
    ) AS rn
  FROM ownership_claims
  WHERE status IN ('awaiting_verification', 'awaiting_administrator_review', 'approved')
)
UPDATE ownership_claims oc
SET
  status = 'rejected',
  admin_notes = TRIM(BOTH E'\n' FROM COALESCE(oc.admin_notes, '') || E'\nArchived duplicate session automatically during lifecycle cleanup.')
FROM ranked r
WHERE oc.id = r.id AND r.rn > 1;

-- 3. Enforce at most one active claim per claimant & found item at the database layer
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_claim_per_owner_item
  ON ownership_claims (claimant_id, found_item_id)
  WHERE status IN ('awaiting_verification', 'awaiting_administrator_review', 'approved');
