import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Loader2, Repeat } from 'lucide-react';
import { isCourtOpen, type CalendarRules } from '@/lib/calendarRules';
import { WEEKDAY_NAMES } from '@/lib/format';
import { buildStartsAt } from '@/lib/matchSlots';
import {
  fetchMyRecurring,
  fetchRecurringRequests,
  requestRecurringCancel,
  RulesServiceError,
} from '@/services/calendarRulesService';
import type { Court, Match, RecurringBooking, RecurringRequest } from '@/types/futgiro';

type MyFixedPageProps = {
  userId: string | null;
  courts: Court[];
  matches: Match[];
  rules: CalendarRules;
  onManageMatch: (match: Match) => void;
};

const HOUR_MS = 60 * 60 * 1000;
const WEEKS_AHEAD = 52;
const INITIAL_UPCOMING = 6;
const PAST_SHOWN = 6;
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
const toDate = (value: number | string | Date) => dateFormatter.format(new Date(value));
const timeFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
const toTime = (value: number | string | Date) => timeFormatter.format(new Date(value));
const formatDate = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
const weekdayOf = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};
const addDays = (date: string, amount: number) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
};

type Occurrence = {
  key: string;
  date: string;
  startsAt: number;
  match: Match | undefined;
  closed: boolean;
};

// Occurrences of a fixed time: the matches already created plus the coming dates of the next 52 weeks.
function buildOccurrences(booking: RecurringBooking, court: Court | undefined, matches: Match[], rules: CalendarRules, now: number) {
  // A match belongs to the fixed time when it is linked to it or sits on its court, weekday and time.
  const belongs = (match: Match) =>
    match.recurringId === booking.id ||
    (match.courtId === booking.courtId &&
      match.ownerId === booking.adminId &&
      weekdayOf(toDate(match.startsAt)) === booking.weekday &&
      toTime(match.startsAt) === booking.startTime);
  const created = matches
    .filter(belongs)
    .map<Occurrence>((match) => ({
      key: match.id,
      date: toDate(match.startsAt),
      startsAt: Date.parse(match.startsAt),
      match,
      closed: false,
    }));
  const createdDates = new Set(created.map((item) => item.date));

  const today = toDate(now);
  const offset = (booking.weekday - weekdayOf(today) + 7) % 7;
  const projected: Occurrence[] = [];
  for (let week = 0; week < WEEKS_AHEAD; week += 1) {
    const date = addDays(today, offset + week * 7);
    const startsAt = new Date(buildStartsAt(date, booking.startTime)).getTime();
    if (startsAt <= now || createdDates.has(date)) continue;
    projected.push({
      key: `${booking.id}|${date}`,
      date,
      startsAt,
      match: undefined,
      closed: court ? !isCourtOpen(court, date, booking.startTime, rules) : false,
    });
  }

  const all = [...created, ...projected].sort((a, b) => a.startsAt - b.startsAt);
  return {
    upcoming: all.filter((item) => item.startsAt + HOUR_MS > now),
    past: all.filter((item) => item.startsAt + HOUR_MS <= now).reverse(),
  };
}

const messageOf = (caught: unknown) =>
  caught instanceof RulesServiceError ? caught.message : 'Algo deu errado. Tente novamente.';

// "Meus horários fixos": what is still to happen stands out, what already happened is faded.
export default function MyFixedPage({ userId, courts, matches, rules, onManageMatch }: MyFixedPageProps) {
  const [bookings, setBookings] = useState<RecurringBooking[]>([]);
  const [requests, setRequests] = useState<RecurringRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [mine, allRequests] = await Promise.all([fetchMyRecurring(), fetchRecurringRequests()]);
      setBookings(mine);
      setRequests(allRequests);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const pendingRequests = requests.filter((request) => request.requesterId === userId && request.status === 'pending');
  const now = Date.now();
  const cards = useMemo(
    () =>
      bookings.map((booking) => {
        const court = courts.find((item) => item.id === booking.courtId);
        return { booking, court, ...buildOccurrences(booking, court, matches, rules, now) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookings, courts, matches, rules],
  );

  const askCancel = async (booking: RecurringBooking) => {
    const reason = window.prompt('Por que quer cancelar o horário fixo? (opcional)\nA quadra precisa aprovar.');
    if (reason === null) return;
    setBusyId(booking.id);
    setError(null);
    setNotice(null);
    try {
      await requestRecurringCancel(booking.id, reason);
      setNotice('Pedido de cancelamento enviado. A quadra vai responder.');
      await load();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusyId(null);
    }
  };

  const toggleExpanded = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-3xl bg-white p-6 shadow-card ring-1 ring-navy-100 sm:p-8">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-navy-900">
          <Repeat className="h-6 w-6 text-pitch-700" aria-hidden="true" />
          Meus horários fixos
        </h1>
        <p className="mt-1 text-sm text-navy-500">
          As datas que ainda vão acontecer aparecem em destaque. As que já passaram ficam apagadas. Para cancelar um fixo,
          você pede e a quadra aprova.
        </p>
      </header>

      {isLoading && (
        <p className="flex items-center gap-2 text-sm font-semibold text-navy-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Carregando...
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-900 ring-1 ring-pitch-200">
          {notice}
        </p>
      )}

      {pendingRequests.length > 0 && (
        <section aria-label="Pedidos aguardando a quadra" className="rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-200">
          <h2 className="text-base font-extrabold text-amber-950">Aguardando a quadra ({pendingRequests.length})</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {pendingRequests.map((request) => (
              <li key={request.id} className="rounded-2xl bg-white p-3 text-sm text-navy-800 ring-1 ring-amber-100">
                <strong>
                  Toda {WEEKDAY_NAMES[request.weekday].toLowerCase()} às {request.startTime}
                </strong>{' '}
                · {request.courtName} · termo assinado em {new Date(request.signedAt).toLocaleDateString('pt-BR')}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isLoading && bookings.length === 0 && pendingRequests.length === 0 && (
        <p className="rounded-3xl border border-dashed border-navy-200 bg-white p-8 text-center text-sm text-navy-500">
          Você ainda não tem horário fixo. Ao criar uma partida, marque "Quero este horário fixo toda semana", ou peça em
          Gerenciar partida.
        </p>
      )}

      {cards.map(({ booking, court, upcoming, past }) => {
        const isExpanded = expanded.has(booking.id);
        const shownUpcoming = isExpanded ? upcoming : upcoming.slice(0, INITIAL_UPCOMING);
        return (
          <section key={booking.id} className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-100 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-navy-900">
                  Toda {WEEKDAY_NAMES[booking.weekday].toLowerCase()} às {booking.startTime}
                </h2>
                <p className="text-sm text-navy-500">
                  {booking.courtName} · {booking.modality} · {booking.totalSpots} vagas ·{' '}
                  {booking.isPublic ? 'Pública' : 'Somente com convite'}
                </p>
              </div>
              {booking.cancelRequestedAt ? (
                <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900">
                  Cancelamento pedido · aguardando a quadra
                </span>
              ) : (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void askCancel(booking)}
                  className="flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-60"
                >
                  {busyId === booking.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Pedir cancelamento
                </button>
              )}
            </div>

            <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-navy-500">
              Próximas datas ({upcoming.length})
            </h3>
            {upcoming.length === 0 ? (
              <p className="mt-2 text-sm text-navy-500">Nenhuma data futura.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {shownUpcoming.map((item) => (
                  <li key={item.key} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-navy-100">
                    <span className="flex items-center gap-2 text-sm font-extrabold text-navy-900">
                      <CalendarClock className="h-4 w-4 text-pitch-700" aria-hidden="true" />
                      {formatDate(item.date)}
                    </span>
                    <span className="flex items-center gap-1 text-sm font-semibold text-navy-700">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {booking.startTime}
                    </span>
                    <span className="min-w-0 flex-1 text-xs text-navy-500">
                      {item.match
                        ? `${item.match.players.length}/${item.match.totalSpots} jogadores`
                        : item.closed
                          ? 'Quadra fechada neste dia (domingo ou feriado)'
                          : 'Reservada. A partida é criada automaticamente.'}
                    </span>
                    {item.match && (
                      <button
                        type="button"
                        onClick={() => item.match && onManageMatch(item.match)}
                        className="rounded-xl bg-navy-900 px-3 py-2 text-xs font-bold text-white hover:bg-navy-700"
                      >
                        Gerenciar
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {upcoming.length > INITIAL_UPCOMING && (
              <button
                type="button"
                onClick={() => toggleExpanded(booking.id)}
                className="mt-3 text-sm font-bold text-pitch-800 hover:underline"
              >
                {isExpanded ? 'Mostrar menos' : `Ver as ${upcoming.length} datas do ano`}
              </button>
            )}

            {past.length > 0 && (
              <>
                <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-navy-400">Já aconteceram</h3>
                <ul className="mt-2 flex flex-col gap-1.5 opacity-50">
                  {past.slice(0, PAST_SHOWN).map((item) => (
                    <li key={item.key} className="flex flex-wrap items-center gap-3 rounded-xl bg-navy-50 px-3 py-2 text-xs font-semibold text-navy-600">
                      <span>{formatDate(item.date)}</span>
                      <span>{booking.startTime}</span>
                      <span className="flex-1">{item.match ? `${item.match.players.length} jogador(es)` : ''}</span>
                      {item.match && (
                        <button
                          type="button"
                          onClick={() => item.match && onManageMatch(item.match)}
                          className="font-bold text-navy-700 underline"
                        >
                          Ver
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!court && <p className="mt-3 text-xs text-navy-400">Quadra não carregada.</p>}
          </section>
        );
      })}
    </div>
  );
}