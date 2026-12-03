import { useState } from 'react';
import type { PlayerTotals } from '@/services/championshipService';

type Props = { stats: PlayerTotals[] };

type Board = 'goals' | 'assists' | 'cards';

const BOARDS: { id: Board; label: string }[] = [
  { id: 'goals', label: 'Artilheiros' },
  { id: 'assists', label: 'Assistências' },
  { id: 'cards', label: 'Cartões' },
];

export default function ChampionshipStatsTab({ stats }: Props) {
  const [board, setBoard] = useState<Board>('goals');

  const rows = stats
    .filter((item) => (board === 'goals' ? item.goals > 0 : board === 'assists' ? item.assists > 0 : item.yellow + item.red > 0))
    .sort((a, b) => {
      if (board === 'goals') return b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name);
      if (board === 'assists') return b.assists - a.assists || b.goals - a.goals || a.name.localeCompare(b.name);
      return b.red - a.red || b.yellow - a.yellow || a.name.localeCompare(b.name);
    });

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" className="flex gap-1">
        {BOARDS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={board === item.id} onClick={() => setBoard(item.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${board === item.id ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'}`}>
            {item.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-navy-600 ring-1 ring-navy-100">Nada lançado ainda. O organizador registra gols, assistências e cartões em cada jogo.</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {rows.map((item, index) => (
            <li key={`${item.userId}-${item.teamId}`} className="flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-navy-100">
              <span className="w-6 text-center text-sm font-extrabold text-navy-500">{index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-extrabold text-navy-900">{item.name}</span>
                <span className="block truncate text-xs text-navy-500">{item.teamName} · {item.games} {item.games === 1 ? 'jogo' : 'jogos'}</span>
              </span>
              {board === 'goals' && <span className="text-sm font-extrabold text-navy-900">{item.goals} <span className="text-xs font-semibold text-navy-500">gols</span></span>}
              {board === 'assists' && <span className="text-sm font-extrabold text-navy-900">{item.assists} <span className="text-xs font-semibold text-navy-500">assist.</span></span>}
              {board === 'cards' && (
                <span className="flex items-center gap-2 text-sm font-extrabold text-navy-900">
                  <span className="flex items-center gap-1"><span className="inline-block h-4 w-3 rounded-sm bg-yellow-400" aria-hidden="true" />{item.yellow}<span className="sr-only"> amarelos</span></span>
                  <span className="flex items-center gap-1"><span className="inline-block h-4 w-3 rounded-sm bg-red-600" aria-hidden="true" />{item.red}<span className="sr-only"> vermelhos</span></span>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
