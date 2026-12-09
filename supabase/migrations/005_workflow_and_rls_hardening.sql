-- =============================================================================
-- FindIt AI - Workflow & RLS Hardening
-- Migration: 005_workflow_and_rls_hardening.sql
-- Safe, additive & idempotent policy hardening (no existing data touched)
-- =============================================================================

-- 1. Restrict institution registration RLS to institution_admin or super_admin
DROP POLICY IF EXISTS "Authenticated users can register institution" ON institutions;
CREATE POLICY "Admins can register institution"
  ON institutions FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = created_by
    AND public.current_user_role() IN ('institution_admin', 'super_admin')
  );

-- 2. Restrict direct ownership_claims status updates to admins (claimants use verified API routes)
DROP POLICY IF EXISTS "Admins update claim status" ON ownership_claims;
CREATE POLICY "Admins update claim status"
  ON ownership_claims FOR UPDATE
  TO authenticated
  USING (public.is_inst_admin(institution_id));

-- 3. Allow verified owners to confirm receipt (successfully_recovered) on their own recovery record
DROP POLICY IF EXISTS "Owners confirm receipt on own recovery record" ON recovery_records;
CREATE POLICY "Owners confirm receipt on own recovery record"
  ON recovery_records FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid() AND status IN ('ready_for_collection', 'collection_scheduled'))
  WITH CHECK (owner_id = auth.uid() AND status = 'successfully_recovered');
