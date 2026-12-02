import { useEffect, useState } from 'react';
import { Check, Loader2, MapPin, Send, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import ModalShell from '@/components/common/ModalShell';
import { FOOT_OPTIONS, POSITION_OPTIONS, formatAvailabilityWindow } from '@/lib/profileOptions';
import {
  PlayerServiceError,
  fetchAvailablePlayers,
  invitePlayer,
  type PlayerFilters,
} from '@/services/playerService';
import type { AvailablePlayer, PlayerPosition } from '@/types/futgiro';

export type InviteMatchOption = {
  id: string;
  label: string;
};

type PlayersModalProps = {
  onClose: () => void;
  // Upcoming matches the person organizes; players can be invited to them.
  matches: InviteMatchOption[];
  // Match preselected for inviting (for example the one just created).
  initialMatchId?: string;
};

const positionLabel = (value: PlayerPosition) => POSITION_OPTIONS.find((option) => option.value === value)?.label ?? value;

const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

export default function PlayersModal({ onClose, matches, initialMatchId }: PlayersModalProps) {
  const titleId = 'players-modal-title';
  const [city, setCity] = useState('');
  const [position, setPosition] = useState<PlayerFilters['position']>('');
  const [matchId, setMatchId] = useState(
    initialMatchId && matches.some((match) => match.id === initialMatchId) ? initialMatchId : matches[0]?.id ?? '',
  );
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [inviteMessage, setInviteMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [players, setPlayers] = useState<AvailablePlayer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isActive = true;
    setIsLoading(true);
    setError(null);
    // Waits a moment while the city is being typed.
    const timer = window.setTimeout(() => {
      fetchAvailablePlayers({ city, position, matchId })
        .then((found) => {
          if (isActive) setPlayers(found);
        })
        .catch((caught) => {
          if (isActive) setError(caught instanceof PlayerServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
        })
        .finally(() => {
          if (isActive) setIsLoading(false);
        });
    }, 350);
    return () => {
      isActive = false;
      window.clearTimeout(timer);
    };
  }, [city, position, matchId, attempt]);

  const handleInvite = async (player: AvailablePlayer, asGoalkeeper: boolean) => {
    if (!matchId) return;
    setInvitingId(player.id);
    setInviteMessage(null);
    try {
      await invitePlayer(matchId, player.id, asGoalkeeper);
      setPlayers((current) => current.map((item) => (item.id === player.id ? { ...item, invitationPending: true } : item)));
      setInviteMessage({ text: `Convite enviado para ${player.name}.`, isError: false });
    } catch (caught) {
      setInviteMessage({
        text: caught instanceof PlayerServiceError ? caught.message : 'Não foi possível enviar o convite.',
        isError: true,
      });
    } finally {
      setInvitingId(null);
    }
  };

  return (
    <ModalShell titleId={titleId} onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            Buscar jogadores
          </h2>
          <p className="mt-1 text-sm text-navy-500">Jogadores que marcaram “Estou disponível pra jogo”.</p>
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

      <div className="flex flex-col gap-3 overflow-y-auto p-5 sm:p-6">
        {matches.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="players-match" className="text-sm font-bold text-navy-800">
              Convidar para qual partida?
            </label>
            <select
              id="players-match"
              className={INPUT_CLASS}
              value={matchId}
              onChange={(event) => {
                setMatchId(event.target.value);
                setInviteMessage(null);
              }}
            >
              <option value="">Só ver jogadores disponíveis</option>
              {matches.map((match) => (
                <option key={match.id} value={match.id}>
                  {match.label}
                </option>
              ))}
            </select>
            {matchId ? (
              <p className="text-xs text-navy-500">
                Mostrando só quem está livre no horário dessa partida.
              </p>
            ) : (
              <p className="text-xs font-semibold text-amber-800">
                Escolha uma partida acima para aparecer o botão Convidar.
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-xl bg-navy-50 px-4 py-3 text-xs font-semibold text-navy-600">
            Crie uma partida para poder convidar jogadores.
          </p>
        )}
        {inviteMessage && (
          <p
            role={inviteMessage.isError ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${
              inviteMessage.isError ? 'bg-red-50 text-red-700 ring-red-100' : 'bg-pitch-50 text-pitch-800 ring-pitch-200'
            }`}
          >
            {inviteMessage.text}
          </p>
        )}
        <input
          className={INPUT_CLASS}
          value={city}
          onChange={(event) => setCity(event.target.value)}
          placeholder="Filtrar por cidade"
          aria-label="Filtrar por cidade"
          maxLength={80}
        />
        <div role="group" aria-label="Filtrar por posição" className="flex flex-wrap gap-2">
          {[{ value: '' as const, label: 'Todas' }, ...POSITION_OPTIONS].map((option) => {
            const pressed = position === option.value;
            return (
              <button
                key={option.value || 'all'}
                type="button"
                aria-pressed={pressed}
                onClick={() => setPosition(option.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 transition-colors ${
                  pressed ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-navy-700 ring-navy-100 hover:ring-navy-300'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {isLoading && (
          <p className="flex items-center justify-center gap-2 py-8 text-sm font-semibold text-navy-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Buscando jogadores...
          </p>
        )}

        {!isLoading && error && (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-red-50 p-4 ring-1 ring-red-100">
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => setAttempt((current) => current + 1)}
              className="rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-red-700 ring-1 ring-red-200"
            >
              Tentar de novo
            </button>
          </div>
        )}

        {!isLoading && !error && players.length === 0 && (
          <p className="py-8 text-center text-sm text-navy-500">
            Nenhum jogador disponível com esses filtros por enquanto.
          </p>
        )}

        {!isLoading && !error && players.length > 0 && (
          <ul className="flex flex-col gap-3">
            {players.map((player) => (
              <li key={player.id}>
                <PlayerCard
                  player={player}
                  canInvite={matchId !== ''}
                  isInviting={invitingId === player.id}
                  onInvite={(asGoalkeeper) => void handleInvite(player, asGoalkeeper)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
}

type PlayerCardProps = {
  player: AvailablePlayer;
  canInvite: boolean;
  isInviting: boolean;
  onInvite: (asGoalkeeper: boolean) => void;
};

function PlayerCard({ player, canInvite, isInviting, onInvite }: PlayerCardProps) {
  const [asGoalkeeper, setAsGoalkeeper] = useState(false);
  const isGoalkeeper = player.positions.includes('goalkeeper');
  const foot = FOOT_OPTIONS.find((option) => option.value === player.dominantFoot)?.label;
  const place = [player.neighborhood, [player.city, player.state].filter(Boolean).join('/')].filter(Boolean).join(', ');

  return (
    <article className="flex gap-4 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
      <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-pitch-100 text-xl font-extrabold text-pitch-800">
        {player.avatarUrl ? (
          <img src={player.avatarUrl} alt={`Foto de ${player.name}`} className="h-full w-full object-cover" />
        ) : (
          getInitials(player.name)
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-base font-extrabold text-navy-900">
          {player.name}
          {player.age !== null && <span className="ml-2 text-sm font-semibold text-navy-500">{player.age} anos</span>}
        </h3>
        {place && (
          <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-navy-500">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{place}</span>
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {foot && <span className="rounded-full bg-navy-50 px-2.5 py-1 text-xs font-bold text-navy-700">{foot}</span>}
          {player.positions.map((item) => (
            <span key={item} className="rounded-full bg-pitch-50 px-2.5 py-1 text-xs font-bold text-pitch-800">
              {positionLabel(item)}
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs font-semibold text-pitch-800">
          Disponível {formatAvailabilityWindow(player.availableFrom, player.availableUntil)}
        </p>
        <p className="mt-1 text-xs text-navy-500">
          {player.matchesPlayed === 1 ? '1 partida jogada' : `${player.matchesPlayed} partidas jogadas`}
          <span className="text-navy-400"> · Avaliações em breve</span>
        </p>

        {canInvite && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {player.invitationPending ? (
              <span className="flex items-center gap-1.5 rounded-lg bg-navy-50 px-3 py-2 text-sm font-bold text-navy-600">
                <Check className="h-4 w-4" aria-hidden="true" />
                Convite enviado
              </span>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isInviting}
                  onClick={() => onInvite(isGoalkeeper && asGoalkeeper)}
                  className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:opacity-60"
                >
                  {isInviting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  Convidar
                </button>
                {isGoalkeeper && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-navy-700">
                    <input
                      type="checkbox"
                      checked={asGoalkeeper}
                      onChange={(event) => setAsGoalkeeper(event.target.checked)}
                      className="h-4 w-4 rounded border-navy-300"
                    />
                    Como goleiro
                  </label>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}