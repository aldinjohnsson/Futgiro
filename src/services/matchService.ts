import { supabase } from '@/lib/supabase';
import type { BookingStatus, Match, MatchPlayer, PlayerPosition } from '@/types/futgiro';

const MATCH_COLUMNS =
  'id, owner_id, court_id, modality, starts_at, total_spots, goalkeeper_spots, requires_payment, price_normal, organizer_name, payment_released_at, is_public, booking_status, booking_reason, recurring_id, championship_name, match_players(id, user_id, player_name, is_goalkeeper, position, is_exempt, team_number, is_paid)';

type PlayerRow = {
  id: string;
  user_id: string | null;
  player_name: string;
  is_goalkeeper: boolean;
  position: PlayerPosition | null;
  is_exempt: boolean;
  team_number: number | null;
  is_paid: boolean;
};

type MatchRow = {
  id: string;
  owner_id: string | null;
  court_id: string;
  modality: string;
  starts_at: string;
  total_spots: number;
  goalkeeper_spots: number;
  requires_payment: boolean;
  price_normal: number | string | null;
  organizer_name: string;
  payment_released_at: string | null;
  is_public: boolean;
  booking_status: BookingStatus;
  booking_reason: string | null;
  recurring_id: string | null;
  championship_name: string | null;
  match_players: PlayerRow[];
};

export type MatchInput = {
  courtId: string;
  modality: string;
  startsAt: string;
  totalSpots: number;
  priceTotal: number | null;
  organizerName: string;
  isPublic: boolean;
};

export class MatchServiceError extends Error {}

const toNumberOrNull = (value: number | string | null) => (value === null ? null : Number(value));

const mapPlayer = (row: PlayerRow): MatchPlayer => ({
  id: row.id,
  userId: row.user_id,
  name: row.player_name,
  isGoalkeeper: row.is_goalkeeper,
  position: row.position,
  isExempt: row.is_exempt,
  teamNumber: row.team_number,
  isPaid: row.is_paid,
});

const mapMatch = (row: MatchRow): Match => ({
  id: row.id,
  ownerId: row.owner_id,
  modality: row.modality,
  startsAt: row.starts_at,
  courtId: row.court_id,
  totalSpots: row.total_spots,
  goalkeeperSpots: row.goalkeeper_spots,
  requiresPayment: row.requires_payment,
  priceTotal: toNumberOrNull(row.price_normal),
  organizer: row.organizer_name,
  paymentReleased: row.payment_released_at !== null,
  isPublic: row.is_public,
  bookingStatus: row.booking_status,
  bookingReason: row.booking_reason,
  recurringId: row.recurring_id,
  championshipName: row.championship_name,
  players: row.match_players.map(mapPlayer).sort((a, b) => a.name.localeCompare(b.name)),
});

const DATABASE_RAISE_CODE = 'P0001';
const UNIQUE_VIOLATION_CODE = '23505';

// Database rule messages are written in Portuguese and safe to show to the user.
const toServiceError = (code: string | undefined, message: string, fallback: string) =>
  new MatchServiceError(code === DATABASE_RAISE_CODE ? message : fallback);

export async function fetchMatches(): Promise<Match[]> {
  const { data, error } = await supabase
    .from('matches')
    .select(MATCH_COLUMNS)
    .order('starts_at');
  if (error) throw new MatchServiceError('Não foi possível carregar as partidas.');
  return (data as MatchRow[]).map(mapMatch);
}

// Returns the id of the new match. On someone else's court it starts as pending until the court owner approves.
export async function createMatch(input: MatchInput): Promise<string> {
  const { data, error } = await supabase
    .from('matches')
    .insert({
    court_id: input.courtId,
    modality: input.modality,
    starts_at: input.startsAt,
    total_spots: input.totalSpots,
    // The number of goalkeepers is decided at game time, so any player may be one.
    goalkeeper_spots: input.totalSpots,
    requires_payment: input.priceTotal !== null,
    price_normal: input.priceTotal,
    organizer_name: input.organizerName,
    is_public: input.isPublic,
  })
    .select('id')
    .single();
  if (error?.code === UNIQUE_VIOLATION_CODE) {
    throw new MatchServiceError('Este horário acabou de ser reservado. Escolha outro horário.');
  }
  if (error || !data) throw toServiceError(error?.code, error?.message ?? '', 'Não foi possível criar a partida.');
  return (data as { id: string }).id;
}

// Court owner answers a booking request.
export async function decideBooking(matchId: string, approve: boolean, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('decide_booking', {
    p_match_id: matchId,
    p_approve: approve,
    p_reason: reason?.trim() || null,
  });
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível responder ao pedido. Tente novamente.');
}

// Court owner (or match owner) reminds a player who has not paid.
export async function chargePlayer(matchPlayerId: string): Promise<void> {
  const { error } = await supabase.rpc('charge_player', { p_match_player_id: matchPlayerId });
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível cobrar o jogador. Tente novamente.');
}

// Deletes the match. Its players and invitations go with it, and the time is free again.
export async function deleteMatch(matchId: string): Promise<void> {
  const { data, error } = await supabase.from('matches').delete().eq('id', matchId).select('id');
  if (error) throw new MatchServiceError('Não foi possível apagar a partida. Tente novamente.');
  // A permission rule can hide the row instead of failing, so an empty answer means nothing was deleted.
  if (!data || data.length === 0) {
    throw new MatchServiceError('Você não tem permissão para apagar esta partida, ou ela já foi apagada.');
  }
}

export async function setMatchPublic(matchId: string, isPublic: boolean): Promise<void> {
  const { data, error } = await supabase.from('matches').update({ is_public: isPublic }).eq('id', matchId).select('id');
  if (error || !data || data.length === 0) {
    throw new MatchServiceError('Não foi possível alterar a visibilidade da partida.');
  }
}

export async function setPaymentReleased(matchId: string, released: boolean): Promise<void> {
  const { error } = await supabase
    .from('matches')
    .update({ payment_released_at: released ? new Date().toISOString() : null })
    .eq('id', matchId);
  if (error) throw new MatchServiceError('Não foi possível atualizar a liberação do pagamento.');
}

export async function addMatchPlayer(
  matchId: string,
  name: string,
  position: PlayerPosition,
  isExempt: boolean,
): Promise<void> {
  const { error } = await supabase.from('match_players').insert({
    match_id: matchId,
    player_name: name,
    position,
    is_goalkeeper: position === 'goalkeeper',
    is_exempt: isExempt && position !== 'goalkeeper',
  });
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível adicionar o jogador.');
}

export async function setPlayerPosition(playerId: string, position: PlayerPosition): Promise<void> {
  const { error } = await supabase
    .from('match_players')
    .update({ position, is_goalkeeper: position === 'goalkeeper' })
    .eq('id', playerId);
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível mudar a posição do jogador.');
}

// The organizer puts themselves in the match with their own profile.
export async function joinOwnMatch(matchId: string): Promise<void> {
  const { error } = await supabase.rpc('join_own_match', { p_match_id: matchId });
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível te colocar na partida.');
}

export async function leaveOwnMatch(matchId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_own_match', { p_match_id: matchId });
  if (error) throw toServiceError(error.code, error.message, 'Não foi possível te tirar da partida.');
}

export async function setPlayerExempt(playerId: string, isExempt: boolean): Promise<void> {
  const { error } = await supabase.from('match_players').update({ is_exempt: isExempt }).eq('id', playerId);
  if (error) throw new MatchServiceError('Não foi possível atualizar a isenção do jogador.');
}

export async function removeMatchPlayer(playerId: string): Promise<void> {
  const { error } = await supabase.from('match_players').delete().eq('id', playerId);
  if (error) throw new MatchServiceError('Não foi possível remover o jogador.');
}

export async function setPlayerPaid(playerId: string, isPaid: boolean): Promise<void> {
  const { error } = await supabase.from('match_players').update({ is_paid: isPaid }).eq('id', playerId);
  if (error) throw new MatchServiceError('Não foi possível atualizar o pagamento do jogador.');
}

export async function saveTeamAssignments(assignments: Map<string, number>): Promise<void> {
  const results = await Promise.all(
    Array.from(assignments, ([playerId, teamNumber]) =>
      supabase.from('match_players').update({ team_number: teamNumber }).eq('id', playerId),
    ),
  );
  if (results.some((result) => result.error)) {
    throw new MatchServiceError('Não foi possível salvar os times. Tente sortear novamente.');
  }
}
