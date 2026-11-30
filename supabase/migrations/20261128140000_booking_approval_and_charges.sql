/*
# Court-owner approval of bookings, notifications and payment charges

1. Plain-English summary
- When someone creates a match on a court that belongs to somebody else, the time is NOT booked by
  itself: the match starts as `pending`. The slot is held (nobody else can take it) while the court owner
  decides. The creator can already invite players while waiting.
- The court owner approves (`confirmed`) or declines (`rejected`, with an optional reason). Declining
  frees the time, cancels open invitations and removes the players already added.
- A match created by the court owner on their own court (or on a court with no owner) is confirmed at once.
- Public matches only accept requests to join after the booking is confirmed.
- The court owner can charge a player who has not paid; the player gets a notification.
- Everyone involved is warned through a new notifications table (court owner: new booking request;
  creator: approved/declined; player: payment charge).

2. Modified table: `matches`
- `booking_status` ('pending' | 'confirmed' | 'rejected'; existing matches stay 'confirmed'),
  `booking_reason`, `booking_decided_at`. These can only be changed by `decide_booking`.
- The unique court/start-time index now ignores rejected matches, so a declined time can be booked again.

3. New table: `user_notifications`
- Read only by its owner; written only by the database functions. Added to Realtime.

4. New functions
- `decide_booking(match, approve, reason)`: only the owner of the match's court.
- `charge_player(match_player)`: the court owner or the match owner, only for unpaid, non-exempt players
  that have an account; at most one charge per player every 12 hours.
- `mark_notifications_read(ids)`.

5. Security
- Functions run with a fixed search path. The status is forced by a trigger on insert, so a client cannot
  create an already confirmed booking on someone else's court.

6. Notes
- Safe to re-run. Run after 20261128100000.
*/

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS booking_status text NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS booking_reason text,
  ADD COLUMN IF NOT EXISTS booking_decided_at timestamptz;

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_booking_status_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_booking_status_check CHECK (booking_status IN ('pending', 'confirmed', 'rejected'));

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_booking_reason_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_booking_reason_check CHECK (booking_reason IS NULL OR char_length(booking_reason) <= 200);

-- A declined time can be booked again.
DROP INDEX IF EXISTS public.matches_court_starts_at_unique;
CREATE UNIQUE INDEX IF NOT EXISTS matches_court_starts_at_active_unique
  ON public.matches (court_id, starts_at)
  WHERE booking_status <> 'rejected';

-- Notifications ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  match_id text REFERENCES public.matches(id) ON DELETE CASCADE,
  ref_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS user_notifications_user_idx ON public.user_notifications (user_id, read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS user_notifications_ref_idx ON public.user_notifications (kind, ref_id, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_read_own" ON public.user_notifications;
CREATE POLICY "notifications_read_own" ON public.user_notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.user_notifications FROM anon, authenticated;
GRANT SELECT ON public.user_notifications TO authenticated;

ALTER TABLE public.user_notifications REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids uuid[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.user_notifications
     SET read_at = now()
   WHERE user_id = auth.uid()
     AND read_at IS NULL
     AND id = ANY (p_ids);
$$;

REVOKE EXECUTE ON FUNCTION public.mark_notifications_read(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(uuid[]) TO authenticated;

-- Helper to describe a match in a notification (São Paulo time).
CREATE OR REPLACE FUNCTION public.describe_match(p_match_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_char(m.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
         || ' · ' || c.name
    FROM public.matches m
    JOIN public.courts c ON c.id = m.court_id
   WHERE m.id = p_match_id;
$$;

REVOKE EXECUTE ON FUNCTION public.describe_match(text) FROM PUBLIC, anon, authenticated;

-- Booking status on insert -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_initial_booking_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  court_owner uuid;
  creator_name text;
BEGIN
  SELECT owner_id INTO court_owner FROM public.courts WHERE id = NEW.court_id;

  IF court_owner IS NULL OR NEW.owner_id IS NULL OR court_owner = NEW.owner_id THEN
    NEW.booking_status := 'confirmed';
    NEW.booking_decided_at := now();
  ELSE
    NEW.booking_status := 'pending';
    NEW.booking_decided_at := NULL;
  END IF;
  NEW.booking_reason := NULL;

  -- The organizer is always the signed-in account.
  IF NEW.owner_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(btrim(display_name), ''), NULLIF(split_part(btrim(full_name), ' ', 1), ''))
      INTO creator_name
      FROM public.profiles
     WHERE id = NEW.owner_id;
    IF creator_name IS NOT NULL AND char_length(creator_name) >= 2 THEN
      NEW.organizer_name := creator_name;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_initial_booking_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_initial_booking_status ON public.matches;
CREATE TRIGGER matches_initial_booking_status
  BEFORE INSERT ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.set_initial_booking_status();

CREATE OR REPLACE FUNCTION public.notify_booking_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  court_owner uuid;
BEGIN
  IF NEW.booking_status <> 'pending' THEN
    RETURN NEW;
  END IF;
  SELECT owner_id INTO court_owner FROM public.courts WHERE id = NEW.court_id;
  IF court_owner IS NOT NULL THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
    VALUES (
      court_owner,
      'booking_request',
      'Novo pedido de horário',
      NEW.organizer_name || ' quer marcar ' || NEW.modality || ' em ' || public.describe_match(NEW.id) || '. Aprove ou recuse no Gerenciador de horários.',
      NEW.id,
      NEW.id
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_booking_request() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_notify_booking_request ON public.matches;
CREATE TRIGGER matches_notify_booking_request
  AFTER INSERT ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.notify_booking_request();

-- Nobody changes the booking status directly (the column is not granted); this also guards service paths.
CREATE OR REPLACE FUNCTION public.protect_booking_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND current_setting('futgiro.deciding_booking', true) IS DISTINCT FROM 'on'
     AND (NEW.booking_status IS DISTINCT FROM OLD.booking_status
          OR NEW.booking_reason IS DISTINCT FROM OLD.booking_reason
          OR NEW.booking_decided_at IS DISTINCT FROM OLD.booking_decided_at) THEN
    RAISE EXCEPTION 'Só o dono da quadra pode aprovar ou recusar o horário.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.protect_booking_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_protect_booking_status ON public.matches;
CREATE TRIGGER matches_protect_booking_status
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.protect_booking_status();

-- Deciding ----------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decide_booking(p_match_id text, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  reason_value text := NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '');
  what text;
  person record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para continuar.';
  END IF;

  SELECT ma.*, c.owner_id AS court_owner_id
    INTO m
    FROM public.matches ma
    JOIN public.courts c ON c.id = ma.court_id
   WHERE ma.id = p_match_id
   FOR UPDATE OF ma;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida não encontrada.';
  END IF;
  IF m.court_owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o dono da quadra pode aprovar ou recusar este horário.';
  END IF;
  IF m.booking_status <> 'pending' THEN
    RAISE EXCEPTION 'Este pedido já foi respondido.';
  END IF;

  what := public.describe_match(p_match_id);
  PERFORM set_config('futgiro.deciding_booking', 'on', true);

  IF p_approve THEN
    UPDATE public.matches
       SET booking_status = 'confirmed', booking_reason = NULL, booking_decided_at = now()
     WHERE id = p_match_id;

    IF m.owner_id IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
      VALUES (m.owner_id, 'booking_approved', 'Horário confirmado',
              'A quadra aprovou seu horário: ' || what || '. Agora é só chamar a galera!', p_match_id, p_match_id);
    END IF;
  ELSE
    -- Tell everybody who was already in before the players are removed.
    FOR person IN
      SELECT DISTINCT user_id FROM (
        SELECT user_id FROM public.match_players WHERE match_id = p_match_id AND user_id IS NOT NULL
        UNION
        SELECT invitee_id FROM public.match_invitations WHERE match_id = p_match_id AND status = 'pending'
      ) involved
      WHERE user_id IS NOT NULL AND user_id IS DISTINCT FROM m.owner_id
    LOOP
      INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
      VALUES (person.user_id, 'match_cancelled', 'Partida cancelada',
              'A quadra não confirmou a partida de ' || what || '.', NULL, p_match_id);
    END LOOP;

    UPDATE public.match_invitations
       SET status = 'cancelled', responded_at = now()
     WHERE match_id = p_match_id AND status = 'pending';

    UPDATE public.match_join_requests
       SET status = 'cancelled', responded_at = now()
     WHERE match_id = p_match_id AND status = 'pending';

    DELETE FROM public.match_players WHERE match_id = p_match_id;

    UPDATE public.matches
       SET booking_status = 'rejected', booking_reason = reason_value, booking_decided_at = now()
     WHERE id = p_match_id;

    IF m.owner_id IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
      VALUES (m.owner_id, 'booking_rejected', 'Horário recusado',
              'A quadra não aprovou ' || what || '.' || COALESCE(' Motivo: ' || reason_value, '') || ' Escolha outro horário.',
              p_match_id, p_match_id);
    END IF;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decide_booking(text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_booking(text, boolean, text) TO authenticated;

-- Rules around pending and rejected bookings -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.block_invitation_on_rejected()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.matches WHERE id = NEW.match_id AND booking_status = 'rejected') THEN
    RAISE EXCEPTION 'A quadra recusou o horário desta partida.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.block_invitation_on_rejected() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_invitations_block_rejected ON public.match_invitations;
CREATE TRIGGER match_invitations_block_rejected
  BEFORE INSERT ON public.match_invitations
  FOR EACH ROW EXECUTE FUNCTION public.block_invitation_on_rejected();

CREATE OR REPLACE FUNCTION public.block_join_request_until_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  current_status text;
BEGIN
  SELECT booking_status INTO current_status FROM public.matches WHERE id = NEW.match_id;
  IF current_status = 'pending' THEN
    RAISE EXCEPTION 'Esta partida ainda aguarda a aprovação da quadra. Tente de novo depois.';
  ELSIF current_status = 'rejected' THEN
    RAISE EXCEPTION 'A quadra recusou o horário desta partida.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.block_join_request_until_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_join_requests_block_until_confirmed ON public.match_join_requests;
CREATE TRIGGER match_join_requests_block_until_confirmed
  BEFORE INSERT ON public.match_join_requests
  FOR EACH ROW EXECUTE FUNCTION public.block_join_request_until_confirmed();

-- Charging ----------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.charge_player(p_match_player_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mp record;
  m record;
  who text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para continuar.';
  END IF;

  SELECT * INTO mp FROM public.match_players WHERE id = p_match_player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jogador não encontrado.';
  END IF;
  IF NOT public.can_mark_payment(mp.match_id) THEN
    RAISE EXCEPTION 'Você não tem permissão para cobrar este jogador.';
  END IF;

  SELECT * INTO m FROM public.matches WHERE id = mp.match_id;
  IF NOT m.requires_payment THEN
    RAISE EXCEPTION 'Esta partida não tem pagamento.';
  END IF;
  IF mp.is_exempt THEN
    RAISE EXCEPTION 'Este jogador é isento de pagamento.';
  END IF;
  IF mp.is_paid THEN
    RAISE EXCEPTION 'Este jogador já pagou.';
  END IF;
  IF mp.user_id IS NULL THEN
    RAISE EXCEPTION 'Este jogador não tem conta no app. Avise-o pessoalmente.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.user_notifications
     WHERE kind = 'payment_charge'
       AND ref_id = p_match_player_id::text
       AND created_at > now() - interval '12 hours'
  ) THEN
    RAISE EXCEPTION 'Este jogador já foi cobrado há pouco. Tente de novo mais tarde.';
  END IF;

  who := CASE WHEN EXISTS (
           SELECT 1 FROM public.courts c WHERE c.id = m.court_id AND c.owner_id = auth.uid()
         ) THEN 'A quadra' ELSE 'O organizador' END;

  INSERT INTO public.user_notifications (user_id, kind, title, body, match_id, ref_id)
  VALUES (
    mp.user_id,
    'payment_charge',
    'Pagamento pendente',
    who || ' avisa que sua parte da partida de ' || public.describe_match(mp.match_id) || ' ainda não foi paga. Acerte o pagamento para garantir seu lugar.',
    mp.match_id,
    p_match_player_id::text
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.charge_player(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.charge_player(uuid) TO authenticated;
