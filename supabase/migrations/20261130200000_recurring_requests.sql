/*
# Fixed weekly time is requested by the match creator and approved by the court owner

1. Plain-English summary
- Changes the previous model: the court owner no longer registers a fixed time for someone. Instead, the
  person who created a match (already approved by the court) can ask for that day and time to become fixed
  every week.
- To ask, they read the terms and sign: they must tick that they accept and type their full name. The
  database saves the exact text of the terms, the version, the typed name and the moment of the signature
  with the request, so there is a record even if the match is deleted later.
- The court owner receives the request and approves or declines it (with an optional reason). Approving
  creates the fixed booking: the requester becomes its administrator and the match is created every week
  (next 4 weeks ahead, same rules for Sundays and holidays as before).
- The requester or the court owner can end the fixed time later. Future occurrences nobody joined are
  removed; the other person is notified.

2. New table: `recurring_requests` (written only through the functions below; no direct access).

3. Functions
- Removed: `create_recurring_booking`.
- New: `get_recurring_term()`, `request_recurring(match, signed_name, accepted)`,
  `cancel_recurring_request(id)`, `decide_recurring(id, approve, reason)`, `list_recurring_requests()`.
- Changed: `end_recurring_booking(id)` can now also be used by the fixed booking's administrator.

4. Security
- Functions run with a fixed search path. Only the match creator asks, only after the court approved the
  match; only the court owner decides. The terms text comes from the database, never from the browser.

5. Notes
- The terms text is a template; have it reviewed by a lawyer before relying on it. Safe to re-run.
  Run after 20261130140000.
*/

DROP FUNCTION IF EXISTS public.create_recurring_booking(text, integer, text, text, text, integer, boolean);

CREATE TABLE IF NOT EXISTS public.recurring_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text REFERENCES public.matches(id) ON DELETE SET NULL,
  court_id text NOT NULL REFERENCES public.courts(id) ON DELETE CASCADE,
  requester_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  modality text NOT NULL,
  total_spots integer NOT NULL,
  is_public boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  term_version text NOT NULL,
  term_text text NOT NULL,
  signed_name text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decision_reason text CHECK (decision_reason IS NULL OR char_length(decision_reason) <= 200),
  recurring_id uuid REFERENCES public.recurring_bookings(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recurring_requests_court_idx ON public.recurring_requests (court_id, status);
CREATE INDEX IF NOT EXISTS recurring_requests_requester_idx ON public.recurring_requests (requester_id, status);

ALTER TABLE public.recurring_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recurring_requests FROM anon, authenticated;

-- Terms -----------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_recurring_term()
RETURNS TABLE (version text, body text)
LANGUAGE sql
IMMUTABLE
AS $term$
  SELECT '2026-11-30'::text,
$text$TERMO DE HORÁRIO FIXO SEMANAL

1. Objeto. Este termo cria uma reserva fixa e semanal no mesmo dia da semana e horário da partida que você organiza, na quadra que a aprovou. A reserva só passa a valer depois que o dono da quadra aprovar este pedido.

2. Responsável. Quem assina é o administrador do horário fixo e responde pela organização das partidas, pela presença e pelo comportamento dos jogadores que convidar ou aceitar e por eventuais danos causados à quadra por eles.

3. Pagamento. O valor do aluguel da quadra, definido pela própria quadra, é devido em toda partida do horário fixo. Eventuais cobranças aos jogadores são de responsabilidade do administrador, e a quadra pode cobrar quem estiver sem pagar.

4. Cancelamento e faltas. Para não ser cobrado, o administrador deve cancelar cada partida com pelo menos 48 horas de antecedência. Faltas sem aviso podem gerar cobrança e a perda do horário fixo, conforme as regras da quadra.

5. Domingos e feriados. A reserva depende de a quadra estar aberta. Se a quadra não abrir em um domingo ou feriado, a partida daquele dia não é criada, sem prejuízo para nenhuma das partes.

6. Criação automática. As partidas do horário fixo são criadas automaticamente com cerca de 4 semanas de antecedência, e o administrador as gerencia como qualquer outra partida. Se ele apagar uma semana, ela não é recriada.

7. Encerramento. A quadra pode encerrar o horário fixo a qualquer momento, e o administrador também pode pedir o encerramento. As partidas futuras sem jogadores são removidas; as que já têm jogadores continuam como partidas comuns.

8. Assinatura eletrônica. Ao marcar que leu e concorda e digitar seu nome completo, você assina este termo eletronicamente. O sistema guarda o texto, a versão, o nome digitado e a data e hora da assinatura.$text$::text;
$term$;

GRANT EXECUTE ON FUNCTION public.get_recurring_term() TO anon, authenticated;

-- Asking -----------------------------------------------------------------------------------------------------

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
  IF m.booking_status <> 'confirmed' THEN
    RAISE EXCEPTION 'A quadra precisa aprovar a partida antes de você pedir horário fixo.';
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

CREATE OR REPLACE FUNCTION public.cancel_recurring_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.recurring_requests
     SET status = 'cancelled', decided_at = now()
   WHERE id = p_request_id AND requester_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado ou já respondido.';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_recurring_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_recurring_request(uuid) TO authenticated;

-- Deciding ---------------------------------------------------------------------------------------------------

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

-- Ending: the court owner or the administrator -------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.end_recurring_booking(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  other uuid;
  court_name text;
BEGIN
  SELECT r.*, c.owner_id AS court_owner, c.name AS court_name_value INTO rec
    FROM public.recurring_bookings r JOIN public.courts c ON c.id = r.court_id
   WHERE r.id = p_id;
  IF NOT FOUND OR auth.uid() IS NULL OR (rec.court_owner IS DISTINCT FROM auth.uid() AND rec.admin_id <> auth.uid()) THEN
    RAISE EXCEPTION 'Só o dono da quadra ou o administrador pode encerrar este horário fixo.';
  END IF;
  IF NOT rec.active THEN
    RETURN;
  END IF;
  court_name := rec.court_name_value;

  PERFORM set_config('futgiro.generating', 'on', true);
  UPDATE public.recurring_bookings SET active = false WHERE id = p_id;

  DELETE FROM public.matches m
   WHERE m.recurring_id = p_id AND m.starts_at > now()
     AND NOT EXISTS (SELECT 1 FROM public.match_players mp WHERE mp.match_id = m.id);

  other := CASE WHEN rec.court_owner = auth.uid() THEN rec.admin_id ELSE rec.court_owner END;
  IF other IS NOT NULL AND other <> auth.uid() THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (other, 'recurring_ended', 'Horário fixo encerrado',
            'O horário fixo de toda ' || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[rec.weekday + 1]
            || ' às ' || to_char(rec.start_time, 'HH24:MI') || ' na ' || court_name || ' foi encerrado.',
            p_id::text);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_recurring_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_recurring_booking(uuid) TO authenticated;

-- Listing ----------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_recurring_requests()
RETURNS TABLE (
  id uuid, match_id text, court_id text, court_name text, weekday smallint, start_time text,
  requester_id uuid, requester_name text, modality text, total_spots integer, is_public boolean,
  status text, signed_name text, signed_at timestamptz, decided_at timestamptz, decision_reason text,
  term_version text, created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT rr.id, rr.match_id, rr.court_id, c.name, rr.weekday, to_char(rr.start_time, 'HH24:MI'),
         rr.requester_id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Jogador'),
         rr.modality, rr.total_spots, rr.is_public, rr.status, rr.signed_name, rr.signed_at,
         rr.decided_at, rr.decision_reason, rr.term_version, rr.created_at
    FROM public.recurring_requests rr
    JOIN public.courts c ON c.id = rr.court_id
    LEFT JOIN public.profiles p ON p.id = rr.requester_id
   WHERE rr.requester_id = auth.uid() OR c.owner_id = auth.uid()
   ORDER BY rr.created_at DESC
   LIMIT 100;
$$;

REVOKE EXECUTE ON FUNCTION public.list_recurring_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_recurring_requests() TO authenticated;
