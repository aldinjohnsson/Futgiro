import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Crown, Loader2 } from 'lucide-react';
import PersonAvatar from '@/components/friends/PersonAvatar';
import TeamBadge from '@/components/teams/TeamBadge';
import { ChampionshipServiceError, fetchTeamRoster, type ChampionshipTeam, type RosterPlayer } from '@/services/championshipService';

type Props = {
  championshipId: string;
  team: ChampionshipTeam;
  minPlayers: number;
  note?: string;
  actions?: ReactNode;
};

// A team row that expands into its roster (players, goals, assists, ranking), used before approving a team.
export default function TeamReviewCard({ championshipId, team, minPlayers, note, actions }: Props) {
  const [open, setOpen] = useState(false);
  const [roster, setRoster] = useState<RosterPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const short = team.playersCount < minPlayers;

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !roster) {
      try {
        setRoster(await fetchTeamRoster(championshipId, team.teamId));
        setError(null);
      } catch (caught) {
        setError(caught instanceof ChampionshipServiceError ? caught.message : 'Não foi possível carregar os jogadores.');
      }
    }
  };

  return (
    <li className="rounded-xl bg-white ring-1 ring-navy-100">
      <div className="flex items-center justify-between gap-2 p-3">
        <button type="button" onClick={() => void toggle()} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0">
            <TeamBadge name={team.name} color={team.color} />
            <span className="block truncate text-xs text-navy-500">
              Capitão {team.captainName} ·{' '}
              <span className={short ? 'font-bold text-red-700' : ''}>{team.playersCount} {team.playersCount === 1 ? 'jogador' : 'jogadores'}{short ? ` (mínimo ${minPlayers})` : ''}</span>
              {note ? ` · ${note}` : ''}
            </span>
          </span>
          {open ? <ChevronUp className="ml-auto h-4 w-4 shrink-0 text-navy-400" aria-hidden="true" /> : <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-navy-400" aria-hidden="true" />}
        </button>
        {actions && <span className="flex shrink-0 gap-2">{actions}</span>}
      </div>
      {open && (
        <div className="border-t border-navy-100 p-3">
          {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
          {!roster && !error && <Loader2 className="h-4 w-4 animate-spin text-navy-400" aria-label="Carregando" />}
          {roster && (
            <ul className="flex flex-col gap-1.5">
              {roster.map((player) => (
                <li key={player.userId} className="flex items-center gap-3">
                  <PersonAvatar name={player.name} avatarUrl={player.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-bold text-navy-900">
                      {player.name}
                      {player.isCaptain && <Crown className="h-3.5 w-3.5 text-yellow-500" aria-label="Capitão" />}
                    </span>
                    <span className="block truncate text-xs text-navy-500">
                      {[player.positions.join(', '), `${player.matchesPlayed} ${player.matchesPlayed === 1 ? 'partida' : 'partidas'}`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-navy-600">
                    <span className="block font-bold">{player.goals} G · {player.assists} A · {player.saves} D</span>
                    <span className="block">{player.rank ? `#${player.rank}` : 'sem ranking'} · {player.points} pts</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
