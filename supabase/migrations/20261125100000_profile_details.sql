/*
# Profile details: display name, birth date, address, dominant foot and positions

1. Plain-English summary
- Profiles can now hold a display name (shown instead of the full name), birth date, address
  (CEP, street, number, complement, neighborhood, city, state), dominant foot and one or more positions.
- The sign-up trigger reads these values from the sign-up data, so they are saved even when the account
  has no session yet (e-mail confirmation pending).

2. Modified table: `profiles` (all new columns are optional, so existing accounts keep working)
- `display_name` (2 to 30 characters), `birth_date` (not before 1900), `dominant_foot`
  (`right`, `left` or `both`), `positions` (list of: goalkeeper, defender, fullback,
  defensive_midfielder, midfielder, forward), `cep` (8 digits), `street`, `address_number`,
  `complement`, `neighborhood`, `city`, `state` (2 capital letters).

3. Security
- No change to the row policies: an account still reads and edits only its own profile, so the address
  and birth date are not visible to other accounts.
- Column privileges for `authenticated` are granted explicitly for the new columns (and `avatar_url`),
  which is harmless when the table already allows it.

4. Notes
- Existing profiles get empty values. Safe to re-run.
*/

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS display_name text
    CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 2 AND 30),
  ADD COLUMN IF NOT EXISTS birth_date date
    CHECK (birth_date IS NULL OR birth_date >= DATE '1900-01-01'),
  ADD COLUMN IF NOT EXISTS dominant_foot text
    CHECK (dominant_foot IS NULL OR dominant_foot IN ('right', 'left', 'both')),
  ADD COLUMN IF NOT EXISTS positions text[] NOT NULL DEFAULT '{}'
    CHECK (
      cardinality(positions) <= 6
      AND positions <@ ARRAY['goalkeeper', 'defender', 'fullback', 'defensive_midfielder', 'midfielder', 'forward']::text[]
    ),
  ADD COLUMN IF NOT EXISTS cep text
    CHECK (cep IS NULL OR cep ~ '^[0-9]{8}$'),
  ADD COLUMN IF NOT EXISTS street text
    CHECK (street IS NULL OR char_length(street) <= 120),
  ADD COLUMN IF NOT EXISTS address_number text
    CHECK (address_number IS NULL OR char_length(address_number) <= 20),
  ADD COLUMN IF NOT EXISTS complement text
    CHECK (complement IS NULL OR char_length(complement) <= 60),
  ADD COLUMN IF NOT EXISTS neighborhood text
    CHECK (neighborhood IS NULL OR char_length(neighborhood) <= 80),
  ADD COLUMN IF NOT EXISTS city text
    CHECK (city IS NULL OR char_length(city) <= 80),
  ADD COLUMN IF NOT EXISTS state text
    CHECK (state IS NULL OR state ~ '^[A-Z]{2}$');

GRANT SELECT (display_name, birth_date, dominant_foot, positions, cep, street, address_number, complement,
              neighborhood, city, state, avatar_url)
  ON public.profiles TO authenticated;

GRANT UPDATE (full_name, display_name, birth_date, dominant_foot, positions, cep, street, address_number,
              complement, neighborhood, city, state, avatar_url, is_player, is_court_owner)
  ON public.profiles TO authenticated;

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
  display_value text := left(btrim(COALESCE(meta->>'display_name', '')), 30);
  birth_value date;
  foot_value text := meta->>'dominant_foot';
  positions_value text[] := '{}';
  cep_value text := regexp_replace(COALESCE(meta->>'cep', ''), '[^0-9]', '', 'g');
  state_value text := upper(btrim(COALESCE(meta->>'state', '')));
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

  IF char_length(display_value) < 2 THEN
    display_value := NULL;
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
    cep, street, address_number, complement, neighborhood, city, state
  )
  VALUES (
    NEW.id, name_value, player_value, owner_value, display_value, birth_value, foot_value, positions_value,
    cep_value,
    NULLIF(left(btrim(COALESCE(meta->>'street', '')), 120), ''),
    NULLIF(left(btrim(COALESCE(meta->>'address_number', '')), 20), ''),
    NULLIF(left(btrim(COALESCE(meta->>'complement', '')), 60), ''),
    NULLIF(left(btrim(COALESCE(meta->>'neighborhood', '')), 80), ''),
    NULLIF(left(btrim(COALESCE(meta->>'city', '')), 80), ''),
    state_value
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
