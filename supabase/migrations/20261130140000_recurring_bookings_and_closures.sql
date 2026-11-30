/*
# Fixed weekly bookings, Sundays and holidays

1. Plain-English summary
- Fixed times: the court owner registers a weekly time (for example every Thursday at 20:00) and names a
  person with an account (by e-mail) as its administrator. The system keeps the match created for that
  slot for the next 4 weeks, already confirmed and owned by the administrator, who manages it like any
  match. The court owner can end the fixed time at any time. If the administrator deletes one
  occurrence, it is not created again.
- Sundays: each court says whether it opens on Sundays (default yes, as before).
- Holidays: the national holidays are known by the database. A court only takes bookings on a holiday if
  its owner answered "yes" and chose which times are open. The owner is warned 14 days before each
  holiday and can answer from the schedule manager. Until answered, a holiday counts as closed.
- Open/closed rules are enforced when a match is created, so they hold even if the API is called directly.

2. New tables
- `recurring_bookings`, `recurring_skips`, `court_holiday_decisions` (decisions are public to read, like
  courts; everything is written only through the functions below).

3. Modified tables
- `courts.opens_on_sundays` (default true; the court owner can change it).
- `matches.recurring_id`: set only by the generator.

4. New functions
- `brazil_holidays(year)`, `list_holidays(from, to)`, `court_is_open(court, date, time)`,
  `create_recurring_booking(...)`, `end_recurring_booking(id)`, `list_recurring_bookings(court)`,
  `generate_recurring_matches()`, `decide_holiday(court, date, open, times)`, `check_holiday_questions()`,
  `run_scheduled_tasks()` (the app calls it on sign-in and every hour; it is safe to call repeatedly).

5. Security
- Functions run with a fixed search path; only the court owner creates/ends fixed times and answers
  holiday questions.

6. Notes
- Existing matches are not changed. Safe to re-run. Run after 20261130100000.
*/

ALTER TABLE public.courts ADD COLUMN IF NOT EXISTS opens_on_sundays boolean NOT NULL DEFAULT true;
GRANT UPDATE (opens_on_sundays) ON public.courts TO authenticated;

-- Holidays ------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.brazil_holidays(p_year integer)
RETURNS TABLE (holiday_date date, name text)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int;
  easter_month int; easter_day int;
  easter date;
BEGIN
  a := p_year % 19; b := p_year / 100; c := p_year % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  easter_month := (h + l - 7 * m + 114) / 31;
  easter_day := ((h + l - 7 * m + 114) % 31) + 1;
  easter := make_date(p_year, easter_month, easter_day);

  RETURN QUERY VALUES
    (make_date(p_year, 1, 1), 'Confraternização Universal'),
    (easter - 47, 'Carnaval'),
    (easter - 2, 'Sexta-feira Santa'),
    (make_date(p_year, 4, 21), 'Tiradentes'),
    (make_date(p_year, 5, 1), 'Dia do Trabalho'),
    (easter + 60, 'Corpus Christi'),
    (make_date(p_year, 9, 7), 'Independência do Brasil'),
    (make_date(p_year, 10, 12), 'Nossa Senhora Aparecida'),
    (make_date(p_year, 11, 2), 'Finados'),
    (make_date(p_year, 11, 15), 'Proclamação da República'),
    (make_date(p_year, 11, 20), 'Consciência Negra'),
    (make_date(p_year, 12, 25), 'Natal');
END;
$$;

CREATE OR REPLACE FUNCTION public.list_holidays(p_from date, p_to date)
RETURNS TABLE (holiday_date date, name text)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT h.holiday_date, h.name
    FROM generate_series(extract(year FROM p_from)::int, extract(year FROM p_to)::int) AS y,
         LATERAL public.brazil_holidays(y) AS h
   WHERE h.holiday_date BETWEEN p_from AND p_to
   ORDER BY h.holiday_date;
$$;

GRANT EXECUTE ON FUNCTION public.brazil_holidays(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_holidays(date, date) TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.court_holiday_decisions (
  court_id text NOT NULL REFERENCES public.courts(id) ON DELETE CASCADE,
  holiday_date date NOT NULL,
  is_open boolean NOT NULL,
  -- 'HH:MM' times that are open; NULL means every time of the court.
  open_times text[],
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (court_id, holiday_date)
);

ALTER TABLE public.court_holiday_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "holiday_decisions_read" ON public.court_holiday_decisions;
CREATE POLICY "holiday_decisions_read" ON public.court_holiday_decisions FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON public.court_holiday_decisions FROM anon, authenticated;
GRANT SELECT ON public.court_holiday_decisions TO anon, authenticated;

-- Is the court open at that local date and time? -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.court_is_open(p_court_id text, p_date date, p_time time)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sundays boolean;
  decision record;
BEGIN
  SELECT opens_on_sundays INTO sundays FROM public.courts WHERE id = p_court_id;
  IF sundays IS NULL THEN
    RETURN false;
  END IF;
  IF extract(dow FROM p_date) = 0 AND NOT sundays THEN
    RETURN false;
  END IF;

  IF EXISTS (SELECT 1 FROM public.brazil_holidays(extract(year FROM p_date)::int) h WHERE h.holiday_date = p_date) THEN
    SELECT * INTO decision FROM public.court_holiday_decisions WHERE court_id = p_court_id AND holiday_date = p_date;
    IF NOT FOUND OR NOT decision.is_open THEN
      RETURN false;
    END IF;
    RETURN decision.open_times IS NULL OR to_char(p_time, 'HH24:MI') = ANY (decision.open_times);
  END IF;

  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.court_is_open(text, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.court_is_open(text, date, time) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_match_slot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  local_start timestamp;
BEGIN
  IF NEW.starts_at <= now() THEN
    RAISE EXCEPTION 'A partida precisa começar em um horário futuro.';
  END IF;

  local_start := NEW.starts_at AT TIME ZONE 'America/Sao_Paulo';

  IF NOT EXISTS (
    SELECT 1 FROM court_slots
    WHERE court_id = NEW.court_id
      AND weekday = extract(dow FROM local_start)::smallint
      AND start_time = local_start::time
  ) THEN
    RAISE EXCEPTION 'Este horário não está disponível nesta quadra.';
  END IF;

  IF NOT public.court_is_open(NEW.court_id, local_start::date, local_start::time) THEN
    RAISE EXCEPTION 'A quadra não abre neste dia ou horário (domingo ou feriado fechado).';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_match_slot() FROM PUBLIC, anon, authenticated;

-- Fixed weekly bookings ------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.recurring_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_id text NOT NULL REFERENCES public.courts(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  modality text NOT NULL DEFAULT 'Futebol Society' CHECK (char_length(modality) BETWEEN 2 AND 60),
  total_spots integer NOT NULL DEFAULT 14 CHECK (total_spots BETWEEN 2 AND 40),
  is_public boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS recurring_bookings_active_slot
  ON public.recurring_bookings (court_id, weekday, start_time) WHERE active;

CREATE TABLE IF NOT EXISTS public.recurring_skips (
  recurring_id uuid NOT NULL REFERENCES public.recurring_bookings(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  PRIMARY KEY (recurring_id, starts_at)
);

ALTER TABLE public.recurring_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_skips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recurring_bookings FROM anon, authenticated;
REVOKE ALL ON public.recurring_skips FROM anon, authenticated;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS recurring_id uuid REFERENCES public.recurring_bookings(id) ON DELETE SET NULL;

-- A match created by the generator is confirmed; nobody else can claim a fixed booking.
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
  IF NEW.recurring_id IS NOT NULL AND current_setting('futgiro.generating', true) IS DISTINCT FROM 'on' THEN
    NEW.recurring_id := NULL;
  END IF;

  SELECT owner_id INTO court_owner FROM public.courts WHERE id = NEW.court_id;

  IF court_owner IS NULL OR NEW.owner_id IS NULL OR court_owner = NEW.owner_id OR NEW.recurring_id IS NOT NULL THEN
    NEW.booking_status := 'confirmed';
    NEW.booking_decided_at := now();
  ELSE
    NEW.booking_status := 'pending';
    NEW.booking_decided_at := NULL;
  END IF;
  NEW.booking_reason := NULL;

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

-- Deleting one future occurrence by hand means "not this week": remember it so it is not recreated.
CREATE OR REPLACE FUNCTION public.remember_skipped_occurrence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.recurring_id IS NOT NULL
     AND OLD.starts_at > now()
     AND current_setting('futgiro.generating', true) IS DISTINCT FROM 'on'
     AND EXISTS (SELECT 1 FROM public.recurring_bookings WHERE id = OLD.recurring_id AND active) THEN
    INSERT INTO public.recurring_skips (recurring_id, starts_at) VALUES (OLD.recurring_id, OLD.starts_at)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.remember_skipped_occurrence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_remember_skipped ON public.matches;
CREATE TRIGGER matches_remember_skipped
  BEFORE DELETE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.remember_skipped_occurrence();

CREATE OR REPLACE FUNCTION public.generate_recurring_matches()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  day date;
  slot_start timestamptz;
  created integer := 0;
  today_local date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  PERFORM set_config('futgiro.generating', 'on', true);

  FOR rec IN
    SELECT r.*, c.price_total
      FROM public.recurring_bookings r
      JOIN public.courts c ON c.id = r.court_id
     WHERE r.active
  LOOP
    FOR day IN SELECT d::date FROM generate_series(today_local, today_local + 27, interval '1 day') AS d LOOP
      CONTINUE WHEN extract(dow FROM day)::int <> rec.weekday;
      slot_start := (day + rec.start_time) AT TIME ZONE 'America/Sao_Paulo';
      CONTINUE WHEN slot_start <= now();
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.matches WHERE recurring_id = rec.id AND starts_at = slot_start);
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.recurring_skips WHERE recurring_id = rec.id AND starts_at = slot_start);
      CONTINUE WHEN NOT public.court_is_open(rec.court_id, day, rec.start_time);

      BEGIN
        INSERT INTO public.matches (
          court_id, modality, starts_at, total_spots, goalkeeper_spots, requires_payment, price_normal,
          organizer_name, owner_id, is_public, recurring_id
        ) VALUES (
          rec.court_id, rec.modality, slot_start, rec.total_spots, rec.total_spots,
          rec.price_total IS NOT NULL, rec.price_total, 'Administrador', rec.admin_id, rec.is_public, rec.id
        );
        created := created + 1;
      EXCEPTION WHEN OTHERS THEN
        -- Slot taken by another match, or no longer valid: skip this date.
        NULL;
      END;
    END LOOP;
  END LOOP;

  RETURN created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.generate_recurring_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_recurring_matches() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_recurring_booking(
  p_court_id text,
  p_weekday integer,
  p_start_time text,
  p_admin_email text,
  p_modality text DEFAULT 'Futebol Society',
  p_total_spots integer DEFAULT 14,
  p_is_public boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  admin_user uuid;
  admin_confirmed timestamptz;
  new_id uuid;
  court_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para continuar.';
  END IF;
  SELECT name INTO court_name FROM public.courts WHERE id = p_court_id AND owner_id = auth.uid();
  IF court_name IS NULL THEN
    RAISE EXCEPTION 'Só o dono da quadra pode cadastrar horários fixos.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.court_slots
     WHERE court_id = p_court_id AND weekday = p_weekday AND to_char(start_time, 'HH24:MI') = p_start_time
  ) THEN
    RAISE EXCEPTION 'Este horário não existe na quadra. Cadastre o horário antes.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.recurring_bookings
     WHERE court_id = p_court_id AND weekday = p_weekday AND start_time = p_start_time::time AND active
  ) THEN
    RAISE EXCEPTION 'Este horário já é fixo de alguém.';
  END IF;

  SELECT u.id, u.email_confirmed_at INTO admin_user, admin_confirmed
    FROM auth.users u
   WHERE lower(u.email) = lower(btrim(p_admin_email))
   LIMIT 1;
  IF admin_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = admin_user) THEN
    RAISE EXCEPTION 'Não encontramos uma conta com este e-mail.';
  END IF;
  IF admin_confirmed IS NULL THEN
    RAISE EXCEPTION 'Essa pessoa ainda não confirmou o e-mail da conta.';
  END IF;

  INSERT INTO public.recurring_bookings (court_id, weekday, start_time, admin_id, modality, total_spots, is_public)
  VALUES (p_court_id, p_weekday, p_start_time::time, admin_user, p_modality, p_total_spots, p_is_public)
  RETURNING id INTO new_id;

  IF admin_user <> auth.uid() THEN
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (admin_user, 'recurring_assigned', 'Você administra um horário fixo',
            'A quadra ' || court_name || ' cadastrou você como administrador do horário fixo de toda '
            || (ARRAY['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[p_weekday + 1]
            || ' às ' || p_start_time || '. As partidas aparecem para você gerenciar.', new_id::text);
  END IF;

  PERFORM public.generate_recurring_matches();
  RETURN new_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_recurring_booking(text, integer, text, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_recurring_booking(text, integer, text, text, text, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.end_recurring_booking(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
BEGIN
  SELECT r.*, c.owner_id AS court_owner INTO rec
    FROM public.recurring_bookings r JOIN public.courts c ON c.id = r.court_id
   WHERE r.id = p_id;
  IF NOT FOUND OR rec.court_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Só o dono da quadra pode encerrar um horário fixo.';
  END IF;

  PERFORM set_config('futgiro.generating', 'on', true);
  UPDATE public.recurring_bookings SET active = false WHERE id = p_id;

  -- Future occurrences nobody joined disappear; the ones with players stay (as normal matches).
  DELETE FROM public.matches m
   WHERE m.recurring_id = p_id AND m.starts_at > now()
     AND NOT EXISTS (SELECT 1 FROM public.match_players mp WHERE mp.match_id = m.id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.end_recurring_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_recurring_booking(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_recurring_bookings(p_court_id text)
RETURNS TABLE (
  id uuid, court_id text, weekday smallint, start_time text, admin_id uuid, admin_name text,
  modality text, total_spots integer, is_public boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.court_id, r.weekday, to_char(r.start_time, 'HH24:MI'), r.admin_id,
         COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Administrador'),
         r.modality, r.total_spots, r.is_public
    FROM public.recurring_bookings r
    JOIN public.courts c ON c.id = r.court_id
    LEFT JOIN public.profiles p ON p.id = r.admin_id
   WHERE r.active AND r.court_id = p_court_id AND c.owner_id = auth.uid()
   ORDER BY r.weekday, r.start_time;
$$;

REVOKE EXECUTE ON FUNCTION public.list_recurring_bookings(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_recurring_bookings(text) TO authenticated;

-- Holiday decisions ----------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decide_holiday(p_court_id text, p_date date, p_open boolean, p_times text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_times text[];
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.courts WHERE id = p_court_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'Só o dono da quadra pode decidir sobre feriados.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.brazil_holidays(extract(year FROM p_date)::int) h WHERE h.holiday_date = p_date) THEN
    RAISE EXCEPTION 'Esta data não é feriado.';
  END IF;
  IF p_date < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN
    RAISE EXCEPTION 'Este feriado já passou.';
  END IF;

  IF p_open THEN
    SELECT array_agg(DISTINCT to_char(start_time, 'HH24:MI')) INTO clean_times
      FROM public.court_slots
     WHERE court_id = p_court_id
       AND weekday = extract(dow FROM p_date)::smallint
       AND to_char(start_time, 'HH24:MI') = ANY (COALESCE(p_times, ARRAY[]::text[]));
    IF clean_times IS NULL OR cardinality(clean_times) = 0 THEN
      RAISE EXCEPTION 'Escolha pelo menos um horário para abrir neste feriado.';
    END IF;
  END IF;

  INSERT INTO public.court_holiday_decisions (court_id, holiday_date, is_open, open_times, decided_at)
  VALUES (p_court_id, p_date, p_open, CASE WHEN p_open THEN clean_times END, now())
  ON CONFLICT (court_id, holiday_date)
  DO UPDATE SET is_open = EXCLUDED.is_open, open_times = EXCLUDED.open_times, decided_at = now();

  UPDATE public.user_notifications
     SET read_at = now()
   WHERE user_id = auth.uid() AND kind = 'holiday_question' AND ref_id = p_court_id || ':' || p_date::text AND read_at IS NULL;

  -- Fixed-time occurrences nobody joined disappear from times that stay closed.
  PERFORM set_config('futgiro.generating', 'on', true);
  DELETE FROM public.matches m
   WHERE m.court_id = p_court_id AND m.recurring_id IS NOT NULL
     AND (m.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = p_date
     AND m.starts_at > now()
     AND NOT public.court_is_open(p_court_id, p_date, (m.starts_at AT TIME ZONE 'America/Sao_Paulo')::time)
     AND NOT EXISTS (SELECT 1 FROM public.match_players mp WHERE mp.match_id = m.id);

  PERFORM public.generate_recurring_matches();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decide_holiday(text, date, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_holiday(text, date, boolean, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_holiday_questions()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec record;
  today_local date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT c.id AS court_id, c.name AS court_name, h.holiday_date, h.name AS holiday_name
      FROM public.courts c
      CROSS JOIN LATERAL public.list_holidays(today_local, today_local + 14) h
     WHERE c.owner_id = auth.uid()
       AND NOT EXISTS (
         SELECT 1 FROM public.court_holiday_decisions d WHERE d.court_id = c.id AND d.holiday_date = h.holiday_date
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.user_notifications n
          WHERE n.user_id = auth.uid() AND n.kind = 'holiday_question'
            AND n.ref_id = c.id || ':' || h.holiday_date::text
       )
  LOOP
    INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
    VALUES (
      auth.uid(), 'holiday_question', 'A quadra abre no feriado?',
      rec.holiday_name || ' (' || to_char(rec.holiday_date, 'DD/MM') || '): a ' || rec.court_name
        || ' vai abrir? Responda em Horários > Feriados e diga quais horários ficam abertos. Sem resposta, o dia fica fechado.',
      rec.court_id || ':' || rec.holiday_date::text
    );
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_holiday_questions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_holiday_questions() TO authenticated;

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
  RETURN created;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.run_scheduled_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_scheduled_tasks() TO authenticated;
