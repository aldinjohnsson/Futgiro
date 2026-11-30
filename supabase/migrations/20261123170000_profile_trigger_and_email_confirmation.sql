/*
# Profile created by the database; unconfirmed e-mail accounts are limited

1. Plain-English summary
- The profile row is now created by the database right when the account is created, from the name and
  roles sent at sign-up. Before, the app inserted it after sign-up, which failed whenever the account
  had no session yet (for example when e-mail confirmation is required).
- Accounts whose e-mail is not confirmed can sign in (if the project allows it) and read everything,
  but cannot create courts or matches until they confirm.

2. New functions
- `handle_new_user`: trigger on `auth.users` that inserts the matching `profiles` row. Missing or invalid
  data falls back to safe values (name from the e-mail, player profile on).
- `is_email_confirmed`: tells whether the signed-in account has confirmed its e-mail.

3. Security
- Both functions run with a fixed search path and cannot be called directly by anonymous users.
- `owner_insert_courts` and `owner_insert_matches` now also require a confirmed e-mail.

4. Notes
- Existing accounts and profiles are not changed. Safe to re-run.
*/

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  name_value text := btrim(COALESCE(meta->>'full_name', ''));
  player_value boolean := COALESCE((meta->>'is_player')::boolean, true);
  owner_value boolean := COALESCE((meta->>'is_court_owner')::boolean, false);
BEGIN
  IF char_length(name_value) < 2 THEN
    name_value := COALESCE(NULLIF(split_part(NEW.email, '@', 1), ''), 'Jogador');
  END IF;
  IF char_length(name_value) < 2 THEN
    name_value := 'Jogador';
  END IF;
  name_value := left(name_value, 80);

  IF NOT player_value AND NOT owner_value THEN
    player_value := true;
  END IF;

  INSERT INTO public.profiles (id, full_name, is_player, is_court_owner)
  VALUES (NEW.id, name_value, player_value, owner_value)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.is_email_confirmed()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_email_confirmed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_email_confirmed() TO authenticated;

DROP POLICY IF EXISTS "owner_insert_courts" ON courts;
CREATE POLICY "owner_insert_courts" ON courts FOR INSERT
  TO authenticated WITH CHECK (
    owner_id = auth.uid()
    AND public.is_email_confirmed()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_court_owner)
  );

DROP POLICY IF EXISTS "owner_insert_matches" ON matches;
CREATE POLICY "owner_insert_matches" ON matches FOR INSERT
  TO authenticated WITH CHECK (owner_id = auth.uid() AND public.is_email_confirmed());
