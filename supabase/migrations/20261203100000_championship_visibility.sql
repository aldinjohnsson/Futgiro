/*
# Open and invite-only championships

1. Plain-English summary
- A championship is now "aberto" (everybody sees it, captains ask to join and the organizer approves) or
  "só com convite" (only the organizer, invited teams and their members see it).
- The organizer invites teams (search by name). The captain of an invited team sees the invite and accepts
  (the team enters at once, because the organizer asked for it) or declines.
- The organizer can switch open/invite-only while enrollment is open.
- Invite-only championships refuse enrollment requests from teams that were not invited.

2. Changes: new column `championships.is_open`; enrollment status `invited`; `create_championship` and
   `list_championships` replaced (new columns); new functions `invite_team_to_championship`,
   `respond_championship_invite`, `set_championship_open`; `enroll_team`, `start_championship` adjusted.

3. Security: SECURITY DEFINER with fixed search path, confirmed e-mail required; only the organizer invites, only the captain answers.

4. Notes: safe to re-run. Run after 20261203090000.
*/

ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS is_open boolean NOT NULL DEFAULT true;

ALTER TABLE public.championship_teams DROP CONSTRAINT IF EXISTS championship_teams_status_check;
ALTER TABLE public.championship_teams
  ADD CONSTRAINT championship_teams_status_check CHECK (status IN ('pending', 'approved', 'rejected', 'invited'));

DROP FUNCTION IF EXISTS public.create_championship(text, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.list_championships();

CREATE OR REPLACE FUNCTION public.create_championship(p_name text, p_description text, p_city text, p_modality text, p_format text,
                                                      p_max_teams integer, p_is_open boolean DEFAULT true)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  clean_name text := btrim(COALESCE(p_name, ''));
BEGIN
  PERFORM public.require_confirmed_user();
  IF char_length(clean_name) < 3 OR char_length(clean_name) > 60 THEN
    RAISE EXCEPTION 'O nome do campeonato precisa ter de 3 a 60 letras.';
  END IF;
  IF p_format NOT IN ('league', 'knockout') THEN
    RAISE EXCEPTION 'Escolha o formato: pontos corridos ou mata-mata.';
  END IF;
  IF p_max_teams IS NULL OR p_max_teams < 3 OR p_max_teams > 16 THEN
    RAISE EXCEPTION 'O campeonato aceita de 3 a 16 times.';
  END IF;
  IF char_length(btrim(COALESCE(p_modality, ''))) < 2 THEN
    RAISE EXCEPTION 'Informe a modalidade (por exemplo Futebol Society).';
  END IF;
  IF (SELECT count(*) FROM public.championships WHERE owner_id = auth.uid() AND status <> 'finished') >= 5 THEN
    RAISE EXCEPTION 'Você já organiza 5 campeonatos em andamento. Termine um para criar outro.';
  END IF;
  INSERT INTO public.championships (name, description, city, modality, format, max_teams, owner_id, is_open)
  VALUES (clean_name, NULLIF(left(btrim(COALESCE(p_description, '')), 300), ''), NULLIF(left(btrim(COALESCE(p_city, '')), 80), ''),
          left(btrim(p_modality), 40), p_format, p_max_teams, auth.uid(), COALESCE(p_is_open, true))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_championship(text, text, text, text, text, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_championships()
RETURNS TABLE (championship_id uuid, name text, description text, city text, modality text, format text, max_teams integer,
               status text, owner_id uuid, owner_name text, teams_count integer, pending_count integer, champion_name text,
               involved boolean, is_open boolean, invite_team_id uuid, invite_team_name text)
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
           WHERE x.championship_id = c.id AND x.status = 'invited' AND t.captain_id = auth.uid() LIMIT 1)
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

CREATE OR REPLACE FUNCTION public.set_championship_open(p_championship_id uuid, p_open boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.require_confirmed_user();
  UPDATE public.championships SET is_open = COALESCE(p_open, true)
   WHERE id = p_championship_id AND owner_id = auth.uid() AND status = 'registration';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador muda isso, antes de o campeonato começar.';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_championship_open(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_championship_open(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.invite_team_to_championship(p_championship_id uuid, p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  t record;
BEGIN
  PERFORM public.require_confirmed_user();
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id AND owner_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Só o organizador convida times.';
  END IF;
  IF c.status <> 'registration' THEN
    RAISE EXCEPTION 'O campeonato já começou.';
  END IF;
  SELECT * INTO t FROM public.teams WHERE id = p_team_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Time não encontrado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status IN ('pending', 'approved', 'invited')) THEN
    RAISE EXCEPTION 'Este time já está no campeonato ou já foi convidado.';
  END IF;
  IF (SELECT count(*) FROM public.championship_teams WHERE championship_id = c.id AND status IN ('approved', 'invited')) >= c.max_teams THEN
    RAISE EXCEPTION 'As vagas já estão preenchidas ou reservadas por convites.';
  END IF;
  INSERT INTO public.championship_teams (championship_id, team_id, status, requested_by)
  VALUES (c.id, p_team_id, 'invited', auth.uid())
  ON CONFLICT (championship_id, team_id) DO UPDATE SET status = 'invited', requested_by = auth.uid(), created_at = now();
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (t.captain_id, 'championship_invite', 'Convite para campeonato',
          'O time ' || t.name || ' foi convidado para o ' || c.name || '. Responda em Campeonatos.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.invite_team_to_championship(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_team_to_championship(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_championship_invite(p_championship_id uuid, p_team_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  t record;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão responde ao convite.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id;
  IF NOT FOUND OR c.status <> 'registration' THEN
    RAISE EXCEPTION 'As inscrições deste campeonato estão encerradas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status = 'invited') THEN
    RAISE EXCEPTION 'Convite não encontrado.';
  END IF;
  IF p_accept AND (SELECT count(*) FROM public.team_members WHERE team_id = p_team_id AND status = 'active') < 2 THEN
    RAISE EXCEPTION 'O time precisa ter pelo menos 2 jogadores.';
  END IF;
  UPDATE public.championship_teams SET status = CASE WHEN p_accept THEN 'approved' ELSE 'rejected' END
   WHERE championship_id = c.id AND team_id = p_team_id;
  SELECT * INTO t FROM public.teams WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (c.owner_id, 'championship_invite_answer', CASE WHEN p_accept THEN 'Convite aceito' ELSE 'Convite recusado' END,
          'O time ' || t.name || CASE WHEN p_accept THEN ' entrou no ' ELSE ' recusou o convite para o ' END || c.name || '.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.respond_championship_invite(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_championship_invite(uuid, uuid, boolean) TO authenticated;

-- Enrollment requests: invite-only championships only take invited teams.
CREATE OR REPLACE FUNCTION public.enroll_team(p_championship_id uuid, p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c record;
  team_name text;
BEGIN
  PERFORM public.require_confirmed_user();
  IF NOT public.is_team_captain(p_team_id) THEN
    RAISE EXCEPTION 'Só o capitão do time inscreve o time.';
  END IF;
  SELECT * INTO c FROM public.championships WHERE id = p_championship_id;
  IF NOT FOUND OR c.status <> 'registration' THEN
    RAISE EXCEPTION 'As inscrições deste campeonato estão encerradas.';
  END IF;
  IF NOT c.is_open THEN
    RAISE EXCEPTION 'Este campeonato é só com convite do organizador.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status IN ('pending', 'approved')) THEN
    RAISE EXCEPTION 'Este time já está inscrito.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.championship_teams WHERE championship_id = c.id AND team_id = p_team_id AND status = 'invited') THEN
    RAISE EXCEPTION 'Este time já foi convidado. Aceite o convite.';
  END IF;
  IF (SELECT count(*) FROM public.team_members WHERE team_id = p_team_id AND status = 'active') < 2 THEN
    RAISE EXCEPTION 'O time precisa ter pelo menos 2 jogadores para se inscrever.';
  END IF;
  INSERT INTO public.championship_teams (championship_id, team_id, requested_by)
  VALUES (c.id, p_team_id, auth.uid())
  ON CONFLICT (championship_id, team_id) DO UPDATE SET status = 'pending', requested_by = auth.uid(), created_at = now();
  SELECT name INTO team_name FROM public.teams WHERE id = p_team_id;
  INSERT INTO public.user_notifications (user_id, kind, title, body, ref_id)
  VALUES (c.owner_id, 'championship_enroll', 'Inscrição no campeonato',
          'O time ' || team_name || ' quer entrar no ' || c.name || '. Veja em Campeonatos.', c.id::text);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enroll_team(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_team(uuid, uuid) TO authenticated;

-- Starting: pending requests and unanswered invites are dropped.
DO $$
DECLARE
  def text;
BEGIN
  SELECT pg_get_functiondef('public.start_championship(uuid)'::regprocedure) INTO def;
  IF def LIKE '%status = ''rejected'' WHERE championship_id = c.id AND status = ''pending'';%' THEN
    def := replace(def, 'status = ''rejected'' WHERE championship_id = c.id AND status = ''pending'';',
                        'status = ''rejected'' WHERE championship_id = c.id AND status IN (''pending'', ''invited'');');
    EXECUTE def;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
