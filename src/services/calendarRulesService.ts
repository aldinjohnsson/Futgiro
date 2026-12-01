import { supabase } from '@/lib/supabase';
import type { Holiday, HolidayDecision, RecurringBooking, RecurringRequest, RecurringRequestStatus } from '@/types/futgiro';

export class RulesServiceError extends Error {}

const DATABASE_RAISE_CODE = 'P0001';
const toError = (code: string | undefined, message: string, fallback: string) =>
  new RulesServiceError(code === DATABASE_RAISE_CODE ? message : fallback);

const toIso = (date: Date) => date.toISOString().slice(0, 10);

// Holidays from yesterday to about 14 months ahead.
export async function fetchHolidays(): Promise<Holiday[]> {
  const from = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const to = new Date(Date.now() + 430 * 24 * 60 * 60 * 1000);
  const { data, error } = await supabase.rpc('list_holidays', { p_from: toIso(from), p_to: toIso(to) });
  if (error) throw new RulesServiceError('Não foi possível carregar os feriados.');
  return (data as { holiday_date: string; name: string }[]).map((row) => ({ date: row.holiday_date, name: row.name }));
}

export async function fetchHolidayDecisions(): Promise<HolidayDecision[]> {
  const { data, error } = await supabase
    .from('court_holiday_decisions')
    .select('court_id, holiday_date, is_open, open_times')
    .gte('holiday_date', toIso(new Date(Date.now() - 24 * 60 * 60 * 1000)));
  if (error) throw new RulesServiceError('Não foi possível carregar os feriados das quadras.');
  return (data as { court_id: string; holiday_date: string; is_open: boolean; open_times: string[] | null }[]).map(
    (row) => ({ courtId: row.court_id, date: row.holiday_date, isOpen: row.is_open, times: row.open_times }),
  );
}

export async function decideHoliday(courtId: string, date: string, isOpen: boolean, times: string[]): Promise<void> {
  const { error } = await supabase.rpc('decide_holiday', {
    p_court_id: courtId,
    p_date: date,
    p_open: isOpen,
    p_times: isOpen ? times : null,
  });
  if (error) throw toError(error.code, error.message, 'Não foi possível salvar a resposta. Tente novamente.');
}

export type RecurringTerm = { version: string; body: string };

export async function fetchRecurringTerm(): Promise<RecurringTerm> {
  const { data, error } = await supabase.rpc('get_recurring_term');
  const row = (data as { version: string; body: string }[] | null)?.[0];
  if (error || !row) throw new RulesServiceError('Não foi possível carregar o termo. Tente novamente.');
  return { version: row.version, body: row.body };
}

// The match creator signs the terms (accepted + full name) and asks the court to make the time fixed.
export async function requestRecurring(matchId: string, signedName: string): Promise<void> {
  const { error } = await supabase.rpc('request_recurring', {
    p_match_id: matchId,
    p_signed_name: signedName,
    p_accepted: true,
  });
  if (error) throw toError(error.code, error.message, 'Não foi possível enviar o pedido. Tente novamente.');
}

export async function cancelRecurringRequest(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_recurring_request', { p_request_id: requestId });
  if (error) throw toError(error.code, error.message, 'Não foi possível cancelar o pedido.');
}

export async function decideRecurring(requestId: string, approve: boolean, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('decide_recurring', {
    p_request_id: requestId,
    p_approve: approve,
    p_reason: reason?.trim() || null,
  });
  if (error) throw toError(error.code, error.message, 'Não foi possível responder ao pedido. Tente novamente.');
}

export async function fetchRecurringRequests(): Promise<RecurringRequest[]> {
  const { data, error } = await supabase.rpc('list_recurring_requests');
  if (error) throw new RulesServiceError('Não foi possível carregar os pedidos de horário fixo.');
  return (
    data as {
      id: string; match_id: string | null; court_id: string; court_name: string; weekday: number; start_time: string;
      requester_id: string | null; requester_name: string; modality: string; total_spots: number; is_public: boolean;
      status: RecurringRequestStatus; signed_name: string; signed_at: string; decided_at: string | null;
      decision_reason: string | null; term_version: string; created_at: string;
    }[]
  ).map((row) => ({
    id: row.id,
    matchId: row.match_id,
    courtId: row.court_id,
    courtName: row.court_name,
    weekday: row.weekday,
    startTime: row.start_time,
    requesterId: row.requester_id,
    requesterName: row.requester_name,
    modality: row.modality,
    totalSpots: row.total_spots,
    isPublic: row.is_public,
    status: row.status,
    signedName: row.signed_name,
    signedAt: row.signed_at,
    decidedAt: row.decided_at,
    decisionReason: row.decision_reason,
    termVersion: row.term_version,
  }));
}

export async function endRecurringBooking(id: string): Promise<void> {
  const { error } = await supabase.rpc('end_recurring_booking', { p_id: id });
  if (error) throw toError(error.code, error.message, 'Não foi possível encerrar o horário fixo.');
}

type RecurringRow = {
  id: string; court_id: string; court_name: string; weekday: number; start_time: string; admin_id: string;
  admin_name: string; modality: string; total_spots: number; is_public: boolean;
  cancel_requested_at: string | null; cancel_reason: string | null;
};

const mapRecurring = (row: RecurringRow): RecurringBooking => ({
  id: row.id,
  courtId: row.court_id,
  courtName: row.court_name,
  weekday: row.weekday,
  startTime: row.start_time,
  adminId: row.admin_id,
  adminName: row.admin_name,
  modality: row.modality,
  totalSpots: row.total_spots,
  isPublic: row.is_public,
  cancelRequestedAt: row.cancel_requested_at,
  cancelReason: row.cancel_reason,
});

// Fixed times of one court, for its owner.
export async function fetchRecurringBookings(courtId: string): Promise<RecurringBooking[]> {
  const { data, error } = await supabase.rpc('list_recurring_bookings', { p_court_id: courtId });
  if (error) throw new RulesServiceError('Não foi possível carregar os horários fixos.');
  return (data as RecurringRow[]).map(mapRecurring);
}

// Fixed times the signed-in account administers.
export async function fetchMyRecurring(): Promise<RecurringBooking[]> {
  const { data, error } = await supabase.rpc('list_my_recurring');
  if (error) throw new RulesServiceError('Não foi possível carregar seus horários fixos.');
  return (data as RecurringRow[]).map(mapRecurring);
}

export async function requestRecurringCancel(id: string, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('request_recurring_cancel', { p_id: id, p_reason: reason?.trim() || null });
  if (error) throw toError(error.code, error.message, 'Não foi possível pedir o cancelamento. Tente novamente.');
}

export async function decideRecurringCancel(id: string, approve: boolean, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('decide_recurring_cancel', {
    p_id: id,
    p_approve: approve,
    p_reason: reason?.trim() || null,
  });
  if (error) throw toError(error.code, error.message, 'Não foi possível responder ao pedido. Tente novamente.');
}

// Creates the next weeks of fixed matches and asks holiday questions. Safe to call repeatedly.
export async function runScheduledTasks(): Promise<number> {
  const { data, error } = await supabase.rpc('run_scheduled_tasks');
  if (error) return 0;
  return Number(data ?? 0);
}

// Court/day/time combinations held by a fixed weekly booking (keys like "court|4|20:00").
export async function fetchFixedSlots(): Promise<string[]> {
  const { data, error } = await supabase.rpc('list_fixed_slots');
  if (error) throw new RulesServiceError('Não foi possível carregar os horários fixos.');
  return (data as { court_id: string; weekday: number; start_time: string }[]).map(
    (row) => `${row.court_id}|${row.weekday}|${row.start_time}`,
  );
}