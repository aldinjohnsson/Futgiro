/*
# Championship panel: rules, minimum players, team review, public view, game stats

1. Plain-English summary
- The organizer writes the rules (text) and sets the minimum number of players a team needs to be approved.
  Teams under the minimum cannot enroll, accept an invite or be approved.
- The organizer can open any team's roster (players, goals, assists, ranking) before approving.
- Everybody who can see a championship (open ones, or invite-only ones they take part in) sees rules, teams, the bracket
  or table, the games and the player statistics (top scorers, assists, cards).
- The organizer records, per game, each player's goals, assists, yellow and red cards.

2. Changes: columns `championships.rules`, `championships.min_players`; table `championship_player_stats` (closed);
   functions `can_view_championship`, `update_championship_info`, `championship_team_roster`, `save_fixture_stats`,
   `fixture_stats_list`, `championship_stats`; `create_championship`, `list_championships`, `championship_teams_list`,
   `championship_fixtures_list`, `enroll_team`, `decide_enrollment`, `respond_championship_invite` replaced.

3. Security: SECURITY DEFINER with fixed search path, confirmed e-mail required. Invite-only championships are readable
   only by the organizer and by members of the teams that were invited or enrolled. Only the organizer edits and records.

4. Notes: safe to re-run. Run after 20261203110000 (or any time after 20261203100000).
*/

ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS rules text;
ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS min_players integer NOT NULL DEFAULT 5;
ALTER TABLE public.championships DROP CONSTRAINT IF EXISTS championships_rules_check;
ALTER TABLE public.championships ADD CONSTRAINT championships_rules_check CHECK (rules IS NULL OR char_length(rules) <= 2000);
ALTER TABLE public.championships DROP CONSTRAINT IF EXISTS championships_min_players_check;
ALTER TABLE public.championships ADD CONSTRAINT championships_min_players_check CHECK (min_players BETWEEN 2 AND 15);

CREATE TABLE IF NOT EXISTS public.championship_player_stats (
  fixture_id uuid NOT NULL REFERENCES public.championship_fixtures(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  goals integer NOT NULL DEFAULT 0 CHECK (goals BETWEEN 0 AND 30),
  assists integer NOT NULL DEFAULT 0 CHECK (assists BETWEEN 0 AND 30),
  yellow integer NOT NULL DEFAULT 0 CHECK (yellow BETWEEN 0 AND 2),
  red integer NOT NULL DEFAULT 0 CHECK (red BETWEEN 0 AND 1),
  PRIMARY KEY (fixture_id, user_id)
);
ALTER TABLE public.championship_player_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.championship_player_stats FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_view_championship(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.championships c
     WHERE c.id = p_id
       AND (c.is_open OR c.owner_id = auth.uid() OR EXISTS (
              SELECT 1 FROM public.championship_teams x
                JOIN public.team_members m ON m.team_id = x.team_id AND m.user_id = auth.uid() AND m.status = 'active'
               WHERE x.championship_id = c.id))
  );
$$;
REVOKE EXECUTE ON FUNCTION public.can_view_championship(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_championship(uuid) TO authenticated;

-- Create / edit ------------------------------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.create_championship(text, text, text, text, text, integer, boolean);

CREATE OR REPLACE FUNCTION public.create_championship(p_name text, p_description text, p_city text, p_modality text, p_format text,
                                                      p_max_teams integer, p_is_open boolean DEFAULT true,
                                                      p_rules text DEFAULT NULL, p_min_players integer DEFAULT 5)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  clean_name text := btrim(COALESCE(p_name, ''));
BEGIN
  PERFORM public.require_confirmed_user();
  IF char_length(clean_name) < 3 OR char_length(clean_name) > 60 THEN
    RAISE EXCEPTION 'O nome do campeonato precisa ter de 3 a 60 letras.';
  END IF;
  IF p_format NOT IN ('league', 'knockout') THEN
    RAISE EXCEPTION 'Escolha o formato: pontos corridos ou mata-mata.';
  END IF;
  IF p_max_teams IS NULL OR p_max_teams < 3 OR p_max_teams > 16 THEN
    RAISE EXCEPTION 'O campeonato aceita de 3 a 16 times.';
  END IF;
  IF p_min_players IS NULL OR p_min_players < 2 OR p_min_players > 15 THEN
    RAISE EXCEPTION 'O mínimo de jogadores por time vai de 2 a 15.';
  END IF;
  IF char_length(btrim(COALESCE(p_modality, ''))) < 2 THEN
    RAISE EXCEPTION 'Informe a modalidade (por exemplo Futebol Society).';
  END IF;
  IF char_length(COALESCE(p_rules, '')) > 2000 THEN
    RAISE EXCEPTION 'As regras podem ter até 2000 letras.';
  END IF;
  IF (SELECT count(*) FROM public.championships WHERE owner_id = auth.uid() AND status <> 'finished') >= 5 THEN
    RAISE EXCEPTION 'Você já organiza 5 campeonatos em andamento. Termine um para criar outro.';
  END IF;
  INSERT INTO public.championships (name, description, city, modality, format, max_teams, owner_id, is_open, rules, min_players)
  VALUES (clean_name, NULLIF(left(btrim(COALESCE(p_description, '')), 300), ''), NULLIF(left(btrim(COALESCE(p_city, '')), 80), ''),
          left(btrim(p_modality), 40), p_format, p_max_teams, auth.uid(), COALESCE(p_is_open, true),
          NULLIF(btrim(COALESCE(p_rules, '')), ''), p_min_players)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer, boolean, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer, boolean, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_championship_info(p_championship_id uuid, p_description text, p_city text, p_rules text, p_min_players integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador edita o campeonato.';
  END IF;
  IF char_length(COALESCE(p_rules, '')) > 2000 THEN
    RAISE EXCEPTION 'As regras podem ter até 2000 letras.';
  END IF;
  IF char_length(COALESCE(p_description, '')) > 300 THEN
    RAISE EXCEPTION 'A descrição pode ter até 300 letras.';
  END IF;
  IF p_min_players IS NULL OR p_min_players < 2 OR p_min_players > 15 THEN
    RAISE EXCEPTION 'O mínimo de jogadores por time vai de 2 a 15.';
  END IF;
  IF p_min_players <> c.min_players AND c.status <> 'registration' THEN
    RAISE EXCEPTION 'O mínimo de jogadores só muda antes de o campeonato começar.';
  END IF;
  UPDATE public.championships
     SET description = NULLIF(btrim(COALESCE(p_description, '')), ''),
         city = NULLIF(left(btrim(COALESCE(p_city, '')), 80), ''),
         rules = NULLIF(btrim(COALESCE(p_rules, '')), ''),
         min_players = p_min_players
   WHERE id = c.id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.update_championship_info(uuid, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_championship_info(uuid, text, text, text, integer) TO authenticated;

-- Lists ----------------------------------------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.list_championships();

CREATE OR REPLACE FUNCTION public.list_championships()
RETURNS TABLE (championship_id uuid, name text, description text, city text, modality text, format text, max_teams integer,
               status text, owner_id uuid, owner_name text, teams_count integer, pending_count integer, champion_name text,
               involved boolean, is_open boolean, invite_team_id uuid, invite_team_name text, rules text, min_players integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT c.id, c.name, c.description, c.city, c.modality, c.format, c.max_teams, c.status, c.owner_id, public.player_label(c.owner_id),
         (SELECT count(*)::integer FROM public.championship_teams x WHERE x.championship_id = c.id AND x.status = 'approved'),
         CASE WHEN c.owner_id = auth.uid()
              THEN (SELECT count(*)::integer FROM public.championship_teams x WHERE x.championship_id = c.id AND x.status = 'pending')
              ELSE 0 END,
         (SELECT t.name FROM public.teams t WHERE t.id = c.champion_team_id),
         (c.owner_id = auth.uid() OR EXISTS (
            SELECT 1 FROM public.championship_teams x
              JOIN public.team_members m ON m.team_id = x.team_id AND m.user_id = auth.uid() AND m.status = 'active'
             WHERE x.championship_id = c.id AND x.status IN ('pending', 'approved', 'invited'))),
         c.is_open,
         (SELECT x.team_id FROM public.championship_teams x JOIN public.teams t ON t.id = x.team_id
           WHERE x.championship_id = c.id AND x.status = 'invited' AND t.captain_id = auth.uid() LIMIT 1),
         (SELECT t.name FROM public.championship_teams x JOIN public.teams t ON t.id = x.team_id
           WHERE x.championship_id = c.id AND x.status = 'invited' AND t.captain_id = auth.uid() LIMIT 1),
         c.rules, c.min_players
    FROM public.championships c
   WHERE c.is_open
      OR c.owner_id = auth.uid()
      OR EXISTS (
           SELECT 1 FROM public.championship_teams x
             JOIN public.team_members m ON m.team_id = x.team_id AND m.user_id = auth.uid() AND m.status = 'active'
            WHERE x.championship_id = c.id)
   ORDER BY (c.status = 'finished'), (c.status = 'running'), c.created_at DESC
   LIMIT 100;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.list_championships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_championships() TO authenticated;

DROP FUNCTION IF EXISTS public.championship_teams_list(uuid);

CREATE OR REPLACE FUNCTION public.championship_teams_list(p_championship_id uuid)
RETURNS TABLE (team_id uuid, team_name text, color text, captain_id uuid, captain_name text, status text, players_count integer,
               played integer, wins integer, draws integer, losses integer, goals_for integer, goals_against integer, points integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.can_view_championship(p_championship_id) THEN
    RAISE EXCEPTION 'Este campeonato é só para convidados.';
  END IF;
  RETURN QUERY
  SELECT ct.team_id, t.name, t.color, t.captain_id, public.player_label(t.captain_id), ct.status,
         (SELECT count(*)::integer FROM public.team_members m WHERE m.team_id = ct.team_id AND m.status = 'active'),
         COALESCE(s.played, 0), COALESCE(s.wins, 0), COALESCE(s.draws, 0), COALESCE(s.losses, 0),
         COALESCE(s.goals_for, 0), COALESCE(s.goals_against, 0), COALESCE(s.points, 0)
    FROM public.championship_teams ct
    JOIN public.teams t ON t.id = ct.team_id
    JOIN public.championships c ON c.id = ct.championship_id
    LEFT JOIN public.championship_table(ct.championship_id) s ON s.team_id = ct.team_id
   WHERE ct.championship_id = p_championship_id
     AND (ct.status = 'approved' OR c.owner_id = auth.uid() OR t.captain_id = auth.uid())
   ORDER BY (ct.status = 'approved') DESC, COALESCE(s.points, 0) DESC, (COALESCE(s.goals_for, 0) - COALESCE(s.goals_against, 0)) DESC,
            COALESCE(s.goals_for, 0) DESC, t.name;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.championship_teams_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.championship_teams_list(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.championship_fixtures_list(p_championship_id uuid)
RETURNS TABLE (fixture_id uuid, round integer, slot integer, team_a_id uuid, team_a_name text, team_b_id uuid, team_b_name text,
               scheduled_at timestamptz, venue text, score_a integer, score_b integer, winner_team_id uuid, status text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.can_view_championship(p_championship_id) THEN
    RAISE EXCEPTION 'Este campeonato é só para convidados.';
  END IF;
  RETURN QUERY
  SELECT f.id, f.round, f.slot, f.team_a_id, ta.name, f.team_b_id, tb.name, f.scheduled_at, f.venue, f.score_a, f.score_b,
         f.winner_team_id, f.status
    FROM public.championship_fixtures f
    LEFT JOIN public.teams ta ON ta.id = f.team_a_id
    LEFT JOIN public.teams tb ON tb.id = f.team_b_id
   WHERE f.championship_id = p_championship_id
   ORDER BY f.round, f.slot;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.championship_fixtures_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.championship_fixtures_list(uuid) TO authenticated;

-- Roster review ---------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.championship_team_roster(p_championship_id uuid, p_team_id uuid)
RETURNS TABLE (user_id uuid, display_name text, avatar_url text, is_captain boolean, positions text[], goals integer, assists integer,
               saves integer, points integer, rank_position integer, matches_played integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  entry_status text;
  is_owner boolean;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.can_view_championship(p_championship_id) THEN
    RAISE EXCEPTION 'Este campeonato é só para convidados.';
  END IF;
  SELECT x.status INTO entry_status FROM public.championship_teams x WHERE x.championship_id = p_championship_id AND x.team_id = p_team_id;
  IF entry_status IS NULL THEN
    RAISE EXCEPTION 'Este time não está no campeonato.';
  END IF;
  is_owner := EXISTS (SELECT 1 FROM public.championships c WHERE c.id = p_championship_id AND c.owner_id = auth.uid());
  IF NOT (is_owner OR entry_status = 'approved' OR EXISTS (
            SELECT 1 FROM public.team_members m WHERE m.team_id = p_team_id AND m.user_id = auth.uid() AND m.status = 'active')) THEN
    RAISE EXCEPTION 'Você não pode ver este time.';
  END IF;
  RETURN QUERY
  SELECT m.user_id, public.player_label(m.user_id), pr.avatar_url, (t.captain_id = m.user_id), COALESCE(pr.positions, '{}'),
         COALESCE((SELECT SUM(s.goals) FROM public.match_scores s WHERE s.target_id = m.user_id), 0)::integer,
         COALESCE((SELECT SUM(s.assists) FROM public.match_scores s WHERE s.target_id = m.user_id), 0)::integer,
         COALESCE((SELECT SUM(s.saves) FROM public.match_scores s WHERE s.target_id = m.user_id), 0)::integer,
         COALESCE((SELECT a.points FROM public.all_player_points() a WHERE a.user_id = m.user_id), 0),
         CASE WHEN EXISTS (SELECT 1 FROM public.all_player_points() a WHERE a.user_id = m.user_id AND a.points > 0)
              THEN (SELECT count(*)::integer + 1 FROM public.all_player_points() a
                     WHERE a.points > (SELECT b.points FROM public.all_player_points() b WHERE b.user_id = m.user_id))
              ELSE NULL END,
         (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches pm ON pm.id = mp.match_id
           WHERE mp.user_id = m.user_id AND pm.starts_at + interval '1 hour' <= now())
    FROM public.team_members m
    JOIN public.teams t ON t.id = m.team_id
    JOIN public.profiles pr ON pr.id = m.user_id
   WHERE m.team_id = p_team_id AND m.status = 'active'
   ORDER BY (t.captain_id = m.user_id) DESC, public.player_label(m.user_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.championship_team_roster(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.championship_team_roster(uuid, uuid) TO authenticated;

-- Enrollment with the minimum of players ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enroll_team(p_championship_id uuid, p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  team_name text;
  members_total integer;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time inscreve o time.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id;
  IF NOT FOUND OR c.status <> 'registration' THEN
    RAISE EXCEPTION 'As inscrições deste campeonato estão encerradas.';
  END IF;
  IF NOT c.is_open THEN
    RAISE EXCEPTION 'Este campeonato é só com convite do organizador.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status IN ('pending', 'approved')) THEN
    RAISE EXCEPTION 'Este time já está inscrito.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status = 'invited') THEN
    RAISE EXCEPTION 'Este time já foi convidado. Aceite o convite.';
  END IF;
  SELECT count(*) INTO members_total FROM public.team_members WHERE team_id = p_team_id AND status = 'active';
  IF members_total < c.min_players THEN
    RAISE EXCEPTION 'Este campeonato exige pelo menos % jogadores por time; o seu tem %.', c.min_players, members_total;
  END IF;
  INSERT INTO public.championship_teams (championship_id, team_id, requested_by)
  VALUES (c.id, p_team_id, auth.uid())
  ON CONFLICT (championship_id, team_id) DO UPDATE SET status = 'pending', requested_by = auth.uid(), created_at = now();
  SELECT name INTO team_name FROM public.teams WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (c.owner_id, 'championship_enroll', 'Inscrição no campeonato',
          'O time ' || team_name || ' quer entrar no ' || c.name || '. Veja em Campeonatos.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enroll_team(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_team(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_enrollment(p_championship_id uuid, p_team_id uuid, p_approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  t record;
  members_total integer;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador decide as inscrições.';
  END IF;
  IF c.status <> 'registration' THEN
    RAISE EXCEPTION 'O campeonato já começou.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status = 'pending') THEN
    RAISE EXCEPTION 'Inscrição não encontrada ou já decidida.';
  END IF;
  IF p_approve THEN
    IF (SELECT count(*) FROM public.championship_teams WHERE championship_id = c.id AND status = 'approved') >= c.max_teams THEN
      RAISE EXCEPTION 'O campeonato já tem % times aprovados.', c.max_teams;
    END IF;
    SELECT count(*) INTO members_total FROM public.team_members WHERE team_id = p_team_id AND status = 'active';
    IF members_total < c.min_players THEN
      RAISE EXCEPTION 'O time tem % jogadores; o mínimo do campeonato é %.', members_total, c.min_players;
    END IF;
  END IF;
  UPDATE public.championship_teams SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END
   WHERE championship_id = c.id AND team_id = p_team_id;
  SELECT * INTO t FROM public.teams WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (t.captain_id, 'championship_enroll_answer', CASE WHEN p_approve THEN 'Inscrição aprovada!' ELSE 'Inscrição recusada' END,
          'O time ' || t.name || CASE WHEN p_approve THEN ' foi aprovado no ' ELSE ' não foi aceito no ' END || c.name || '.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.decide_enrollment(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_enrollment(uuid, uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_championship_invite(p_championship_id uuid, p_team_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  t record;
  members_total integer;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão responde ao convite.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id;
  IF NOT FOUND OR c.status <> 'registration' THEN
    RAISE EXCEPTION 'As inscrições deste campeonato estão encerradas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status = 'invited') THEN
    RAISE EXCEPTION 'Convite não encontrado.';
  END IF;
  IF p_accept THEN
    SELECT count(*) INTO members_total FROM public.team_members WHERE team_id = p_team_id AND status = 'active';
    IF members_total < c.min_players THEN
      RAISE EXCEPTION 'Este campeonato exige pelo menos % jogadores por time; o seu tem %.', c.min_players, members_total;
    END IF;
  END IF;
  UPDATE public.championship_teams SET status = CASE WHEN p_accept THEN 'approved' ELSE 'rejected' END
   WHERE championship_id = c.id AND team_id = p_team_id;
  SELECT * INTO t FROM public.teams WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (c.owner_id, 'championship_invite_answer', CASE WHEN p_accept THEN 'Convite aceito' ELSE 'Convite recusado' END,
          'O time ' || t.name || CASE WHEN p_accept THEN ' entrou no ' ELSE ' recusou o convite para o ' END || c.name || '.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.respond_championship_invite(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_championship_invite(uuid, uuid, boolean) TO authenticated;

-- Game statistics --------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_fixture_stats(p_fixture_id uuid, p_rows jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f record;
  item jsonb;
  uid uuid;
  tid uuid;
  g integer;
  a integer;
  y integer;
  r integer;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT f2.* INTO f FROM public.championship_fixtures f2
    JOIN public.championships c ON c.id = f2.championship_id
   WHERE f2.id = p_fixture_id AND c.owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador lança gols, assistências e cartões.';
  END IF;
  IF f.team_a_id IS NULL OR f.team_b_id IS NULL OR f.status = 'bye' THEN
    RAISE EXCEPTION 'Este jogo ainda não tem os dois times definidos.';
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 60 THEN
    RAISE EXCEPTION 'Dados inválidos.';
  END IF;

  DELETE FROM public.championship_player_stats WHERE fixture_id = f.id;
  FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    uid := (item->>'user_id')::uuid;
    tid := (item->>'team_id')::uuid;
    g := COALESCE((item->>'goals')::integer, 0);
    a := COALESCE((item->>'assists')::integer, 0);
    y := COALESCE((item->>'yellow')::integer, 0);
    r := COALESCE((item->>'red')::integer, 0);
    IF tid NOT IN (f.team_a_id, f.team_b_id) THEN
      RAISE EXCEPTION 'O time do jogador não está neste jogo.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id = tid AND user_id = uid AND status = 'active') THEN
      RAISE EXCEPTION 'Só jogadores do time entram nas estatísticas.';
    END IF;
    IF g < 0 OR a < 0 OR y < 0 OR r < 0 OR g > 30 OR a > 30 OR y > 2 OR r > 1 THEN
      RAISE EXCEPTION 'Valores fora do limite (cartão amarelo até 2, vermelho até 1).';
    END IF;
    IF g + a + y + r > 0 THEN
      INSERT INTO public.championship_player_stats (fixture_id, user_id, team_id, goals, assists, yellow, red)
      VALUES (f.id, uid, tid, g, a, y, r)
      ON CONFLICT (fixture_id, user_id) DO UPDATE SET goals = EXCLUDED.goals, assists = EXCLUDED.assists,
                                                       yellow = EXCLUDED.yellow, red = EXCLUDED.red, team_id = EXCLUDED.team_id;
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_fixture_stats(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_fixture_stats(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.fixture_stats_list(p_championship_id uuid)
RETURNS TABLE (fixture_id uuid, team_id uuid, user_id uuid, display_name text, goals integer, assists integer, yellow integer, red integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.can_view_championship(p_championship_id) THEN
    RAISE EXCEPTION 'Este campeonato é só para convidados.';
  END IF;
  RETURN QUERY
  SELECT s.fixture_id, s.team_id, s.user_id, public.player_label(s.user_id), s.goals, s.assists, s.yellow, s.red
    FROM public.championship_player_stats s
    JOIN public.championship_fixtures f ON f.id = s.fixture_id
   WHERE f.championship_id = p_championship_id
   ORDER BY s.goals DESC, s.assists DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.fixture_stats_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fixture_stats_list(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.championship_stats(p_championship_id uuid)
RETURNS TABLE (user_id uuid, display_name text, avatar_url text, team_id uuid, team_name text, goals integer, assists integer,
               yellow integer, red integer, games integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.can_view_championship(p_championship_id) THEN
    RAISE EXCEPTION 'Este campeonato é só para convidados.';
  END IF;
  RETURN QUERY
  SELECT s.user_id, public.player_label(s.user_id), pr.avatar_url, s.team_id, t.name,
         sum(s.goals)::integer, sum(s.assists)::integer, sum(s.yellow)::integer, sum(s.red)::integer, count(*)::integer
    FROM public.championship_player_stats s
    JOIN public.championship_fixtures f ON f.id = s.fixture_id
    JOIN public.teams t ON t.id = s.team_id
    JOIN public.profiles pr ON pr.id = s.user_id
   WHERE f.championship_id = p_championship_id
   GROUP BY s.user_id, s.team_id, t.name, pr.avatar_url
   ORDER BY sum(s.goals) DESC, sum(s.assists) DESC, public.player_label(s.user_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.championship_stats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.championship_stats(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
