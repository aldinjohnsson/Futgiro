/*
# Live updates for matches and their players

1. Plain-English summary
- Adds `matches` and `match_players` to the Supabase Realtime publication. Open screens now learn right away
  when a match is created or deleted and when a player joins or leaves (for example after accepting an
  invitation), without reloading the page.

2. Security
- No policy changes. Realtime follows the existing read policies, which already let everyone see matches
  and their players in the app.

3. Notes
- Safe to re-run; tables already in the publication are skipped.
*/

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['matches', 'match_players'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
