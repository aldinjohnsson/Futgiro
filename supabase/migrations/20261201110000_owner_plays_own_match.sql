/*
# The organizer can put themselves in (or take themselves out of) their own match

1. Plain-English summary
- When creating a match the organizer is asked whether they will play. If yes, they are added to the match
  with their own profile (display name, account and their first position). They can also join or leave
  later from the match management.
- Joining is idempotent (never adds the same account twice) and uses the normal capacity rules.

2. New functions
- `join_own_match(match, position)` and `leave_own_match(match)`: only the match creator.

3. Notes
- Safe to re-run. Run after 20261201100000.
*/

CREATE OR REPLACE FUNCTION public.join_own_match(p_match_id text, p_position text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  prof record;
  existing uuid;
  new_id uuid;
  chosen text;
  shown_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para continuar.';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND OR m.owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só quem criou a partida pode se colocar nela por aqui.';
  END IF;
  IF m.booking_status = 'rejected' THEN
    RAISE EXCEPTION 'A quadra recusou o horário desta partida.';
  END IF;

  SELECT id INTO existing FROM public.match_players WHERE match_id = p_match_id AND user_id = auth.uid() LIMIT 1;
  IF existing IS NOT NULL THEN
    RETURN existing;
  END IF;

  SELECT full_name, display_name, positions INTO prof FROM public.profiles WHERE id = auth.uid();
  shown_name := COALESCE(NULLIF(btrim(prof.display_name), ''), NULLIF(split_part(btrim(COALESCE(prof.full_name, '')), ' ', 1), ''), 'Organizador');
  IF char_length(shown_name) < 2 THEN
    shown_name := 'Organizador';
  END IF;
  chosen := COALESCE(p_position, prof.positions[1]);

  INSERT INTO public.match_players (match_id, user_id, player_name, position, is_goalkeeper)
  VALUES (p_match_id, auth.uid(), shown_name, chosen, chosen = 'goalkeeper')
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.join_own_match(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_own_match(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_own_match(p_match_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.matches WHERE id = p_match_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Só quem criou a partida pode se tirar dela por aqui.';
  END IF;
  DELETE FROM public.match_players WHERE match_id = p_match_id AND user_id = auth.uid();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.leave_own_match(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_own_match(text) TO authenticated;
