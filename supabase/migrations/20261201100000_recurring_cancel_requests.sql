/*
# Cancelling a fixed time needs the court owner's approval

1. Plain-English summary
- The administrator of a fixed weekly time (the person who asked for it) can no longer end it alone: they
  ask for the cancellation, with an optional reason, and the court owner approves or keeps the fixed time.
  The court owner can still end any fixed time directly.
- Approving ends the fixed time: future matches nobody joined are removed, the ones with players stay as
  normal matches. Keeping it clears the request and tells the administrator.
- The administrator gets a list of their own fixed times (`list_my_recurring`).

2. Modified table: `recurring_bookings`: `cancel_requested_at`, `cancel_reason`.

3. Functions
- New: `request_recurring_cancel(id, reason)`, `decide_recurring_cancel(id, approve, reason)`,
  `list_my_recurring()`.
- Changed: `end_recurring_booking(id)` (court owner only), `list_recurring_bookings(court)` (more columns).

4. Notes
- Safe to re-run. Run after 20261130230000.
*/

ALTER TABLE public.recurring_bookings
  ADD COLUMN IF NOT EXISTS cancel_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_reason text;

CREATE OR REPLACE FUNCTION public.finish_recurring_booking(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('futgiro.generating', 'on', true);
  UPDATE public.recurring_bookings
     SET active = false, cancel_requested_at = NULL
   WHERE id = p_id;

  DELETE FROM public.matches m
   WHERE m.recurring_id = p_id AND m.starts_at > now()
     AND NOT EXISTS (SELECT 1 FROM public.match_players mp WHERE mp.match_id = m.id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finish_recurring_booking(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.end_recurring_booking(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
BEGIN
  SELECT r.*, c.owner_id AS court_owner, c.name AS court_name_value INTO rec
    FROM public.recurring_bookings r JOIN public.courts c ON c.id = r.court_id
   WHERE r.id = p_id;
  IF NOT FOUND OR auth.uid() IS NULL OR rec.court_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o dono da quadra pode encerrar o horário fixo. Quem administra pode pedir o cancelamento.';
  END IF;
  IF NOT rec.active THEN
    RETURN;
  END IF;

  PERFORM public.finish_recurring_booking(p_id);

  IF rec.admin_id <> auth.uid() THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (rec.admin_id, 'recurring_ended', 'Horário fixo encerrado',
            'O horário fixo de toda ' || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[rec.weekday + 1]
            || ' às ' || to_char(rec.start_time, 'HH24:MI') || ' na ' || rec.court_name_value || ' foi encerrado pela quadra.',
            p_id::text);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_recurring_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_recurring_booking(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_recurring_cancel(p_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
BEGIN
  SELECT r.*, c.owner_id AS court_owner, c.name AS court_name_value INTO rec
    FROM public.recurring_bookings r JOIN public.courts c ON c.id = r.court_id
   WHERE r.id = p_id;
  IF NOT FOUND OR auth.uid() IS NULL OR rec.admin_id <> auth.uid() OR NOT rec.active THEN
    RAISE EXCEPTION 'Horário fixo não encontrado.';
  END IF;
  IF rec.cancel_requested_at IS NOT NULL THEN
    RAISE EXCEPTION 'O cancelamento já foi pedido. Aguarde a resposta da quadra.';
  END IF;

  UPDATE public.recurring_bookings
     SET cancel_requested_at = now(), cancel_reason = NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '')
   WHERE id = p_id;

  IF rec.court_owner IS NOT NULL AND rec.court_owner <> auth.uid() THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (rec.court_owner, 'recurring_cancel_request', 'Pedido de cancelamento de horário fixo',
            'O administrador pediu para cancelar o fixo de toda '
            || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[rec.weekday + 1]
            || ' às ' || to_char(rec.start_time, 'HH24:MI') || ' na ' || rec.court_name_value
            || COALESCE('. Motivo: ' || NULLIF(left(btrim(COALESCE(p_reason, '')), 200), ''), '')
            || '. Responda em Horários > Horários fixos.',
            p_id::text);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.request_recurring_cancel(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_recurring_cancel(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_recurring_cancel(p_id uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  reason_value text := NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '');
  label text;
BEGIN
  SELECT r.*, c.owner_id AS court_owner, c.name AS court_name_value INTO rec
    FROM public.recurring_bookings r JOIN public.courts c ON c.id = r.court_id
   WHERE r.id = p_id;
  IF NOT FOUND OR auth.uid() IS NULL OR rec.court_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o dono da quadra pode responder a este pedido.';
  END IF;
  IF NOT rec.active OR rec.cancel_requested_at IS NULL THEN
    RAISE EXCEPTION 'Não há pedido de cancelamento para responder.';
  END IF;

  label := 'toda ' || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[rec.weekday + 1]
           || ' às ' || to_char(rec.start_time, 'HH24:MI') || ' na ' || rec.court_name_value;

  IF p_approve THEN
    PERFORM public.finish_recurring_booking(p_id);
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (rec.admin_id, 'recurring_ended', 'Cancelamento aprovado',
            'A quadra aprovou o cancelamento do horário fixo de ' || label || '.', p_id::text);
  ELSE
    UPDATE public.recurring_bookings SET cancel_requested_at = NULL, cancel_reason = NULL WHERE id = p_id;
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (rec.admin_id, 'recurring_cancel_declined', 'Cancelamento não aprovado',
            'A quadra manteve o horário fixo de ' || label || '.' || COALESCE(' Motivo: ' || reason_value, ''), p_id::text);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decide_recurring_cancel(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_recurring_cancel(uuid, boolean, text) TO authenticated;

DROP FUNCTION IF EXISTS public.list_recurring_bookings(text);

CREATE OR REPLACE FUNCTION public.list_recurring_bookings(p_court_id text)
RETURNS TABLE (
  id uuid, court_id text, court_name text, weekday smallint, start_time text, admin_id uuid, admin_name text,
  modality text, total_spots integer, is_public boolean, cancel_requested_at timestamptz, cancel_reason text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.court_id, c.name, r.weekday, to_char(r.start_time, 'HH24:MI'), r.admin_id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Administrador'),
         r.modality, r.total_spots, r.is_public, r.cancel_requested_at, r.cancel_reason
    FROM public.recurring_bookings r
    JOIN public.courts c ON c.id = r.court_id
    LEFT JOIN public.profiles p ON p.id = r.admin_id
   WHERE r.active AND r.court_id = p_court_id AND c.owner_id = auth.uid()
   ORDER BY r.weekday, r.start_time;
$$;

REVOKE EXECUTE ON FUNCTION public.list_recurring_bookings(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_recurring_bookings(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_my_recurring()
RETURNS TABLE (
  id uuid, court_id text, court_name text, weekday smallint, start_time text, admin_id uuid, admin_name text,
  modality text, total_spots integer, is_public boolean, cancel_requested_at timestamptz, cancel_reason text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.court_id, c.name, r.weekday, to_char(r.start_time, 'HH24:MI'), r.admin_id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Administrador'),
         r.modality, r.total_spots, r.is_public, r.cancel_requested_at, r.cancel_reason
    FROM public.recurring_bookings r
    JOIN public.courts c ON c.id = r.court_id
    LEFT JOIN public.profiles p ON p.id = r.admin_id
   WHERE r.active AND r.admin_id = auth.uid()
   ORDER BY r.weekday, r.start_time;
$$;

REVOKE EXECUTE ON FUNCTION public.list_my_recurring() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_recurring() TO authenticated;
