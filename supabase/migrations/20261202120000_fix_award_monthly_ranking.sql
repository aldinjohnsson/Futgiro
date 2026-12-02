/*
# Fix: monthly ranking bonus function

The function referred to its own variable with a name the database does not accept, which made
`run_scheduled_tasks` fail (404 in the app). Replaces the function. Safe to re-run.
*/

CREATE OR REPLACE FUNCTION public.award_monthly_ranking()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  month_start timestamp := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - interval '1 month';
  month_end timestamp := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo');
  period_key text := to_char(date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - interval '1 month', 'YYYY-MM');
  top_points integer;
  scoring integer;
  winners integer := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profile_bonuses WHERE kind = 'ranking' AND profile_bonuses.period = period_key) THEN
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
  SELECT user_id, 'ranking', period_key, 50, 'Líder do ranking de ' || period_key FROM _month_points WHERE points = top_points
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS winners = ROW_COUNT;

  INSERT INTO public.user_notifications (user_id, kind, title, body)
  SELECT user_id, 'ranking_bonus', 'Você liderou o ranking!',
         'Parabéns! Você fez mais pontos em ' || period_key || ' e ganhou +50 pontos no perfil.'
    FROM _month_points WHERE points = top_points AND winners > 0;
  RETURN winners;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.award_monthly_ranking() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
