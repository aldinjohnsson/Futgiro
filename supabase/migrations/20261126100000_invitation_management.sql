/*
# Invitation management: cancel, answer notices and live updates

1. Plain-English summary
- The person who invited can cancel a pending invitation.
- When the invited player accepts or declines, the person who invited is told: the app shows the answer
  right away (live update) and, if they were away, the next time they open it. `inviter_notified_at` records
  that they have seen the answer.
- Both sides get a list: invitations received (pending and answered) and invitations sent, with status.
- A declined or cancelled invitation can be sent again.

2. Modified table: `match_invitations`
- New status `cancelled`; new column `inviter_notified_at`.
- Added to the Supabase Realtime publication so open apps update immediately (rows are still protected
  by the row policy: only the person who invited and the invited player receive them).

3. New functions
- `my_received_invitations()`, `my_sent_invitations()`: the two lists, last 7 days of matches onward.
- `cancel_invitation(invitation)`: the inviter cancels a pending invitation.
- `mark_responses_seen()`: marks the answers to the caller's invitations as seen.
- `invite_player(...)` is replaced so declined or cancelled invitations (or accepted ones whose player is no
  longer in the match) can be sent again.

4. Security
- Functions run with a fixed search path and are callable only by signed-in accounts. Each one only touches
  the caller's own invitations.

5. Notes
- Safe to re-run.
*/

ALTER TABLE public.match_invitations DROP CONSTRAINT IF EXISTS match_invitations_status_check;
ALTER TABLE public.match_invitations
  ADD CONSTRAINT match_invitations_status_check
  CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled'));

ALTER TABLE public.match_invitations
  ADD COLUMN IF NOT EXISTS inviter_notified_at timestamptz;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'match_invitations'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.match_invitations;
  END IF;
END $$;

-- Same checks as before, but a declined, cancelled or orphaned accepted invitation can be renewed.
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

  SELECT mt.id, mt.starts_at, mt.total_spots, mt.owner_id, c.owner_id AS court_owner_id
    INTO m
    FROM public.matches mt
    JOIN public.courts c ON c.id = mt.court_id
   WHERE mt.id = p_match_id;
  IF NOT FOUND OR (m.owner_id IS DISTINCT FROM auth.uid() AND m.court_owner_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Você só pode convidar para partidas que você organiza.';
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

-- Invitations the caller received (pending ones first), for matches that did not end long ago.
CREATE OR REPLACE FUNCTION public.my_received_invitations()
RETURNS TABLE (
  id uuid,
  match_id text,
  court_id text,
  modality text,
  starts_at timestamptz,
  requires_payment boolean,
  inviter_name text,
  as_goalkeeper boolean,
  status text,
  created_at timestamptz,
  responded_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.id,
    m.id::text,
    m.court_id::text,
    m.modality::text,
    m.starts_at,
    m.requires_payment,
    COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1), 'Organizador'),
    i.as_goalkeeper,
    i.status,
    i.created_at,
    i.responded_at
  FROM public.match_invitations i
  JOIN public.matches m ON m.id = i.match_id
  LEFT JOIN public.profiles p ON p.id = i.inviter_id
  WHERE i.invitee_id = auth.uid()
    AND m.starts_at > now() - interval '7 days'
    AND i.status <> 'cancelled'
  ORDER BY (i.status = 'pending') DESC, m.starts_at
  LIMIT 100;
$$;

-- Invitations the caller sent, with the player's answer.
CREATE OR REPLACE FUNCTION public.my_sent_invitations()
RETURNS TABLE (
  id uuid,
  match_id text,
  court_id text,
  modality text,
  starts_at timestamptz,
  invitee_name text,
  as_goalkeeper boolean,
  status text,
  created_at timestamptz,
  responded_at timestamptz,
  seen boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.id,
    m.id::text,
    m.court_id::text,
    m.modality::text,
    m.starts_at,
    COALESCE(NULLIF(p.display_name, ''), split_part(p.full_name, ' ', 1), 'Jogador'),
    i.as_goalkeeper,
    i.status,
    i.created_at,
    i.responded_at,
    (i.status IN ('pending', 'cancelled') OR i.inviter_notified_at IS NOT NULL)
  FROM public.match_invitations i
  JOIN public.matches m ON m.id = i.match_id
  LEFT JOIN public.profiles p ON p.id = i.invitee_id
  WHERE i.inviter_id = auth.uid()
    AND m.starts_at > now() - interval '7 days'
  ORDER BY i.created_at DESC
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.cancel_invitation(p_invitation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para cancelar o convite.';
  END IF;
  UPDATE public.match_invitations
     SET status = 'cancelled', responded_at = now()
   WHERE id = p_invitation_id AND inviter_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este convite não pode mais ser cancelado.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_responses_seen()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.match_invitations
     SET inviter_notified_at = now()
   WHERE inviter_id = auth.uid()
     AND status IN ('accepted', 'declined')
     AND inviter_notified_at IS NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.invite_player(text, uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_received_invitations() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_sent_invitations() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_invitation(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_responses_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_player(text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_received_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_sent_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_responses_seen() TO authenticated;
