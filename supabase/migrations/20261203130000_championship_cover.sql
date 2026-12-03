/*
# Championship photo (cover)

1. Plain-English summary
- Each championship can have a photo, chosen by the organizer. It shows on the list, on the home shelf and at the top of
  the championship page.

2. Changes: column `championships.cover_url`; public storage bucket `championship-covers` (only the organizer writes,
   only inside the folder named after his championship id, jpeg/png/webp up to 5 MB); `set_championship_cover`;
   `list_championships` replaced (new column `cover_url`).

3. Security: SECURITY DEFINER with fixed search path; storage policies use a helper that checks ownership.
   The address must be an https address; only the organizer sets or removes it.

4. Notes: safe to re-run. Run after 20261203120000.
*/

ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS cover_url text;

CREATE OR REPLACE FUNCTION public.owns_championship(p_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.championships c WHERE c.id::text = p_id AND c.owner_id = auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.owns_championship(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_championship(text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('championship-covers', 'championship-covers', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 5242880, allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS championship_covers_read ON storage.objects;
DROP POLICY IF EXISTS championship_covers_insert ON storage.objects;
DROP POLICY IF EXISTS championship_covers_update ON storage.objects;
DROP POLICY IF EXISTS championship_covers_delete ON storage.objects;

CREATE POLICY championship_covers_read ON storage.objects FOR SELECT
  USING (bucket_id = 'championship-covers');
CREATE POLICY championship_covers_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'championship-covers' AND public.owns_championship((storage.foldername(name))[1]));
CREATE POLICY championship_covers_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'championship-covers' AND public.owns_championship((storage.foldername(name))[1]))
  WITH CHECK (bucket_id = 'championship-covers' AND public.owns_championship((storage.foldername(name))[1]));
CREATE POLICY championship_covers_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'championship-covers' AND public.owns_championship((storage.foldername(name))[1]));

CREATE OR REPLACE FUNCTION public.set_championship_cover(p_championship_id uuid, p_url text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  IF p_url IS NOT NULL AND (p_url !~ '^https://' OR char_length(p_url) > 500) THEN
    RAISE EXCEPTION 'Endereço da foto inválido.';
  END IF;
  UPDATE public.championships SET cover_url = p_url WHERE id = p_championship_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador troca a foto do campeonato.';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_championship_cover(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_championship_cover(uuid, text) TO authenticated;

DROP FUNCTION IF EXISTS public.list_championships();

CREATE OR REPLACE FUNCTION public.list_championships()
RETURNS TABLE (championship_id uuid, name text, description text, city text, modality text, format text, max_teams integer,
               status text, owner_id uuid, owner_name text, teams_count integer, pending_count integer, champion_name text,
               involved boolean, is_open boolean, invite_team_id uuid, invite_team_name text, rules text, min_players integer, cover_url text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.require_confirmed_user();
  RETURN QUERY
  SELECT c.id, c.name, c.description, c.city, c.modality, c.format, c.max_teams, c.status, c.owner_id, public.player_label(c.owner_id),
         (SELECT count(*)::integer FROM public.championship_teams x WHERE x.championship_id = c.id AND x.status = 'approved'),
         CASE WHEN c.owner_id = auth.uid()
              THEN (SELECT count(*)::integer FROM public.championship_teams x WHERE x.championship_id = c.id AND x.status = 'pending')
              ELSE 0 END,
         (SELECT t.name FROM public.teams t WHERE t.id = c.champion_team_id),
         (c.owner_id = auth.uid() OR EXISTS (
            SELECT 1 FROM public.championship_teams x
              JOIN public.team_members m ON m.team_id = x.team_id AND m.user_id = auth.uid() AND m.status = 'active'
             WHERE x.championship_id = c.id AND x.status IN ('pending', 'approved', 'invited'))),
         c.is_open,
         (SELECT x.team_id FROM public.championship_teams x JOIN public.teams t ON t.id = x.team_id
           WHERE x.championship_id = c.id AND x.status = 'invited' AND t.captain_id = auth.uid() LIMIT 1),
         (SELECT t.name FROM public.championship_teams x JOIN public.teams t ON t.id = x.team_id
           WHERE x.championship_id = c.id AND x.status = 'invited' AND t.captain_id = auth.uid() LIMIT 1),
         c.rules, c.min_players, c.cover_url
    FROM public.championships c
   WHERE c.is_open
      OR c.owner_id = auth.uid()
      OR EXISTS (
           SELECT 1 FROM public.championship_teams x
             JOIN public.team_members m ON m.team_id = x.team_id AND m.user_id = auth.uid() AND m.status = 'active'
            WHERE x.championship_id = c.id)
   ORDER BY (c.status = 'finished'), (c.status = 'running'), c.created_at DESC
   LIMIT 100;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.list_championships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_championships() TO authenticated;

NOTIFY pgrst, 'reload schema';
