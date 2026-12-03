import { useState, type FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import TeamBadge from '@/components/teams/TeamBadge';
import { searchTeams, TeamServiceError, type TeamSearchResult } from '@/services/teamService';

type TeamSearchProps = {
  // Teams that must not appear (the player's own team, for a challenge).
  excludeId?: string;
  actionLabel: string;
  onPick: (team: TeamSearchResult) => void;
};

// Looks teams up by name or city and lets the person pick one.
export default function TeamSearch({ excludeId, actionLabel, onPick }: TeamSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TeamSearchResult[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (event: FormEvent) => {
    event.preventDefault();
    setIsSearching(true);
    setError(null);
    try {
      setResults((await searchTeams(query)).filter((team) => team.id !== excludeId));
    } catch (caught) {
      setError(caught instanceof TeamServiceError ? caught.message : 'Não foi possível buscar.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={(event) => void run(event)} className="flex gap-2">
        <input className={INPUT_CLASS} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou cidade do time" aria-label="Buscar times" />
        <button type="submit" disabled={isSearching} className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
          {isSearching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
          Buscar
        </button>
      </form>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
      {results && results.length === 0 && <p className="text-sm text-navy-600">Nenhum time encontrado.</p>}
      {results?.map((team) => (
        <div key={team.id} className="flex items-center justify-between gap-3 rounded-xl bg-white p-3 ring-1 ring-navy-100">
          <div className="min-w-0">
            <TeamBadge name={team.name} color={team.color} />
            <p className="mt-0.5 truncate text-xs text-navy-500">
              {[team.city, `capitão ${team.captainName}`, `${team.membersCount} jogadores`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" onClick={() => onPick(team)} className="shrink-0 rounded-lg bg-pitch-500 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-pitch-400">
            {actionLabel}
          </button>
        </div>
      ))}
    </div>
  );
}
