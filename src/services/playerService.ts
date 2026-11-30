import { supabase } from '@/lib/supabase';
import type {
  AvailablePlayer,
  DominantFoot,
  InvitationStatus,
  MatchInvitation,
  PlayerPosition,
  SentInvitation,
} from '@/types/futgiro';

export class PlayerServiceError extends Error {}

type PlayerRow = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  age: number | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  dominant_foot: DominantFoot | null;
  positions: PlayerPosition[] | null;
  available_from: string;
  available_until: string;
  invitation_status: string | null;
  matches_played: number | null;
};

type InvitationRow = {
  id: string;
  match_id: string;
  court_id: string;
  modality: string;
  starts_at: string;
  requires_payment: boolean;
  inviter_name: string;
  as_goalkeeper: boolean;
  status: InvitationStatus;
  responded_at: string | null;
};

type SentInvitationRow = {
  id: string;
  match_id: string;
  court_id: string;
  modality: string;
  starts_at: string;
  invitee_name: string;
  as_goalkeeper: boolean;
  status: InvitationStatus;
  created_at: string;
  responded_at: string | null;
  seen: boolean;
};

export type PlayerFilters = {
  city: string;
  position: PlayerPosition | '';
  matchId: string;
};

const DATABASE_RAISE_CODE = 'P0001';

// Rule messages raised by the database are written in Portuguese and safe to show.
const toServiceError = (error: { code?: string; message: string }, fallback: string) =>
  new PlayerServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

export async function fetchAvailablePlayers(filters: PlayerFilters): Promise<AvailablePlayer[]> {
  const { data, error } = await supabase.rpc('search_available_players', {
    p_city: filters.city.trim() || null,
    p_position: filters.position || null,
    p_match_id: filters.matchId || null,
  });
  if (error) throw new PlayerServiceError('Não foi possível carregar os jogadores. Tente novamente.');
  return (data as PlayerRow[]).map((row) => ({
    id: row.id,
    name: row.display_name,
    avatarUrl: row.avatar_url,
    age: row.age,
    neighborhood: row.neighborhood ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    dominantFoot: row.dominant_foot ?? '',
    positions: row.positions ?? [],
    availableFrom: row.available_from,
    availableUntil: row.available_until,
    invitationPending: row.invitation_status === 'pending',
    matchesPlayed: row.matches_played ?? 0,
  }));
}

export async function invitePlayer(matchId: string, playerId: string, asGoalkeeper: boolean): Promise<void> {
  const { error } = await supabase.rpc('invite_player', {
    p_match_id: matchId,
    p_player_id: playerId,
    p_goalkeeper: asGoalkeeper,
  });
  if (error) throw toServiceError(error, 'Não foi possível enviar o convite. Tente novamente.');
}

export async function fetchReceivedInvitations(): Promise<MatchInvitation[]> {
  const { data, error } = await supabase.rpc('my_received_invitations');
  if (error) throw new PlayerServiceError('Não foi possível carregar seus convites.');
  return (data as InvitationRow[]).map((row) => ({
    id: row.id,
    status: row.status,
    respondedAt: row.responded_at,
    matchId: row.match_id,
    courtId: row.court_id,
    modality: row.modality,
    startsAt: row.starts_at,
    requiresPayment: row.requires_payment,
    inviterName: row.inviter_name,
    asGoalkeeper: row.as_goalkeeper,
  }));
}

export async function fetchSentInvitations(): Promise<SentInvitation[]> {
  const { data, error } = await supabase.rpc('my_sent_invitations');
  if (error) throw new PlayerServiceError('Não foi possível carregar os convites enviados.');
  return (data as SentInvitationRow[]).map((row) => ({
    id: row.id,
    matchId: row.match_id,
    courtId: row.court_id,
    modality: row.modality,
    startsAt: row.starts_at,
    inviteeName: row.invitee_name,
    asGoalkeeper: row.as_goalkeeper,
    status: row.status,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
    seen: row.seen,
  }));
}

export async function cancelInvitation(invitationId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_invitation', { p_invitation_id: invitationId });
  if (error) throw toServiceError(error, 'Não foi possível cancelar o convite. Tente novamente.');
}

export async function markResponsesSeen(): Promise<void> {
  await supabase.rpc('mark_responses_seen');
}

export async function respondToInvitation(invitationId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_to_invitation', {
    p_invitation_id: invitationId,
    p_accept: accept,
  });
  if (error) throw toServiceError(error, 'Não foi possível responder ao convite. Tente novamente.');
}