/*
# Profile photos

1. Modified tables
- `profiles.avatar_url`: public address of the account's photo (optional in the database, so accounts
  created before this change keep working; the app requires a photo at sign-up).

2. Storage
- New public bucket `avatars` (photos are shown to other players). Limits: 2 MB per file; JPEG, PNG or
  WebP only.
- Each account stores its photo in its own folder: `<account id>/avatar.jpg`.

3. Security
- Anyone can view photos (public bucket).
- Only signed-in accounts can add, replace or delete files, and only inside the folder named after
  their own account id.
- No change to the policies on `profiles`: an account still reads and edits only its own profile.

4. Notes
- Existing profiles get an empty photo. Safe to re-run.
*/

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url text
  CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 500);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects FOR SELECT
  TO anon, authenticated USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_own_insert" ON storage.objects;
CREATE POLICY "avatars_own_insert" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_own_update" ON storage.objects;
CREATE POLICY "avatars_own_update" ON storage.objects FOR UPDATE
  TO authenticated USING (
    bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text
  ) WITH CHECK (
    bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_own_delete" ON storage.objects;
CREATE POLICY "avatars_own_delete" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text
  );
