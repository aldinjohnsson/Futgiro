import { useCallback, useEffect, useState } from 'react';
import { CalendarHeart, Loader2, Repeat, Sun, Trash2 } from 'lucide-react';
import type { CalendarRules } from '@/lib/calendarRules';
import { WEEKDAY_NAMES } from '@/lib/format';
import {
  decideHoliday,
  decideRecurring,
  decideRecurringCancel,
  endRecurringBooking,
  fetchRecurringBookings,
  fetchRecurringRequests,
  RulesServiceError,
} from '@/services/calendarRulesService';
import { CourtServiceError, setCourtOpensOnSundays } from '@/services/courtService';
import type { Court, Holiday, RecurringBooking, RecurringRequest } from '@/types/futgiro';

type CourtRulesPanelProps = {
  court: Court;
  holidays: Holiday[];
  rules: CalendarRules;
  // Called after anything changed so courts, matches and rules reload.
  onChanged: () => void;
};

type Tab = 'fixed' | 'holidays' | 'sundays';

const HOLIDAY_WINDOW_DAYS = 90;

const toIso = (date: Date) => date.toISOString().slice(0, 10);
const weekdayOf = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};
const formatDate = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
const messageOf = (caught: unknown) =>
  caught instanceof RulesServiceError || caught instanceof CourtServiceError ? caught.message : 'Algo deu errado. Tente novamente.';

export default function CourtRulesPanel({ court, holidays, rules, onChanged }: CourtRulesPanelProps) {
  const [tab, setTab] = useState<Tab>('fixed');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [requests, setRequests] = useState<RecurringRequest[]>([]);

  const loadRequests = useCallback(async () => {
    try {
      setRequests(await fetchRecurringRequests());
    } catch {
      setRequests([]);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
    const timer = window.setInterval(() => void loadRequests(), 30_000);
    return () => window.clearInterval(timer);
  }, [loadRequests]);

  const pendingRequests = requests.filter((request) => request.courtId === court.id && request.status === 'pending').length;

  const run = async (key: string, action: () => Promise<void>, success?: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (success) setNotice(success);
      onChanged();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(null);
    }
  };

  const tabs: { id: Tab; label: string; icon: typeof Repeat }[] = [
    { id: 'fixed', label: 'Horários fixos', icon: Repeat },
    { id: 'holidays', label: 'Feriados', icon: CalendarHeart },
    { id: 'sundays', label: 'Domingos', icon: Sun },
  ];

  const todayIso = toIso(new Date());
  const limitIso = toIso(new Date(Date.now() + HOLIDAY_WINDOW_DAYS * 24 * 60 * 60 * 1000));
  const upcomingHolidays = holidays.filter((holiday) => holiday.date >= todayIso && holiday.date <= limitIso);
  const unanswered = upcomingHolidays.filter((holiday) => !rules.decisions.has(`${court.id}|${holiday.date}`)).length;

  return (
    <section className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-navy-100 sm:p-6" aria-label="Regras da quadra">
      <h2 className="text-base font-extrabold text-navy-900">Regras da quadra</h2>
      <p className="mt-1 text-sm text-navy-500">Pedidos de horário fixo, feriados e domingos de {court.name}.</p>

      <div role="tablist" className="mt-4 flex flex-wrap gap-2">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
              tab === id ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
            {id === 'holidays' && unanswered > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-navy-900">{unanswered}</span>
            )}
            {id === 'fixed' && pendingRequests > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-navy-900">{pendingRequests}</span>
            )}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {tab === 'fixed' && <FixedTab court={court} requests={requests} busy={busy} run={run} onReload={loadRequests} />}
        {tab === 'holidays' && (
          <HolidaysTab court={court} holidays={upcomingHolidays} rules={rules} busy={busy} run={run} />
        )}
        {tab === 'sundays' && (
          <div className="flex flex-col gap-3 rounded-2xl bg-navy-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-navy-900">
                {court.opensOnSundays ? 'A quadra abre aos domingos' : 'A quadra não abre aos domingos'}
              </p>
              <p className="mt-1 text-xs text-navy-500">
                {court.opensOnSundays
                  ? 'Os horários de domingo aparecem para reserva.'
                  : 'Os horários de domingo ficam escondidos e ninguém consegue reservar.'}
              </p>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run(
                  'sundays',
                  () => setCourtOpensOnSundays(court.id, !court.opensOnSundays),
                  court.opensOnSundays ? 'Pronto: domingos fechados.' : 'Pronto: domingos abertos.',
                )
              }
              className={`flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors disabled:opacity-60 ${
                court.opensOnSundays ? 'bg-white text-navy-800 ring-1 ring-navy-200 hover:bg-navy-100' : 'bg-pitch-500 text-navy-900 hover:bg-pitch-400'
              }`}
            >
              {busy === 'sundays' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {court.opensOnSundays ? 'Fechar aos domingos' : 'Abrir aos domingos'}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-xl bg-pitch-50 px-4 py-3 text-sm font-semibold text-pitch-900 ring-1 ring-pitch-200">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
          {error}
        </p>
      )}
    </section>
  );
}

type RunFn = (key: string, action: () => Promise<void>, success?: string) => Promise<void>;

function FixedTab({
  court,
  requests,
  busy,
  run,
  onReload,
}: {
  court: Court;
  requests: RecurringRequest[];
  busy: string | null;
  run: RunFn;
  onReload: () => Promise<void>;
}) {
  const [bookings, setBookings] = useState<RecurringBooking[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setBookings(await fetchRecurringBookings(court.id));
    } catch {
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }, [court.id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const pending = requests.filter((request) => request.courtId === court.id && request.status === 'pending');
  const cancelRequests = bookings.filter((booking) => booking.cancelRequestedAt !== null);

  const decide = (request: RecurringRequest, approve: boolean) => {
    let reason: string | undefined;
    if (!approve) {
      const answer = window.prompt('Motivo da recusa (opcional):');
      if (answer === null) return;
      reason = answer;
    }
    void run(
      `rec-${request.id}`,
      async () => {
        await decideRecurring(request.id, approve, reason);
        await Promise.all([load(), onReload()]);
      },
      approve ? 'Horário fixo aprovado. As próximas 4 semanas já foram criadas.' : 'Pedido recusado. A pessoa foi avisada.',
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="text-sm font-extrabold text-navy-900">Pedidos de horário fixo ({pending.length})</h3>
        {pending.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-dashed border-navy-200 p-4 text-center text-sm text-navy-500">
            Nenhum pedido. Quem criar uma partida aprovada por você poderá pedir para deixá-la fixa toda semana.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {pending.map((request) => (
              <li key={request.id} className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-navy-900">
                    Toda {WEEKDAY_NAMES[request.weekday].toLowerCase()} às {request.startTime}
                  </p>
                  <p className="text-xs text-navy-600">
                    {request.requesterName} · {request.modality} · {request.totalSpots} vagas ·{' '}
                    {request.isPublic ? 'Pública' : 'Somente com convite'}
                  </p>
                  <p className="text-xs text-navy-500">
                    Termo assinado por {request.signedName} em {new Date(request.signedAt).toLocaleString('pt-BR')} (versão{' '}
                    {request.termVersion})
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => decide(request, true)}
                    className="flex items-center gap-1.5 rounded-xl bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
                  >
                    {busy === `rec-${request.id}` && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Aprovar
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => decide(request, false)}
                    className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-60"
                  >
                    Recusar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {cancelRequests.length > 0 && (
        <div>
          <h3 className="text-sm font-extrabold text-navy-900">Pedidos de cancelamento ({cancelRequests.length})</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {cancelRequests.map((booking) => (
              <li key={booking.id} className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-navy-900">
                    Toda {WEEKDAY_NAMES[booking.weekday].toLowerCase()} às {booking.startTime}
                  </p>
                  <p className="text-xs text-navy-600">
                    {booking.adminName} quer cancelar o horário fixo
                    {booking.cancelReason ? `. Motivo: ${booking.cancelReason}` : '.'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void run(
                        `cancel-${booking.id}`,
                        async () => {
                          await decideRecurringCancel(booking.id, true);
                          await Promise.all([load(), onReload()]);
                        },
                        'Cancelamento aprovado. O horário fixo foi encerrado.',
                      )
                    }
                    className="rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-navy-700 disabled:opacity-60"
                  >
                    Aprovar cancelamento
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      const answer = window.prompt('Motivo para manter o horário fixo (opcional):');
                      if (answer === null) return;
                      void run(
                        `keep-${booking.id}`,
                        async () => {
                          await decideRecurringCancel(booking.id, false, answer);
                          await load();
                        },
                        'Horário fixo mantido. O administrador foi avisado.',
                      );
                    }}
                    className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-navy-800 ring-1 ring-navy-200 hover:bg-navy-50 disabled:opacity-60"
                  >
                    Manter
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="text-sm font-extrabold text-navy-900">Horários fixos ativos</h3>
        {loading ? (
          <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-navy-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando...
          </p>
        ) : bookings.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-dashed border-navy-200 p-4 text-center text-sm text-navy-500">
            Nenhum horário fixo ativo.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {bookings.map((booking) => (
              <li key={booking.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-navy-100">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-navy-900">
                    Toda {WEEKDAY_NAMES[booking.weekday].toLowerCase()} às {booking.startTime}
                  </p>
                  <p className="text-xs text-navy-500">
                    Administrador: {booking.adminName} · {booking.modality} · {booking.totalSpots} vagas ·{' '}
                    {booking.isPublic ? 'Pública' : 'Somente com convite'}
                    {booking.cancelRequestedAt && ' · cancelamento pedido'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    if (!window.confirm('Encerrar este horário fixo? As próximas partidas sem jogadores serão removidas.')) return;
                    void run(
                      `end-${booking.id}`,
                      async () => {
                        await endRecurringBooking(booking.id);
                        await load();
                      },
                      'Horário fixo encerrado.',
                    );
                  }}
                  aria-label="Encerrar horário fixo"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-red-600 hover:bg-red-50 disabled:opacity-60"
                >
                  {busy === `end-${booking.id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function HolidaysTab({
  court,
  holidays,
  rules,
  busy,
  run,
}: {
  court: Court;
  holidays: Holiday[];
  rules: CalendarRules;
  busy: string | null;
  run: RunFn;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState<string[]>([]);

  if (holidays.length === 0) {
    return <p className="rounded-2xl border border-dashed border-navy-200 p-5 text-center text-sm text-navy-500">Nenhum feriado nos próximos 90 dias.</p>;
  }

  const startEditing = (holiday: Holiday) => {
    const decision = rules.decisions.get(`${court.id}|${holiday.date}`);
    const dayTimes = court.slots.filter((slot) => slot.weekday === weekdayOf(holiday.date)).map((slot) => slot.startTime);
    setEditing(holiday.date);
    setOpen(decision?.isOpen ?? false);
    setTimes(decision?.isOpen ? (decision.times ?? dayTimes) : dayTimes);
  };

  return (
    <ul className="flex flex-col gap-2">
      {holidays.map((holiday) => {
        const decision = rules.decisions.get(`${court.id}|${holiday.date}`);
        const dayTimes = court.slots.filter((slot) => slot.weekday === weekdayOf(holiday.date)).map((slot) => slot.startTime);
        const isEditing = editing === holiday.date;
        return (
          <li key={holiday.date} className="rounded-2xl bg-white p-3 ring-1 ring-navy-100">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-navy-900">{holiday.name}</p>
                <p className="text-xs text-navy-500">
                  {WEEKDAY_NAMES[weekdayOf(holiday.date)]}, {formatDate(holiday.date)}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                  !decision
                    ? 'bg-amber-100 text-amber-900'
                    : decision.isOpen
                      ? 'bg-pitch-100 text-pitch-800'
                      : 'bg-navy-100 text-navy-700'
                }`}
              >
                {!decision ? 'Sem resposta (fechado)' : decision.isOpen ? `Aberto: ${(decision.times ?? dayTimes).join(', ')}` : 'Fechado'}
              </span>
              <button
                type="button"
                onClick={() => (isEditing ? setEditing(null) : startEditing(holiday))}
                className="rounded-full bg-navy-50 px-3 py-1.5 text-xs font-bold text-navy-800 hover:bg-navy-100"
              >
                {isEditing ? 'Cancelar' : decision ? 'Alterar' : 'Responder'}
              </button>
            </div>

            {isEditing && (
              <div className="mt-3 flex flex-col gap-3 rounded-xl bg-navy-50 p-3">
                <p className="text-sm font-bold text-navy-900">A quadra vai abrir neste dia?</p>
                <div role="radiogroup" className="flex gap-2">
                  {[
                    { value: false, label: 'Não, fechada' },
                    { value: true, label: 'Sim, abre' },
                  ].map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      role="radio"
                      aria-checked={open === option.value}
                      onClick={() => setOpen(option.value)}
                      className={`rounded-xl px-4 py-2 text-sm font-bold ring-1 transition-colors ${
                        open === option.value ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-navy-800 ring-navy-100 hover:ring-navy-300'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                {open &&
                  (dayTimes.length === 0 ? (
                    <p className="text-xs font-semibold text-amber-900">
                      A quadra não tem horários cadastrados neste dia da semana. Cadastre-os em "Editar horários da quadra".
                    </p>
                  ) : (
                    <fieldset>
                      <legend className="mb-2 text-xs font-bold text-navy-600">Quais horários ficam abertos?</legend>
                      <div className="flex flex-wrap gap-2">
                        {dayTimes.map((time) => {
                          const checked = times.includes(time);
                          return (
                            <label
                              key={time}
                              className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ${
                                checked ? 'bg-pitch-100 text-pitch-900 ring-pitch-300' : 'bg-white text-navy-700 ring-navy-100'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={checked}
                                onChange={() => setTimes((current) => (checked ? current.filter((item) => item !== time) : [...current, time]))}
                              />
                              {time}
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                <button
                  type="button"
                  disabled={busy !== null || (open && times.length === 0)}
                  onClick={() =>
                    void run(
                      `holiday-${holiday.date}`,
                      async () => {
                        await decideHoliday(court.id, holiday.date, open, times);
                        setEditing(null);
                      },
                      open ? 'Feriado aberto nos horários escolhidos.' : 'Feriado fechado.',
                    )
                  }
                  className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60 sm:self-end"
                >
                  {busy === `holiday-${holiday.date}` && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Salvar resposta
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}