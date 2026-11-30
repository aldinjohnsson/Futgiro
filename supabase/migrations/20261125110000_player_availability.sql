/*
# Player availability and "Buscar jogadores"

1. Plain-English summary
- A player can mark "Estou disponível pra jogo". Available players show up when other accounts search
  for players.
- The search exposes only a safe card: photo, display name (first name when none is set), age, neighborhood,
  city, state, dominant foot and positions. The full name, e-mail, street address and birth date are never
  returned.

2. Modified table: `profiles`
- `available_for_games` (boolean, default false).

3. New function
- `search_available_players(p_city, p_position)`: returns up to 100 available players, optionally filtered
  by city (partial match) and position. It skips the caller's own profile.

4. Security
- The function runs with a fixed search path and is callable only by signed-in accounts with a confirmed
  e-mail. Anonymous users get nothing.
- The row policies on `profiles` are unchanged: other accounts still cannot read profile rows directly.

5. Notes
- Existing accounts start as not available. Safe to re-run.
*/

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS available_for_games boolean NOT NULL DEFAULT false;

GRANT SELECT (available_for_games) ON public.profiles TO authenticated;
GRANT UPDATE (available_for_games) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.search_available_players(
  p_city text DEFAULT NULL,
  p_position text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  display_name text,
  avatar_url text,
  age integer,
  neighborhood text,
  city text,
  state text,
  dominant_foot text,
  positions text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    COALESCE(p.display_name, split_part(p.full_name, ' ', 1)),
    p.avatar_url,
    CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year', age(current_date, p.birth_date))::integer END,
    p.neighborhood,
    p.city,
    p.state,
    p.dominant_foot,
    p.positions
  FROM public.profiles p
  WHERE public.is_email_confirmed()
    AND p.available_for_games
    AND p.is_player
    AND p.id <> auth.uid()
    AND (p_city IS NULL OR btrim(p_city) = '' OR p.city ILIKE '%' || btrim(p_city) || '%')
    AND (p_position IS NULL OR p_position = '' OR p_position = ANY (p.positions))
  ORDER BY p.city NULLS LAST, p.neighborhood NULLS LAST, 2
  LIMIT 100;
$$;

REVOKE EXECUTE ON FUNCTION public.search_available_players(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_available_players(text, text) TO authenticated;
