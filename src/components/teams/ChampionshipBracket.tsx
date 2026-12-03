import { formatMatchWhen } from '@/lib/profileOptions';
import type { ChampionshipFormat, Fixture } from '@/services/championshipService';

export function roundLabel(round: number, totalRounds: number, format: ChampionshipFormat) {
  if (format === 'league') return `Rodada ${round}`;
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinal';
  if (fromEnd === 2) return 'Quartas de final';
  if (fromEnd === 3) return 'Oitavas de final';
  return `${round}ª fase`;
}

type MatchCardProps = { fixture: Fixture; onSelect?: (fixture: Fixture) => void; compact?: boolean };

export function MatchCard({ fixture, onSelect, compact = false }: MatchCardProps) {
  const played = fixture.status === 'played';
  const isBye = fixture.status === 'bye';
  const rowClass = (teamId: string | null) =>
    `flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm ${
      played && fixture.winnerTeamId && fixture.winnerTeamId === teamId ? 'font-extrabold text-navy-900' : 'font-semibold text-navy-700'
    }`;
  const clickable = Boolean(onSelect) && Boolean(fixture.teamAId) && Boolean(fixture.teamBId) && !isBye;
  const body = (
    <>
      <div className={rowClass(fixture.teamAId)}>
        <span className="min-w-0 truncate">{fixture.teamAName ?? 'A definir'}</span>
        <span className="shrink-0 tabular-nums">{played ? fixture.scoreA : ''}</span>
      </div>
      <div className="border-t border-navy-100" />
      <div className={rowClass(fixture.teamBId)}>
        <span className="min-w-0 truncate">{isBye ? 'Folga (avança direto)' : fixture.teamBName ?? 'A definir'}</span>
        <span className="shrink-0 tabular-nums">{played ? fixture.scoreB : ''}</span>
      </div>
      {!compact && (fixture.scheduledAt || fixture.venue) && (
        <p className="border-t border-navy-100 px-2.5 py-1 text-[11px] text-navy-500">
          {[fixture.scheduledAt ? formatMatchWhen(fixture.scheduledAt) : '', fixture.venue].filter(Boolean).join(' · ')}
        </p>
      )}
      {played && fixture.scoreA === fixture.scoreB && fixture.winnerTeamId && (
        <p className="border-t border-navy-100 px-2.5 py-1 text-[11px] font-semibold text-navy-600">
          Pênaltis: {fixture.winnerTeamId === fixture.teamAId ? fixture.teamAName : fixture.teamBName}
        </p>
      )}
    </>
  );
  const base = 'w-full overflow-hidden rounded-xl bg-white text-left ring-1 ring-navy-100';
  return clickable ? (
    <button type="button" onClick={() => onSelect?.(fixture)} className={`${base} hover:ring-pitch-400`} aria-label={`Lançar ou ver o jogo ${fixture.teamAName} contra ${fixture.teamBName}`}>
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  );
}

type BracketProps = { fixtures: Fixture[]; format: ChampionshipFormat; onSelect?: (fixture: Fixture) => void };

// Knockout: one column per round, matches centered between the two games that feed them.
// League: rounds listed one after the other.
export default function ChampionshipBracket({ fixtures, format, onSelect }: BracketProps) {
  const totalRounds = fixtures.reduce((max, item) => Math.max(max, item.round), 0);
  const rounds = new Map<number, Fixture[]>();
  fixtures.forEach((item) => rounds.set(item.round, [...(rounds.get(item.round) ?? []), item]));
  const ordered = [...rounds.entries()].sort((a, b) => a[0] - b[0]);

  if (ordered.length === 0) return <p className="text-sm text-navy-600">Os jogos aparecem aqui quando o campeonato começar.</p>;

  if (format === 'league') {
    return (
      <div className="flex flex-col gap-4">
        {ordered.map(([round, list]) => (
          <div key={round}>
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-navy-500">{roundLabel(round, totalRounds, format)}</h4>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {list.map((fixture) => <li key={fixture.id}><MatchCard fixture={fixture} onSelect={onSelect} /></li>)}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto pb-2" role="group" aria-label="Chaveamento">
      <div className="flex min-w-max gap-6">
        {ordered.map(([round, list]) => (
          <div key={round} className="flex w-56 shrink-0 flex-col">
            <h4 className="mb-2 text-center text-xs font-extrabold uppercase tracking-wide text-navy-500">{roundLabel(round, totalRounds, format)}</h4>
            <ul className="flex flex-1 flex-col justify-around gap-3">
              {list.map((fixture) => (
                <li key={fixture.id} className="relative">
                  <MatchCard fixture={fixture} onSelect={onSelect} compact />
                  {round < totalRounds && <span className="pointer-events-none absolute -right-6 top-1/2 h-px w-6 bg-navy-200" aria-hidden="true" />}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
