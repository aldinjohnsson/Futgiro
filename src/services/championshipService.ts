import { supabase } from '@/lib/supabase';
import type { PlayerPosition } from '@/types/futgiro';
import type { TeamColor } from '@/services/teamService';

export class ChampionshipServiceError extends Error {}

const DATABASE_RAISE_CODE = 'P0001';
const toError = (error: { code?: string; message: string }, fallback: string) =>
  new ChampionshipServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

export type ChampionshipFormat = 'league' | 'knockout';
export type ChampionshipStatus = 'registration' | 'running' | 'finished';

export const FORMAT_LABEL: Record<ChampionshipFormat, string> = { league: 'Pontos corridos', knockout: 'Mata-mata' };
export const STATUS_LABEL: Record<ChampionshipStatus, string> = {
  registration: 'Inscrições abertas',
  running: 'Em andamento',
  finished: 'Encerrado',
};

export type Championship = {
  id: string;
  name: string;
  description: string;
  city: string;
  modality: string;
  format: ChampionshipFormat;
  maxTeams: number;
  status: ChampionshipStatus;
  ownerId: string;
  ownerName: string;
  teamsCount: number;
  pendingCount: number;
  championName: string | null;
  involved: boolean;
  isOpen: boolean;
  inviteTeamId: string | null;
  inviteTeamName: string | null;
  rules: string;
  minPlayers: number;
  coverUrl: string | null;
};

export type ChampionshipTeam = {
  teamId: string;
  name: string;
  color: TeamColor;
  captainId: string;
  captainName: string;
  status: 'pending' | 'approved' | 'rejected' | 'invited';
  playersCount: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
};

export type Fixture = {
  id: string;
  round: number;
  slot: number;
  teamAId: string | null;
  teamAName: string | null;
  teamBId: string | null;
  teamBName: string | null;
  scheduledAt: string | null;
  venue: string;
  scoreA: number | null;
  scoreB: number | null;
  winnerTeamId: string | null;
  status: 'scheduled' | 'played' | 'bye';
};

export type NewChampionship = {
  name: string;
  description: string;
  city: string;
  modality: string;
  format: ChampionshipFormat;
  maxTeams: number;
  isOpen: boolean;
  rules: string;
  minPlayers: number;
};

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call<T>(name: string, args: Row | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toError(error, fallback);
  return data as T;
}

export async function createChampionship(input: NewChampionship): Promise<string> {
  return call<string>(
    'create_championship',
    { p_name: input.name, p_description: input.description, p_city: input.city, p_modality: input.modality, p_format: input.format, p_max_teams: input.maxTeams, p_is_open: input.isOpen, p_rules: input.rules, p_min_players: input.minPlayers },
    'Não foi possível criar o campeonato. Tente novamente.',
  );
}

export async function fetchChampionships(): Promise<Championship[]> {
  const rows = await call<Row[] | null>('list_championships', undefined, 'Não foi possível carregar os campeonatos.');
  return (rows ?? []).map((row) => ({
    id: row.championship_id,
    name: row.name,
    description: row.description ?? '',
    city: row.city ?? '',
    modality: row.modality,
    format: row.format,
    maxTeams: row.max_teams,
    status: row.status,
    ownerId: row.owner_id,
    ownerName: row.owner_name ?? 'Organizador',
    teamsCount: row.teams_count ?? 0,
    pendingCount: row.pending_count ?? 0,
    championName: row.champion_name ?? null,
    involved: Boolean(row.involved),
    isOpen: row.is_open !== false,
    inviteTeamId: row.invite_team_id ?? null,
    inviteTeamName: row.invite_team_name ?? null,
    rules: row.rules ?? '',
    minPlayers: row.min_players ?? 5,
    coverUrl: row.cover_url ?? null,
  }));
}

export async function fetchChampionshipTeams(championshipId: string): Promise<ChampionshipTeam[]> {
  const rows = await call<Row[] | null>('championship_teams_list', { p_championship_id: championshipId }, 'Não foi possível carregar os times.');
  return (rows ?? []).map((row) => ({
    teamId: row.team_id,
    name: row.team_name,
    color: row.color,
    captainId: row.captain_id,
    captainName: row.captain_name ?? 'Capitão',
    status: row.status,
    playersCount: row.players_count ?? 0,
    played: row.played,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    goalsFor: row.goals_for,
    goalsAgainst: row.goals_against,
    points: row.points,
  }));
}

export async function fetchFixtures(championshipId: string): Promise<Fixture[]> {
  const rows = await call<Row[] | null>('championship_fixtures_list', { p_championship_id: championshipId }, 'Não foi possível carregar os jogos.');
  return (rows ?? []).map((row) => ({
    id: row.fixture_id,
    round: row.round,
    slot: row.slot,
    teamAId: row.team_a_id,
    teamAName: row.team_a_name,
    teamBId: row.team_b_id,
    teamBName: row.team_b_name,
    scheduledAt: row.scheduled_at,
    venue: row.venue ?? '',
    scoreA: row.score_a,
    scoreB: row.score_b,
    winnerTeamId: row.winner_team_id,
    status: row.status,
  }));
}

export async function enrollTeam(championshipId: string, teamId: string): Promise<void> {
  await call('enroll_team', { p_championship_id: championshipId, p_team_id: teamId }, 'Não foi possível inscrever o time.');
}

export async function withdrawTeam(championshipId: string, teamId: string): Promise<void> {
  await call('withdraw_team', { p_championship_id: championshipId, p_team_id: teamId }, 'Não foi possível retirar o time.');
}

export async function decideEnrollment(championshipId: string, teamId: string, approve: boolean): Promise<void> {
  await call('decide_enrollment', { p_championship_id: championshipId, p_team_id: teamId, p_approve: approve }, 'Não foi possível responder à inscrição.');
}

export async function startChampionship(championshipId: string): Promise<void> {
  await call('start_championship', { p_championship_id: championshipId }, 'Não foi possível iniciar o campeonato.');
}

export async function setFixtureSchedule(fixtureId: string, scheduledAt: string | null, venue: string): Promise<void> {
  await call('set_fixture_schedule', { p_fixture_id: fixtureId, p_scheduled_at: scheduledAt, p_venue: venue }, 'Não foi possível salvar data e local.');
}

export async function recordResult(fixtureId: string, scoreA: number, scoreB: number, winnerTeamId: string | null): Promise<void> {
  await call('record_result', { p_fixture_id: fixtureId, p_score_a: scoreA, p_score_b: scoreB, p_winner: winnerTeamId }, 'Não foi possível lançar o resultado.');
}

export async function deleteChampionship(championshipId: string): Promise<void> {
  await call('delete_championship', { p_championship_id: championshipId }, 'Não foi possível apagar o campeonato.');
}

export async function inviteTeamToChampionship(championshipId: string, teamId: string): Promise<void> {
  await call('invite_team_to_championship', { p_championship_id: championshipId, p_team_id: teamId }, 'Não foi possível convidar o time.');
}

export async function respondChampionshipInvite(championshipId: string, teamId: string, accept: boolean): Promise<void> {
  await call('respond_championship_invite', { p_championship_id: championshipId, p_team_id: teamId, p_accept: accept }, 'Não foi possível responder ao convite.');
}

export async function setChampionshipOpen(championshipId: string, isOpen: boolean): Promise<void> {
  await call('set_championship_open', { p_championship_id: championshipId, p_open: isOpen }, 'Não foi possível alterar a visibilidade.');
}

export type RosterPlayer = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  isCaptain: boolean;
  positions: PlayerPosition[];
  goals: number;
  assists: number;
  saves: number;
  points: number;
  rank: number | null;
  matchesPlayed: number;
};

export type FixtureStat = {
  fixtureId: string;
  teamId: string;
  userId: string;
  name: string;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
};

export type PlayerTotals = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  teamId: string;
  teamName: string;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  games: number;
};

export async function fetchTeamRoster(championshipId: string, teamId: string): Promise<RosterPlayer[]> {
  const rows = await call<Row[] | null>('championship_team_roster', { p_championship_id: championshipId, p_team_id: teamId }, 'Não foi possível carregar os jogadores do time.');
  return (rows ?? []).map((r) => ({
    userId: r.user_id,
    name: r.display_name,
    avatarUrl: r.avatar_url,
    isCaptain: Boolean(r.is_captain),
    positions: r.positions ?? [],
    goals: r.goals ?? 0,
    assists: r.assists ?? 0,
    saves: r.saves ?? 0,
    points: r.points ?? 0,
    rank: r.rank_position ?? null,
    matchesPlayed: r.matches_played ?? 0,
  }));
}

export async function updateChampionshipInfo(
  championshipId: string,
  info: { description: string; city: string; rules: string; minPlayers: number },
): Promise<void> {
  await call(
    'update_championship_info',
    { p_championship_id: championshipId, p_description: info.description, p_city: info.city, p_rules: info.rules, p_min_players: info.minPlayers },
    'Não foi possível salvar as alterações.',
  );
}

export async function fetchFixtureStats(championshipId: string): Promise<FixtureStat[]> {
  const rows = await call<Row[] | null>('fixture_stats_list', { p_championship_id: championshipId }, 'Não foi possível carregar as estatísticas dos jogos.');
  return (rows ?? []).map((r) => ({
    fixtureId: r.fixture_id, teamId: r.team_id, userId: r.user_id, name: r.display_name,
    goals: r.goals, assists: r.assists, yellow: r.yellow, red: r.red,
  }));
}

export async function fetchChampionshipStats(championshipId: string): Promise<PlayerTotals[]> {
  const rows = await call<Row[] | null>('championship_stats', { p_championship_id: championshipId }, 'Não foi possível carregar as estatísticas.');
  return (rows ?? []).map((r) => ({
    userId: r.user_id, name: r.display_name, avatarUrl: r.avatar_url, teamId: r.team_id, teamName: r.team_name,
    goals: r.goals, assists: r.assists, yellow: r.yellow, red: r.red, games: r.games,
  }));
}

export async function saveFixtureStats(
  fixtureId: string,
  rows: { userId: string; teamId: string; goals: number; assists: number; yellow: number; red: number }[],
): Promise<void> {
  await call(
    'save_fixture_stats',
    { p_fixture_id: fixtureId, p_rows: rows.map((r) => ({ user_id: r.userId, team_id: r.teamId, goals: r.goals, assists: r.assists, yellow: r.yellow, red: r.red })) },
    'Não foi possível salvar gols, assistências e cartões.',
  );
}

const COVER_BUCKET = 'championship-covers';

export async function uploadChampionshipCover(championshipId: string, photo: Blob): Promise<string> {
  const path = `${championshipId}/cover.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(COVER_BUCKET)
    .upload(path, photo, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
  if (uploadError) throw new ChampionshipServiceError('Não foi possível enviar a foto. Tente novamente.');
  const { data } = supabase.storage.from(COVER_BUCKET).getPublicUrl(path);
  const url = `${data.publicUrl}?v=${Date.now()}`;
  await call('set_championship_cover', { p_championship_id: championshipId, p_url: url }, 'Não foi possível salvar a foto do campeonato.');
  return url;
}

export async function removeChampionshipCover(championshipId: string): Promise<void> {
  await call('set_championship_cover', { p_championship_id: championshipId, p_url: null }, 'Não foi possível remover a foto.');
  await supabase.storage.from(COVER_BUCKET).remove([`${championshipId}/cover.jpg`]);
}
