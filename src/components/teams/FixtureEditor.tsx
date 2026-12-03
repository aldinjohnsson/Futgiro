import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Plus, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import {
  ChampionshipServiceError,
  fetchTeamRoster,
  recordResult,
  saveFixtureStats,
  setFixtureSchedule,
  type Fixture,
  type FixtureStat,
  type RosterPlayer,
} from '@/services/championshipService';

type Props = {
  fixture: Fixture;
  isKnockout: boolean;
  championshipId: string;
  canRecordResult: boolean;
  stats: FixtureStat[];
  onClose: () => void;
  onSaved: () => void;
};

type Counts = { goals: number; assists: number; yellow: number; red: number };
const EMPTY: Counts = { goals: 0, assists: 0, yellow: 0, red: 0 };

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

function Counter({ label, value, max, onChange, tone }: { label: string; value: number; max: number; onChange: (next: number) => void; tone?: string }) {
  return (
    <span className="flex flex-col items-center gap-0.5">
      <span className={`text-[10px] font-bold uppercase ${tone ?? 'text-navy-500'}`}>{label}</span>
      <span className="flex items-center gap-0.5">
        <button type="button" onClick={() => onChange(Math.max(0, value - 1))} aria-label={`Menos ${label}`} className="rounded p-1 text-navy-600 hover:bg-navy-50"><Minus className="h-3 w-3" aria-hidden="true" /></button>
        <span className="w-4 text-center text-sm font-extrabold tabular-nums text-navy-900">{value}</span>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Mais ${label}`} className="rounded p-1 text-navy-600 hover:bg-navy-50"><Plus className="h-3 w-3" aria-hidden="true" /></button>
      </span>
    </span>
  );
}

export default function FixtureEditor({ fixture, isKnockout, championshipId, canRecordResult, stats, onClose, onSaved }: Props) {
  const [scoreA, setScoreA] = useState(fixture.scoreA?.toString() ?? '');
  const [scoreB, setScoreB] = useState(fixture.scoreB?.toString() ?? '');
  const [winner, setWinner] = useState(fixture.winnerTeamId ?? '');
  const [when, setWhen] = useState(toLocalInput(fixture.scheduledAt));
  const [venue, setVenue] = useState(fixture.venue);
  const [rosters, setRosters] = useState<{ a: RosterPlayer[]; b: RosterPlayer[] } | null>(null);
  const [counts, setCounts] = useState<Record<string, Counts>>(() => {
    const initial: Record<string, Counts> = {};
    stats.forEach((item) => { initial[item.userId] = { goals: item.goals, assists: item.assists, yellow: item.yellow, red: item.red }; });
    return initial;
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    if (!fixture.teamAId || !fixture.teamBId) return;
    let cancelled = false;
    Promise.all([fetchTeamRoster(championshipId, fixture.teamAId), fetchTeamRoster(championshipId, fixture.teamBId)])
      .then(([a, b]) => { if (!cancelled) setRosters({ a, b }); })
      .catch((caught) => { if (!cancelled) setMessage({ text: caught instanceof ChampionshipServiceError ? caught.message : 'Não foi possível carregar os jogadores.', isError: true }); });
    return () => { cancelled = true; };
  }, [championshipId, fixture.teamAId, fixture.teamBId]);

  const tie = scoreA !== '' && scoreA === scoreB;
  const countsOf = (id: string) => counts[id] ?? EMPTY;
  const setCount = (id: string, key: keyof Counts, value: number) => setCounts((current) => ({ ...current, [id]: { ...(current[id] ?? EMPTY), [key]: value } }));
  const goalsOf = (list: RosterPlayer[]) => list.reduce((sum, player) => sum + countsOf(player.userId).goals, 0);
  const sumA = useMemo(() => (rosters ? goalsOf(rosters.a) : 0), [rosters, counts]); // eslint-disable-line react-hooks/exhaustive-deps
  const sumB = useMemo(() => (rosters ? goalsOf(rosters.b) : 0), [rosters, counts]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (key: string, action: () => Promise<void>, success: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await action();
      setMessage({ text: success, isError: false });
      onSaved();
    } catch (caught) {
      setMessage({ text: caught instanceof ChampionshipServiceError ? caught.message : 'Algo deu errado. Tente novamente.', isError: true });
    } finally {
      setBusy(null);
    }
  };

  const saveStats = () => {
    if (!rosters || !fixture.teamAId || !fixture.teamBId) return Promise.resolve();
    const teamA = fixture.teamAId;
    const teamB = fixture.teamBId;
    const rows = [
      ...rosters.a.map((player) => ({ userId: player.userId, teamId: teamA, ...countsOf(player.userId) })),
      ...rosters.b.map((player) => ({ userId: player.userId, teamId: teamB, ...countsOf(player.userId) })),
    ].filter((row) => row.goals + row.assists + row.yellow + row.red > 0);
    return run('stats', () => saveFixtureStats(fixture.id, rows), 'Gols, assistências e cartões salvos.');
  };

  const renderTeam = (name: string | null, list: RosterPlayer[]) => (
    <section aria-label={`Jogadores de ${name ?? 'time'}`}>
      <h4 className="text-xs font-extrabold uppercase tracking-wide text-navy-500">{name}</h4>
      <ul className="mt-2 flex flex-col gap-1.5">
        {list.map((player) => {
          const value = countsOf(player.userId);
          return (
            <li key={player.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-2 ring-1 ring-navy-100">
              <span className="min-w-0 flex-1 basis-32 truncate text-sm font-bold text-navy-900">{player.name}</span>
              <span className="flex items-center gap-2">
                <Counter label="Gols" value={value.goals} max={30} onChange={(next) => setCount(player.userId, 'goals', next)} />
                <Counter label="Ass." value={value.assists} max={30} onChange={(next) => setCount(player.userId, 'assists', next)} />
                <Counter label="Amar." value={value.yellow} max={2} tone="text-yellow-600" onChange={(next) => setCount(player.userId, 'yellow', next)} />
                <Counter label="Verm." value={value.red} max={1} tone="text-red-600" onChange={(next) => setCount(player.userId, 'red', next)} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <ModalShell titleId="fixture-title" onClose={onClose} persistent>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <h2 id="fixture-title" className="text-lg font-extrabold text-navy-900">{fixture.teamAName} x {fixture.teamBName}</h2>
          <p className="text-xs text-navy-500">{fixture.status === 'played' ? 'Jogo encerrado: dá para corrigir o placar e as estatísticas.' : 'Defina data e local, lance o resultado e as estatísticas.'}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 sm:p-6">
        {message && <p role={message.isError ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>{message.text}</p>}

        {fixture.status === 'scheduled' && (
          <section aria-label="Data e local" className="flex flex-wrap gap-2">
            <input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} className={`${INPUT_CLASS} min-w-0 flex-1`} aria-label="Data e hora do jogo" />
            <input value={venue} onChange={(event) => setVenue(event.target.value)} maxLength={80} placeholder="Local" className={`${INPUT_CLASS} min-w-0 flex-1`} aria-label="Local do jogo" />
            <button type="button" disabled={busy !== null} onClick={() => void run('schedule', () => setFixtureSchedule(fixture.id, when ? new Date(when).toISOString() : null, venue), 'Data e local salvos.')}
              className="rounded-lg bg-navy-50 px-3 py-2 text-sm font-bold text-navy-800 hover:bg-navy-100 disabled:opacity-60">Salvar data</button>
          </section>
        )}

        {canRecordResult && (
          <section aria-label="Resultado" className="rounded-2xl bg-navy-50 p-3">
            <h3 className="text-sm font-extrabold text-navy-800">Placar</h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input type="number" min={0} max={99} value={scoreA} onChange={(event) => setScoreA(event.target.value)} className={`${INPUT_CLASS} w-16`} aria-label={`Gols ${fixture.teamAName}`} />
              <span className="text-sm font-bold text-navy-500">x</span>
              <input type="number" min={0} max={99} value={scoreB} onChange={(event) => setScoreB(event.target.value)} className={`${INPUT_CLASS} w-16`} aria-label={`Gols ${fixture.teamBName}`} />
              {isKnockout && tie && (
                <select value={winner} onChange={(event) => setWinner(event.target.value)} className={`${INPUT_CLASS} min-w-0 flex-1`} aria-label="Vencedor nos pênaltis">
                  <option value="">Vencedor nos pênaltis…</option>
                  <option value={fixture.teamAId ?? ''}>{fixture.teamAName}</option>
                  <option value={fixture.teamBId ?? ''}>{fixture.teamBName}</option>
                </select>
              )}
              <button type="button" disabled={busy !== null || scoreA === '' || scoreB === '' || (isKnockout && tie && !winner)}
                onClick={() => void run('result', () => recordResult(fixture.id, Number(scoreA), Number(scoreB), tie && winner ? winner : null), 'Resultado lançado.')}
                className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-3 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
                {busy === 'result' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {fixture.status === 'played' ? 'Corrigir resultado' : 'Lançar resultado'}
              </button>
            </div>
            {(sumA > 0 || sumB > 0) && (sumA.toString() !== scoreA || sumB.toString() !== scoreB) && (
              <button type="button" onClick={() => { setScoreA(String(sumA)); setScoreB(String(sumB)); }} className="mt-2 text-xs font-bold text-pitch-700 hover:underline">
                Usar os gols lançados abaixo como placar ({sumA} x {sumB})
              </button>
            )}
          </section>
        )}

        <section aria-label="Gols, assistências e cartões" className="flex flex-col gap-4">
          <h3 className="text-sm font-extrabold text-navy-800">Gols, assistências e cartões</h3>
          {!rosters ? (
            <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />
          ) : (
            <>
              {renderTeam(fixture.teamAName, rosters.a)}
              {renderTeam(fixture.teamBName, rosters.b)}
              <button type="button" disabled={busy !== null} onClick={() => void saveStats()}
                className="flex items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-3 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
                {busy === 'stats' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Salvar gols, assistências e cartões
              </button>
            </>
          )}
        </section>
      </div>
    </ModalShell>
  );
}
