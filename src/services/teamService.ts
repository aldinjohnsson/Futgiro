import { supabase } from '@/lib/supabase';
import type { PlayerPosition } from '@/types/futgiro';

export class TeamServiceError extends Error {}

const DATABASE_RAISE_CODE = 'P0001';
const toError = (error: { code?: string; message: string }, fallback: string) =>
  new TeamServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

export type TeamColor = 'green' | 'blue' | 'red' | 'yellow' | 'black' | 'white' | 'orange' | 'purple';

export const TEAM_COLORS: { value: TeamColor; label: string; dot: string }[] = [
  { value: 'green', label: 'Verde', dot: 'bg-pitch-500' },
  { value: 'blue', label: 'Azul', dot: 'bg-blue-500' },
  { value: 'red', label: 'Vermelho', dot: 'bg-red-500' },
  { value: 'yellow', label: 'Amarelo', dot: 'bg-yellow-400' },
  { value: 'black', label: 'Preto', dot: 'bg-navy-900' },
  { value: 'white', label: 'Branco', dot: 'bg-white ring-1 ring-navy-300' },
  { value: 'orange', label: 'Laranja', dot: 'bg-orange-500' },
  { value: 'purple', label: 'Roxo', dot: 'bg-purple-500' },
];

export type Team = {
  id: string;
  name: string;
  city: string;
  color: TeamColor;
  captainId: string;
  captainName: string;
  myStatus: 'invited' | 'active';
  membersCount: number;
};

export type TeamMember = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  status: 'invited' | 'active';
  isCaptain: boolean;
  positions: PlayerPosition[];
  matchesPlayed: number;
};

export type TeamSearchResult = {
  id: string;
  name: string;
  city: string;
  color: TeamColor;
  captainName: string;
  membersCount: number;
};

export type TeamChallenge = {
  id: string;
  direction: 'incoming' | 'outgoing';
  status: 'pending' | 'accepted';
  matchId: string;
  courtId: string;
  startsAt: string;
  modality: string;
  myTeamName: string;
  otherTeamName: string;
  otherCaptainName: string;
};

export type TeamInviteResult = 'convidado' | 'ja_convidado' | 'ja_no_time' | 'nao_amigo' | 'time_cheio';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call<T>(name: string, args: Row | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toError(error, fallback);
  return data as T;
}

export async function createTeam(name: string, city: string, color: TeamColor): Promise<string> {
  return call<string>('create_team', { p_name: name, p_city: city, p_color: color }, 'Não foi possível criar o time. Tente novamente.');
}

export async function fetchMyTeams(): Promise<Team[]> {
  const rows = await call<Row[]>('my_teams', undefined, 'Não foi possível carregar seus times.');
  return rows.map((r) => ({
    id: r.team_id, name: r.name, city: r.city ?? '', color: r.color, captainId: r.captain_id, captainName: r.captain_name,
    myStatus: r.my_status, membersCount: r.members_count,
  }));
}

export async function fetchTeamMembers(teamId: string): Promise<TeamMember[]> {
  const rows = await call<Row[]>('team_members_list', { p_team_id: teamId }, 'Não foi possível carregar o time.');
  return rows.map((r) => ({
    userId: r.user_id, name: r.display_name, avatarUrl: r.avatar_url, status: r.member_status, isCaptain: r.is_captain,
    positions: r.positions ?? [], matchesPlayed: r.matches_played ?? 0,
  }));
}

export async function searchTeams(query: string): Promise<TeamSearchResult[]> {
  const rows = await call<Row[]>('search_teams', { p_query: query }, 'Não foi possível buscar times.');
  return rows.map((r) => ({
    id: r.team_id, name: r.name, city: r.city ?? '', color: r.color, captainName: r.captain_name, membersCount: r.members_count,
  }));
}

export async function inviteToTeam(teamId: string, userIds: string[]): Promise<Map<string, TeamInviteResult>> {
  const rows = await call<{ user_id: string; result: TeamInviteResult }[]>(
    'invite_to_team', { p_team_id: teamId, p_user_ids: userIds }, 'Não foi possível convidar. Tente novamente.',
  );
  return new Map(rows.map((r) => [r.user_id, r.result]));
}

export async function respondTeamInvite(teamId: string, accept: boolean): Promise<void> {
  await call<null>('respond_team_invite', { p_team_id: teamId, p_accept: accept }, 'Não foi possível responder ao convite.');
}

export async function leaveTeam(teamId: string): Promise<void> {
  await call<null>('leave_team', { p_team_id: teamId }, 'Não foi possível sair do time.');
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  await call<null>('remove_team_member', { p_team_id: teamId, p_user_id: userId }, 'Não foi possível remover o jogador.');
}

export async function transferCaptain(teamId: string, userId: string): Promise<void> {
  await call<null>('transfer_team_captain', { p_team_id: teamId, p_user_id: userId }, 'Não foi possível passar a capitania.');
}

export async function disbandTeam(teamId: string): Promise<void> {
  await call<null>('disband_team', { p_team_id: teamId }, 'Não foi possível desfazer o time.');
}

export async function inviteTeamToMatch(matchId: string, teamId: string): Promise<Map<string, string>> {
  const rows = await call<{ user_id: string; result: string }[]>(
    'invite_team_to_match', { p_match_id: matchId, p_team_id: teamId }, 'Não foi possível chamar o time.',
  );
  return new Map(rows.map((r) => [r.user_id, r.result]));
}

export async function challengeTeam(matchId: string, myTeamId: string, otherTeamId: string): Promise<void> {
  await call<null>('challenge_team', { p_match_id: matchId, p_my_team: myTeamId, p_other_team: otherTeamId }, 'Não foi possível enviar o desafio.');
}

export async function fetchTeamChallenges(): Promise<TeamChallenge[]> {
  const rows = await call<Row[]>('list_team_challenges', undefined, 'Não foi possível carregar os desafios.');
  return rows.map((r) => ({
    id: r.challenge_id, direction: r.direction, status: r.status, matchId: r.match_id, courtId: r.court_id, startsAt: r.starts_at,
    modality: r.modality, myTeamName: r.my_team_name, otherTeamName: r.other_team_name, otherCaptainName: r.other_captain_name,
  }));
}

export async function respondTeamChallenge(challengeId: string, accept: boolean): Promise<void> {
  await call<null>('respond_team_challenge', { p_challenge_id: challengeId, p_accept: accept }, 'Não foi possível responder ao desafio.');
}

export type LineupRole = 'gk' | 'field' | 'bench';

export type LineupPlayer = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  isCaptain: boolean;
  role: LineupRole;
  x: number | null;
  y: number | null;
  positions: PlayerPosition[];
  goals: number;
  assists: number;
  saves: number;
  points: number;
  rank: number | null;
  matchesPlayed: number;
};

export type TeamLineup = { formation: string; players: LineupPlayer[] };

export async function fetchTeamLineup(teamId: string): Promise<TeamLineup> {
  const rows = await call<Row[] | null>('team_lineup', { p_team_id: teamId }, 'Não foi possível carregar a escalação.');
  const list = rows ?? [];
  return {
    formation: list[0]?.formation ?? '2-2-1',
    players: list.map((r) => ({
      userId: r.user_id,
      name: r.display_name,
      avatarUrl: r.avatar_url,
      isCaptain: Boolean(r.is_captain),
      role: r.lineup_role,
      x: r.pos_x === null || r.pos_x === undefined ? null : Number(r.pos_x),
      y: r.pos_y === null || r.pos_y === undefined ? null : Number(r.pos_y),
      positions: r.positions ?? [],
      goals: r.goals ?? 0,
      assists: r.assists ?? 0,
      saves: r.saves ?? 0,
      points: r.points ?? 0,
      rank: r.rank_position ?? null,
      matchesPlayed: r.matches_played ?? 0,
    })),
  };
}

export async function saveTeamLineup(teamId: string, formation: string, players: LineupPlayer[]): Promise<void> {
  await call(
    'save_team_lineup',
    { p_team_id: teamId, p_formation: formation, p_players: players.map((p) => ({ user_id: p.userId, role: p.role, x: p.x, y: p.y })) },
    'Não foi possível salvar a escalação.',
  );
}
