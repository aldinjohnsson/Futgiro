/*
# Availability time windows and match invitations

1. Plain-English summary
- A player now says WHEN they are available (for example today from 17:00 until 02:00). The window ends
  by itself: after it passes, the player stops appearing in the search.
- An organizer (match owner or owner of the court) can invite an available player to one of their upcoming
  matches. The search for a match only lists players whose window covers the whole match (1 hour) and who
  have no other match at that time.
- When the player accepts, they are added to the match. They stay available: only a clashing match is
  ruled out, so a player free from 17:00 to 02:00 who accepts a match from 18:00 to 19:00 can still be
  invited to one at 21:00.

2. Modified tables
- `profiles`: `available_from`, `available_until` (a window of at most 48 hours).
- `match_players`: `user_id` (optional link to the account; one account at most once per match).

3. New table
- `match_invitations`: one invitation per match and player, with status `pending`, `accepted` or `declined`.
  Accounts can read the invitations they sent or received; all changes go through the functions below.

4. New and changed functions
- `invite_player(match, player, goalkeeper)`: validates and creates (or renews a declined) invitation.
- `respond_to_invitation(invitation, accept)`: the invited player accepts (added to the match) or declines.
- `my_pending_invitations()`: pending invitations for upcoming matches, with the organizer's display name.
- `search_available_players(city, position, match)`: replaces the earlier two-argument version.

5. Security
- Functions run with a fixed search path and are callable only by signed-in accounts. Inviting requires a
  confirmed e-mail and permission over the match. Search still returns only the safe player card.

6. Notes
- A match is treated as lasting 1 hour, the same as the rest of the app. Safe to re-run.
*/

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS available_from timestamptz,
  ADD COLUMN IF NOT EXISTS available_until timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_availability_window_valid') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_availability_window_valid CHECK (
        (available_from IS NULL AND available_until IS NULL)
        OR (
          available_from IS NOT NULL
          AND available_until IS NOT NULL
          AND available_until > available_from
          AND available_until <= available_from + interval '48 hours'
        )
      );
  END IF;
END $$;

GRANT SELECT (available_from, available_until) ON public.profiles TO authenticated;
GRANT UPDATE (available_from, available_until) ON public.profiles TO authenticated;

ALTER TABLE public.match_players
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS match_players_match_user_unique
  ON public.match_players (match_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS match_players_user_idx ON public.match_players (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.match_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  inviter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invitee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  as_goalkeeper boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE (match_id, invitee_id)
);

CREATE INDEX IF NOT EXISTS match_invitations_invitee_idx ON public.match_invitations (invitee_id, status);

ALTER TABLE public.match_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invitations_read_own" ON public.match_invitations;
CREATE POLICY "invitations_read_own" ON public.match_invitations FOR SELECT TO authenticated
  USING (inviter_id = auth.uid() OR invitee_id = auth.uid());

REVOKE ALL ON public.match_invitations FROM anon, authenticated;
GRANT SELECT ON public.match_invitations TO authenticated;

DROP FUNCTION IF EXISTS public.invite_player(uuid, uuid, boolean);

-- Invite a player to a match the caller manages.
CREATE OR REPLACE FUNCTION public.invite_player(
  p_match_id text,
  p_player_id uuid,
  p_goalkeeper boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  prof record;
  invitation_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para convidar jogadores.';
  END IF;
  IF NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para convidar jogadores.';
  END IF;
  IF p_player_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode convidar a si mesmo.';
  END IF;

  SELECT mt.id, mt.starts_at, mt.total_spots, mt.owner_id, c.owner_id AS court_owner_id
    INTO m
    FROM public.matches mt
    JOIN public.courts c ON c.id = mt.court_id
   WHERE mt.id = p_match_id;
  IF NOT FOUND OR (m.owner_id IS DISTINCT FROM auth.uid() AND m.court_owner_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Você só pode convidar para partidas que você organiza.';
  END IF;
  IF m.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;
  IF (SELECT count(*) FROM public.match_players WHERE match_id = m.id) >= m.total_spots THEN
    RAISE EXCEPTION 'A partida já está cheia.';
  END IF;

  SELECT p.is_player, p.available_for_games, p.available_from, p.available_until
    INTO prof
    FROM public.profiles p
   WHERE p.id = p_player_id;
  IF NOT FOUND OR NOT prof.is_player OR NOT prof.available_for_games
     OR prof.available_until IS NULL OR prof.available_until <= now() THEN
    RAISE EXCEPTION 'Este jogador não está mais disponível.';
  END IF;
  IF prof.available_from > m.starts_at OR prof.available_until < m.starts_at + interval '1 hour' THEN
    RAISE EXCEPTION 'Este jogador não está disponível no horário da partida.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.match_players WHERE match_id = m.id AND user_id = p_player_id) THEN
    RAISE EXCEPTION 'Este jogador já está na partida.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.match_players mp
      JOIN public.matches o ON o.id = mp.match_id
     WHERE mp.user_id = p_player_id
       AND o.starts_at < m.starts_at + interval '1 hour'
       AND o.starts_at + interval '1 hour' > m.starts_at
  ) THEN
    RAISE EXCEPTION 'Este jogador já tem outra partida nesse horário.';
  END IF;

  INSERT INTO public.match_invitations (match_id, inviter_id, invitee_id, as_goalkeeper)
  VALUES (m.id, auth.uid(), p_player_id, COALESCE(p_goalkeeper, false))
  ON CONFLICT (match_id, invitee_id) DO UPDATE
     SET status = 'pending',
         inviter_id = EXCLUDED.inviter_id,
         as_goalkeeper = EXCLUDED.as_goalkeeper,
         created_at = now(),
         responded_at = NULL
   WHERE public.match_invitations.status = 'declined'
  RETURNING id INTO invitation_id;

  IF invitation_id IS NULL THEN
    RAISE EXCEPTION 'Este jogador já foi convidado para esta partida.';
  END IF;
  RETURN invitation_id;
END;
$$;

-- The invited player accepts (joins the match) or declines.
CREATE OR REPLACE FUNCTION public.respond_to_invitation(p_invitation_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv record;
  m record;
  player_label text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para responder ao convite.';
  END IF;

  SELECT * INTO inv
    FROM public.match_invitations
   WHERE id = p_invitation_id AND invitee_id = auth.uid()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Convite não encontrado.';
  END IF;
  IF inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Este convite já foi respondido.';
  END IF;

  IF NOT p_accept THEN
    UPDATE public.match_invitations SET status = 'declined', responded_at = now() WHERE id = inv.id;
    RETURN;
  END IF;

  SELECT id, starts_at INTO m FROM public.matches WHERE id = inv.match_id;
  IF NOT FOUND OR m.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.match_players mp
      JOIN public.matches o ON o.id = mp.match_id
     WHERE mp.user_id = auth.uid()
       AND o.id <> m.id
       AND o.starts_at < m.starts_at + interval '1 hour'
       AND o.starts_at + interval '1 hour' > m.starts_at
  ) THEN
    RAISE EXCEPTION 'Você já tem outra partida nesse horário.';
  END IF;

  SELECT COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1))
    INTO player_label
    FROM public.profiles p
   WHERE p.id = auth.uid();

  -- The capacity rules (full match, goalkeeper spots) are enforced by the triggers on match_players.
  INSERT INTO public.match_players (match_id, player_name, is_goalkeeper, is_exempt, user_id)
  VALUES (inv.match_id, COALESCE(player_label, 'Jogador'), inv.as_goalkeeper, false, auth.uid());

  UPDATE public.match_invitations SET status = 'accepted', responded_at = now() WHERE id = inv.id;
END;
$$;

-- Pending invitations of the caller for matches that have not started.
CREATE OR REPLACE FUNCTION public.my_pending_invitations()
RETURNS TABLE (
  id uuid,
  match_id text,
  court_id text,
  modality text,
  starts_at timestamptz,
  requires_payment boolean,
  inviter_name text,
  as_goalkeeper boolean,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.id,
    m.id::text,
    m.court_id::text,
    m.modality::text,
    m.starts_at,
    m.requires_payment,
    COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1), 'Organizador'),
    i.as_goalkeeper,
    i.created_at
  FROM public.match_invitations i
  JOIN public.matches m ON m.id = i.match_id
  LEFT JOIN public.profiles p ON p.id = i.inviter_id
  WHERE i.invitee_id = auth.uid()
    AND i.status = 'pending'
    AND m.starts_at > now()
  ORDER BY m.starts_at;
$$;

DROP FUNCTION IF EXISTS public.search_available_players(text, text);
DROP FUNCTION IF EXISTS public.search_available_players(text, text, uuid);

CREATE OR REPLACE FUNCTION public.search_available_players(
  p_city text DEFAULT NULL,
  p_position text DEFAULT NULL,
  p_match_id text DEFAULT NULL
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
  positions text[],
  available_from timestamptz,
  available_until timestamptz,
  invitation_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1)),
    p.avatar_url,
    CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year', age(current_date, p.birth_date))::integer END,
    p.neighborhood,
    p.city,
    p.state,
    p.dominant_foot,
    p.positions,
    p.available_from,
    p.available_until,
    CASE WHEN i.status = 'pending' THEN 'pending' END
  FROM public.profiles p
  LEFT JOIN public.matches tm ON tm.id = p_match_id
  LEFT JOIN public.courts tc ON tc.id = tm.court_id
  LEFT JOIN public.match_invitations i ON i.match_id = p_match_id AND i.invitee_id = p.id
  WHERE public.is_email_confirmed()
    AND p.available_for_games
    AND p.is_player
    AND p.available_until > now()
    AND p.id <> auth.uid()
    AND (p_city IS NULL OR btrim(p_city) = '' OR p.city ILIKE '%' || btrim(p_city) || '%')
    AND (p_position IS NULL OR p_position = '' OR p_position = ANY (p.positions))
    AND (
      p_match_id IS NULL
      OR (
        tm.id IS NOT NULL
        AND (tm.owner_id = auth.uid() OR tc.owner_id = auth.uid())
        AND tm.starts_at > now()
        AND p.available_from <= tm.starts_at
        AND p.available_until >= tm.starts_at + interval '1 hour'
        AND NOT EXISTS (
          SELECT 1 FROM public.match_players mp WHERE mp.match_id = tm.id AND mp.user_id = p.id
        )
        AND NOT EXISTS (
          SELECT 1
            FROM public.match_players mp
            JOIN public.matches o ON o.id = mp.match_id
           WHERE mp.user_id = p.id
             AND o.starts_at < tm.starts_at + interval '1 hour'
             AND o.starts_at + interval '1 hour' > tm.starts_at
        )
      )
    )
  ORDER BY p.city NULLS LAST, p.neighborhood NULLS LAST, COALESCE(NULLIF(p.display_name, ''), p.full_name)
  LIMIT 100;
$$;

REVOKE EXECUTE ON FUNCTION public.invite_player(text, uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_invitation(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_pending_invitations() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.search_available_players(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_player(text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_invitation(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_pending_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_available_players(text, text, text) TO authenticated;
