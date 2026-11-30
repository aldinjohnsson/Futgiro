import { supabase } from '@/lib/supabase';
import type {
  DominantFoot,
  JoinRequestForReview,
  JoinRequestStatus,
  MyJoinRequest,
  PlayerPosition,
} from '@/types/futgiro';

export class JoinRequestServiceError extends Error {}

type ReviewRow = {
  id: string;
  match_id: string;
  court_id: string;
  modality: string;
  starts_at: string;
  requester_id: string;
  requester_name: string;
  avatar_url: string | null;
  age: number | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  dominant_foot: DominantFoot | null;
  positions: PlayerPosition[] | null;
  matches_played: number | null;
  as_goalkeeper: boolean;
  message: string | null;
  status: JoinRequestStatus;
  created_at: string;
  responded_at: string | null;
};

type MineRow = {
  id: string;
  match_id: string;
  court_id: string;
  modality: string;
  starts_at: string;
  as_goalkeeper: boolean;
  status: JoinRequestStatus;
  created_at: string;
  responded_at: string | null;
  seen: boolean;
};

const DATABASE_RAISE_CODE = 'P0001';

// Rule messages raised by the database are written in Portuguese and safe to show.
const toServiceError = (error: { code?: string; message: string }, fallback: string) =>
  new JoinRequestServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

export async function requestToJoin(matchId: string, asGoalkeeper: boolean, message: string): Promise<void> {
  const { error } = await supabase.rpc('request_to_join', {
    p_match_id: matchId,
    p_goalkeeper: asGoalkeeper,
    p_message: message.trim() || null,
  });
  if (error) throw toServiceError(error, 'Não foi possível enviar o pedido. Tente novamente.');
}

export async function cancelJoinRequest(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_join_request', { p_request_id: requestId });
  if (error) throw toServiceError(error, 'Não foi possível cancelar o pedido. Tente novamente.');
}

export async function respondToJoinRequest(requestId: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('respond_to_join_request', { p_request_id: requestId, p_accept: accept });
  if (error) throw toServiceError(error, 'Não foi possível responder ao pedido. Tente novamente.');
}

export async function fetchRequestsToReview(): Promise<JoinRequestForReview[]> {
  const { data, error } = await supabase.rpc('requests_to_review');
  if (error) throw new JoinRequestServiceError('Não foi possível carregar os pedidos.');
  return (data as ReviewRow[]).map((row) => ({
    id: row.id,
    matchId: row.match_id,
    courtId: row.court_id,
    modality: row.modality,
    startsAt: row.starts_at,
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    avatarUrl: row.avatar_url,
    age: row.age,
    neighborhood: row.neighborhood ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    dominantFoot: row.dominant_foot ?? '',
    positions: row.positions ?? [],
    matchesPlayed: row.matches_played ?? 0,
    asGoalkeeper: row.as_goalkeeper,
    message: row.message ?? '',
    status: row.status,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
  }));
}

export async function fetchMyJoinRequests(): Promise<MyJoinRequest[]> {
  const { data, error } = await supabase.rpc('my_join_requests');
  if (error) throw new JoinRequestServiceError('Não foi possível carregar seus pedidos.');
  return (data as MineRow[]).map((row) => ({
    id: row.id,
    matchId: row.match_id,
    courtId: row.court_id,
    modality: row.modality,
    startsAt: row.starts_at,
    asGoalkeeper: row.as_goalkeeper,
    status: row.status,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
    seen: row.seen,
  }));
}

export async function markJoinResponsesSeen(): Promise<void> {
  await supabase.rpc('mark_join_responses_seen');
}
