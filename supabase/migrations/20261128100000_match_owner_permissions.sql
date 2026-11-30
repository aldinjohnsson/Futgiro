/*
# Who can do what in a match

1. Plain-English summary
- Only the owner of a match (the person who created it) can delete it, change it (spots, visibility,
  payment release), add or remove players, draw teams, invite players and answer requests to join.
- The owner of the court where the match is played can only see who paid and mark a player as paid or not.
- If a match has no creator any more (the account was deleted), the court owner acts as its owner.
- Everyone else can only read.

2. New functions
- `is_match_owner(match)`: the match creator, or the court owner when the match has no creator.
- `can_mark_payment(match)`: the match owner or the court owner.
- `can_manage_match(match)` now means `is_match_owner`, so invitations, requests to join and the player
  search follow the same rule.

3. Changed rules
- `matches`: update and delete only by the match owner.
- `match_players`: insert and delete only by the match owner; update by the match owner or the court owner,
  and a trigger limits the court owner to the `is_paid` column.
- `invite_player` and `search_available_players` are replaced so only the match owner can invite.

4. Security
- Functions run with a fixed search path. The rules live in the database, so they hold even if someone
  calls the API directly instead of using the app.

5. Notes
- Reading is unchanged (matches and their players stay readable by the app, which needs counts and busy
  times); the app only shows names and teams to the people involved. Safe to re-run.
*/

CREATE OR REPLACE FUNCTION public.is_match_owner(p_match_id text)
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
       AND (m.owner_id = auth.uid() OR (m.owner_id IS NULL AND c.owner_id = auth.uid()))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_mark_payment(p_match_id text)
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

CREATE OR REPLACE FUNCTION public.can_manage_match(p_match_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_match_owner(p_match_id);
$$;

REVOKE EXECUTE ON FUNCTION public.is_match_owner(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_mark_payment(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_match_owner(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_mark_payment(text) TO authenticated;

-- matches: only the match owner changes or deletes it.
DROP POLICY IF EXISTS "manager_update_matches" ON public.matches;
CREATE POLICY "manager_update_matches" ON public.matches FOR UPDATE
  TO authenticated
  USING (public.is_match_owner(id))
  WITH CHECK (public.is_match_owner(id));

DROP POLICY IF EXISTS "manager_delete_matches" ON public.matches;
CREATE POLICY "manager_delete_matches" ON public.matches FOR DELETE
  TO authenticated
  USING (public.is_match_owner(id));

-- match_players: the match owner adds and removes; the court owner may only mark payment.
DROP POLICY IF EXISTS "manager_insert_match_players" ON public.match_players;
CREATE POLICY "manager_insert_match_players" ON public.match_players FOR INSERT
  TO authenticated
  WITH CHECK (public.is_match_owner(match_id));

DROP POLICY IF EXISTS "manager_update_match_players" ON public.match_players;
CREATE POLICY "manager_update_match_players" ON public.match_players FOR UPDATE
  TO authenticated
  USING (public.can_mark_payment(match_id))
  WITH CHECK (public.can_mark_payment(match_id));

DROP POLICY IF EXISTS "manager_delete_match_players" ON public.match_players;
CREATE POLICY "manager_delete_match_players" ON public.match_players FOR DELETE
  TO authenticated
  USING (public.is_match_owner(match_id));

CREATE OR REPLACE FUNCTION public.enforce_payment_only_for_court_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.is_match_owner(NEW.match_id)
     AND (to_jsonb(NEW) - 'is_paid') IS DISTINCT FROM (to_jsonb(OLD) - 'is_paid') THEN
    RAISE EXCEPTION 'Só o dono da partida pode alterar jogadores. Você pode apenas marcar o pagamento.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_payment_only_for_court_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_players_payment_only_for_court_owner ON public.match_players;
CREATE TRIGGER match_players_payment_only_for_court_owner
  BEFORE UPDATE ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_only_for_court_owner();

-- Inviting: only the match owner.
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

  SELECT mt.id, mt.starts_at, mt.total_spots
    INTO m
    FROM public.matches mt
   WHERE mt.id = p_match_id;
  IF NOT FOUND OR NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Só o dono da partida pode convidar jogadores.';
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
         responded_at = NULL,
         inviter_notified_at = NULL
   WHERE public.match_invitations.status IN ('declined', 'cancelled')
      OR (
        public.match_invitations.status = 'accepted'
        AND NOT EXISTS (
          SELECT 1 FROM public.match_players mp
           WHERE mp.match_id = public.match_invitations.match_id
             AND mp.user_id = public.match_invitations.invitee_id
        )
      )
  RETURNING id INTO invitation_id;

  IF invitation_id IS NULL THEN
    RAISE EXCEPTION 'Este jogador já foi convidado para esta partida.';
  END IF;
  RETURN invitation_id;
END;
$$;

-- Player search for a match: only the match owner gets the filtered list.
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
        AND public.is_match_owner(tm.id)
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
REVOKE EXECUTE ON FUNCTION public.search_available_players(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_player(text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_available_players(text, text, text) TO authenticated;
