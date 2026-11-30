/*
# Create profiles for accounts that have none

1. Plain-English summary
- Accounts created before the profile trigger existed (when the app's own insert was blocked) have no
  `profiles` row, so the app shows "Não encontramos o seu perfil". This creates the missing rows.

2. Modified tables
- `profiles`: one new row per account without one. Name comes from the sign-up data when present,
  otherwise from the part of the e-mail before the @. The player profile is on and the court owner
  profile is off; the account can change both in the app.

3. Security
- No policy or grant changes.

4. Notes
- Existing profiles are not touched. Safe to re-run.
*/

INSERT INTO public.profiles (id, full_name, is_player, is_court_owner)
SELECT
  u.id,
  left(
    COALESCE(
      NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
      NULLIF(split_part(u.email, '@', 1), ''),
      'Jogador'
    ),
    80
  ),
  true,
  COALESCE((u.raw_user_meta_data->>'is_court_owner')::boolean, false)
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  AND char_length(
    left(
      COALESCE(
        NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
        NULLIF(split_part(u.email, '@', 1), ''),
        'Jogador'
      ),
      80
    )
  ) >= 2;
