/*
# Public matches and requests to join

1. Plain-English summary
- A match can be public or invite-only (`is_public`). Existing matches stay invite-only.
- On a public match, any player can ask to join. The organizer (match creator or court owner) sees the
  request together with the player's card and decides: accepting adds the player to the match, declining
  tells them no. On an invite-only match nobody can ask; the organizer invites who they want.
- The player who asked is told the answer (live and on their next visit), and can cancel a pending request.
- The organizer's view of a requester shows only the safe card (photo, display name, age, neighborhood,
  city, state, dominant foot, positions) plus the number of matches played in the app. Ratings and written
  feedback do not exist yet, so none are returned.
- The player search card now also carries the number of matches played.

2. Modified table: `matches`
- `is_public` (boolean, default false); creators and court owners may change it.

3. New table: `match_join_requests`
- One request per match and player; status `pending`, `accepted`, `declined` or `cancelled`. Read access:
  the player who asked, and whoever manages the match. All changes go through the functions below.

4. New and changed functions
- `can_manage_match(match)`, `request_to_join(match, goalkeeper, message)`, `cancel_join_request(request)`,
  `respond_to_join_request(request, accept)`, `requests_to_review()`, `my_join_requests()`,
  `mark_join_responses_seen()`.
- `search_available_players(...)` is replaced to add `matches_played`.

5. Security
- Functions run with a fixed search path and are callable only by signed-in accounts. Asking requires a
  confirmed e-mail and the player profile; answering requires managing the match. A match counts as lasting
  1 hour, like in the rest of the app.

6. Notes
- Safe to re-run.
*/

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
GRANT UPDATE (is_public) ON public.matches TO authenticated;

CREATE OR REPLACE FUNCTION public.can_manage_match(p_match_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.matches m
      LEFT JOIN public.courts c ON c.id = m.court_id
     WHERE m.id = p_match_id
       AND (m.owner_id = auth.uid() OR c.owner_id = auth.uid())
  );
$$;

CREATE TABLE IF NOT EXISTS public.match_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  as_goalkeeper boolean NOT NULL DEFAULT false,
  message text CHECK (message IS NULL OR char_length(message) <= 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  requester_notified_at timestamptz,
  UNIQUE (match_id, requester_id)
);

CREATE INDEX IF NOT EXISTS match_join_requests_match_idx ON public.match_join_requests (match_id, status);
CREATE INDEX IF NOT EXISTS match_join_requests_requester_idx ON public.match_join_requests (requester_id, status);

ALTER TABLE public.match_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "join_requests_read" ON public.match_join_requests;
CREATE POLICY "join_requests_read" ON public.match_join_requests FOR SELECT TO authenticated
  USING (requester_id = auth.uid() OR public.can_manage_match(match_id));

REVOKE ALL ON public.match_join_requests FROM anon, authenticated;
GRANT SELECT ON public.match_join_requests TO authenticated;

ALTER TABLE public.match_join_requests REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'match_join_requests'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.match_join_requests;
  END IF;
END $$;

-- A player asks to join a public match.
CREATE OR REPLACE FUNCTION public.request_to_join(
  p_match_id text,
  p_goalkeeper boolean DEFAULT false,
  p_message text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  is_player_value boolean;
  request_id uuid;
  existing_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para pedir para jogar.';
  END IF;
  IF NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para pedir para jogar.';
  END IF;

  SELECT id, starts_at, total_spots, is_public INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida não encontrada.';
  END IF;
  IF public.can_manage_match(m.id) THEN
    RAISE EXCEPTION 'Você organiza esta partida.';
  END IF;
  IF NOT m.is_public THEN
    RAISE EXCEPTION 'Esta partida é somente por convite.';
  END IF;
  IF m.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;

  SELECT is_player INTO is_player_value FROM public.profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_player_value, false) THEN
    RAISE EXCEPTION 'Ative o perfil de jogador para pedir para jogar.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.match_players WHERE match_id = m.id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você já está nesta partida.';
  END IF;
  IF (SELECT count(*) FROM public.match_players WHERE match_id = m.id) >= m.total_spots THEN
    RAISE EXCEPTION 'A partida já está cheia.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.match_players mp
      JOIN public.matches o ON o.id = mp.match_id
     WHERE mp.user_id = auth.uid()
       AND o.starts_at < m.starts_at + interval '1 hour'
       AND o.starts_at + interval '1 hour' > m.starts_at
  ) THEN
    RAISE EXCEPTION 'Você já tem outra partida nesse horário.';
  END IF;

  INSERT INTO public.match_join_requests (match_id, requester_id, as_goalkeeper, message)
  VALUES (m.id, auth.uid(), COALESCE(p_goalkeeper, false), NULLIF(left(btrim(COALESCE(p_message, '')), 200), ''))
  ON CONFLICT (match_id, requester_id) DO UPDATE
     SET status = 'pending',
         as_goalkeeper = EXCLUDED.as_goalkeeper,
         message = EXCLUDED.message,
         created_at = now(),
         responded_at = NULL,
         requester_notified_at = NULL
   WHERE public.match_join_requests.status = 'cancelled'
  RETURNING id INTO request_id;

  IF request_id IS NULL THEN
    SELECT status INTO existing_status
      FROM public.match_join_requests
     WHERE match_id = m.id AND requester_id = auth.uid();
    IF existing_status = 'declined' THEN
      RAISE EXCEPTION 'O organizador recusou seu pedido para esta partida.';
    ELSIF existing_status = 'pending' THEN
      RAISE EXCEPTION 'Você já pediu para jogar nesta partida.';
    ELSE
      RAISE EXCEPTION 'Você já está nesta partida.';
    END IF;
  END IF;
  RETURN request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_join_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para cancelar o pedido.';
  END IF;
  UPDATE public.match_join_requests
     SET status = 'cancelled', responded_at = now()
   WHERE id = p_request_id AND requester_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este pedido não pode mais ser cancelado.';
  END IF;
END;
$$;

-- The organizer accepts (the player joins the match) or declines.
CREATE OR REPLACE FUNCTION public.respond_to_join_request(p_request_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  m record;
  player_label text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para responder ao pedido.';
  END IF;

  SELECT * INTO r FROM public.match_join_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_manage_match(r.match_id) THEN
    RAISE EXCEPTION 'Pedido não encontrado.';
  END IF;
  IF r.status = 'cancelled' THEN
    RAISE EXCEPTION 'O jogador cancelou este pedido.';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'Este pedido já foi respondido.';
  END IF;

  IF NOT p_accept THEN
    UPDATE public.match_join_requests SET status = 'declined', responded_at = now() WHERE id = r.id;
    RETURN;
  END IF;

  SELECT id, starts_at INTO m FROM public.matches WHERE id = r.match_id;
  IF NOT FOUND OR m.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.match_players mp
      JOIN public.matches o ON o.id = mp.match_id
     WHERE mp.user_id = r.requester_id
       AND o.id <> m.id
       AND o.starts_at < m.starts_at + interval '1 hour'
       AND o.starts_at + interval '1 hour' > m.starts_at
  ) THEN
    RAISE EXCEPTION 'Este jogador já tem outra partida nesse horário.';
  END IF;

  SELECT COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1))
    INTO player_label
    FROM public.profiles p
   WHERE p.id = r.requester_id;

  -- The capacity rules (full match, goalkeeper spots) are enforced by the triggers on match_players.
  INSERT INTO public.match_players (match_id, player_name, is_goalkeeper, is_exempt, user_id)
  VALUES (r.match_id, COALESCE(player_label, 'Jogador'), r.as_goalkeeper, false, r.requester_id);

  UPDATE public.match_join_requests SET status = 'accepted', responded_at = now() WHERE id = r.id;

  -- An invitation to the same match is no longer needed.
  UPDATE public.match_invitations
     SET status = 'cancelled', responded_at = now()
   WHERE match_id = r.match_id AND invitee_id = r.requester_id AND status = 'pending';
END;
$$;

-- Requests for the matches the caller manages, with the requester's safe card and stats.
CREATE OR REPLACE FUNCTION public.requests_to_review()
RETURNS TABLE (
  id uuid,
  match_id text,
  court_id text,
  modality text,
  starts_at timestamptz,
  requester_id uuid,
  requester_name text,
  avatar_url text,
  age integer,
  neighborhood text,
  city text,
  state text,
  dominant_foot text,
  positions text[],
  matches_played integer,
  as_goalkeeper boolean,
  message text,
  status text,
  created_at timestamptz,
  responded_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    m.id::text,
    m.court_id::text,
    m.modality::text,
    m.starts_at,
    r.requester_id,
    COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1), 'Jogador'),
    p.avatar_url,
    CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year', age(current_date, p.birth_date))::integer END,
    p.neighborhood,
    p.city,
    p.state,
    p.dominant_foot,
    COALESCE(p.positions, '{}'),
    (
      SELECT count(*)::integer
        FROM public.match_players mp
        JOIN public.matches pm ON pm.id = mp.match_id
       WHERE mp.user_id = r.requester_id AND pm.starts_at + interval '1 hour' <= now()
    ),
    r.as_goalkeeper,
    r.message,
    r.status,
    r.created_at,
    r.responded_at
  FROM public.match_join_requests r
  JOIN public.matches m ON m.id = r.match_id
  LEFT JOIN public.profiles p ON p.id = r.requester_id
  WHERE public.can_manage_match(r.match_id)
    AND r.status <> 'cancelled'
    AND m.starts_at > now() - interval '7 days'
  ORDER BY (r.status = 'pending') DESC, r.created_at DESC
  LIMIT 100;
$$;

-- Requests the caller made, with the organizer's answer.
CREATE OR REPLACE FUNCTION public.my_join_requests()
RETURNS TABLE (
  id uuid,
  match_id text,
  court_id text,
  modality text,
  starts_at timestamptz,
  as_goalkeeper boolean,
  status text,
  created_at timestamptz,
  responded_at timestamptz,
  seen boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    m.id::text,
    m.court_id::text,
    m.modality::text,
    m.starts_at,
    r.as_goalkeeper,
    r.status,
    r.created_at,
    r.responded_at,
    (r.status IN ('pending', 'cancelled') OR r.requester_notified_at IS NOT NULL)
  FROM public.match_join_requests r
  JOIN public.matches m ON m.id = r.match_id
  WHERE r.requester_id = auth.uid()
    AND m.starts_at > now() - interval '7 days'
  ORDER BY r.created_at DESC
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.mark_join_responses_seen()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.match_join_requests
     SET requester_notified_at = now()
   WHERE requester_id = auth.uid()
     AND status IN ('accepted', 'declined')
     AND requester_notified_at IS NULL;
$$;

-- Player search card, now with the number of matches played.
DROP FUNCTION IF EXISTS public.search_available_players(text, text, text);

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
  invitation_status text,
  matches_played integer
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
    CASE WHEN i.status = 'pending' THEN 'pending' END,
    (
      SELECT count(*)::integer
        FROM public.match_players mp
        JOIN public.matches pm ON pm.id = mp.match_id
       WHERE mp.user_id = p.id AND pm.starts_at + interval '1 hour' <= now()
    )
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

REVOKE EXECUTE ON FUNCTION public.can_manage_match(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.request_to_join(text, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_join_request(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_join_request(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.requests_to_review() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_join_requests() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_join_responses_seen() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.search_available_players(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_match(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_to_join(text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_join_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_join_request(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.requests_to_review() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_join_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_join_responses_seen() TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_available_players(text, text, text) TO authenticated;
