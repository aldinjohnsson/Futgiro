/*
# Championships for teams

1. Plain-English summary
- Any signed-in player can organize a championship: name, city, modality, format and the maximum number of teams.
  Formats: "pontos corridos" (everybody plays everybody once; win 3, draw 1, loss 0) or "mata-mata" (knockout bracket;
  teams with no opponent in the first round get a bye).
- Captains enroll their teams. The organizer approves or rejects each enrollment (until the championship starts).
- The organizer starts the championship (3 to 16 approved teams): the games are drawn at random. He can set date and
  place for each game and record the results. Knockout draws need a winner (penalties). Winners advance by themselves.
- The table (league) or bracket (knockout) is public to signed-in players. The championship finishes when the last game
  is recorded and the champion is announced to the captains.
- The profile counts "campeonatos disputados" for the players of the teams that played one.

2. New tables: `championships`, `championship_teams`, `championship_fixtures` (closed; used through the functions).

3. Security: SECURITY DEFINER functions with a fixed search path; they need a signed-in account with a confirmed e-mail.
   Only the organizer approves teams, starts, schedules and records results; only a captain enrolls or withdraws his team.

4. Notes: safe to re-run. Run after 20261202130000. Replaces `player_feedback` (adds the championship count).
*/

CREATE TABLE IF NOT EXISTS public.championships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 60),
  description text CHECK (description IS NULL OR char_length(description) <= 300),
  city text CHECK (city IS NULL OR char_length(city) <= 80),
  modality text NOT NULL CHECK (char_length(modality) BETWEEN 2 AND 40),
  format text NOT NULL CHECK (format IN ('league', 'knockout')),
  max_teams integer NOT NULL CHECK (max_teams BETWEEN 3 AND 16),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registration' CHECK (status IN ('registration', 'running', 'finished')),
  champion_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.championship_teams (
  championship_id uuid NOT NULL REFERENCES public.championships(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (championship_id, team_id)
);

CREATE TABLE IF NOT EXISTS public.championship_fixtures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  championship_id uuid NOT NULL REFERENCES public.championships(id) ON DELETE CASCADE,
  round integer NOT NULL,
  slot integer NOT NULL,
  team_a_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team_b_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  scheduled_at timestamptz,
  venue text CHECK (venue IS NULL OR char_length(venue) <= 80),
  score_a integer CHECK (score_a IS NULL OR score_a BETWEEN 0 AND 99),
  score_b integer CHECK (score_b IS NULL OR score_b BETWEEN 0 AND 99),
  winner_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'played', 'bye')),
  UNIQUE (championship_id, round, slot)
);

CREATE INDEX IF NOT EXISTS championship_teams_team_idx ON public.championship_teams (team_id);

ALTER TABLE public.championships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.championship_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.championship_fixtures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.championships, public.championship_teams, public.championship_fixtures FROM anon, authenticated;

-- Create / list ------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_championship(p_name text, p_description text, p_city text, p_modality text, p_format text, p_max_teams integer)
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
  IF char_length(btrim(COALESCE(p_modality, ''))) < 2 THEN
    RAISE EXCEPTION 'Informe a modalidade (por exemplo Futebol Society).';
  END IF;
  IF (SELECT count(*) FROM public.championships WHERE owner_id = auth.uid() AND status <> 'finished') >= 5 THEN
    RAISE EXCEPTION 'Você já organiza 5 campeonatos em andamento. Termine um para criar outro.';
  END IF;
  INSERT INTO public.championships (name, description, city, modality, format, max_teams, owner_id)
  VALUES (clean_name, NULLIF(left(btrim(COALESCE(p_description, '')), 300), ''), NULLIF(left(btrim(COALESCE(p_city, '')), 80), ''),
          left(btrim(p_modality), 40), p_format, p_max_teams, auth.uid())
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_championships()
RETURNS TABLE (championship_id uuid, name text, description text, city text, modality text, format text, max_teams integer,
               status text, owner_id uuid, owner_name text, teams_count integer, pending_count integer, champion_name text, involved boolean)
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
             WHERE x.championship_id = c.id AND x.status IN ('pending', 'approved')))
    FROM public.championships c
   ORDER BY (c.status = 'finished'), c.created_at DESC
   LIMIT 100;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.list_championships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_championships() TO authenticated;

-- Table (also used internally to find the champion) --------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.championship_table(p_id uuid)
RETURNS TABLE (team_id uuid, played integer, wins integer, draws integer, losses integer, goals_for integer, goals_against integer, points integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ct.team_id, s.played, s.wins, s.draws, s.losses, s.gf, s.ga, s.wins * 3 + s.draws
    FROM public.championship_teams ct
    LEFT JOIN LATERAL (
      SELECT count(*)::integer AS played,
             count(*) FILTER (WHERE f.winner_team_id = ct.team_id)::integer AS wins,
             count(*) FILTER (WHERE f.winner_team_id IS NULL)::integer AS draws,
             count(*) FILTER (WHERE f.winner_team_id IS NOT NULL AND f.winner_team_id <> ct.team_id)::integer AS losses,
             COALESCE(sum(CASE WHEN f.team_a_id = ct.team_id THEN f.score_a ELSE f.score_b END), 0)::integer AS gf,
             COALESCE(sum(CASE WHEN f.team_a_id = ct.team_id THEN f.score_b ELSE f.score_a END), 0)::integer AS ga
        FROM public.championship_fixtures f
       WHERE f.championship_id = ct.championship_id AND f.status = 'played'
         AND (f.team_a_id = ct.team_id OR f.team_b_id = ct.team_id)
    ) s ON true
   WHERE ct.championship_id = p_id AND ct.status = 'approved'
   ORDER BY s.wins * 3 + s.draws DESC, (s.gf - s.ga) DESC, s.gf DESC, ct.team_id;
$$;
REVOKE EXECUTE ON FUNCTION public.championship_table(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.championship_teams_list(p_championship_id uuid)
RETURNS TABLE (team_id uuid, team_name text, color text, captain_id uuid, captain_name text, status text,
               played integer, wins integer, draws integer, losses integer, goals_for integer, goals_against integer, points integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT ct.team_id, t.name, t.color, t.captain_id, public.player_label(t.captain_id), ct.status,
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

-- Enrollment ---------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enroll_team(p_championship_id uuid, p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  team_name text;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time inscreve o time.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id;
  IF NOT FOUND OR c.status <> 'registration' THEN
    RAISE EXCEPTION 'As inscrições deste campeonato estão encerradas.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status <> 'rejected') THEN
    RAISE EXCEPTION 'Este time já está inscrito.';
  END IF;
  IF (SELECT count(*) FROM public.team_members WHERE team_id = p_team_id AND status = 'active') < 2 THEN
    RAISE EXCEPTION 'O time precisa ter pelo menos 2 jogadores para se inscrever.';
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

CREATE OR REPLACE FUNCTION public.withdraw_team(p_championship_id uuid, p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time retira a inscrição.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.championships WHERE id = p_championship_id AND status = 'registration') THEN
    RAISE EXCEPTION 'O campeonato já começou; não dá mais para retirar o time.';
  END IF;
  DELETE FROM public.championship_teams WHERE championship_id = p_championship_id AND team_id = p_team_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.withdraw_team(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_team(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_enrollment(p_championship_id uuid, p_team_id uuid, p_approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  t record;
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
  IF p_approve AND (SELECT count(*) FROM public.championship_teams WHERE championship_id = c.id AND status = 'approved') >= c.max_teams THEN
    RAISE EXCEPTION 'O campeonato já tem % times aprovados.', c.max_teams;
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

-- Start: draw the games ------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.advance_knockout(p_fixture_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f record;
BEGIN
  SELECT * INTO f FROM public.championship_fixtures WHERE id = p_fixture_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF f.slot % 2 = 1 THEN
    UPDATE public.championship_fixtures SET team_a_id = f.winner_team_id
     WHERE championship_id = f.championship_id AND round = f.round + 1 AND slot = (f.slot + 1) / 2;
  ELSE
    UPDATE public.championship_fixtures SET team_b_id = f.winner_team_id
     WHERE championship_id = f.championship_id AND round = f.round + 1 AND slot = (f.slot + 1) / 2;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.advance_knockout(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.start_championship(p_championship_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  arr uuid[];
  n integer;
  m integer;
  size integer;
  rounds integer;
  r integer;
  i integer;
  ta uuid;
  tb uuid;
  fx uuid;
  captain uuid;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador inicia o campeonato.';
  END IF;
  IF c.status <> 'registration' THEN
    RAISE EXCEPTION 'Este campeonato já começou.';
  END IF;

  UPDATE public.championship_teams SET status = 'rejected' WHERE championship_id = c.id AND status = 'pending';
  SELECT array_agg(team_id ORDER BY random()) INTO arr FROM public.championship_teams WHERE championship_id = c.id AND status = 'approved';
  n := COALESCE(array_length(arr, 1), 0);
  IF n < 3 THEN
    RAISE EXCEPTION 'Aprove pelo menos 3 times para começar.';
  END IF;

  IF c.format = 'league' THEN
    m := CASE WHEN n % 2 = 1 THEN n + 1 ELSE n END;
    IF m > n THEN
      arr := arr || ARRAY[NULL::uuid];
    END IF;
    FOR r IN 1..(m - 1) LOOP
      FOR i IN 1..(m / 2) LOOP
        ta := arr[i];
        tb := arr[m + 1 - i];
        IF ta IS NOT NULL AND tb IS NOT NULL THEN
          INSERT INTO public.championship_fixtures (championship_id, round, slot, team_a_id, team_b_id) VALUES (c.id, r, i, ta, tb);
        END IF;
      END LOOP;
      arr := ARRAY[arr[1]] || arr[m:m] || arr[2:m - 1];
    END LOOP;
  ELSE
    size := 2;
    WHILE size < n LOOP
      size := size * 2;
    END LOOP;
    rounds := 1;
    i := size;
    WHILE i > 2 LOOP
      i := i / 2;
      rounds := rounds + 1;
    END LOOP;
    FOR i IN 1..(size / 2) LOOP
      ta := arr[i];
      tb := CASE WHEN size + 1 - i <= n THEN arr[size + 1 - i] ELSE NULL END;
      INSERT INTO public.championship_fixtures (championship_id, round, slot, team_a_id, team_b_id, winner_team_id, status)
      VALUES (c.id, 1, i, ta, tb, CASE WHEN tb IS NULL THEN ta END, CASE WHEN tb IS NULL THEN 'bye' ELSE 'scheduled' END);
    END LOOP;
    m := size;
    FOR r IN 2..rounds LOOP
      m := m / 2;
      FOR i IN 1..(m / 2) LOOP
        INSERT INTO public.championship_fixtures (championship_id, round, slot) VALUES (c.id, r, i);
      END LOOP;
    END LOOP;
    FOR fx IN SELECT id FROM public.championship_fixtures WHERE championship_id = c.id AND round = 1 AND status = 'bye' LOOP
      PERFORM public.advance_knockout(fx);
    END LOOP;
  END IF;

  UPDATE public.championships SET status = 'running', started_at = now() WHERE id = c.id;

  FOR captain IN SELECT t.captain_id FROM public.championship_teams ct JOIN public.teams t ON t.id = ct.team_id
                  WHERE ct.championship_id = c.id AND ct.status = 'approved' LOOP
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (captain, 'championship_started', 'Campeonato começou!', 'O ' || c.name || ' começou. Veja os jogos em Campeonatos.', c.id::text);
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.start_championship(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_championship(uuid) TO authenticated;

-- Games: schedule and results ------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_fixture_schedule(p_fixture_id uuid, p_scheduled_at timestamptz, p_venue text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT EXISTS (
    SELECT 1 FROM public.championship_fixtures f JOIN public.championships c ON c.id = f.championship_id
     WHERE f.id = p_fixture_id AND c.owner_id = auth.uid() AND c.status = 'running'
  ) THEN
    RAISE EXCEPTION 'Só o organizador define data e local dos jogos.';
  END IF;
  UPDATE public.championship_fixtures SET scheduled_at = p_scheduled_at, venue = NULLIF(left(btrim(COALESCE(p_venue, '')), 80), '')
   WHERE id = p_fixture_id AND status = 'scheduled';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_fixture_schedule(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_fixture_schedule(uuid, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_result(p_fixture_id uuid, p_score_a integer, p_score_b integer, p_winner uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f record;
  c record;
  next_played boolean;
  win uuid;
  champion uuid;
  final_round integer;
  cap record;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO f FROM public.championship_fixtures WHERE id = p_fixture_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jogo não encontrado.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = f.championship_id;
  IF c.owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'Só o organizador lança resultados.';
  END IF;
  IF c.status <> 'running' THEN
    RAISE EXCEPTION 'O campeonato não está em andamento.';
  END IF;
  IF f.status = 'bye' OR f.team_a_id IS NULL OR f.team_b_id IS NULL THEN
    RAISE EXCEPTION 'Este jogo ainda não tem os dois times definidos.';
  END IF;
  IF p_score_a IS NULL OR p_score_b IS NULL OR p_score_a NOT BETWEEN 0 AND 99 OR p_score_b NOT BETWEEN 0 AND 99 THEN
    RAISE EXCEPTION 'Informe o placar dos dois times (0 a 99).';
  END IF;

  IF p_score_a > p_score_b THEN
    win := f.team_a_id;
  ELSIF p_score_b > p_score_a THEN
    win := f.team_b_id;
  ELSIF c.format = 'knockout' THEN
    IF p_winner IS NULL OR p_winner NOT IN (f.team_a_id, f.team_b_id) THEN
      RAISE EXCEPTION 'No mata-mata o empate precisa de um vencedor (pênaltis).';
    END IF;
    win := p_winner;
  ELSE
    win := NULL;
  END IF;

  IF c.format = 'knockout' THEN
    SELECT COALESCE(bool_or(n.status = 'played'), false) INTO next_played
      FROM public.championship_fixtures n
     WHERE n.championship_id = f.championship_id AND n.round = f.round + 1 AND n.slot = (f.slot + 1) / 2;
    IF next_played THEN
      RAISE EXCEPTION 'O jogo seguinte já foi lançado; não dá para mudar este resultado.';
    END IF;
  END IF;

  UPDATE public.championship_fixtures SET score_a = p_score_a, score_b = p_score_b, winner_team_id = win, status = 'played' WHERE id = f.id;
  IF c.format = 'knockout' THEN
    PERFORM public.advance_knockout(f.id);
  END IF;

  -- Finish when nothing is left to play.
  IF c.format = 'league' THEN
    IF NOT EXISTS (SELECT 1 FROM public.championship_fixtures WHERE championship_id = c.id AND status = 'scheduled') THEN
      SELECT team_id INTO champion FROM public.championship_table(c.id) LIMIT 1;
    END IF;
  ELSE
    SELECT max(round) INTO final_round FROM public.championship_fixtures WHERE championship_id = c.id;
    SELECT winner_team_id INTO champion FROM public.championship_fixtures
     WHERE championship_id = c.id AND round = final_round AND status = 'played';
  END IF;
  IF champion IS NOT NULL THEN
    UPDATE public.championships SET status = 'finished', champion_team_id = champion, finished_at = now() WHERE id = c.id;
    FOR cap IN SELECT t.captain_id, t.name FROM public.championship_teams ct JOIN public.teams t ON t.id = ct.team_id
                WHERE ct.championship_id = c.id AND ct.status = 'approved' LOOP
      INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
      VALUES (cap.captain_id, 'championship_finished', 'Campeonato encerrado',
              'O ' || c.name || ' terminou. Campeão: ' || (SELECT name FROM public.teams WHERE id = champion) || '.', c.id::text);
    END LOOP;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_result(uuid, integer, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_result(uuid, integer, integer, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_championship(p_championship_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  DELETE FROM public.championships WHERE id = p_championship_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador apaga o campeonato.';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.delete_championship(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_championship(uuid) TO authenticated;

-- Profile: championships played ------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.player_feedback(p_user_id uuid)
RETURNS TABLE (points integer, goals integer, assists integer, saves integer, evaluations_received integer,
               championships integer, rank_position integer, discount_points integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT COALESCE((SELECT a.points FROM public.all_player_points() a WHERE a.user_id = p_user_id), 0),
         COALESCE((SELECT SUM(s.goals) FROM public.match_scores s WHERE s.target_id = p_user_id), 0)::integer,
         COALESCE((SELECT SUM(s.assists) FROM public.match_scores s WHERE s.target_id = p_user_id), 0)::integer,
         COALESCE((SELECT SUM(s.saves) FROM public.match_scores s WHERE s.target_id = p_user_id), 0)::integer,
         (SELECT count(*)::integer FROM public.match_evaluations e WHERE e.target_id = p_user_id AND NOT e.voided),
         (
           (SELECT count(DISTINCT lower(m.championship_name))::integer
              FROM public.match_players mp JOIN public.matches m ON m.id = mp.match_id
             WHERE mp.user_id = p_user_id AND m.championship_name IS NOT NULL AND m.starts_at + interval '1 hour' <= now())
           +
           (SELECT count(DISTINCT ct.championship_id)::integer
              FROM public.team_members tm
              JOIN public.championship_teams ct ON ct.team_id = tm.team_id AND ct.status = 'approved'
              JOIN public.championships c ON c.id = ct.championship_id AND c.status IN ('running', 'finished')
             WHERE tm.user_id = p_user_id AND tm.status = 'active')
         ),
         CASE WHEN EXISTS (SELECT 1 FROM public.all_player_points() a WHERE a.user_id = p_user_id AND a.points > 0)
              THEN (SELECT count(*)::integer + 1 FROM public.all_player_points() a
                     WHERE a.points > (SELECT b.points FROM public.all_player_points() b WHERE b.user_id = p_user_id))
              ELSE NULL END,
         CASE WHEN p_user_id = auth.uid() THEN public.discount_balance(p_user_id) ELSE NULL END;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.player_feedback(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.player_feedback(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
