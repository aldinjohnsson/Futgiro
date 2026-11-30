/*
# Enforce business rules in the database

1. Modified rules
- Courts: only accounts with the court owner profile can register a court (before, any signed-in
  account could do it through the API).
- Matches: a new match must start in the future, at a weekday and time that the court has registered
  as an available slot (São Paulo time). Before, only the app checked this.
- Matches: total spots and goalkeeper spots cannot be lowered below the players already registered.
- Players: the capacity check now locks the match row, so two simultaneous inserts cannot go over the
  limit. It also runs when a player is turned into a goalkeeper.

2. Security
- `owner_insert_courts` policy now also requires the owner profile.
- Trigger functions cannot be called directly by app users and keep a fixed search path.

3. Notes
- Existing rows are not changed. Demonstration matches stay as they are; the new checks apply only to
  new matches and to changes from now on.
- Rule messages are in Portuguese and shown to the user by the app. Safe to re-run.
*/

DROP POLICY IF EXISTS "owner_insert_courts" ON courts;
CREATE POLICY "owner_insert_courts" ON courts FOR INSERT
  TO authenticated WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.is_court_owner)
  );

CREATE OR REPLACE FUNCTION enforce_match_slot()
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

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION enforce_match_slot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_valid_slot ON matches;
CREATE TRIGGER matches_valid_slot
  BEFORE INSERT ON matches
  FOR EACH ROW EXECUTE FUNCTION enforce_match_slot();

CREATE OR REPLACE FUNCTION enforce_match_spots_not_below_players()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  players_count integer;
  goalkeepers_count integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE is_goalkeeper)
    INTO players_count, goalkeepers_count
    FROM match_players
    WHERE match_id = NEW.id;

  IF NEW.total_spots < players_count THEN
    RAISE EXCEPTION 'O total de vagas não pode ser menor que o número de jogadores já inscritos.';
  END IF;

  IF NEW.goalkeeper_spots < goalkeepers_count THEN
    RAISE EXCEPTION 'As vagas de goleiro não podem ser menores que o número de goleiros já inscritos.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION enforce_match_spots_not_below_players() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS matches_spots_not_below_players ON matches;
CREATE TRIGGER matches_spots_not_below_players
  BEFORE UPDATE OF total_spots, goalkeeper_spots ON matches
  FOR EACH ROW EXECUTE FUNCTION enforce_match_spots_not_below_players();

CREATE OR REPLACE FUNCTION enforce_match_capacity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  match_row matches%ROWTYPE;
  players_count integer;
  goalkeepers_count integer;
BEGIN
  SELECT * INTO match_row FROM matches WHERE id = NEW.match_id FOR UPDATE;

  SELECT count(*), count(*) FILTER (WHERE is_goalkeeper)
    INTO players_count, goalkeepers_count
    FROM match_players
    WHERE match_id = NEW.match_id
      AND (TG_OP = 'INSERT' OR id <> NEW.id);

  IF TG_OP = 'INSERT' AND players_count >= match_row.total_spots THEN
    RAISE EXCEPTION 'Não há vagas disponíveis nesta partida.';
  END IF;

  IF NEW.is_goalkeeper AND goalkeepers_count >= match_row.goalkeeper_spots THEN
    RAISE EXCEPTION 'Não há vagas de goleiro disponíveis nesta partida.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION enforce_match_capacity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS match_players_capacity_update ON match_players;
CREATE TRIGGER match_players_capacity_update
  BEFORE UPDATE OF is_goalkeeper ON match_players
  FOR EACH ROW
  WHEN (NEW.is_goalkeeper AND NOT OLD.is_goalkeeper)
  EXECUTE FUNCTION enforce_match_capacity();
