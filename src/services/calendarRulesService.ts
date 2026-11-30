import { supabase } from '@/lib/supabase';
import type { Holiday, HolidayDecision, RecurringBooking } from '@/types/futgiro';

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

export type RecurringInput = {
  courtId: string;
  weekday: number;
  startTime: string;
  adminEmail: string;
  modality: string;
  totalSpots: number;
  isPublic: boolean;
};

export async function createRecurringBooking(input: RecurringInput): Promise<void> {
  const { error } = await supabase.rpc('create_recurring_booking', {
    p_court_id: input.courtId,
    p_weekday: input.weekday,
    p_start_time: input.startTime,
    p_admin_email: input.adminEmail,
    p_modality: input.modality,
    p_total_spots: input.totalSpots,
    p_is_public: input.isPublic,
  });
  if (error) throw toError(error.code, error.message, 'Não foi possível cadastrar o horário fixo.');
}

export async function endRecurringBooking(id: string): Promise<void> {
  const { error } = await supabase.rpc('end_recurring_booking', { p_id: id });
  if (error) throw toError(error.code, error.message, 'Não foi possível encerrar o horário fixo.');
}

export async function fetchRecurringBookings(courtId: string): Promise<RecurringBooking[]> {
  const { data, error } = await supabase.rpc('list_recurring_bookings', { p_court_id: courtId });
  if (error) throw new RulesServiceError('Não foi possível carregar os horários fixos.');
  return (
    data as {
      id: string; court_id: string; weekday: number; start_time: string; admin_id: string;
      admin_name: string; modality: string; total_spots: number; is_public: boolean;
    }[]
  ).map((row) => ({
    id: row.id,
    courtId: row.court_id,
    weekday: row.weekday,
    startTime: row.start_time,
    adminId: row.admin_id,
    adminName: row.admin_name,
    modality: row.modality,
    totalSpots: row.total_spots,
    isPublic: row.is_public,
  }));
}

// Creates the next weeks of fixed matches and asks holiday questions. Safe to call repeatedly.
export async function runScheduledTasks(): Promise<number> {
  const { data, error } = await supabase.rpc('run_scheduled_tasks');
  if (error) return 0;
  return Number(data ?? 0);
}
