import { useMemo, useState } from 'react';
import { BellRing, CalendarPlus, Check, ChevronLeft, ChevronRight, Loader2, Settings2, X } from 'lucide-react';
import { WEEKDAY_NAMES, WEEKDAY_SHORT_NAMES, formatTime, getMatchPricing } from '@/lib/format';
import CourtRulesPanel from '@/components/court/CourtRulesPanel';
import { isFixedSlot, type CalendarRules } from '@/lib/calendarRules';
import { decideBooking, MatchServiceError } from '@/services/matchService';
import { buildStartsAt, getWeekdayOfDate } from '@/lib/matchSlots';
import type { Court, Holiday, Match } from '@/types/futgiro';

type SchedulePageProps = {
  userId: string | null;
  courts: Court[];
  matches: Match[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onManageMatch: (match: Match) => void;
  onManageSlots: (court: Court) => void;
  onCreateCourt: () => void;
  onBookingDecided: (approved: boolean) => void;
  holidays: Holiday[];
  rules: CalendarRules;
  onRulesChanged: () => void;
};

type SlotStatus = 'fixed' | 'pending' | 'vacant' | 'booked' | 'live' | 'done' | 'noShow' | 'missed';

type SlotRow = {
  key: string;
  time: string;
  startsAt: number;
  match: Match | undefined;
  status: SlotStatus;
};

const TIME_ZONE = 'America/Sao_Paulo';
const HOUR_MS = 60 * 60 * 1000;
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });

const toSaoPauloDate = (value: Date | string | number) => dateFormatter.format(new Date(value));

const addDays = (date: string, amount: number) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
};

const startOfWeek = (date: string) => addDays(date, -getWeekdayOfDate(date));

const STATUS_STYLES: Record<SlotStatus, { label: string; className: string }> = {
  fixed: { label: 'Horário fixo', className: 'bg-violet-50 text-violet-800 ring-violet-100' },
  pending: { label: 'Aguardando aprovação', className: 'bg-amber-100 text-amber-900 ring-amber-200' },
  vacant: { label: 'Vago', className: 'bg-pitch-50 text-pitch-800 ring-pitch-200' },
  booked: { label: 'Reservado', className: 'bg-sky-50 text-sky-800 ring-sky-100' },
  live: { label: 'Em andamento', className: 'bg-amber-50 text-amber-800 ring-amber-100' },
  done: { label: 'Realizada', className: 'bg-navy-900 text-white ring-navy-900' },
  noShow: { label: 'Encerrada sem jogadores', className: 'bg-navy-50 text-navy-600 ring-navy-100' },
  missed: { label: 'Passou sem partida', className: 'bg-navy-50 text-navy-400 ring-navy-100' },
};

function getStatus(match: Match | undefined, startsAt: number, now: number): SlotStatus {
  if (match) {
    if (match.bookingStatus === 'pending') return now >= startsAt ? 'missed' : 'pending';
    if (now >= startsAt + HOUR_MS) return match.players.length > 0 ? 'done' : 'noShow';
    return now >= startsAt ? 'live' : 'booked';
  }
  return now >= startsAt ? 'missed' : 'vacant';
}

// Every time of the court on that day: the weekly slots plus any match outside the slots.
function buildRows(court: Court, date: string, matches: Match[], now: number, rules: CalendarRules): SlotRow[] {
  const weekday = getWeekdayOfDate(date);
  const dayMatches = matches.filter((match) => match.courtId === court.id && match.bookingStatus !== 'rejected' && toSaoPauloDate(match.startsAt) === date);
  const used = new Set<string>();
  const rows: SlotRow[] = [];

  for (const slot of court.slots.filter((item) => item.weekday === weekday)) {
    const startsAt = new Date(buildStartsAt(date, slot.startTime)).getTime();
    const match = dayMatches.find((item) => new Date(item.startsAt).getTime() === startsAt);
    if (match) used.add(match.id);
    // A fixed time belongs to someone every week, even on dates whose match was not created yet.
    const status: SlotStatus = !match && startsAt > now && isFixedSlot(court, date, slot.startTime, rules) ? 'fixed' : getStatus(match, startsAt, now);
    rows.push({ key: `${date}|${slot.startTime}`, time: slot.startTime, startsAt, match, status });
  }
  for (const match of dayMatches.filter((item) => !used.has(item.id))) {
    const startsAt = new Date(match.startsAt).getTime();
    rows.push({ key: `match|${match.id}`, time: formatTime(match.startsAt), startsAt, match, status: getStatus(match, startsAt, now) });
  }
  return rows.sort((a, b) => a.startsAt - b.startsAt);
}

export default function SchedulePage({
  userId,
  courts,
  matches,
  isLoading,
  error,
  onRetry,
  onManageMatch,
  onManageSlots,
  onCreateCourt,
  onBookingDecided,
  holidays,
  rules,
  onRulesChanged,
}: SchedulePageProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const ownCourts = useMemo(() => courts.filter((court) => court.ownerId === userId), [courts, userId]);
  const today = toSaoPauloDate(Date.now());
  const [courtId, setCourtId] = useState('');
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today));
  const [selectedDate, setSelectedDate] = useState(today);

  const court = ownCourts.find((item) => item.id === courtId) ?? ownCourts[0];
  const now = Date.now();
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

  const weekSummary = useMemo(() => {
    const summary: Record<SlotStatus, number> = { fixed: 0, pending: 0, vacant: 0, booked: 0, live: 0, done: 0, noShow: 0, missed: 0 };
    if (!court) return summary;
    for (const day of weekDays) {
      for (const row of buildRows(court, day, matches, Date.now(), rules)) summary[row.status] += 1;
    }
    return summary;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [court, matches, weekStart]);

  const goToWeek = (offset: number) => {
    const next = addDays(weekStart, offset * 7);
    setWeekStart(next);
    setSelectedDate(next);
  };

  const goToToday = () => {
    setWeekStart(startOfWeek(today));
    setSelectedDate(today);
  };

  const ownCourtIds = new Set(ownCourts.map((item) => item.id));
  const pendingBookings = matches
    .filter((match) => ownCourtIds.has(match.courtId) && match.bookingStatus === 'pending' && Date.parse(match.startsAt) > now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  // Confirmed matches of the owner's courts where somebody still has not paid.
  const unpaidMatches = matches
    .filter((match) => ownCourtIds.has(match.courtId) && match.bookingStatus === 'confirmed' && match.requiresPayment)
    .map((match) => ({ match, unpaid: match.players.filter((player) => !player.isPaid && !player.isExempt) }))
    .filter((item) => item.unpaid.length > 0)
    .sort((a, b) => Date.parse(a.match.startsAt) - Date.parse(b.match.startsAt));

  const decide = async (matchId: string, approve: boolean) => {
    let reason: string | undefined;
    if (!approve) {
      const answer = window.prompt('Motivo da recusa (opcional):');
      if (answer === null) return;
      reason = answer;
    }
    setBusyId(matchId);
    setActionError(null);
    try {
      await decideBooking(matchId, approve, reason);
      onBookingDecided(approve);
    } catch (caught) {
      setActionError(caught instanceof MatchServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setBusyId(null);
    }
  };

  const courtName = (courtIdValue: string) => ownCourts.find((item) => item.id === courtIdValue)?.name ?? 'Quadra';
  const when = (value: string) => `${WEEKDAY_SHORT_NAMES[getWeekdayOfDate(toSaoPauloDate(value))]}, ${toSaoPauloDate(value).slice(8)}/${toSaoPauloDate(value).slice(5, 7)} às ${formatTime(value)}`;

  if (ownCourts.length === 0) {
    return (
      <section className="flex flex-col items-center gap-4 rounded-3xl bg-white p-8 text-center shadow-card ring-1 ring-navy-100">
        <h1 className="text-xl font-extrabold text-navy-900">Gerenciador de horários</h1>
        <p className="max-w-md text-sm text-navy-500">
          Você ainda não tem quadras cadastradas. Cadastre uma quadra e defina os horários para acompanhar tudo por aqui.
        </p>
        <button
          type="button"
          onClick={onCreateCourt}
          className="rounded-xl bg-pitch-500 px-5 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400"
        >
          Cadastrar quadra
        </button>
      </section>
    );
  }

  const rows = court ? buildRows(court, selectedDate, matches, now, rules) : [];

  const summaryCards: { label: string; value: number; hint: string }[] = [
    { label: 'Vagos', value: weekSummary.vacant, hint: 'ainda sem partida' },
    { label: 'Reservados', value: weekSummary.booked + weekSummary.live + weekSummary.pending + weekSummary.fixed, hint: 'com partida marcada' },
    { label: 'Realizadas', value: weekSummary.done, hint: 'encerradas com jogadores' },
    { label: 'Sem aproveitamento', value: weekSummary.noShow + weekSummary.missed, hint: 'passaram sem jogo' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 rounded-3xl bg-white p-6 shadow-card ring-1 ring-navy-100 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div>
          <h1 className="text-2xl font-extrabold text-navy-900">Gerenciador de horários</h1>
          <p className="mt-1 text-sm text-navy-500">Veja o que está vago, reservado e o que já aconteceu em cada quadra.</p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <label htmlFor="schedule-court" className="sr-only">
            Quadra
          </label>
          <select
            id="schedule-court"
            value={court?.id ?? ''}
            onChange={(event) => setCourtId(event.target.value)}
            className="rounded-xl border border-navy-100 bg-white px-4 py-2.5 text-sm font-bold text-navy-900 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-200"
          >
            {ownCourts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          {court && (
            <button
              type="button"
              onClick={() => onManageSlots(court)}
              className="flex items-center gap-2 text-sm font-bold text-pitch-800 hover:underline"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              Editar horários da quadra
            </button>
          )}
        </div>
      </header>

      {pendingBookings.length > 0 && (
        <section aria-label="Pedidos de horário" className="rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-200 sm:p-6">
          <h2 className="text-base font-extrabold text-amber-950">Pedidos de horário ({pendingBookings.length})</h2>
          <p className="mt-1 text-sm text-amber-900">O horário só fica marcado depois que você aprovar.</p>
          <ul className="mt-4 flex flex-col gap-3">
            {pendingBookings.map((match) => (
              <li key={match.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-amber-100 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-navy-900">{when(match.startsAt)} · {courtName(match.courtId)}</p>
                  <p className="text-xs text-navy-500">
                    {match.organizer} quer marcar {match.modality} · {match.totalSpots} vagas · {match.players.length} já chamado(s)
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void decide(match.id, true)}
                    className="flex items-center gap-1.5 rounded-xl bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
                  >
                    {busyId === match.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                    Aprovar
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void decide(match.id, false)}
                    className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-60"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Recusar
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {actionError && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
              {actionError}
            </p>
          )}
        </section>
      )}

      {unpaidMatches.length > 0 && (
        <section aria-label="Pagamentos pendentes" className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-100 sm:p-6">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-navy-900">
            <BellRing className="h-4 w-4 text-amber-600" aria-hidden="true" />
            Pagamentos pendentes
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {unpaidMatches.map(({ match, unpaid }) => {
              const started = Date.parse(match.startsAt) <= now;
              return (
                <li key={match.id} className="flex flex-col gap-2 rounded-2xl bg-navy-50 p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-navy-900">{when(match.startsAt)} · {courtName(match.courtId)}</p>
                    <p className="text-xs text-navy-600">
                      {unpaid.length} sem pagar: {unpaid.map((player) => player.name).join(', ')}
                      {started && ' · partida já começou'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onManageMatch(match)}
                    className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-bold text-white hover:bg-navy-700"
                  >
                    Ver e cobrar
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <div key={card.label} className="rounded-2xl bg-white p-4 shadow-card ring-1 ring-navy-100">
            <dt className="text-xs font-bold uppercase tracking-wide text-navy-500">{card.label}</dt>
            <dd className="mt-1 text-3xl font-extrabold text-navy-900">{card.value}</dd>
            <p className="text-xs text-navy-400">{card.hint} nesta semana</p>
          </div>
        ))}
      </dl>

      {court && <CourtRulesPanel court={court} holidays={holidays} rules={rules} onChanged={onRulesChanged} />}

      <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-100 sm:p-6" aria-label="Horários do dia">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => goToWeek(-1)}
            aria-label="Semana anterior"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors hover:bg-navy-100"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={goToToday}
            className="rounded-full bg-navy-50 px-4 py-2 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => goToWeek(1)}
            aria-label="Próxima semana"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors hover:bg-navy-100"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div role="tablist" aria-label="Dias da semana" className="mt-4 grid grid-cols-7 gap-1.5">
          {weekDays.map((day) => {
            const selected = day === selectedDate;
            const weekday = getWeekdayOfDate(day);
            return (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setSelectedDate(day)}
                className={`flex flex-col items-center rounded-xl px-1 py-2 text-xs font-bold transition-colors ${
                  selected ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'
                }`}
              >
                <span>{WEEKDAY_SHORT_NAMES[weekday]}</span>
                <span className="text-base">{day.slice(8)}</span>
                {day === today && <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-pitch-500" aria-label="Hoje" />}
              </button>
            );
          })}
        </div>

        <h2 className="mt-6 text-base font-extrabold text-navy-900">
          {WEEKDAY_NAMES[getWeekdayOfDate(selectedDate)]}, {selectedDate.slice(8)}/{selectedDate.slice(5, 7)}
        </h2>

        {isLoading && matches.length === 0 && (
          <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-navy-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando horários...
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}{' '}
            <button type="button" onClick={onRetry} className="underline">
              Tentar de novo
            </button>
          </p>
        )}

        {court && rows.length === 0 && !isLoading && (
          <div className="mt-4 flex flex-col items-start gap-3 rounded-2xl border border-dashed border-navy-200 p-6">
            <p className="text-sm text-navy-500">
              Esta quadra não tem horários neste dia da semana.
            </p>
            <button
              type="button"
              onClick={() => onManageSlots(court)}
              className="flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-navy-700"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Definir horários
            </button>
          </div>
        )}

        <ul className="mt-4 flex flex-col gap-3">
          {rows.map((row) => {
            const style = STATUS_STYLES[row.status];
            const match = row.match;
            const pricing = match ? getMatchPricing(match) : null;
            const paid = match ? match.players.filter((player) => player.isPaid).length : 0;
            return (
              <li key={row.key} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100 sm:flex-row sm:items-center">
                <div className="flex items-center gap-4 sm:w-48">
                  <span className="text-2xl font-extrabold text-navy-900">{row.time}</span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${style.className}`}>{style.label}</span>
                </div>
                <div className="min-w-0 flex-1 text-sm text-navy-600">
                  {match ? (
                    <>
                      <p className="font-bold text-navy-900">
                        {match.modality} · {match.players.length}/{match.totalSpots} jogadores
                      </p>
                      <p className="text-xs text-navy-500">
                        {match.recurringId && 'Horário fixo · '}Organizada por {match.organizer} · {match.isPublic ? 'Pública' : 'Somente com convite'}
                        {pricing && ` · ${paid} de ${match.players.filter((player) => !player.isExempt).length} pagaram`}
                      </p>
                    </>
                  ) : row.status === 'fixed' ? (
                    <p>Horário fixo: a partida é criada automaticamente para o administrador.</p>
                  ) : row.status === 'vacant' ? (
                    <p>Nenhuma partida marcada neste horário.</p>
                  ) : (
                    <p className="text-navy-400">Ninguém reservou este horário.</p>
                  )}
                </div>
                {match && (
                  <button
                    type="button"
                    onClick={() => onManageMatch(match)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-navy-700"
                  >
                    <Settings2 className="h-4 w-4" aria-hidden="true" />
                    Gerenciar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}