/*
# Fixed time can be requested right when the match is created

1. Plain-English summary
- The creator can now ask for the fixed weekly time already when creating the match (signing the terms
  right away), without waiting for the court to approve the match first.
- The court owner still has to approve the match first and only then the fixed time: approving a fixed
  time while the match is waiting (or was declined) is refused with a clear message.

2. Changed functions: `request_recurring` (allowed while the match is pending) and `decide_recurring`.

3. Notes
- Safe to re-run. Run after 20261130200000.
*/

CREATE OR REPLACE FUNCTION public.request_recurring(p_match_id text, p_signed_name text, p_accepted boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m record;
  court_owner uuid;
  court_name text;
  profile_name text;
  signed text := btrim(COALESCE(p_signed_name, ''));
  local_start timestamp;
  term record;
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para continuar.';
  END IF;
  IF NOT public.is_email_confirmed() THEN
    RAISE EXCEPTION 'Confirme seu e-mail para pedir um horário fixo.';
  END IF;
  IF NOT p_accepted THEN
    RAISE EXCEPTION 'Para pedir horário fixo você precisa ler e aceitar o termo.';
  END IF;

  SELECT * INTO m FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partida não encontrada.';
  END IF;
  IF m.owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só quem criou a partida pode pedir horário fixo.';
  END IF;
  IF m.booking_status = 'rejected' THEN
    RAISE EXCEPTION 'A quadra recusou o horário desta partida.';
  END IF;
  IF m.starts_at <= now() THEN
    RAISE EXCEPTION 'Esta partida já começou.';
  END IF;
  IF m.recurring_id IS NOT NULL THEN
    RAISE EXCEPTION 'Esta partida já faz parte de um horário fixo.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.recurring_requests WHERE match_id = p_match_id AND status = 'pending') THEN
    RAISE EXCEPTION 'Já existe um pedido de horário fixo aguardando a quadra para esta partida.';
  END IF;

  SELECT owner_id, name INTO court_owner, court_name FROM public.courts WHERE id = m.court_id;
  IF court_owner IS NULL THEN
    RAISE EXCEPTION 'Esta quadra não tem um dono cadastrado para aprovar o pedido.';
  END IF;

  local_start := m.starts_at AT TIME ZONE 'America/Sao_Paulo';
  IF EXISTS (
    SELECT 1 FROM public.recurring_bookings
     WHERE court_id = m.court_id AND weekday = extract(dow FROM local_start)::smallint
       AND start_time = local_start::time AND active
  ) THEN
    RAISE EXCEPTION 'Este dia e horário já são fixos de outra pessoa.';
  END IF;

  SELECT full_name INTO profile_name FROM public.profiles WHERE id = auth.uid();
  IF char_length(signed) < 5 THEN
    RAISE EXCEPTION 'Digite seu nome completo para assinar o termo.';
  END IF;
  IF char_length(btrim(COALESCE(profile_name, ''))) >= 2 AND lower(signed) <> lower(btrim(profile_name)) THEN
    RAISE EXCEPTION 'Digite seu nome completo exatamente como está no seu cadastro.';
  END IF;

  SELECT * INTO term FROM public.get_recurring_term();

  INSERT INTO public.recurring_requests (
    match_id, court_id, requester_id, weekday, start_time, modality, total_spots, is_public,
    term_version, term_text, signed_name
  ) VALUES (
    m.id, m.court_id, auth.uid(), extract(dow FROM local_start)::smallint, local_start::time,
    m.modality, m.total_spots, m.is_public, term.version, term.body, signed
  ) RETURNING id INTO new_id;

  IF court_owner <> auth.uid() THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (court_owner, 'recurring_request', 'Pedido de horário fixo',
            m.organizer_name || ' pediu para deixar fixo toda '
            || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[extract(dow FROM local_start)::int + 1]
            || ' às ' || to_char(local_start, 'HH24:MI') || ' na ' || court_name
            || '. O termo já foi assinado. Veja em Horários > Horários fixos.',
            new_id::text);
  END IF;

  RETURN new_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.request_recurring(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_recurring(text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_recurring(p_request_id uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  court_owner uuid;
  court_name text;
  reason_value text := NULLIF(left(btrim(COALESCE(p_reason, '')), 200), '');
  new_recurring uuid;
  day_name text;
BEGIN
  SELECT rr.* INTO r FROM public.recurring_requests rr WHERE rr.id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado.';
  END IF;
  SELECT owner_id, name INTO court_owner, court_name FROM public.courts WHERE id = r.court_id;
  IF auth.uid() IS NULL OR court_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o dono da quadra pode responder a este pedido.';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'Este pedido já foi respondido.';
  END IF;

  IF p_approve AND r.match_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.matches WHERE id = r.match_id AND booking_status = 'pending') THEN
      RAISE EXCEPTION 'Aprove primeiro o horário da partida (em Pedidos de horário) e depois o horário fixo.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.matches WHERE id = r.match_id AND booking_status = 'rejected') THEN
      RAISE EXCEPTION 'Esta partida foi recusada. Recuse também o pedido de horário fixo.';
    END IF;
  END IF;

  day_name := (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[r.weekday + 1];

  IF p_approve THEN
    IF r.requester_id IS NULL THEN
      RAISE EXCEPTION 'A conta de quem pediu não existe mais.';
    END IF;
    BEGIN
      INSERT INTO public.recurring_bookings (court_id, weekday, start_time, admin_id, modality, total_spots, is_public)
      VALUES (r.court_id, r.weekday, r.start_time, r.requester_id, r.modality, r.total_spots, r.is_public)
      RETURNING id INTO new_recurring;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'Este dia e horário já são fixos de outra pessoa.';
    END;

    UPDATE public.recurring_requests
       SET status = 'approved', decided_at = now(), recurring_id = new_recurring
     WHERE id = p_request_id;

    IF r.match_id IS NOT NULL THEN
      UPDATE public.matches SET recurring_id = new_recurring WHERE id = r.match_id;
    END IF;

    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (r.requester_id, 'recurring_approved', 'Horário fixo aprovado',
            'A ' || court_name || ' aprovou seu horário fixo: toda ' || day_name || ' às '
            || to_char(r.start_time, 'HH24:MI') || '. As próximas partidas já aparecem para você gerenciar.',
            p_request_id::text);

    PERFORM public.generate_recurring_matches();
  ELSE
    UPDATE public.recurring_requests
       SET status = 'declined', decided_at = now(), decision_reason = reason_value
     WHERE id = p_request_id;

    IF r.requester_id IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
      VALUES (r.requester_id, 'recurring_declined', 'Horário fixo recusado',
              'A ' || court_name || ' não aprovou o horário fixo de toda ' || day_name || ' às '
              || to_char(r.start_time, 'HH24:MI') || '.' || COALESCE(' Motivo: ' || reason_value, '')
              || ' Sua partida continua normalmente.',
              p_request_id::text);
    END IF;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decide_recurring(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_recurring(uuid, boolean, text) TO authenticated;
