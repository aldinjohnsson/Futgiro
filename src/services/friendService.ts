import { supabase } from '@/lib/supabase';
import type { DominantFoot, PlayerPosition } from '@/types/futgiro';

export class FriendServiceError extends Error {}

export type FriendRelation = 'none' | 'friend' | 'outgoing' | 'incoming';

export type Person = {
  id: string;
  name: string;
  avatarUrl: string | null;
  age: number | null;
  neighborhood: string;
  city: string;
  state: string;
  dominantFoot: DominantFoot | '';
  positions: PlayerPosition[];
  matchesPlayed: number;
  relation: FriendRelation;
  friendshipId: string | null;
};

export type PersonStats = {
  matchesPlayed: number;
  goalkeeperMatches: number;
  upcomingMatches: number;
  sharedMatches: number;
};

export type InviteResult = 'convidado' | 'ja_convidado' | 'ja_na_partida' | 'ocupado' | 'nao_permitido' | 'partida_indisponivel';

type PersonRow = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  age: number | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  dominant_foot: DominantFoot | null;
  positions: PlayerPosition[] | null;
  matches_played: number | null;
  relation: FriendRelation;
  friendship_id: string | null;
};

const DATABASE_RAISE_CODE = 'P0001';

const toError = (error: { code?: string; message: string }, fallback: string) =>
  new FriendServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

const mapPerson = (row: PersonRow): Person => ({
  id: row.id,
  name: row.display_name,
  avatarUrl: row.avatar_url,
  age: row.age,
  neighborhood: row.neighborhood ?? '',
  city: row.city ?? '',
  state: row.state ?? '',
  dominantFoot: row.dominant_foot ?? '',
  positions: row.positions ?? [],
  matchesPlayed: row.matches_played ?? 0,
  relation: row.relation,
  friendshipId: row.friendship_id,
});

export async function searchPeople(query: string): Promise<Person[]> {
  const { data, error } = await supabase.rpc('search_people', { p_query: query });
  if (error) throw toError(error, 'Não foi possível buscar pessoas. Tente novamente.');
  return (data as PersonRow[]).map(mapPerson);
}

export async function fetchFriendships(): Promise<Person[]> {
  const { data, error } = await supabase.rpc('list_friendships');
  if (error) throw new FriendServiceError('Não foi possível carregar seus amigos.');
  return (data as PersonRow[]).map(mapPerson);
}

export async function sendFriendRequest(userId: string): Promise<void> {
  const { error } = await supabase.rpc('send_friend_request', { p_user_id: userId });
  if (error) throw toError(error, 'Não foi possível enviar o pedido. Tente novamente.');
}

export async function respondFriendRequest(friendshipId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_friend_request', { p_id: friendshipId, p_accept: accept });
  if (error) throw toError(error, 'Não foi possível responder ao pedido. Tente novamente.');
}

export async function removeFriend(userId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_friend', { p_user_id: userId });
  if (error) throw toError(error, 'Não foi possível remover. Tente novamente.');
}

export async function fetchPersonStats(userId: string): Promise<PersonStats> {
  const { data, error } = await supabase.rpc('person_stats', { p_user_id: userId });
  if (error) throw new FriendServiceError('Não foi possível carregar as estatísticas.');
  const row = (data as Record<string, number | null>[])[0] ?? {};
  return {
    matchesPlayed: row.matches_played ?? 0,
    goalkeeperMatches: row.goalkeeper_matches ?? 0,
    upcomingMatches: row.upcoming_matches ?? 0,
    sharedMatches: row.shared_matches ?? 0,
  };
}

export async function inviteToMatch(matchId: string, userIds: string[]): Promise<Map<string, InviteResult>> {
  const { data, error } = await supabase.rpc('invite_to_match', { p_match_id: matchId, p_user_ids: userIds });
  if (error) throw toError(error, 'Não foi possível enviar os convites. Tente novamente.');
  return new Map((data as { user_id: string; result: InviteResult }[]).map((row) => [row.user_id, row.result]));
}

export async function fetchMatchInvitees(matchId: string): Promise<Map<string, 'pending' | 'accepted' | 'declined'>> {
  const { data, error } = await supabase.rpc('match_invitees', { p_match_id: matchId });
  if (error) throw new FriendServiceError('Não foi possível carregar os convites.');
  return new Map((data as { invitee_id: string; status: 'pending' | 'accepted' | 'declined' }[]).map((row) => [row.invitee_id, row.status]));
}

export async function setRecurringRoster(recurringId: string, userId: string, inRoster: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_recurring_roster', { p_recurring_id: recurringId, p_user_id: userId, p_in: inRoster });
  if (error) throw toError(error, 'Não foi possível atualizar o elenco fixo. Tente novamente.');
}

export async function fetchRecurringRoster(recurringId: string): Promise<Set<string>> {
  const { data, error } = await supabase.rpc('list_recurring_roster', { p_recurring_id: recurringId });
  if (error) throw new FriendServiceError('Não foi possível carregar o elenco fixo.');
  return new Set((data as { user_id: string }[]).map((row) => row.user_id));
}
