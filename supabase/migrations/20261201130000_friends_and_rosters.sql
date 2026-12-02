/*
# Friends, invitations from the friends list and the fixed-match roster

1. Plain-English summary
- Friends: any player can search other players, see their card and stats, and send a friend request. The
  other person accepts or declines (they are warned). Friends can be removed.
- Inviting: the match creator can invite friends, and players they already played with, straight into a
  match (no need for them to be "available"). They answer through the normal invitations.
- Fixed matches: the administrator keeps a standing roster of friends. Every occurrence created for the
  fixed time automatically invites the roster, and each person confirms or declines that week.
- One-off matches: the app can repeat a past match (same data and same people) by inviting the previous
  players again to a new match; this uses `invite_to_match`.

2. New tables: `friendships`, `recurring_roster` (written only through the functions below).

3. New functions
- `search_people(query)`, `list_friendships()`, `send_friend_request(user)`, `respond_friend_request(id, accept)`,
  `remove_friend(user)`, `person_stats(user)`, `invite_to_match(match, users[])`, `match_invitees(match)`,
  `set_recurring_roster(recurring, user, in)`, `list_recurring_roster(recurring)`, and the internal helper
  `invite_user_internal`. `generate_recurring_matches()` is replaced to invite the roster.

4. Security
- Functions run with a fixed search path and need a signed-in account with a confirmed e-mail. Only the
  match creator invites; only people who are friends of the creator or played with them can be invited.
  Cards show only the safe fields (display name, photo, age, neighborhood, city, state, foot, positions).

5. Notes
- Safe to re-run. Run after 20261201110000.
*/

CREATE TABLE IF NOT EXISTS public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_unique
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON public.friendships (addressee_id, status);

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.friendships FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.recurring_roster (
  recurring_id uuid NOT NULL REFERENCES public.recurring_bookings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recurring_id, user_id)
);

ALTER TABLE public.recurring_roster ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recurring_roster FROM anon, authenticated;

-- Helpers ---------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.are_friends(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
     WHERE f.status = 'accepted'
       AND ((f.requester_id = p_a AND f.addressee_id = p_b) OR (f.requester_id = p_b AND f.addressee_id = p_a))
  );
$$;

REVOKE EXECUTE ON FUNCTION public.are_friends(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- A friend, or someone who already played a match with the caller.
CREATE OR REPLACE FUNCTION public.can_invite_user(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.are_friends(auth.uid(), p_user)
      OR EXISTS (
        SELECT 1
          FROM public.match_players a
          JOIN public.match_players b ON b.match_id = a.match_id
          JOIN public.matches m ON m.id = a.match_id
         WHERE a.user_id = auth.uid() AND b.user_id = p_user AND m.starts_at < now()
      );
$$;

REVOKE EXECUTE ON FUNCTION public.can_invite_user(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.invite_user_internal(p_match_id text, p_inviter uuid, p_user uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  invitation_id uuid;
BEGIN
  SELECT id, starts_at, booking_status INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND OR m.starts_at <= now() OR m.booking_status = 'rejected' THEN
    RETURN 'partida_indisponivel';
  END IF;
  IF p_user = p_inviter OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user) THEN
    RETURN 'nao_permitido';
  END IF;
  IF EXISTS (SELECT 1 FROM public.match_players WHERE match_id = m.id AND user_id = p_user) THEN
    RETURN 'ja_na_partida';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.match_players mp
      JOIN public.matches o ON o.id = mp.match_id
     WHERE mp.user_id = p_user AND o.id <> m.id
       AND o.starts_at < m.starts_at + interval '1 hour'
       AND o.starts_at + interval '1 hour' > m.starts_at
  ) THEN
    RETURN 'ocupado';
  END IF;

  INSERT INTO public.match_invitations (match_id, inviter_id, invitee_id, as_goalkeeper)
  VALUES (m.id, p_inviter, p_user, false)
  ON CONFLICT (match_id, invitee_id) DO UPDATE
     SET status = 'pending', inviter_id = EXCLUDED.inviter_id, as_goalkeeper = false,
         created_at = now(), responded_at = NULL
   WHERE public.match_invitations.status IN ('declined')
  RETURNING id INTO invitation_id;

  IF invitation_id IS NULL THEN
    RETURN 'ja_convidado';
  END IF;
  RETURN 'convidado';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invite_user_internal(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- People and friends ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.search_people(p_query text)
RETURNS TABLE (
  id uuid, display_name text, avatar_url text, age integer, neighborhood text, city text, state text,
  dominant_foot text, positions text[], matches_played integer, relation text, friendship_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  q text := btrim(COALESCE(p_query, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para buscar pessoas.';
  END IF;
  IF char_length(q) < 2 THEN
    RAISE EXCEPTION 'Digite pelo menos 2 letras para buscar.';
  END IF;

  RETURN QUERY
  SELECT p.id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Jogador'),
         p.avatar_url,
         CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year', age(current_date, p.birth_date))::integer END,
         p.neighborhood, p.city, p.state, p.dominant_foot, COALESCE(p.positions, '{}'),
         (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches pm ON pm.id = mp.match_id
           WHERE mp.user_id = p.id AND pm.starts_at + interval '1 hour' <= now()),
         CASE
           WHEN f.id IS NULL OR f.status = 'declined' THEN 'none'
           WHEN f.status = 'accepted' THEN 'friend'
           WHEN f.requester_id = auth.uid() THEN 'outgoing'
           ELSE 'incoming'
         END,
         f.id
    FROM public.profiles p
    LEFT JOIN public.friendships f
      ON (f.requester_id = auth.uid() AND f.addressee_id = p.id) OR (f.addressee_id = auth.uid() AND f.requester_id = p.id)
   WHERE p.id <> auth.uid()
     AND p.is_player
     AND (
       p.display_name ILIKE '%' || q || '%'
       OR p.full_name ILIKE '%' || q || '%'
       OR p.city ILIKE '%' || q || '%'
       OR p.neighborhood ILIKE '%' || q || '%'
     )
   ORDER BY p.display_name NULLS LAST
   LIMIT 30;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.search_people(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_people(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_friendships()
RETURNS TABLE (
  id uuid, display_name text, avatar_url text, age integer, neighborhood text, city text, state text,
  dominant_foot text, positions text[], matches_played integer, relation text, friendship_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Jogador'),
         p.avatar_url,
         CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year', age(current_date, p.birth_date))::integer END,
         p.neighborhood, p.city, p.state, p.dominant_foot, COALESCE(p.positions, '{}'),
         (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches pm ON pm.id = mp.match_id
           WHERE mp.user_id = p.id AND pm.starts_at + interval '1 hour' <= now()),
         CASE
           WHEN f.status = 'accepted' THEN 'friend'
           WHEN f.requester_id = auth.uid() THEN 'outgoing'
           ELSE 'incoming'
         END,
         f.id
    FROM public.friendships f
    JOIN public.profiles p ON p.id = CASE WHEN f.requester_id = auth.uid() THEN f.addressee_id ELSE f.requester_id END
   WHERE (f.requester_id = auth.uid() OR f.addressee_id = auth.uid())
     AND f.status IN ('pending', 'accepted')
   ORDER BY p.display_name NULLS LAST;
$$;

REVOKE EXECUTE ON FUNCTION public.list_friendships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_friendships() TO authenticated;

CREATE OR REPLACE FUNCTION public.send_friend_request(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing record;
  my_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para fazer amigos.';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode adicionar a si mesmo.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_player) THEN
    RAISE EXCEPTION 'Jogador não encontrado.';
  END IF;

  SELECT * INTO existing FROM public.friendships
   WHERE (requester_id = auth.uid() AND addressee_id = p_user_id) OR (requester_id = p_user_id AND addressee_id = auth.uid());

  IF FOUND THEN
    IF existing.status = 'accepted' THEN
      RAISE EXCEPTION 'Vocês já são amigos.';
    END IF;
    IF existing.status = 'pending' AND existing.requester_id = auth.uid() THEN
      RAISE EXCEPTION 'Você já enviou o pedido. Aguarde a resposta.';
    END IF;
    IF existing.status = 'pending' THEN
      -- The other person had already asked: it becomes a friendship.
      UPDATE public.friendships SET status = 'accepted', responded_at = now() WHERE id = existing.id;
      RETURN;
    END IF;
    -- A declined request can be sent again.
    DELETE FROM public.friendships WHERE id = existing.id;
  END IF;

  INSERT INTO public.friendships (requester_id, addressee_id) VALUES (auth.uid(), p_user_id);

  SELECT COALESCE(NULLIF(btrim(display_name), ''), NULLIF(split_part(btrim(full_name), ' ', 1), ''), 'Alguém')
    INTO my_name FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (p_user_id, 'friend_request', 'Pedido de amizade', my_name || ' quer ser seu amigo no Futgiro. Veja em Amigos.', auth.uid()::text);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.send_friend_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_friend_request(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_friend_request(p_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f record;
  my_name text;
BEGIN
  SELECT * INTO f FROM public.friendships WHERE id = p_id AND addressee_id = auth.uid() AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado ou já respondido.';
  END IF;

  IF p_accept THEN
    UPDATE public.friendships SET status = 'accepted', responded_at = now() WHERE id = p_id;
    SELECT COALESCE(NULLIF(btrim(display_name), ''), NULLIF(split_part(btrim(full_name), ' ', 1), ''), 'Alguém')
      INTO my_name FROM public.profiles WHERE id = auth.uid();
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (f.requester_id, 'friend_accepted', 'Amizade aceita', my_name || ' aceitou seu pedido de amizade.', auth.uid()::text);
  ELSE
    UPDATE public.friendships SET status = 'declined', responded_at = now() WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.respond_friend_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_friend_request(uuid, boolean) TO authenticated;

-- Removes a friend, or cancels a request still waiting.
CREATE OR REPLACE FUNCTION public.remove_friend(p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.friendships
   WHERE (requester_id = auth.uid() AND addressee_id = p_user_id)
      OR (requester_id = p_user_id AND addressee_id = auth.uid());
$$;

REVOKE EXECUTE ON FUNCTION public.remove_friend(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_friend(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.person_stats(p_user_id uuid)
RETURNS TABLE (matches_played integer, goalkeeper_matches integer, upcoming_matches integer, shared_matches integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches m ON m.id = mp.match_id
      WHERE mp.user_id = p_user_id AND m.starts_at + interval '1 hour' <= now()),
    (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches m ON m.id = mp.match_id
      WHERE mp.user_id = p_user_id AND mp.is_goalkeeper AND m.starts_at + interval '1 hour' <= now()),
    (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches m ON m.id = mp.match_id
      WHERE mp.user_id = p_user_id AND m.starts_at > now()),
    (SELECT count(*)::integer FROM public.match_players a JOIN public.match_players b ON b.match_id = a.match_id
       JOIN public.matches m ON m.id = a.match_id
      WHERE a.user_id = auth.uid() AND b.user_id = p_user_id AND m.starts_at + interval '1 hour' <= now())
   WHERE auth.uid() IS NOT NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.person_stats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.person_stats(uuid) TO authenticated;

-- Inviting from the friends list / repeating a match -----------------------------------------------------

CREATE OR REPLACE FUNCTION public.invite_to_match(p_match_id text, p_user_ids uuid[])
RETURNS TABLE (user_id uuid, result text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target uuid;
  ids uuid[] := COALESCE(p_user_ids, ARRAY[]::uuid[]);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para convidar jogadores.';
  END IF;
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Só o dono da partida pode convidar jogadores.';
  END IF;

  IF COALESCE(array_length(ids, 1), 0) > 40 THEN
    ids := ids[1:40];
  END IF;

  FOREACH target IN ARRAY ids LOOP
    user_id := target;
    IF NOT public.can_invite_user(target) THEN
      result := 'nao_permitido';
    ELSE
      result := public.invite_user_internal(p_match_id, auth.uid(), target);
    END IF;
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invite_to_match(text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_to_match(text, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.match_invitees(p_match_id text)
RETURNS TABLE (invitee_id uuid, status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.invitee_id, i.status
    FROM public.match_invitations i
   WHERE i.match_id = p_match_id AND public.is_match_owner(p_match_id);
$$;

REVOKE EXECUTE ON FUNCTION public.match_invitees(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_invitees(text) TO authenticated;

-- Roster of a fixed match ---------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_recurring_roster(p_recurring_id uuid, p_user_id uuid, p_in boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  future record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.recurring_bookings WHERE id = p_recurring_id AND admin_id = auth.uid() AND active) THEN
    RAISE EXCEPTION 'Só o administrador do horário fixo pode mexer no elenco.';
  END IF;

  IF p_in THEN
    IF NOT public.can_invite_user(p_user_id) THEN
      RAISE EXCEPTION 'Só amigos (ou quem já jogou com você) podem entrar no elenco.';
    END IF;
    INSERT INTO public.recurring_roster (recurring_id, user_id) VALUES (p_recurring_id, p_user_id) ON CONFLICT DO NOTHING;
    FOR future IN SELECT id FROM public.matches WHERE recurring_id = p_recurring_id AND starts_at > now() LOOP
      PERFORM public.invite_user_internal(future.id, auth.uid(), p_user_id);
    END LOOP;
  ELSE
    DELETE FROM public.recurring_roster WHERE recurring_id = p_recurring_id AND user_id = p_user_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_recurring_roster(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_recurring_roster(uuid, uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_recurring_roster(p_recurring_id uuid)
RETURNS TABLE (user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.user_id
    FROM public.recurring_roster r
    JOIN public.recurring_bookings b ON b.id = r.recurring_id
   WHERE r.recurring_id = p_recurring_id AND b.admin_id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.list_recurring_roster(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_recurring_roster(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.generate_recurring_matches()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  day date;
  slot_start timestamptz;
  created integer := 0;
  new_match_id text;
  member record;
  today_local date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  PERFORM set_config('futgiro.generating', 'on', true);

  FOR rec IN
    SELECT r.*, c.price_total
      FROM public.recurring_bookings r
      JOIN public.courts c ON c.id = r.court_id
     WHERE r.active
  LOOP
    FOR day IN SELECT d::date FROM generate_series(today_local, today_local + 27, interval '1 day') AS d LOOP
      CONTINUE WHEN extract(dow FROM day)::int <> rec.weekday;
      slot_start := (day + rec.start_time) AT TIME ZONE 'America/Sao_Paulo';
      CONTINUE WHEN slot_start <= now();
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.matches WHERE recurring_id = rec.id AND starts_at = slot_start);
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.recurring_skips WHERE recurring_id = rec.id AND starts_at = slot_start);
      CONTINUE WHEN NOT public.court_is_open(rec.court_id, day, rec.start_time);

      BEGIN
        INSERT INTO public.matches (
          court_id, modality, starts_at, total_spots, goalkeeper_spots, requires_payment, price_normal,
          organizer_name, owner_id, is_public, recurring_id
        ) VALUES (
          rec.court_id, rec.modality, slot_start, rec.total_spots, rec.total_spots,
          rec.price_total IS NOT NULL, rec.price_total, 'Administrador', rec.admin_id, rec.is_public, rec.id
        ) RETURNING id INTO new_match_id;
        created := created + 1;

        -- The standing roster of friends is invited to every new occurrence; each one confirms (or not).
        FOR member IN SELECT user_id FROM public.recurring_roster WHERE recurring_id = rec.id LOOP
          PERFORM public.invite_user_internal(new_match_id, rec.admin_id, member.user_id);
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        -- Slot taken by another match, or no longer valid: skip this date.
        NULL;
      END;
    END LOOP;
  END LOOP;

  RETURN created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.generate_recurring_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_recurring_matches() TO authenticated;

