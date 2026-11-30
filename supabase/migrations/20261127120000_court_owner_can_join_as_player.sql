/*
# A court owner can ask to join matches played on their own court

1. Plain-English summary
- Until now, asking to join a public match was blocked for anyone who manages it, which included the owner
  of the court where it is played. An owner who wants to play there as a player (organized by someone else)
  can now ask like any player. Only the person who created the match is blocked, since they already run it.

2. Changed function
- `request_to_join(match, goalkeeper, message)`: the "you organize this match" check now looks at the
  match creator only.

3. Security
- Same checks as before otherwise (confirmed e-mail, player profile, public match, not started, not full,
  no clash). Answering a request still requires managing the match, and the owner cannot answer their own.

4. Notes
- Safe to re-run.
*/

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

  SELECT id, starts_at, total_spots, is_public, owner_id INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida não encontrada.';
  END IF;
  IF m.owner_id = auth.uid() THEN
    RAISE EXCEPTION 'Você criou esta partida.';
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

REVOKE EXECUTE ON FUNCTION public.request_to_join(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_to_join(text, boolean, text) TO authenticated;
