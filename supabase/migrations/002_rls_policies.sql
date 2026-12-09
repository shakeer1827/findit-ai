-- =============================================================================
-- FindIt AI - Row Level Security (RLS) Policies
-- Migration: 002_rls_policies.sql
-- =============================================================================

-- Helper functions to check role and institution safely without infinite recursion
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.current_user_institution_id()
RETURNS UUID AS $$
  SELECT primary_institution_id FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
  SELECT COALESCE((SELECT role = 'super_admin' FROM public.profiles WHERE id = auth.uid()), FALSE);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_inst_admin(target_inst_id UUID)
RETURNS BOOLEAN AS $$
  SELECT COALESCE((
    SELECT (role = 'super_admin') OR (role = 'institution_admin' AND primary_institution_id = target_inst_id)
    FROM public.profiles
    WHERE id = auth.uid()
  ), FALSE);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Safe public view for lost_items that NEVER exposes private_verification_notes
CREATE OR REPLACE VIEW public.public_lost_items AS
SELECT
  id, report_code, user_id, institution_id, item_name, category, brand, colour,
  description, distinguishing_marks, lost_date, lost_time_approx, location_name,
  building_or_zone, latitude, longitude, additional_info, ai_extracted_attributes,
  cross_institution_searchable, reported_via, status, created_at, updated_at
FROM public.lost_items;

-- Enable RLS on all tables
ALTER TABLE institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE institution_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE found_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE matching_weights_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE potential_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE ownership_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE institution_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluetooth_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluetooth_detection_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE management_access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE cctv_cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE cctv_detection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE kiosks ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_execution_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Institutions
-- -----------------------------------------------------------------------------
CREATE POLICY "Verified institutions readable by everyone"
  ON institutions FOR SELECT
  USING (is_verified = TRUE OR auth.uid() = created_by OR public.is_super_admin() OR id = public.current_user_institution_id());

CREATE POLICY "Authenticated users can register institution"
  ON institutions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Super admin or own institution admin can update institution"
  ON institutions FOR UPDATE
  TO authenticated
  USING (public.is_inst_admin(id))
  WITH CHECK (public.is_inst_admin(id));

-- -----------------------------------------------------------------------------
-- Profiles (Private email/phone never readable by other users)
-- -----------------------------------------------------------------------------
CREATE POLICY "Users read own profile or super admin reads all"
  ON profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_super_admin() OR (public.current_user_role() = 'institution_admin' AND primary_institution_id = public.current_user_institution_id()));

CREATE POLICY "Users update own profile without changing role"
  ON profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()));

CREATE POLICY "Super admin can manage profiles"
  ON profiles FOR ALL
  TO authenticated
  USING (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- Institution Members
-- -----------------------------------------------------------------------------
CREATE POLICY "Members view own or admin views institution members"
  ON institution_members FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_inst_admin(institution_id));

CREATE POLICY "Users join institution"
  ON institution_members FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admins manage institution members"
  ON institution_members FOR UPDATE
  TO authenticated
  USING (public.is_inst_admin(institution_id));

-- -----------------------------------------------------------------------------
-- Item Categories
-- -----------------------------------------------------------------------------
CREATE POLICY "Categories readable by anyone"
  ON item_categories FOR SELECT
  USING (TRUE);

CREATE POLICY "Super admin manages categories"
  ON item_categories FOR ALL
  TO authenticated
  USING (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- Lost Items
-- -----------------------------------------------------------------------------
CREATE POLICY "Lost items visible to owner, institution admins, or authorized searchers"
  ON lost_items FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_inst_admin(institution_id)
    OR cross_institution_searchable = TRUE
    OR institution_id = public.current_user_institution_id()
  );

CREATE POLICY "Users create own lost items"
  ON lost_items FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Owner or admin updates lost item"
  ON lost_items FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_inst_admin(institution_id));

CREATE POLICY "Owner or admin deletes lost item"
  ON lost_items FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_inst_admin(institution_id));

-- -----------------------------------------------------------------------------
-- Found Items
-- -----------------------------------------------------------------------------
CREATE POLICY "Found items visible within institution or cross-institution network"
  ON found_items FOR SELECT
  TO authenticated
  USING (
    finder_id = auth.uid()
    OR public.is_inst_admin(institution_id)
    OR cross_institution_searchable = TRUE
    OR institution_id = public.current_user_institution_id()
  );

CREATE POLICY "Users create own found items"
  ON found_items FOR INSERT
  TO authenticated
  WITH CHECK (finder_id = auth.uid());

CREATE POLICY "Finder or admin updates found item"
  ON found_items FOR UPDATE
  TO authenticated
  USING (finder_id = auth.uid() OR public.is_inst_admin(institution_id));

-- -----------------------------------------------------------------------------
-- Item Images
-- -----------------------------------------------------------------------------
CREATE POLICY "Authenticated users view item images"
  ON item_images FOR SELECT
  TO authenticated
  USING (TRUE);

CREATE POLICY "Users upload own item images"
  ON item_images FOR INSERT
  TO authenticated
  WITH CHECK (uploaded_by = auth.uid());

CREATE POLICY "Owner or super admin deletes item image"
  ON item_images FOR DELETE
  TO authenticated
  USING (uploaded_by = auth.uid() OR public.is_super_admin());

-- -----------------------------------------------------------------------------
-- Matching Weights Config
-- -----------------------------------------------------------------------------
CREATE POLICY "Authenticated users read matching weights"
  ON matching_weights_config FOR SELECT
  TO authenticated
  USING (TRUE);

CREATE POLICY "Admins update matching weights"
  ON matching_weights_config FOR ALL
  TO authenticated
  USING (public.is_super_admin() OR (institution_id IS NOT NULL AND public.is_inst_admin(institution_id)));

-- -----------------------------------------------------------------------------
-- Potential Matches
-- -----------------------------------------------------------------------------
CREATE POLICY "Related users or admins view potential matches"
  ON potential_matches FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM lost_items l WHERE l.id = lost_item_id AND (l.user_id = auth.uid() OR public.is_inst_admin(l.institution_id)))
    OR EXISTS (SELECT 1 FROM found_items f WHERE f.id = found_item_id AND (f.finder_id = auth.uid() OR public.is_inst_admin(f.institution_id)))
  );

CREATE POLICY "Admins update potential matches"
  ON potential_matches FOR UPDATE
  TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM lost_items l WHERE l.id = lost_item_id AND public.is_inst_admin(l.institution_id))
    OR EXISTS (SELECT 1 FROM found_items f WHERE f.id = found_item_id AND public.is_inst_admin(f.institution_id))
  );

-- -----------------------------------------------------------------------------
-- Ownership Claims & Verification Questions
-- -----------------------------------------------------------------------------
CREATE POLICY "Claimant or institution admin views claims"
  ON ownership_claims FOR SELECT
  TO authenticated
  USING (claimant_id = auth.uid() OR public.is_inst_admin(institution_id));

CREATE POLICY "Authenticated user creates claim"
  ON ownership_claims FOR INSERT
  TO authenticated
  WITH CHECK (claimant_id = auth.uid());

CREATE POLICY "Admins update claim status"
  ON ownership_claims FOR UPDATE
  TO authenticated
  USING (public.is_inst_admin(institution_id) OR claimant_id = auth.uid());

CREATE POLICY "Claimant or admin views verification questions"
  ON verification_questions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM ownership_claims c
      WHERE c.id = claim_id AND (c.claimant_id = auth.uid() OR public.is_inst_admin(c.institution_id))
    )
  );

CREATE POLICY "Claimant submits verification answers"
  ON verification_questions FOR UPDATE
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM ownership_claims c WHERE c.id = claim_id AND (c.claimant_id = auth.uid() OR public.is_inst_admin(c.institution_id)))
  );

-- -----------------------------------------------------------------------------
-- Recovery Records & Transfers
-- -----------------------------------------------------------------------------
CREATE POLICY "Participants or admins view recovery records"
  ON recovery_records FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid() OR finder_id = auth.uid() OR public.is_inst_admin(institution_id));

CREATE POLICY "Admins manage recovery records"
  ON recovery_records FOR ALL
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Involved institution admins view transfers"
  ON institution_transfers FOR SELECT
  TO authenticated
  USING (public.is_inst_admin(source_institution_id) OR public.is_inst_admin(target_institution_id) OR requested_by = auth.uid());

CREATE POLICY "Admins manage transfers"
  ON institution_transfers FOR ALL
  TO authenticated
  USING (public.is_inst_admin(source_institution_id) OR public.is_inst_admin(target_institution_id));

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
CREATE POLICY "Users read own notifications"
  ON notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users mark own notifications read"
  ON notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- QR Registrations & Scan Events
-- -----------------------------------------------------------------------------
CREATE POLICY "Users manage own QR registrations"
  ON qr_registrations FOR ALL
  TO authenticated
  USING (user_id = auth.uid() OR public.is_inst_admin(institution_id))
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "QR owner or admin views scan events"
  ON qr_scan_events FOR SELECT
  TO authenticated
  USING (
    scanner_user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM qr_registrations q WHERE q.id = qr_id AND (q.user_id = auth.uid() OR public.is_inst_admin(q.institution_id)))
  );

-- -----------------------------------------------------------------------------
-- Bluetooth Devices & Detection History
-- -----------------------------------------------------------------------------
CREATE POLICY "Users manage own bluetooth devices"
  ON bluetooth_devices FOR ALL
  TO authenticated
  USING (user_id = auth.uid() OR (institution_id IS NOT NULL AND public.is_inst_admin(institution_id)))
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users view own bluetooth detection history"
  ON bluetooth_detection_history FOR SELECT
  TO authenticated
  USING (EXISTS (SELECT 1 FROM bluetooth_devices b WHERE b.id = device_id AND b.user_id = auth.uid()));

-- -----------------------------------------------------------------------------
-- Management Access Requests, CCTV, Kiosks
-- -----------------------------------------------------------------------------
CREATE POLICY "Requester or institution admin views access requests"
  ON management_access_requests FOR SELECT
  TO authenticated
  USING (requested_by = auth.uid() OR public.is_inst_admin(institution_id));

CREATE POLICY "Authenticated user requests institution hardware access"
  ON management_access_requests FOR INSERT
  TO authenticated
  WITH CHECK (requested_by = auth.uid());

CREATE POLICY "Institution admin reviews access requests"
  ON management_access_requests FOR UPDATE
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Institution admin views CCTV cameras"
  ON cctv_cameras FOR SELECT
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Institution admin manages CCTV cameras"
  ON cctv_cameras FOR ALL
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Institution admin views CCTV detections"
  ON cctv_detection_events FOR SELECT
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Institution admin manages CCTV detections"
  ON cctv_detection_events FOR ALL
  TO authenticated
  USING (public.is_inst_admin(institution_id));

CREATE POLICY "Authorized users view active kiosks"
  ON kiosks FOR SELECT
  TO authenticated
  USING (public.is_inst_admin(institution_id) OR (is_authorized = TRUE AND institution_id = public.current_user_institution_id()));

CREATE POLICY "Institution admin manages kiosks"
  ON kiosks FOR ALL
  TO authenticated
  USING (public.is_inst_admin(institution_id));

-- -----------------------------------------------------------------------------
-- Agent Execution Logs & Audit Logs
-- -----------------------------------------------------------------------------
CREATE POLICY "Admins view agent logs and users view logs for own items"
  ON agent_execution_logs FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR public.current_user_role() = 'institution_admin'
    OR EXISTS (SELECT 1 FROM lost_items l WHERE l.id = item_id AND l.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM found_items f WHERE f.id = item_id AND f.finder_id = auth.uid())
  );

CREATE POLICY "Admins view audit logs"
  ON audit_logs FOR SELECT
  TO authenticated
  USING (public.is_super_admin() OR (institution_id IS NOT NULL AND public.is_inst_admin(institution_id)));
