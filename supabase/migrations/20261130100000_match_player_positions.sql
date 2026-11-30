/*
# Position of each player in a match

1. Plain-English summary
- Every player in a match can have a position (goalkeeper, defender, fullback, defensive midfielder,
  midfielder, forward). The organizer picks it when adding a player by hand and can change it later.
- Players who join with an account get the first outfield position of their profile (or goalkeeper when
  they came in as goalkeeper), so the mini field already shows them in place.
- `is_goalkeeper` follows the position automatically, so capacity rules and the team draw keep working.

2. Modified table: `match_players`
- `position` (nullable text, one of the six positions). Insert and update are granted for this column.
  Changing it follows the existing rules (only the match owner changes players).

3. Notes
- Existing goalkeepers are backfilled as 'goalkeeper'. Safe to re-run.
*/

ALTER TABLE public.match_players ADD COLUMN IF NOT EXISTS position text;

ALTER TABLE public.match_players DROP CONSTRAINT IF EXISTS match_players_position_check;
ALTER TABLE public.match_players
  ADD CONSTRAINT match_players_position_check
  CHECK (position IS NULL OR position IN ('goalkeeper', 'defender', 'fullback', 'defensive_midfielder', 'midfielder', 'forward'));

UPDATE public.match_players SET position = 'goalkeeper' WHERE is_goalkeeper AND position IS NULL;

GRANT INSERT (position) ON public.match_players TO authenticated;
GRANT UPDATE (position) ON public.match_players TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_player_position()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  profile_position text;
BEGIN
  IF NEW.position IS NULL AND NEW.user_id IS NOT NULL THEN
    IF NEW.is_goalkeeper THEN
      NEW.position := 'goalkeeper';
    ELSE
      SELECT p INTO profile_position
        FROM public.profiles pr, unnest(pr.positions) AS p
       WHERE pr.id = NEW.user_id AND p <> 'goalkeeper'
       LIMIT 1;
      NEW.position := profile_position;
    END IF;
  END IF;

  IF NEW.position IS NOT NULL THEN
    NEW.is_goalkeeper := (NEW.position = 'goalkeeper');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_player_position() FROM PUBLIC, anon, authenticated;

-- The "a_" prefix makes it run before the capacity checks, which look at is_goalkeeper.
DROP TRIGGER IF EXISTS match_players_a_sync_position ON public.match_players;
CREATE TRIGGER match_players_a_sync_position
  BEFORE INSERT OR UPDATE OF position ON public.match_players
  FOR EACH ROW EXECUTE FUNCTION public.sync_player_position();
