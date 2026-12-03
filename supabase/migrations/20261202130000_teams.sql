/*
# Teams: build a team with your friends, bring the whole team to a match, challenge another team

1. Plain-English summary
- Any player creates a team (name, city, color) and becomes its captain. The captain invites FRIENDS; each friend
  accepts or declines. A team has up to 30 members and a captain can pass the captaincy on.
- "Chamar o time inteiro": the owner of a match, who is the captain of a team, invites every active member of the
  team to that match (they confirm one by one, like any invitation).
- "Desafiar outro time" (x1 between teams): the owner/captain of team A attaches a challenge to a match, naming
  team B. Team A's members are invited right away; the captain of team B accepts or declines and, when accepting,
  team B's members are invited. Players of the two teams are placed on Time 1 (challenger) and Time 2 (challenged)
  automatically when they join.
- Championships are not part of this step (there is no championship system yet).

2. New tables: `teams`, `team_members`, `team_challenges` (all closed; used only through the functions below).

3. Security: functions are SECURITY DEFINER with a fixed search path and need a signed-in account with a confirmed
   e-mail. Only the captain manages a team; only friends can be invited to it; only the owner of a match who is the
   captain of the team can bring the team or challenge another one.

4. Notes: safe to re-run. Run after 20261202120000.
*/

CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 30),
  city text CHECK (city IS NULL OR char_length(city) <= 80),
  color text NOT NULL DEFAULT 'green' CHECK (color IN ('green', 'blue', 'red', 'yellow', 'black', 'white', 'orange', 'purple')),
  captain_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS teams_name_unique ON public.teams (lower(name));
CREATE INDEX IF NOT EXISTS teams_captain_idx ON public.teams (captain_id);

CREATE TABLE IF NOT EXISTS public.team_members (
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz,
  PRIMARY KEY (team_id, user_id)
);

CREATE INDEX IF NOT EXISTS team_members_user_idx ON public.team_members (user_id, status);

CREATE TABLE IF NOT EXISTS public.team_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  challenger_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  challenged_team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (challenger_team_id <> challenged_team_id)
);

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teams, public.team_members, public.team_challenges FROM anon, authenticated;

-- Team and members -------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_team(p_name text, p_city text, p_color text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_name text := btrim(COALESCE(p_name, ''));
  new_id uuid;
BEGIN
  PERFORM public.require_confirmed_user();
  IF char_length(clean_name) < 2 OR char_length(clean_name) > 30 THEN
    RAISE EXCEPTION 'O nome do time precisa ter de 2 a 30 letras.';
  END IF;
  IF (SELECT count(*) FROM public.teams WHERE captain_id = auth.uid()) >= 5 THEN
    RAISE EXCEPTION 'Você já é capitão de 5 times. Desfaça um para criar outro.';
  END IF;
  BEGIN
    INSERT INTO public.teams (name, city, color, captain_id)
    VALUES (clean_name, NULLIF(left(btrim(COALESCE(p_city, '')), 80), ''), COALESCE(NULLIF(p_color, ''), 'green'), auth.uid())
    RETURNING id INTO new_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Já existe um time com esse nome. Escolha outro.';
  END;
  INSERT INTO public.team_members (team_id, user_id, status, joined_at) VALUES (new_id, auth.uid(), 'active', now());
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_team(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_team(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_teams()
RETURNS TABLE (team_id uuid, name text, city text, color text, captain_id uuid, captain_name text, my_status text, members_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.name, t.city, t.color, t.captain_id, public.player_label(t.captain_id), m.status,
         (SELECT count(*)::integer FROM public.team_members a WHERE a.team_id = t.id AND a.status = 'active')
    FROM public.team_members m
    JOIN public.teams t ON t.id = m.team_id
   WHERE m.user_id = auth.uid()
   ORDER BY (m.status = 'invited') DESC, t.name;
$$;
REVOKE EXECUTE ON FUNCTION public.my_teams() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_teams() TO authenticated;

CREATE OR REPLACE FUNCTION public.team_members_list(p_team_id uuid)
RETURNS TABLE (user_id uuid, display_name text, avatar_url text, member_status text, is_captain boolean, positions text[], matches_played integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT m.user_id, public.player_label(m.user_id), pr.avatar_url, m.status, (t.captain_id = m.user_id),
         COALESCE(pr.positions, '{}'),
         (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches pm ON pm.id = mp.match_id
           WHERE mp.user_id = m.user_id AND pm.starts_at + interval '1 hour' <= now())
    FROM public.team_members m
    JOIN public.teams t ON t.id = m.team_id
    JOIN public.profiles pr ON pr.id = m.user_id
   WHERE m.team_id = p_team_id
     AND (m.status = 'active' OR t.captain_id = auth.uid() OR m.user_id = auth.uid())
   ORDER BY (t.captain_id = m.user_id) DESC, (m.status = 'active') DESC, public.player_label(m.user_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.team_members_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_members_list(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.search_teams(p_query text)
RETURNS TABLE (team_id uuid, name text, city text, color text, captain_name text, members_count integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  words text[];
BEGIN
  PERFORM public.require_confirmed_user();
  words := ARRAY(SELECT w FROM unnest(regexp_split_to_array(public.fold_text(btrim(COALESCE(p_query, ''))), '\s+')) AS w WHERE w <> '');
  IF COALESCE(array_length(words, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Digite o nome ou a cidade do time.';
  END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.city, t.color, public.player_label(t.captain_id),
         (SELECT count(*)::integer FROM public.team_members a WHERE a.team_id = t.id AND a.status = 'active')
    FROM public.teams t
   WHERE NOT EXISTS (
     SELECT 1 FROM unnest(words) AS w
      WHERE public.fold_text(concat_ws(' ', t.name, t.city)) NOT LIKE '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
   )
   ORDER BY t.name
   LIMIT 20;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.search_teams(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_teams(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_team_captain(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.teams WHERE id = p_team_id AND captain_id = auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.is_team_captain(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.invite_to_team(p_team_id uuid, p_user_ids uuid[])
RETURNS TABLE (user_id uuid, result text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  target uuid;
  ids uuid[] := COALESCE(p_user_ids, ARRAY[]::uuid[]);
  existing text;
  team_name text;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time convida jogadores.';
  END IF;
  SELECT name INTO team_name FROM public.teams WHERE id = p_team_id;
  IF COALESCE(array_length(ids, 1), 0) > 30 THEN
    ids := ids[1:30];
  END IF;

  FOREACH target IN ARRAY ids LOOP
    user_id := target;
    SELECT status INTO existing FROM public.team_members WHERE team_id = p_team_id AND team_members.user_id = target;
    IF NOT public.are_friends(auth.uid(), target) THEN
      result := 'nao_amigo';
    ELSIF existing = 'active' THEN
      result := 'ja_no_time';
    ELSIF existing = 'invited' THEN
      result := 'ja_convidado';
    ELSIF (SELECT count(*) FROM public.team_members WHERE team_id = p_team_id) >= 30 THEN
      result := 'time_cheio';
    ELSE
      INSERT INTO public.team_members (team_id, user_id, status, invited_by) VALUES (p_team_id, target, 'invited', auth.uid());
      INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
      VALUES (target, 'team_invite', 'Convite para um time',
              public.player_label(auth.uid()) || ' chamou você para o time ' || team_name || '. Veja em Amigos > Times.', p_team_id::text);
      result := 'convidado';
    END IF;
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invite_to_team(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_to_team(uuid, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_team_invite(p_team_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t record;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO t FROM public.teams WHERE id = p_team_id;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = p_team_id AND user_id = auth.uid() AND status = 'invited') THEN
    RAISE EXCEPTION 'Convite não encontrado ou já respondido.';
  END IF;
  IF p_accept THEN
    UPDATE public.team_members SET status = 'active', joined_at = now() WHERE team_id = p_team_id AND user_id = auth.uid();
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (t.captain_id, 'team_joined', 'Novo jogador no time', public.player_label(auth.uid()) || ' entrou no time ' || t.name || '.', p_team_id::text);
  ELSE
    DELETE FROM public.team_members WHERE team_id = p_team_id AND user_id = auth.uid();
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.respond_team_invite(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_team_invite(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_team(p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF public.is_team_captain(p_team_id) THEN
    IF EXISTS (SELECT 1 FROM public.team_members WHERE team_id = p_team_id AND user_id <> auth.uid() AND status = 'active') THEN
      RAISE EXCEPTION 'Passe a capitania para outro jogador antes de sair do time.';
    END IF;
    DELETE FROM public.teams WHERE id = p_team_id;
  ELSE
    DELETE FROM public.team_members WHERE team_id = p_team_id AND user_id = auth.uid();
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.leave_team(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_team(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_team_member(p_team_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time remove jogadores.';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'O capitão não se remove. Passe a capitania ou desfaça o time.';
  END IF;
  DELETE FROM public.team_members WHERE team_id = p_team_id AND user_id = p_user_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.remove_team_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_team_member(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.transfer_team_captain(p_team_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time passa a capitania.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = p_team_id AND user_id = p_user_id AND status = 'active') THEN
    RAISE EXCEPTION 'Escolha um jogador que já esteja no time.';
  END IF;
  UPDATE public.teams SET captain_id = p_user_id WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (p_user_id, 'team_captain', 'Você é o novo capitão', 'Você agora é o capitão do time ' || (SELECT name FROM public.teams WHERE id = p_team_id) || '.', p_team_id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.transfer_team_captain(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_team_captain(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.disband_team(p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time pode desfazê-lo.';
  END IF;
  DELETE FROM public.teams WHERE id = p_team_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.disband_team(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disband_team(uuid) TO authenticated;

-- Matches with a team ---------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.invite_team_to_match(p_match_id text, p_team_id uuid)
RETURNS TABLE (user_id uuid, result text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  member uuid;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Só o dono da partida chama um time.';
  END IF;
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time pode levá-lo para a partida.';
  END IF;
  FOR member IN
    SELECT m.user_id FROM public.team_members m WHERE m.team_id = p_team_id AND m.status = 'active' AND m.user_id <> auth.uid()
  LOOP
    user_id := member;
    result := public.invite_user_internal(p_match_id, auth.uid(), member);
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invite_team_to_match(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_team_to_match(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.challenge_team(p_match_id text, p_my_team uuid, p_other_team uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  mine record;
  other record;
  member uuid;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Só o dono da partida lança o desafio.';
  END IF;
  IF NOT public.is_team_captain(p_my_team) THEN
    RAISE EXCEPTION 'Só o capitão do time pode desafiar outro time.';
  END IF;
  IF p_my_team = p_other_team THEN
    RAISE EXCEPTION 'Escolha outro time para desafiar.';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND OR m.starts_at <= now() OR m.booking_status = 'rejected' THEN
    RAISE EXCEPTION 'Esta partida não aceita desafios.';
  END IF;
  SELECT * INTO mine FROM public.teams WHERE id = p_my_team;
  SELECT * INTO other FROM public.teams WHERE id = p_other_team;
  IF other.id IS NULL THEN
    RAISE EXCEPTION 'Time desafiado não encontrado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.team_challenges WHERE match_id = p_match_id) THEN
    RAISE EXCEPTION 'Esta partida já tem um desafio.';
  END IF;

  INSERT INTO public.team_challenges (match_id, challenger_team_id, challenged_team_id, created_by)
  VALUES (p_match_id, p_my_team, p_other_team, auth.uid());

  INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
  VALUES (other.captain_id, 'team_challenge', 'Desafio recebido',
          'O time ' || mine.name || ' desafiou o ' || other.name || '. Veja em Amigos > Times.', p_match_id, p_my_team::text);

  FOR member IN SELECT user_id FROM public.team_members WHERE team_id = p_my_team AND status = 'active' AND user_id <> auth.uid() LOOP
    PERFORM public.invite_user_internal(p_match_id, auth.uid(), member);
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.challenge_team(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.challenge_team(text, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_team_challenges()
RETURNS TABLE (challenge_id uuid, direction text, status text, match_id text, court_id text, starts_at timestamptz,
               modality text, my_team_name text, other_team_name text, other_captain_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id,
         CASE WHEN ct.captain_id = auth.uid() THEN 'outgoing' ELSE 'incoming' END,
         c.status, c.match_id, m.court_id, m.starts_at, m.modality,
         CASE WHEN ct.captain_id = auth.uid() THEN ct.name ELSE dt.name END,
         CASE WHEN ct.captain_id = auth.uid() THEN dt.name ELSE ct.name END,
         public.player_label(CASE WHEN ct.captain_id = auth.uid() THEN dt.captain_id ELSE ct.captain_id END)
    FROM public.team_challenges c
    JOIN public.teams ct ON ct.id = c.challenger_team_id
    JOIN public.teams dt ON dt.id = c.challenged_team_id
    JOIN public.matches m ON m.id = c.match_id
   WHERE (ct.captain_id = auth.uid() OR dt.captain_id = auth.uid())
     AND c.status <> 'declined'
     AND m.starts_at + interval '1 hour' > now()
   ORDER BY m.starts_at
   LIMIT 30;
$$;
REVOKE EXECUTE ON FUNCTION public.list_team_challenges() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_team_challenges() TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_team_challenge(p_challenge_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  ct record;
  dt record;
  member uuid;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO c FROM public.team_challenges WHERE id = p_challenge_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Desafio não encontrado ou já respondido.';
  END IF;
  SELECT * INTO ct FROM public.teams WHERE id = c.challenger_team_id;
  SELECT * INTO dt FROM public.teams WHERE id = c.challenged_team_id;
  IF dt.captain_id <> auth.uid() THEN
    RAISE EXCEPTION 'Só o capitão do time desafiado responde.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.matches WHERE id = c.match_id AND starts_at > now()) THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;

  IF p_accept THEN
    UPDATE public.team_challenges SET status = 'accepted', responded_at = now() WHERE id = c.id;
    FOR member IN SELECT user_id FROM public.team_members WHERE team_id = dt.id AND status = 'active' LOOP
      PERFORM public.invite_user_internal(c.match_id, auth.uid(), member);
    END LOOP;
  ELSE
    UPDATE public.team_challenges SET status = 'declined', responded_at = now() WHERE id = c.id;
  END IF;

  INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
  VALUES (ct.captain_id, 'team_challenge_answer', CASE WHEN p_accept THEN 'Desafio aceito!' ELSE 'Desafio recusado' END,
          'O time ' || dt.name || CASE WHEN p_accept THEN ' aceitou' ELSE ' recusou' END || ' o desafio do ' || ct.name || '.', c.match_id, c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.respond_team_challenge(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_team_challenge(uuid, boolean) TO authenticated;

-- Players of a challenge go to Time 1 (challenger) or Time 2 (challenged) when they join ------------------------------

CREATE OR REPLACE FUNCTION public.assign_challenge_team()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  side integer;
BEGIN
  IF NEW.user_id IS NULL OR NEW.team_number IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM public.team_members m WHERE m.team_id = c.challenger_team_id AND m.user_id = NEW.user_id AND m.status = 'active') THEN 1
           WHEN c.status = 'accepted'
                AND EXISTS (SELECT 1 FROM public.team_members m WHERE m.team_id = c.challenged_team_id AND m.user_id = NEW.user_id AND m.status = 'active') THEN 2
         END
    INTO side
    FROM public.team_challenges c
   WHERE c.match_id = NEW.match_id AND c.status IN ('pending', 'accepted');
  IF side IS NOT NULL THEN
    NEW.team_number := side;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.assign_challenge_team() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_players_b_challenge_team ON public.match_players;
CREATE TRIGGER match_players_b_challenge_team
  BEFORE INSERT ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.assign_challenge_team();

NOTIFY pgrst, 'reload schema';
