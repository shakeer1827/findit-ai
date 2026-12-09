-- =============================================================================
-- FindIt AI - Storage Buckets & Access Policies
-- Migration: 003_storage_buckets.sql
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('item-images', 'item-images', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('cctv-snapshots', 'cctv-snapshots', FALSE, 5242880, ARRAY['image/jpeg', 'image/png']),
  ('avatars', 'avatars', TRUE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Authenticated users can upload item images into their own folder (<user_id>/...)
CREATE POLICY "Users upload item images to own folder"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'item-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Authenticated users read item images"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'item-images');

CREATE POLICY "Users delete own item images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'item-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Avatars policies
CREATE POLICY "Public read avatars"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

CREATE POLICY "Users upload own avatar"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- CCTV snapshots accessible only by admins
CREATE POLICY "Admins read cctv snapshots"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'cctv-snapshots'
    AND public.current_user_role() IN ('institution_admin', 'super_admin')
  );
