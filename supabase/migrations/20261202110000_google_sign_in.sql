/*
# Sign-in with Google

1. Plain-English summary
- When someone creates the account with Google, the profile is created from the Google data: full name,
  display name (first name) and photo. The account is marked as "not set up" so the app asks the person to
  complete the rest (birth date, foot, positions, address, roles).
- Accounts created with e-mail and password stay as they are (already set up).

2. Changes
- `profiles.setup_completed` (default true; false only for new Google accounts), readable and updatable by
  the account owner.
- `handle_new_user` also understands the names Google uses (`name`, `picture`).

3. Notes: safe to re-run. Google must also be enabled in the Supabase dashboard (Authentication > Providers).
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS setup_completed boolean NOT NULL DEFAULT true;

GRANT SELECT (setup_completed) ON public.profiles TO authenticated;
GRANT UPDATE (setup_completed) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  is_google boolean := COALESCE(NEW.raw_app_meta_data->>'provider', '') = 'google';
  name_value text := btrim(COALESCE(NULLIF(meta->>'full_name', ''), NULLIF(meta->>'name', ''), ''));
  player_value boolean := COALESCE((meta->>'is_player')::boolean, true);
  owner_value boolean := COALESCE((meta->>'is_court_owner')::boolean, false);
  display_value text;
  birth_value date;
  foot_value text := meta->>'dominant_foot';
  positions_value text[] := '{}';
  cep_value text := regexp_replace(COALESCE(meta->>'cep', ''), '[^0-9]', '', 'g');
  state_value text := upper(btrim(COALESCE(meta->>'state', '')));
  avatar_value text := NULLIF(btrim(COALESCE(meta->>'avatar_url', meta->>'picture', '')), '');
BEGIN
  IF char_length(name_value) < 2 THEN
    name_value := COALESCE(NULLIF(split_part(NEW.email, '@', 1), ''), 'Jogador');
  END IF;
  IF char_length(name_value) < 2 THEN
    name_value := 'Jogador';
  END IF;
  name_value := left(name_value, 80);

  display_value := left(btrim(COALESCE(NULLIF(meta->>'display_name', ''), CASE WHEN is_google THEN split_part(name_value, ' ', 1) ELSE '' END)), 30);
  IF char_length(display_value) < 2 THEN
    display_value := NULL;
  END IF;

  IF NOT player_value AND NOT owner_value THEN
    player_value := true;
  END IF;

  -- Only secure web addresses are kept as the photo.
  IF NOT is_google OR avatar_value IS NULL OR avatar_value !~ '^https://' OR char_length(avatar_value) > 500 THEN
    avatar_value := NULL;
  END IF;

  BEGIN
    birth_value := (meta->>'birth_date')::date;
    IF birth_value < DATE '1900-01-01' OR birth_value > current_date THEN
      birth_value := NULL;
    END IF;
  EXCEPTION WHEN others THEN
    birth_value := NULL;
  END;

  IF foot_value IS NULL OR foot_value NOT IN ('right', 'left', 'both') THEN
    foot_value := NULL;
  END IF;

  IF jsonb_typeof(meta->'positions') = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT p), '{}')
      INTO positions_value
      FROM jsonb_array_elements_text(meta->'positions') AS p
     WHERE p IN ('goalkeeper', 'defender', 'fullback', 'defensive_midfielder', 'midfielder', 'forward');
  END IF;

  IF char_length(cep_value) <> 8 THEN
    cep_value := NULL;
  END IF;
  IF state_value !~ '^[A-Z]{2}$' THEN
    state_value := NULL;
  END IF;

  INSERT INTO public.profiles (
    id, full_name, is_player, is_court_owner, display_name, birth_date, dominant_foot, positions,
    cep, street, address_number, complement, neighborhood, city, state, avatar_url, setup_completed
  )
  VALUES (
    NEW.id, name_value, player_value, owner_value, display_value, birth_value, foot_value, positions_value,
    cep_value,
    NULLIF(left(btrim(COALESCE(meta->>'street', '')), 120), ''),
    NULLIF(left(btrim(COALESCE(meta->>'address_number', '')), 20), ''),
    NULLIF(left(btrim(COALESCE(meta->>'complement', '')), 60), ''),
    NULLIF(left(btrim(COALESCE(meta->>'neighborhood', '')), 80), ''),
    NULLIF(left(btrim(COALESCE(meta->>'city', '')), 80), ''),
    state_value, avatar_value, NOT is_google
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
