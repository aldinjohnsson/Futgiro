import { useState } from 'react';
import { Loader2, Shuffle } from 'lucide-react';
import FormField, { INPUT_CLASS } from '@/components/common/FormField';
import { drawTeams } from '@/lib/teamDraw';
import { POSITION_OPTIONS } from '@/lib/profileOptions';
import { MatchServiceError, saveTeamAssignments, setPlayerPosition } from '@/services/matchService';
import type { Match, MatchPlayer, PlayerPosition } from '@/types/futgiro';

type TeamDrawPanelProps = {
  match: Match;
  onChanged: () => void;
  // Participants only see the teams; drawing belongs to the match owner.
  readOnly?: boolean;
};

const TEAM_COLORS = ['bg-pitch-500', 'bg-sky-500', 'bg-amber-400', 'bg-rose-500', 'bg-teal-500', 'bg-navy-500'];
const GENERIC_ERROR = 'Algo deu errado. Tente novamente.';

// Rows of the mini field, from the opponent's goal (top) to the team's own goal (bottom).
const PITCH_ROWS: { top: number; positions: PlayerPosition[] }[] = [
  { top: 14, positions: ['forward'] },
  { top: 36, positions: ['midfielder'] },
  { top: 57, positions: ['defensive_midfielder'] },
  { top: 77, positions: ['fullback', 'defender'] },
  { top: 92, positions: ['goalkeeper'] },
];

const shortName = (name: string) => {
  const first = name.trim().split(' ')[0];
  return first.length > 9 ? `${first.slice(0, 8)}.` : first;
};

// Fullbacks go to the edges of the defense line, center backs in the middle.
const orderRow = (players: MatchPlayer[]) => {
  const fullbacks = players.filter((player) => player.position === 'fullback');
  const others = players.filter((player) => player.position !== 'fullback');
  const left = fullbacks.slice(0, Math.ceil(fullbacks.length / 2));
  const right = fullbacks.slice(left.length);
  return [...left, ...others, ...right];
};

function MiniPitch({ players, color }: { players: MatchPlayer[]; color: string }) {
  return (
    <div
      className="relative mx-4 mb-3 aspect-[4/5] overflow-hidden rounded-xl bg-pitch-600 ring-1 ring-pitch-700"
      role="img"
      aria-label={`Campo com ${players.filter((player) => player.position).length} jogador(es) nas posições`}
    >
      <div className="absolute inset-2 rounded-md border-2 border-white/60" aria-hidden="true" />
      <div className="absolute inset-x-2 top-1/2 border-t-2 border-white/60" aria-hidden="true" />
      <div className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/60" aria-hidden="true" />
      <div className="absolute inset-x-[28%] top-2 h-[14%] border-2 border-t-0 border-white/60" aria-hidden="true" />
      <div className="absolute inset-x-[28%] bottom-2 h-[14%] border-2 border-b-0 border-white/60" aria-hidden="true" />
      {PITCH_ROWS.map((row) => {
        const rowPlayers = orderRow(players.filter((player) => player.position && row.positions.includes(player.position)));
        return rowPlayers.map((player, index) => (
          <div
            key={player.id}
            className="absolute flex w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            style={{ top: `${row.top}%`, left: `${((index + 1) / (rowPlayers.length + 1)) * 100}%` }}
          >
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white shadow ring-2 ring-white ${
                player.isGoalkeeper ? 'bg-amber-500' : color
              }`}
            >
              {player.name.trim().charAt(0).toUpperCase()}
            </span>
            <span className="mt-0.5 max-w-full truncate rounded bg-navy-900/70 px-1 text-[10px] font-bold text-white">
              {shortName(player.name)}
            </span>
          </div>
        ));
      })}
    </div>
  );
}

const groupByTeam = (players: MatchPlayer[]) => {
  const teams = new Map<number, MatchPlayer[]>();
  for (const player of players) {
    if (player.teamNumber === null) continue;
    teams.set(player.teamNumber, [...(teams.get(player.teamNumber) ?? []), player]);
  }
  return [...teams.entries()].sort(([a], [b]) => a - b);
};

export default function TeamDrawPanel({ match, onChanged, readOnly = false }: TeamDrawPanelProps) {
  const [playersPerTeam, setPlayersPerTeam] = useState('5');
  const [error, setError] = useState<string | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null);

  const changePosition = async (playerId: string, position: PlayerPosition) => {
    setBusyPlayerId(playerId);
    setError(null);
    try {
      await setPlayerPosition(playerId, position);
      onChanged();
    } catch (caught) {
      setError(caught instanceof MatchServiceError ? caught.message : GENERIC_ERROR);
    } finally {
      setBusyPlayerId(null);
    }
  };

  const teams = groupByTeam(match.players);
  const unassigned = match.players.filter((player) => player.teamNumber === null);
  const perTeam = Number(playersPerTeam);

  const handleDraw = async () => {
    if (match.players.length < 2) {
      setError('Adicione pelo menos 2 jogadores para sortear os times.');
      return;
    }
    if (!Number.isInteger(perTeam) || perTeam < 1 || perTeam > match.players.length) {
      setError('Informe quantos jogadores terá cada time.');
      return;
    }
    if (Math.ceil(match.players.length / perTeam) < 2) {
      setError('Com essa quantidade, só sairia um time. Diminua o número por time.');
      return;
    }

    setIsDrawing(true);
    setError(null);
    try {
      const assignments = drawTeams(
        match.players.map((player) => ({ id: player.id, isGoalkeeper: player.isGoalkeeper })),
        perTeam,
      );
      await saveTeamAssignments(assignments);
      onChanged();
    } catch (caught) {
      setError(caught instanceof MatchServiceError ? caught.message : GENERIC_ERROR);
    } finally {
      setIsDrawing(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {!readOnly && (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleDraw();
        }}
        noValidate
        className="flex flex-col gap-4 rounded-2xl bg-navy-50 p-4 ring-1 ring-navy-100 sm:flex-row sm:items-end"
      >
        <FormField label="Jogadores por time" htmlFor="players-per-team" hint={`${match.players.length} jogador(es) na partida.`}>
          <input
            id="players-per-team"
            type="number"
            inputMode="numeric"
            min={1}
            max={Math.max(match.players.length, 1)}
            className={`${INPUT_CLASS} sm:w-40`}
            value={playersPerTeam}
            onChange={(event) => setPlayersPerTeam(event.target.value)}
          />
        </FormField>
        <button
          type="submit"
          disabled={isDrawing}
          className="flex items-center justify-center gap-2 rounded-xl bg-pitch-500 px-6 py-3 text-sm font-bold text-navy-900 shadow-lg shadow-pitch-500/25 transition-all hover:bg-pitch-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDrawing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Shuffle className="h-4 w-4" aria-hidden="true" />}
          {teams.length > 0 ? 'Sortear novamente' : 'Sortear times'}
        </button>
      </form>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-100">
          {error}
        </p>
      )}

      {teams.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-navy-200 p-6 text-center text-sm text-navy-500">
          {readOnly
            ? 'Os times ainda não foram montados. Quando o organizador sortear, eles aparecem aqui.'
            : 'Os times ainda não foram sorteados. Defina o tamanho de cada time e sorteie.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {teams.map(([teamNumber, players]) => (
            <section
              key={teamNumber}
              aria-label={`Time ${teamNumber}`}
              className="overflow-hidden rounded-2xl bg-white ring-1 ring-navy-100"
            >
              <header className="flex items-center justify-between px-4 py-3">
                <h3 className="text-sm font-extrabold text-navy-900">Time {teamNumber}</h3>
                <span className={`h-3 w-3 rounded-full ${TEAM_COLORS[(teamNumber - 1) % TEAM_COLORS.length]}`} aria-hidden="true" />
              </header>
              <MiniPitch players={players} color={TEAM_COLORS[(teamNumber - 1) % TEAM_COLORS.length]} />
              {players.some((player) => !player.position) && (
                <p className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                  {readOnly
                    ? 'Jogadores sem posição não aparecem no campo.'
                    : 'Defina a posição dos jogadores sem posição para colocá-los no campo.'}
                </p>
              )}
              <ul className="flex flex-col divide-y divide-navy-100 border-t border-navy-100">
                {players.map((player) => (
                  <li key={player.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="truncate font-semibold text-navy-800">{player.name}</span>
                    {readOnly ? (
                      player.position && (
                        <span className="shrink-0 rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-bold text-navy-700">
                          {POSITION_OPTIONS.find((option) => option.value === player.position)?.label}
                        </span>
                      )
                    ) : (
                      <select
                        aria-label={`Posição de ${player.name}`}
                        value={player.position ?? ''}
                        disabled={busyPlayerId !== null}
                        onChange={(event) => void changePosition(player.id, event.target.value as PlayerPosition)}
                        className="shrink-0 rounded-lg border border-navy-100 bg-white px-2 py-1 text-xs font-bold text-navy-800 focus:border-pitch-500 focus:outline-none"
                      >
                        <option value="" disabled>
                          Posição
                        </option>
                        {POSITION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {!readOnly && teams.length > 0 && unassigned.length > 0 && (
        <p className="text-xs text-navy-500">
          {unassigned.length} jogador(es) entraram depois do sorteio. Sorteie novamente para incluí-los.
        </p>
      )}
    </div>
  );
}