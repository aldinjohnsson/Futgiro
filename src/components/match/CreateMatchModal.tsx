import { useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Info, Loader2, MapPin, Repeat, Search, X } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import type { CalendarRules } from '@/lib/calendarRules';
import { formatCurrency, WEEKDAY_NAMES } from '@/lib/format';
import { getBookableSlots, getDatesWithFreeSlots, getWeekdayOfDate, type BookableSlot } from '@/lib/matchSlots';
import { inviteToMatch } from '@/services/friendService';
import { challengeTeam } from '@/services/teamService';
import { createMatch, joinOwnMatch, MatchServiceError } from '@/services/matchService';
import type { Court, Match } from '@/types/futgiro';

// Data a new match can start from: a past match being repeated, or a team being brought to a match.
// Empty modality / zero spots mean "use the defaults". `challenge` also challenges another team.
export type MatchTemplate = {
  courtId: string;
  modality: string;
  totalSpots: number;
  isPublic: boolean;
  inviteUserIds: string[];
  challenge?: { myTeamId: string; otherTeamId: string; otherTeamName: string };
};

type CreateMatchModalProps = {
  courts: Court[];
  matches: Match[];
  rules: CalendarRules;
  // The signed-in account: becomes the organizer and decides whether the court owner must approve.
  userId: string;
  organizerName: string;
  // The organizer's own card, shown when asking whether they will play.
  organizer: { avatarUrl: string | null; positions: string[] };
  // Repeating a past match: same court, modality, spots and the same people (those with an account) are invited again.
  template?: MatchTemplate;
  onClose: () => void;
  // fixedSummary is set when the organizer also wants the time to be fixed every week (e.g. "toda segunda às 18:00 na Quadra").
  onSaved: (matchId: string, needsApproval: boolean, fixedSummary: string | null) => void;
};

const MODALITY_OPTIONS = ['Futebol Society', 'Futsal', 'Society Feminino', 'Futebol de Campo'];
const MIN_SPOTS = 2;
const MAX_SPOTS = 40;
const MIN_SEARCH_LENGTH = 2;
const MAX_RESULTS = 8;
const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const getTodayParts = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  const [year, month, day] = local.toISOString().slice(0, 10).split('-').map(Number);
  return { year, month: month - 1, day };
};

export default function CreateMatchModal({
  courts,
  matches,
  rules,
  userId,
  organizerName,
  organizer,
  template,
  onClose,
  onSaved,
}: CreateMatchModalProps) {
  const today = useMemo(getTodayParts, []);
  const [query, setQuery] = useState('');
  const [courtId, setCourtId] = useState(template?.courtId ?? '');
  const [view, setView] = useState({ year: today.year, month: today.month });
  const [date, setDate] = useState('');
  const [slotKey, setSlotKey] = useState('');
  const [modality, setModality] = useState(template?.modality || MODALITY_OPTIONS[0]);
  const [totalSpots, setTotalSpots] = useState(String(template?.totalSpots || 12));
  const [isPublic, setIsPublic] = useState(template?.isPublic ?? false);
  const [wantsFixed, setWantsFixed] = useState(false);
  const [willPlay, setWillPlay] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const titleId = 'create-match-title';
  const selectedCourt = courts.find((court) => court.id === courtId);
  const needsApproval = Boolean(selectedCourt && selectedCourt.ownerId && selectedCourt.ownerId !== userId);

  const results = useMemo(() => {
    const text = normalize(query);
    if (text.length < MIN_SEARCH_LENGTH) return null;
    return courts.filter((court) => normalize(`${court.city} ${court.name} ${court.address}`).includes(text));
  }, [courts, query]);

  const freeDays = useMemo(
    () => (selectedCourt ? getDatesWithFreeSlots(selectedCourt, matches, view.year, view.month, Date.now()) : new Map<string, number>()),
    [selectedCourt, matches, view],
  );
  const bookableSlots = useMemo(
    () => (selectedCourt && date ? getBookableSlots([selectedCourt], matches, date, Date.now(), rules) : []),
    [selectedCourt, matches, date, rules],
  );
  const selectedSlot: BookableSlot | undefined = bookableSlots.find((slot) => slot.key === slotKey);

  const chooseCourt = (id: string) => {
    setCourtId(id);
    setDate('');
    setSlotKey('');
    setView({ year: today.year, month: today.month });
  };

  const canGoBack = view.year > today.year || view.month > today.month;
  const moveMonth = (offset: number) => {
    setView((current) => {
      const index = current.year * 12 + current.month + offset;
      return { year: Math.floor(index / 12), month: index % 12 };
    });
  };

  const firstWeekday = new Date(Date.UTC(view.year, view.month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
  const toIso = (day: number) => `${view.year}-${String(view.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const validate = (): string | null => {
    if (!selectedCourt) return 'Busque e escolha a quadra da partida.';
    if (!date) return 'Escolha o dia da partida no calendário.';
    if (!selectedSlot) return 'Escolha um horário disponível.';
    if (willPlay === null) return 'Diga se você vai jogar nesta partida.';
    const spots = Number(totalSpots);
    if (!Number.isInteger(spots) || spots < MIN_SPOTS || spots > MAX_SPOTS) {
      return `A partida precisa ter entre ${MIN_SPOTS} e ${MAX_SPOTS} vagas.`;
    }
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validate();
    if (validationError || !selectedSlot || !selectedCourt) {
      setError(validationError);
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const matchId = await createMatch({
        courtId: selectedSlot.courtId,
        modality,
        startsAt: selectedSlot.startsAt,
        totalSpots: Number(totalSpots),
        priceTotal: selectedCourt.priceTotal,
        organizerName,
        isPublic,
      });
      if (willPlay) {
        try {
          await joinOwnMatch(matchId);
        } catch {
          // The match exists; the organizer can join from the match management.
        }
      }
      if (template && template.inviteUserIds.length > 0) {
        try {
          await inviteToMatch(matchId, template.inviteUserIds);
        } catch {
          // The match exists; the people can be invited again from the Amigos tab.
        }
      }
      if (template?.challenge) {
        try {
          await challengeTeam(matchId, template.challenge.myTeamId, template.challenge.otherTeamId);
        } catch {
          // The match exists; the challenge can be sent again from the Amigos tab of the match.
        }
      }
      const weekday = WEEKDAY_NAMES[getWeekdayOfDate(date)].toLowerCase();
      onSaved(matchId, needsApproval, wantsFixed ? `toda ${weekday} às ${selectedSlot.time} na ${selectedCourt.name}` : null);
    } catch (caught) {
      setError(caught instanceof MatchServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      setIsSaving(false);
    }
  };

  return (
    <ModalShell titleId={titleId} onClose={onClose} persistent>
      <div className="flex items-center justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            Criar partida
          </h2>
          <p className="mt-1 text-sm text-navy-500">Busque a quadra, escolha o dia e o horário.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors hover:bg-navy-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6 overflow-y-auto p-5 sm:p-6" noValidate>
        {template?.challenge && (
          <p className="rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white">
            Desafio: seu time contra o {template.challenge.otherTeamName}. Escolha a quadra e o horário; o capitão do outro time precisa aceitar.
          </p>
        )}
        {template && !template.challenge && template.inviteUserIds.length > 0 && template.courtId === '' && (
          <p className="rounded-xl bg-pitch-50 px-4 py-3 text-sm font-bold text-pitch-900">
            O time inteiro ({template.inviteUserIds.length} jogadores) será convidado para esta partida.
          </p>
        )}
        <section className="flex flex-col gap-3" aria-label="Quadra">
          <h3 className="text-sm font-bold text-navy-800">1. Quadra</h3>
          {selectedCourt ? (
            <div className="flex items-center gap-4 rounded-2xl bg-pitch-50 p-3 ring-1 ring-pitch-400">
              <img src={selectedCourt.photoUrl} alt="" aria-hidden="true" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-bold text-navy-900">{selectedCourt.name}</span>
                <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-navy-500">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {selectedCourt.city} · {selectedCourt.address}
                </span>
              </span>
              <button
                type="button"
                onClick={() => chooseCourt('')}
                className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-navy-800 ring-1 ring-navy-100 hover:bg-navy-50"
              >
                Trocar
              </button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-400" aria-hidden="true" />
                <input
                  type="search"
                  className={`${INPUT_CLASS} pl-11`}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Digite a cidade ou o nome da quadra"
                  aria-label="Buscar quadra por cidade ou nome"
                />
              </div>
              {results === null && (
                <p className="rounded-2xl border border-dashed border-navy-200 p-5 text-center text-sm text-navy-500">
                  Digite a cidade (ex.: Curitiba) para ver as quadras.
                </p>
              )}
              {results !== null && results.length === 0 && (
                <p className="rounded-2xl border border-dashed border-navy-200 p-5 text-center text-sm text-navy-500">
                  Nenhuma quadra encontrada para "{query.trim()}".
                </p>
              )}
              {results !== null && results.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {results.slice(0, MAX_RESULTS).map((court) => (
                    <li key={court.id}>
                      <button
                        type="button"
                        onClick={() => chooseCourt(court.id)}
                        className="flex w-full items-center gap-4 rounded-2xl bg-white p-3 text-left ring-1 ring-navy-100 transition-all hover:ring-navy-300"
                      >
                        <img src={court.photoUrl} alt="" aria-hidden="true" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-bold text-navy-900">{court.name}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-navy-500">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {court.city} · {court.address}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                  {results.length > MAX_RESULTS && (
                    <li className="text-center text-xs text-navy-500">
                      Mostrando {MAX_RESULTS} de {results.length}. Refine a busca para ver outras.
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
        </section>

        {selectedCourt && (
          <section className="flex flex-col gap-3 animate-fade-in" aria-label="Data e horário">
            <h3 className="text-sm font-bold text-navy-800">2. Dia e horário</h3>
            <div className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => moveMonth(-1)}
                  disabled={!canGoBack}
                  aria-label="Mês anterior"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <p className="text-sm font-extrabold text-navy-900">
                  {MONTH_NAMES[view.month]} {view.year}
                </p>
                <button
                  type="button"
                  onClick={() => moveMonth(1)}
                  aria-label="Próximo mês"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-bold text-navy-400">
                {WEEKDAY_INITIALS.map((initial, index) => (
                  <span key={index}>{initial}</span>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {Array.from({ length: firstWeekday }, (_, index) => (
                  <span key={`blank-${index}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, index) => {
                  const day = index + 1;
                  const iso = toIso(day);
                  const free = freeDays.get(iso) ?? 0;
                  const selected = iso === date;
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={free === 0}
                      aria-pressed={selected}
                      aria-label={`${day} de ${MONTH_NAMES[view.month]}${free > 0 ? `, ${free} horário(s) livre(s)` : ', sem horários'}`}
                      onClick={() => {
                        setDate(iso);
                        setSlotKey('');
                      }}
                      className={`flex aspect-square flex-col items-center justify-center rounded-xl text-sm font-bold transition-colors ${
                        selected
                          ? 'bg-navy-900 text-white'
                          : free > 0
                            ? 'bg-pitch-50 text-pitch-900 ring-1 ring-pitch-200 hover:bg-pitch-100'
                            : 'text-navy-300'
                      }`}
                    >
                      {day}
                      {free > 0 && !selected && <span className="mt-0.5 h-1 w-1 rounded-full bg-pitch-500" />}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 flex items-center gap-2 text-xs text-navy-500">
                <span className="h-3 w-3 rounded bg-pitch-50 ring-1 ring-pitch-200" aria-hidden="true" />
                Dias com horário livre
              </p>
              {freeDays.size === 0 && (
                <p className="mt-2 text-xs font-semibold text-navy-500">Sem horários livres neste mês. Tente o próximo.</p>
              )}
            </div>

            {date && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-bold text-navy-800">
                  Horários em {date.slice(8)}/{date.slice(5, 7)}
                </p>
                <div role="radiogroup" aria-label="Horários livres" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {bookableSlots.map((slot) => {
                    const checked = slot.key === slotKey;
                    return (
                      <button
                        key={slot.key}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => setSlotKey(slot.key)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-sm font-extrabold transition-all ${
                          checked ? 'bg-pitch-600 text-white' : 'bg-white text-navy-900 ring-1 ring-navy-100 hover:ring-navy-300'
                        }`}
                      >
                        {checked ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
                        {slot.time}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        <section className="flex flex-col gap-4" aria-label="Detalhes">
          <h3 className="text-sm font-bold text-navy-800">3. Detalhes da partida</h3>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <FormField label="Modalidade" htmlFor="match-modality">
              <select id="match-modality" className={INPUT_CLASS} value={modality} onChange={(event) => setModality(event.target.value)}>
                {MODALITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Total de vagas" htmlFor="match-spots" hint={`Entre ${MIN_SPOTS} e ${MAX_SPOTS} jogadores. Goleiros você define na hora.`}>
              <input
                id="match-spots"
                type="number"
                inputMode="numeric"
                min={MIN_SPOTS}
                max={MAX_SPOTS}
                className={INPUT_CLASS}
                value={totalSpots}
                onChange={(event) => setTotalSpots(event.target.value)}
              />
            </FormField>
          </div>

          <fieldset className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
            <legend className="sr-only">Você vai jogar?</legend>
            <div className="flex items-center gap-3">
              {organizer.avatarUrl ? (
                <img src={organizer.avatarUrl} alt="" aria-hidden="true" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-navy-900 text-sm font-extrabold text-white" aria-hidden="true">
                  {organizerName.charAt(0).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-navy-900">{organizerName} (organizador)</p>
                <p className="text-xs text-navy-500">
                  {organizer.positions.length > 0 ? organizer.positions.join(', ') : 'Sem posição no perfil'}
                </p>
              </div>
            </div>
            <p className="text-sm font-bold text-navy-800">Você vai jogar nesta partida?</p>
            <div role="radiogroup" aria-label="Você vai jogar?" className="grid grid-cols-2 gap-3">
              {[
                { value: true, label: 'Sim, vou jogar', hint: 'Entro na lista com meu perfil.' },
                { value: false, label: 'Não, só organizo', hint: 'Fico de fora da lista.' },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  role="radio"
                  aria-checked={willPlay === option.value}
                  onClick={() => setWillPlay(option.value)}
                  className={`rounded-2xl p-3 text-left ring-1 transition-all ${
                    willPlay === option.value ? 'bg-pitch-50 ring-pitch-400' : 'bg-white ring-navy-100 hover:ring-navy-300'
                  }`}
                >
                  <span className="block text-sm font-bold text-navy-900">{option.label}</span>
                  <span className="block text-xs text-navy-500">{option.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {selectedCourt && (
            <div className="rounded-2xl bg-navy-50 p-4 ring-1 ring-navy-100">
              <p className="text-sm font-bold text-navy-900">Valor da quadra</p>
              <p className="mt-1 text-xs text-navy-500">
                {selectedCourt.priceTotal !== null
                  ? `Total de ${formatCurrency(selectedCourt.priceTotal)}, dividido entre quem pagar na partida.`
                  : 'Esta quadra não tem valor definido.'}
              </p>
            </div>
          )}

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-bold text-navy-800">Quem pode ver e entrar?</legend>
            <div role="radiogroup" aria-label="Visibilidade da partida" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { value: true, title: 'Divulgar (precisa de jogadores)', description: 'Aparece na busca de partidas com o aviso "Precisa de jogadores". Quem quiser pede para jogar e você aceita ou recusa.' },
                { value: false, title: 'Somente com convite', description: 'Não aparece para ninguém. Só quem você convidar vê e entra. Você pode divulgar depois.' },
              ].map((option) => {
                const checked = isPublic === option.value;
                return (
                  <button
                    key={option.title}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setIsPublic(option.value)}
                    className={`rounded-2xl p-4 text-left ring-1 transition-all ${
                      checked ? 'bg-pitch-50 ring-pitch-400' : 'bg-white ring-navy-100 hover:ring-navy-300'
                    }`}
                  >
                    <span className="block text-sm font-bold text-navy-900">{option.title}</span>
                    <span className="mt-0.5 block text-xs text-navy-500">{option.description}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </section>

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100 hover:ring-navy-300">
          <input
            type="checkbox"
            checked={wantsFixed}
            onChange={(event) => setWantsFixed(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-navy-300 text-pitch-600 focus:ring-pitch-500"
          />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-bold text-navy-900">
              <Repeat className="h-4 w-4 text-pitch-700" aria-hidden="true" />
              Quero este horário fixo toda semana
            </span>
            <span className="mt-0.5 block text-xs text-navy-500">
              {selectedSlot && date
                ? `Toda ${WEEKDAY_NAMES[getWeekdayOfDate(date)].toLowerCase()} às ${selectedSlot.time}. `
                : ''}
              Logo depois de criar você lê e assina um termo, e a quadra decide se aceita deixar fixo.
            </span>
          </span>
        </label>

        {needsApproval && (
          <p className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-100">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              O horário <strong>não é marcado sozinho</strong>: o dono da quadra precisa aprovar. Enquanto isso o horário fica
              reservado para você e já dá para chamar jogadores. Avisamos quando ele responder.
            </span>
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 shadow-lg shadow-pitch-500/25 transition-all hover:bg-pitch-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarDays className="h-4 w-4" aria-hidden="true" />}
            {needsApproval ? 'Pedir horário e chamar jogadores' : 'Criar partida'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
