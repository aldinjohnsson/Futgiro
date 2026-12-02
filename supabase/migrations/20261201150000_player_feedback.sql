/*
# Player feedback: post-match evaluations, points, levels, discount points and reports

1. Plain-English summary
- After a match ends, every player with an account can evaluate the other players who were in that same match
  (window: 7 days). The evaluator fills in, for each player: goals, assists, saves, "bem na zaga", "mal no jogo"
  and may point ONE player as the "bola murcha da rodada". Evaluating everybody in a match gives the evaluator
  3 discount points (once per match).
- Profile points (decide the level) per match: goal +8, assist +5, save +5, bem na zaga +3, mal no jogo -1,
  bola murcha -5. When several people evaluate the same player, the middle value (median) is used for goals,
  assists and saves; the flags count when most evaluators marked them; "bola murcha" goes to the single most
  pointed player (at least 2 votes, no tie). A match only counts once enough people evaluated
  (2 evaluators, or 1 when only two players have accounts).
- The monthly leader (best points earned in the previous month, at least 20 points and 3 scoring players) gets
  +50 profile points.
- Discount points: 30 points pay the player's next match (the player is marked as exempt in a match they are in).
- Everybody signed in can see the evaluations and who voted what. Players of the match can report an evaluation;
  the match administrator decides to keep or annul it (annulled evaluations stop counting).
- A match can be tagged as part of a championship; the profile shows how many championships a player played.

2. New tables: `match_evaluations`, `evaluation_reports`, `discount_ledger`, `profile_bonuses`.
   New column: `matches.championship_name`.

3. Security: tables are closed (no direct access); everything goes through SECURITY DEFINER functions with a
   fixed search path that need a signed-in account with a confirmed e-mail.

4. Notes: safe to re-run. Run after 20261201140000.
*/

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS championship_name text CHECK (championship_name IS NULL OR char_length(championship_name) <= 60);

CREATE TABLE IF NOT EXISTS public.match_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  evaluator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goals integer NOT NULL DEFAULT 0 CHECK (goals BETWEEN 0 AND 15),
  assists integer NOT NULL DEFAULT 0 CHECK (assists BETWEEN 0 AND 15),
  saves integer NOT NULL DEFAULT 0 CHECK (saves BETWEEN 0 AND 40),
  good_defense boolean NOT NULL DEFAULT false,
  bad_game boolean NOT NULL DEFAULT false,
  flat_ball boolean NOT NULL DEFAULT false,
  comment text CHECK (comment IS NULL OR char_length(comment) <= 200),
  voided boolean NOT NULL DEFAULT false,
  void_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, evaluator_id, target_id),
  CHECK (evaluator_id <> target_id)
);

CREATE INDEX IF NOT EXISTS match_evaluations_target_idx ON public.match_evaluations (target_id);
CREATE INDEX IF NOT EXISTS match_evaluations_match_idx ON public.match_evaluations (match_id);

CREATE TABLE IF NOT EXISTS public.evaluation_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES public.match_evaluations(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'kept', 'voided')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (evaluation_id, reporter_id)
);

CREATE TABLE IF NOT EXISTS public.discount_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  reason text NOT NULL CHECK (reason IN ('evaluation', 'free_match')),
  match_id text REFERENCES public.matches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS discount_ledger_once_per_match
  ON public.discount_ledger (user_id, match_id, reason) WHERE match_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS discount_ledger_user_idx ON public.discount_ledger (user_id);

CREATE TABLE IF NOT EXISTS public.profile_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  period text NOT NULL,
  points integer NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, period, user_id)
);

ALTER TABLE public.match_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluation_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discount_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_bonuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_evaluations, public.evaluation_reports, public.discount_ledger, public.profile_bonuses FROM anon, authenticated;

-- Helpers -----------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.player_label(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(btrim(display_name), ''), NULLIF(split_part(btrim(full_name), ' ', 1), ''), 'Jogador')
    FROM public.profiles WHERE id = p_user;
$$;
REVOKE EXECUTE ON FUNCTION public.player_label(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.require_confirmed_user()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para usar as avaliações.';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.require_confirmed_user() FROM PUBLIC, anon, authenticated;

-- Who decides a report: the match administrator, or the court owner when the evaluator is the administrator.
CREATE OR REPLACE FUNCTION public.evaluation_decider(p_match_id text, p_evaluator uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN m.owner_id IS NOT NULL AND m.owner_id <> p_evaluator THEN m.owner_id
           WHEN c.owner_id IS NOT NULL AND c.owner_id <> p_evaluator THEN c.owner_id
           ELSE NULL
         END
    FROM public.matches m
    LEFT JOIN public.courts c ON c.id = m.court_id
   WHERE m.id = p_match_id;
$$;
REVOKE EXECUTE ON FUNCTION public.evaluation_decider(text, uuid) FROM PUBLIC, anon, authenticated;

-- Points per player and match (internal view; closed to clients) ----------------------------------------------

CREATE OR REPLACE VIEW public.match_scores AS
WITH agg AS (
  SELECT e.match_id, e.target_id,
         count(*) AS voters,
         percentile_disc(0.5) WITHIN GROUP (ORDER BY e.goals) AS goals,
         percentile_disc(0.5) WITHIN GROUP (ORDER BY e.assists) AS assists,
         percentile_disc(0.5) WITHIN GROUP (ORDER BY e.saves) AS saves,
         (count(*) FILTER (WHERE e.good_defense) * 2 > count(*)) AS good_defense,
         (count(*) FILTER (WHERE e.bad_game) * 2 > count(*)) AS bad_game,
         count(*) FILTER (WHERE e.flat_ball) AS flat_votes
    FROM public.match_evaluations e
   WHERE NOT e.voided
   GROUP BY e.match_id, e.target_id
),
needed AS (
  SELECT match_id, GREATEST(1, LEAST(2, count(*) - 1)) AS min_voters
    FROM public.match_players
   WHERE user_id IS NOT NULL
   GROUP BY match_id
)
SELECT a.match_id, a.target_id, a.voters, a.goals::integer AS goals, a.assists::integer AS assists, a.saves::integer AS saves,
       a.good_defense, a.bad_game,
       (a.flat_votes >= 2 AND NOT EXISTS (
          SELECT 1 FROM agg o WHERE o.match_id = a.match_id AND o.target_id <> a.target_id AND o.flat_votes >= a.flat_votes
       )) AS flat_ball,
       (a.goals * 8 + a.assists * 5 + a.saves * 5
         + CASE WHEN a.good_defense THEN 3 ELSE 0 END
         - CASE WHEN a.bad_game THEN 1 ELSE 0 END
         - CASE WHEN a.flat_votes >= 2 AND NOT EXISTS (
             SELECT 1 FROM agg o WHERE o.match_id = a.match_id AND o.target_id <> a.target_id AND o.flat_votes >= a.flat_votes
           ) THEN 5 ELSE 0 END)::integer AS points
  FROM agg a
  JOIN needed n ON n.match_id = a.match_id
 WHERE a.voters >= n.min_voters;

REVOKE ALL ON public.match_scores FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.all_player_points()
RETURNS TABLE (user_id uuid, points integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.user_id, GREATEST(0, SUM(t.points))::integer
    FROM (
      SELECT target_id AS user_id, points FROM public.match_scores
      UNION ALL
      SELECT user_id, points FROM public.profile_bonuses
    ) t
   GROUP BY t.user_id;
$$;
REVOKE EXECUTE ON FUNCTION public.all_player_points() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.discount_balance(p_user uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(delta), 0)::integer FROM public.discount_ledger WHERE user_id = p_user;
$$;
REVOKE EXECUTE ON FUNCTION public.discount_balance(uuid) FROM PUBLIC, anon, authenticated;

-- Evaluating ---------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.my_evaluation_matches()
RETURNS TABLE (match_id text, court_id text, starts_at timestamptz, modality text, closes_at timestamptz,
               others_count integer, submitted boolean, is_open boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, m.court_id, m.starts_at, m.modality,
         m.starts_at + interval '1 hour' + interval '7 days',
         (SELECT count(*)::integer FROM public.match_players o WHERE o.match_id = m.id AND o.user_id IS NOT NULL AND o.user_id <> auth.uid()),
         EXISTS (SELECT 1 FROM public.match_evaluations e WHERE e.match_id = m.id AND e.evaluator_id = auth.uid()),
         (m.starts_at + interval '1 hour' + interval '7 days') > now()
    FROM public.matches m
   WHERE EXISTS (SELECT 1 FROM public.match_players p WHERE p.match_id = m.id AND p.user_id = auth.uid())
     AND m.starts_at + interval '1 hour' <= now()
     AND m.booking_status = 'confirmed'
   ORDER BY m.starts_at DESC
   LIMIT 40;
$$;
REVOKE EXECUTE ON FUNCTION public.my_evaluation_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_evaluation_matches() TO authenticated;

CREATE OR REPLACE FUNCTION public.match_evaluation_roster(p_match_id text)
RETURNS TABLE (user_id uuid, display_name text, avatar_url text, player_position text,
               goals integer, assists integer, saves integer, good_defense boolean, bad_game boolean, flat_ball boolean,
               comment text, evaluated boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT EXISTS (SELECT 1 FROM public.match_players WHERE match_id = p_match_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Só quem jogou esta partida pode avaliar.';
  END IF;
  RETURN QUERY
  SELECT mp.user_id, public.player_label(mp.user_id), pr.avatar_url, mp.position::text,
         COALESCE(e.goals, 0), COALESCE(e.assists, 0), COALESCE(e.saves, 0),
         COALESCE(e.good_defense, false), COALESCE(e.bad_game, false), COALESCE(e.flat_ball, false),
         e.comment, e.id IS NOT NULL
    FROM public.match_players mp
    JOIN public.profiles pr ON pr.id = mp.user_id
    LEFT JOIN public.match_evaluations e ON e.match_id = mp.match_id AND e.evaluator_id = auth.uid() AND e.target_id = mp.user_id
   WHERE mp.match_id = p_match_id AND mp.user_id IS NOT NULL AND mp.user_id <> auth.uid()
   ORDER BY public.player_label(mp.user_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.match_evaluation_roster(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_evaluation_roster(text) TO authenticated;

-- ratings: [{ user_id, goals, assists, saves, good_defense, bad_game, flat_ball, comment }]; must cover every other player.
CREATE OR REPLACE FUNCTION public.submit_evaluations(p_match_id text, p_ratings jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  others uuid[];
  given uuid[];
  flat_count integer;
  rewarded integer := 0;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT id, starts_at INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida não encontrada.';
  END IF;
  IF m.starts_at + interval '1 hour' > now() THEN
    RAISE EXCEPTION 'A avaliação abre quando a partida termina.';
  END IF;
  IF m.starts_at + interval '1 hour' + interval '7 days' <= now() THEN
    RAISE EXCEPTION 'O prazo de 7 dias para avaliar esta partida acabou.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.match_players WHERE match_id = m.id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Só quem jogou esta partida pode avaliar.';
  END IF;
  IF jsonb_typeof(p_ratings) <> 'array' THEN
    RAISE EXCEPTION 'Avaliação inválida.';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT user_id), ARRAY[]::uuid[]) INTO others
    FROM public.match_players WHERE match_id = m.id AND user_id IS NOT NULL AND user_id <> auth.uid();
  IF COALESCE(array_length(others, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Não há outros jogadores com conta nesta partida para avaliar.';
  END IF;

  SELECT COALESCE(array_agg(r.user_id), ARRAY[]::uuid[]), count(*) FILTER (WHERE COALESCE(r.flat_ball, false))
    INTO given, flat_count
    FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer,
                                            good_defense boolean, bad_game boolean, flat_ball boolean, comment text);

  IF (SELECT count(DISTINCT g) FROM unnest(given) g) <> COALESCE(array_length(given, 1), 0)
     OR NOT (given @> others AND others @> given) THEN
    RAISE EXCEPTION 'Avalie todos os outros jogadores da partida (cada um uma vez).';
  END IF;
  IF flat_count > 1 THEN
    RAISE EXCEPTION 'Só um jogador pode ser a "bola murcha" da partida.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer,
                                                       good_defense boolean, bad_game boolean, flat_ball boolean, comment text)
     WHERE COALESCE(r.goals, 0) NOT BETWEEN 0 AND 15 OR COALESCE(r.assists, 0) NOT BETWEEN 0 AND 15
        OR COALESCE(r.saves, 0) NOT BETWEEN 0 AND 40 OR char_length(COALESCE(r.comment, '')) > 200
  ) THEN
    RAISE EXCEPTION 'Valores fora do limite (até 15 gols/assistências, 40 defesas, comentário de 200 letras).';
  END IF;

  INSERT INTO public.match_evaluations (match_id, evaluator_id, target_id, goals, assists, saves, good_defense, bad_game, flat_ball, comment)
  SELECT m.id, auth.uid(), r.user_id, COALESCE(r.goals, 0), COALESCE(r.assists, 0), COALESCE(r.saves, 0),
         COALESCE(r.good_defense, false), COALESCE(r.bad_game, false), COALESCE(r.flat_ball, false), NULLIF(btrim(r.comment), '')
    FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer,
                                            good_defense boolean, bad_game boolean, flat_ball boolean, comment text)
  ON CONFLICT (match_id, evaluator_id, target_id) DO UPDATE
     SET goals = EXCLUDED.goals, assists = EXCLUDED.assists, saves = EXCLUDED.saves,
         good_defense = EXCLUDED.good_defense, bad_game = EXCLUDED.bad_game, flat_ball = EXCLUDED.flat_ball,
         comment = EXCLUDED.comment, updated_at = now();

  INSERT INTO public.discount_ledger (user_id, delta, reason, match_id)
  VALUES (auth.uid(), 3, 'evaluation', m.id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS rewarded = ROW_COUNT;
  RETURN rewarded * 3;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.submit_evaluations(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_evaluations(text, jsonb) TO authenticated;

-- Reading ---------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.match_evaluations_public(p_match_id text)
RETURNS TABLE (id uuid, evaluator_id uuid, evaluator_name text, target_id uuid, target_name text,
               goals integer, assists integer, saves integer, good_defense boolean, bad_game boolean, flat_ball boolean,
               comment text, voided boolean, void_note text, report_status text, reported_by_me boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT e.id, e.evaluator_id, public.player_label(e.evaluator_id), e.target_id, public.player_label(e.target_id),
         e.goals, e.assists, e.saves, e.good_defense, e.bad_game, e.flat_ball, e.comment, e.voided, e.void_note,
         (SELECT r.status FROM public.evaluation_reports r WHERE r.evaluation_id = e.id ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 1),
         EXISTS (SELECT 1 FROM public.evaluation_reports r WHERE r.evaluation_id = e.id AND r.reporter_id = auth.uid())
    FROM public.match_evaluations e
    JOIN public.matches m ON m.id = e.match_id
   WHERE e.match_id = p_match_id AND m.starts_at + interval '1 hour' <= now()
   ORDER BY public.player_label(e.target_id), public.player_label(e.evaluator_id);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.match_evaluations_public(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_evaluations_public(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.match_scores_public(p_match_id text)
RETURNS TABLE (target_id uuid, target_name text, avatar_url text, points integer, voters bigint, goals integer, assists integer,
               saves integer, good_defense boolean, bad_game boolean, flat_ball boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT s.target_id, public.player_label(s.target_id), pr.avatar_url, s.points, s.voters, s.goals, s.assists, s.saves,
         s.good_defense, s.bad_game, s.flat_ball
    FROM public.match_scores s
    JOIN public.profiles pr ON pr.id = s.target_id
   WHERE s.match_id = p_match_id
   ORDER BY s.points DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.match_scores_public(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_scores_public(text) TO authenticated;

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
         (SELECT count(DISTINCT lower(m.championship_name))::integer
            FROM public.match_players mp JOIN public.matches m ON m.id = mp.match_id
           WHERE mp.user_id = p_user_id AND m.championship_name IS NOT NULL AND m.starts_at + interval '1 hour' <= now()),
         CASE WHEN EXISTS (SELECT 1 FROM public.all_player_points() a WHERE a.user_id = p_user_id AND a.points > 0)
              THEN (SELECT count(*)::integer + 1 FROM public.all_player_points() a
                     WHERE a.points > (SELECT b.points FROM public.all_player_points() b WHERE b.user_id = p_user_id))
              ELSE NULL END,
         CASE WHEN p_user_id = auth.uid() THEN public.discount_balance(p_user_id) ELSE NULL END;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.player_feedback(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.player_feedback(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.received_evaluations(p_user_id uuid)
RETURNS TABLE (id uuid, match_id text, starts_at timestamptz, evaluator_name text, goals integer, assists integer, saves integer,
               good_defense boolean, bad_game boolean, flat_ball boolean, comment text, voided boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT e.id, e.match_id, m.starts_at, public.player_label(e.evaluator_id), e.goals, e.assists, e.saves,
         e.good_defense, e.bad_game, e.flat_ball, e.comment, e.voided
    FROM public.match_evaluations e
    JOIN public.matches m ON m.id = e.match_id
   WHERE e.target_id = p_user_id AND m.starts_at + interval '1 hour' <= now()
   ORDER BY m.starts_at DESC, e.created_at DESC
   LIMIT 30;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.received_evaluations(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.received_evaluations(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.leaderboard(p_limit integer DEFAULT 20)
RETURNS TABLE (user_id uuid, display_name text, avatar_url text, city text, points integer, goals integer, matches_played integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT a.user_id, public.player_label(a.user_id), pr.avatar_url, pr.city, a.points,
         COALESCE((SELECT SUM(s.goals) FROM public.match_scores s WHERE s.target_id = a.user_id), 0)::integer,
         (SELECT count(*)::integer FROM public.match_players mp JOIN public.matches pm ON pm.id = mp.match_id
           WHERE mp.user_id = a.user_id AND pm.starts_at + interval '1 hour' <= now())
    FROM public.all_player_points() a
    JOIN public.profiles pr ON pr.id = a.user_id
   WHERE a.points > 0
   ORDER BY a.points DESC, 2
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.leaderboard(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leaderboard(integer) TO authenticated;

-- Reports -------------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.report_evaluation(p_evaluation_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e record;
  decider uuid;
  reason text := btrim(COALESCE(p_reason, ''));
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO e FROM public.match_evaluations WHERE id = p_evaluation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Avaliação não encontrada.';
  END IF;
  IF e.evaluator_id = auth.uid() THEN
    RAISE EXCEPTION 'Você não pode denunciar a sua própria avaliação.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.match_players WHERE match_id = e.match_id AND user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Só quem jogou a partida pode denunciar uma avaliação.';
  END IF;
  IF char_length(reason) < 5 OR char_length(reason) > 300 THEN
    RAISE EXCEPTION 'Explique o motivo em 5 a 300 letras.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.evaluation_reports WHERE evaluation_id = e.id AND reporter_id = auth.uid()) THEN
    RAISE EXCEPTION 'Você já denunciou esta avaliação.';
  END IF;

  INSERT INTO public.evaluation_reports (evaluation_id, reporter_id, reason) VALUES (e.id, auth.uid(), reason);

  decider := public.evaluation_decider(e.match_id, e.evaluator_id);
  IF decider IS NOT NULL THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
    VALUES (decider, 'evaluation_report', 'Avaliação denunciada',
            public.player_label(auth.uid()) || ' denunciou uma avaliação. Veja em Estatísticas > Denúncias.', e.match_id, e.id::text);
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.report_evaluation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_evaluation(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_reports_to_decide()
RETURNS TABLE (report_id uuid, evaluation_id uuid, match_id text, court_id text, starts_at timestamptz, reason text,
               reporter_name text, evaluator_name text, target_name text, goals integer, assists integer, saves integer,
               good_defense boolean, bad_game boolean, flat_ball boolean, comment text, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT r.id, e.id, e.match_id, m.court_id, m.starts_at, r.reason, public.player_label(r.reporter_id),
         public.player_label(e.evaluator_id), public.player_label(e.target_id), e.goals, e.assists, e.saves,
         e.good_defense, e.bad_game, e.flat_ball, e.comment, r.created_at
    FROM public.evaluation_reports r
    JOIN public.match_evaluations e ON e.id = r.evaluation_id
    JOIN public.matches m ON m.id = e.match_id
   WHERE r.status = 'open' AND public.evaluation_decider(e.match_id, e.evaluator_id) = auth.uid()
   ORDER BY r.created_at;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.list_reports_to_decide() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_reports_to_decide() TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_report(p_report_id uuid, p_void boolean, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  e record;
  note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  outcome text := CASE WHEN p_void THEN 'voided' ELSE 'kept' END;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO r FROM public.evaluation_reports WHERE id = p_report_id AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Denúncia não encontrada ou já decidida.';
  END IF;
  SELECT * INTO e FROM public.match_evaluations WHERE id = r.evaluation_id;
  IF public.evaluation_decider(e.match_id, e.evaluator_id) IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o administrador da partida decide esta denúncia.';
  END IF;
  IF note IS NOT NULL AND char_length(note) > 300 THEN
    RAISE EXCEPTION 'A observação pode ter até 300 letras.';
  END IF;

  UPDATE public.evaluation_reports
     SET status = outcome, decided_by = auth.uid(), decision_note = note, decided_at = now()
   WHERE evaluation_id = r.evaluation_id AND status = 'open';

  IF p_void THEN
    UPDATE public.match_evaluations SET voided = true, void_note = note, updated_at = now() WHERE id = e.id;
  END IF;

  INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
  SELECT x.user_id, 'evaluation_decision', 'Denúncia analisada',
         CASE WHEN p_void THEN 'A avaliação denunciada foi anulada e não conta mais pontos.'
              ELSE 'A avaliação denunciada foi mantida pelo administrador.' END
         || COALESCE(' Observação: ' || note, ''),
         e.match_id, e.id::text
    FROM (SELECT r.reporter_id AS user_id UNION SELECT e.evaluator_id) x;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.decide_report(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_report(uuid, boolean, text) TO authenticated;

-- Free match, championship -----------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.use_free_match(p_match_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cost constant integer := 30;
  mp record;
BEGIN
  PERFORM public.require_confirmed_user();
  PERFORM pg_advisory_xact_lock(hashtext('free_match:' || auth.uid()::text));

  SELECT p.id, p.is_exempt, m.starts_at INTO mp
    FROM public.match_players p JOIN public.matches m ON m.id = p.match_id
   WHERE p.match_id = p_match_id AND p.user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Você precisa estar na partida para usar a partida grátis.';
  END IF;
  IF mp.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;
  IF mp.is_exempt THEN
    RAISE EXCEPTION 'Você já está isento nesta partida.';
  END IF;
  IF public.discount_balance(auth.uid()) < cost THEN
    RAISE EXCEPTION 'Você precisa de % pontos de desconto para uma partida grátis.', cost;
  END IF;

  INSERT INTO public.discount_ledger (user_id, delta, reason, match_id) VALUES (auth.uid(), -cost, 'free_match', p_match_id);
  UPDATE public.match_players SET is_exempt = true WHERE id = mp.id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.use_free_match(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.use_free_match(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_match_championship(p_match_id text, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean text := NULLIF(btrim(COALESCE(p_name, '')), '');
BEGIN
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Só o dono da partida define o campeonato.';
  END IF;
  IF clean IS NOT NULL AND char_length(clean) > 60 THEN
    RAISE EXCEPTION 'O nome do campeonato pode ter até 60 letras.';
  END IF;
  UPDATE public.matches SET championship_name = clean WHERE id = p_match_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_match_championship(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_match_championship(text, text) TO authenticated;

-- Reminders and the monthly leader bonus (called by run_scheduled_tasks) ----------------------------------------------

CREATE OR REPLACE FUNCTION public.remind_evaluations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sent integer;
BEGIN
  INSERT INTO public.user_notifications (user_id, kind, title, body, match_id)
  SELECT DISTINCT mp.user_id, 'evaluate_match', 'Avalie os jogadores',
         'Sua partida terminou. Avalie quem jogou com você e ganhe 3 pontos de desconto (até 7 dias).', m.id
    FROM public.matches m
    JOIN public.match_players mp ON mp.match_id = m.id AND mp.user_id IS NOT NULL
   WHERE m.booking_status = 'confirmed'
     AND m.starts_at + interval '1 hour' <= now()
     AND m.starts_at + interval '1 hour' + interval '7 days' > now()
     AND (SELECT count(DISTINCT o.user_id) FROM public.match_players o WHERE o.match_id = m.id AND o.user_id IS NOT NULL) >= 2
     AND NOT EXISTS (SELECT 1 FROM public.match_evaluations e WHERE e.match_id = m.id AND e.evaluator_id = mp.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.user_notifications n WHERE n.user_id = mp.user_id AND n.match_id = m.id AND n.kind = 'evaluate_match');
  GET DIAGNOSTICS sent = ROW_COUNT;
  RETURN sent;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.remind_evaluations() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.award_monthly_ranking()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  month_start timestamp := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - interval '1 month';
  month_end timestamp := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo');
  period text := to_char(date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - interval '1 month', 'YYYY-MM');
  top_points integer;
  scoring integer;
  winners integer := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profile_bonuses WHERE kind = 'ranking' AND profile_bonuses.period = award_monthly_ranking.period) THEN
    RETURN 0;
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _month_points (user_id uuid, points integer) ON COMMIT DROP;
  TRUNCATE _month_points;
  INSERT INTO _month_points
  SELECT s.target_id, SUM(s.points)::integer
    FROM public.match_scores s JOIN public.matches m ON m.id = s.match_id
   WHERE (m.starts_at AT TIME ZONE 'America/Sao_Paulo') >= month_start AND (m.starts_at AT TIME ZONE 'America/Sao_Paulo') < month_end
   GROUP BY s.target_id;

  SELECT max(points), count(*) FILTER (WHERE points > 0) INTO top_points, scoring FROM _month_points;
  IF top_points IS NULL OR top_points < 20 OR scoring < 3 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.profile_bonuses (user_id, kind, period, points, note)
  SELECT user_id, 'ranking', period, 50, 'Líder do ranking de ' || period FROM _month_points WHERE points = top_points
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS winners = ROW_COUNT;

  INSERT INTO public.user_notifications (user_id, kind, title, body)
  SELECT user_id, 'ranking_bonus', 'Você liderou o ranking!',
         'Parabéns! Você fez mais pontos em ' || period || ' e ganhou +50 pontos no perfil.'
    FROM _month_points WHERE points = top_points AND winners > 0;
  RETURN winners;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.award_monthly_ranking() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.run_scheduled_tasks()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  created integer;
BEGIN
  PERFORM public.check_holiday_questions();
  created := public.generate_recurring_matches();
  PERFORM public.remind_evaluations();
  PERFORM public.award_monthly_ranking();
  RETURN created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.run_scheduled_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_scheduled_tasks() TO authenticated;

NOTIFY pgrst, 'reload schema';
