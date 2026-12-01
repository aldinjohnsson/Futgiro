/*
# Fixed times are never offered as available

1. Plain-English summary
- A fixed weekly booking now holds its day and time on every future date, not only on the weeks that
  already have a match created. The database refuses a new match at that time unless it is the fixed
  booking's own match.
- `list_fixed_slots()` tells the app which court/day/time combinations are fixed (and nothing about who
  holds them), so calendars show those times as taken forever.

2. New function: `list_fixed_slots()` (readable by everyone, like the courts' times).
   Changed function: `enforce_match_slot()`.

3. Notes
- Safe to re-run. Run after 20261130210000.
*/

CREATE OR REPLACE FUNCTION public.list_fixed_slots()
RETURNS TABLE (court_id text, weekday smallint, start_time text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.court_id, r.weekday, to_char(r.start_time, 'HH24:MI')
    FROM public.recurring_bookings r
   WHERE r.active;
$$;

GRANT EXECUTE ON FUNCTION public.list_fixed_slots() TO anon, authenticated;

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

  -- A fixed weekly booking holds this day and time for every future date.
  IF NEW.recurring_id IS NULL AND EXISTS (
    SELECT 1 FROM public.recurring_bookings
     WHERE court_id = NEW.court_id AND active
       AND weekday = extract(dow FROM local_start)::smallint
       AND start_time = local_start::time
  ) THEN
    RAISE EXCEPTION 'Este horário é fixo de outra pessoa e não está disponível.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_match_slot() FROM PUBLIC, anon, authenticated;
