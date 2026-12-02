/*
# Evaluation in steps, average-based scoring and the "evaluate before playing again" rule

1. Plain-English summary
- Evaluating a player now has two parts: (1) goals and assists (a goalkeeper: saves and assists) and
  (2) "como foi a partida dele": Bom (+3), Regular (0) or Bola murcha (-5). There is no longer a single
  "bola murcha da rodada" and no "mal no jogo".
- The score of a player in a match uses the AVERAGE of everybody's evaluations (goals, assists and saves are
  rounded; the match-performance answers average to bom / regular / bola murcha).
- It only counts when everybody evaluated the player. After the 7-day window it counts with whoever evaluated
  (at least 2 evaluators, or 1 when only two players have accounts).
- A player who has not evaluated a match they played (finished in the last 7 days) cannot join a new match,
  accept an invitation, ask to join or create a match until they evaluate.

2. Changes
- `match_evaluations.performance` ('good' | 'regular' | 'flat'); the old flags are kept in sync (good_defense = good,
  flat_ball = flat, bad_game stays false) so the read functions keep working.
- Replaced: view `match_scores`, `submit_evaluations`, `match_evaluation_roster` (goalkeeper detection).
- New: `has_pending_evaluations`, guards on `match_players`, `match_join_requests` and `matches`.

3. Notes: safe to re-run. Run after 20261201150000. Matches that ended in the last 7 days start asking for
   evaluation as soon as this runs.
*/

ALTER TABLE public.match_evaluations
  ADD COLUMN IF NOT EXISTS performance text NOT NULL DEFAULT 'regular' CHECK (performance IN ('good', 'regular', 'flat'));

UPDATE public.match_evaluations
   SET performance = CASE WHEN flat_ball THEN 'flat' WHEN good_defense THEN 'good' ELSE 'regular' END
 WHERE performance = 'regular' AND (flat_ball OR good_defense);

-- Scores -----------------------------------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.match_scores AS
WITH agg AS (
  SELECT e.match_id, e.target_id,
         count(*) AS submitted,
         count(*) FILTER (WHERE NOT e.voided) AS voters,
         round(avg(e.goals) FILTER (WHERE NOT e.voided))::integer AS goals,
         round(avg(e.assists) FILTER (WHERE NOT e.voided))::integer AS assists,
         round(avg(e.saves) FILTER (WHERE NOT e.voided))::integer AS saves,
         avg(CASE e.performance WHEN 'good' THEN 1 WHEN 'flat' THEN -1 ELSE 0 END) FILTER (WHERE NOT e.voided) AS perf
    FROM public.match_evaluations e
   GROUP BY e.match_id, e.target_id
),
needed AS (
  SELECT match_id, count(DISTINCT user_id) AS participants
    FROM public.match_players
   WHERE user_id IS NOT NULL
   GROUP BY match_id
)
SELECT a.match_id, a.target_id, a.voters, a.goals, a.assists, a.saves,
       (a.perf >= 0.5) AS good_defense,
       false AS bad_game,
       (a.perf <= -0.5) AS flat_ball,
       (a.goals * 8 + a.assists * 5 + a.saves * 5
         + CASE WHEN a.perf >= 0.5 THEN 3 ELSE 0 END
         - CASE WHEN a.perf <= -0.5 THEN 5 ELSE 0 END)::integer AS points
  FROM agg a
  JOIN needed n ON n.match_id = a.match_id
  JOIN public.matches m ON m.id = a.match_id
 WHERE a.voters >= GREATEST(1, LEAST(2, n.participants - 1))
   AND (a.submitted >= n.participants - 1 OR now() >= m.starts_at + interval '1 hour' + interval '7 days');

REVOKE ALL ON public.match_scores FROM anon, authenticated;

-- Evaluating -------------------------------------------------------------------------------------------------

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
  SELECT mp.user_id, public.player_label(mp.user_id), pr.avatar_url,
         CASE WHEN mp.is_goalkeeper THEN 'goalkeeper' ELSE mp.position::text END,
         COALESCE(e.goals, 0), COALESCE(e.assists, 0), COALESCE(e.saves, 0),
         COALESCE(e.performance = 'good', false), false, COALESCE(e.performance = 'flat', false),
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

-- ratings: [{ user_id, goals, assists, saves, performance, comment }]; must cover every other player.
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

  SELECT COALESCE(array_agg(r.user_id), ARRAY[]::uuid[]) INTO given
    FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer, performance text, comment text);

  IF (SELECT count(DISTINCT g) FROM unnest(given) g) <> COALESCE(array_length(given, 1), 0)
     OR NOT (given @> others AND others @> given) THEN
    RAISE EXCEPTION 'Avalie todos os outros jogadores da partida (cada um uma vez).';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer, performance text, comment text)
     WHERE COALESCE(r.goals, 0) NOT BETWEEN 0 AND 15 OR COALESCE(r.assists, 0) NOT BETWEEN 0 AND 15
        OR COALESCE(r.saves, 0) NOT BETWEEN 0 AND 40 OR char_length(COALESCE(r.comment, '')) > 200
  ) THEN
    RAISE EXCEPTION 'Valores fora do limite (até 15 gols/assistências, 40 defesas, comentário de 200 letras).';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer, performance text, comment text)
     WHERE r.performance IS NULL OR r.performance NOT IN ('good', 'regular', 'flat')
  ) THEN
    RAISE EXCEPTION 'Diga como foi a partida de cada jogador: bom, regular ou bola murcha.';
  END IF;

  INSERT INTO public.match_evaluations (match_id, evaluator_id, target_id, goals, assists, saves, performance,
                                        good_defense, bad_game, flat_ball, comment)
  SELECT m.id, auth.uid(), r.user_id, COALESCE(r.goals, 0), COALESCE(r.assists, 0), COALESCE(r.saves, 0), r.performance,
         r.performance = 'good', false, r.performance = 'flat', NULLIF(btrim(r.comment), '')
    FROM jsonb_to_recordset(p_ratings) AS r(user_id uuid, goals integer, assists integer, saves integer, performance text, comment text)
  ON CONFLICT (match_id, evaluator_id, target_id) DO UPDATE
     SET goals = EXCLUDED.goals, assists = EXCLUDED.assists, saves = EXCLUDED.saves, performance = EXCLUDED.performance,
         good_defense = EXCLUDED.good_defense, bad_game = false, flat_ball = EXCLUDED.flat_ball,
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

-- Rule: evaluate before playing again -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_pending_evaluations(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.matches m
      JOIN public.match_players mp ON mp.match_id = m.id AND mp.user_id = p_user
     WHERE m.booking_status = 'confirmed'
       AND m.starts_at + interval '1 hour' <= now()
       AND m.starts_at + interval '1 hour' + interval '7 days' > now()
       AND EXISTS (SELECT 1 FROM public.match_players o WHERE o.match_id = m.id AND o.user_id IS NOT NULL AND o.user_id <> p_user)
       AND NOT EXISTS (SELECT 1 FROM public.match_evaluations e WHERE e.match_id = m.id AND e.evaluator_id = p_user)
  );
$$;
REVOKE EXECUTE ON FUNCTION public.has_pending_evaluations(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.require_evaluations_done()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  who uuid;
  future boolean := true;
BEGIN
  IF current_setting('futgiro.generating', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'match_players' THEN
    who := NEW.user_id;
    SELECT starts_at > now() INTO future FROM public.matches WHERE id = NEW.match_id;
  ELSIF TG_TABLE_NAME = 'match_join_requests' THEN
    who := NEW.requester_id;
  ELSE
    who := auth.uid();
  END IF;

  IF who IS NULL OR NOT COALESCE(future, true) THEN
    RETURN NEW;
  END IF;

  IF public.has_pending_evaluations(who) THEN
    IF who = auth.uid() THEN
      RAISE EXCEPTION 'Avalie os jogadores da sua última partida antes de entrar em outra (Estatísticas > Avaliar).';
    END IF;
    RAISE EXCEPTION 'Este jogador ainda precisa avaliar a última partida dele antes de entrar em outra.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.require_evaluations_done() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_players_z_require_evaluations ON public.match_players;
CREATE TRIGGER match_players_z_require_evaluations
  BEFORE INSERT ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.require_evaluations_done();

DROP TRIGGER IF EXISTS match_join_requests_z_require_evaluations ON public.match_join_requests;
CREATE TRIGGER match_join_requests_z_require_evaluations
  BEFORE INSERT ON public.match_join_requests
  FOR EACH ROW EXECUTE FUNCTION public.require_evaluations_done();

DROP TRIGGER IF EXISTS matches_z_require_evaluations ON public.matches;
CREATE TRIGGER matches_z_require_evaluations
  BEFORE INSERT ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.require_evaluations_done();

NOTIFY pgrst, 'reload schema';
