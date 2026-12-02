import { useEffect, useState } from 'react';
import { Loader2, MapPin, UserCheck, UserMinus, UserPlus, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import EvaluationChips from '@/components/feedback/EvaluationChips';
import LevelBadge from '@/components/feedback/LevelBadge';
import PersonAvatar from '@/components/friends/PersonAvatar';
import { formatDayMonth } from '@/lib/format';
import { FOOT_OPTIONS, POSITION_OPTIONS } from '@/lib/profileOptions';
import {
  fetchPlayerFeedback,
  fetchReceivedEvaluations,
  type PlayerFeedback,
  type ReceivedEvaluation,
} from '@/services/feedbackService';
import {
  fetchPersonStats,
  FriendServiceError,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
  type Person,
  type PersonStats,
} from '@/services/friendService';

type PersonProfileModalProps = {
  person: Person;
  onClose: () => void;
  // Called after any change in the friendship so lists reload.
  onChanged: () => void;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export default function PersonProfileModal({ person, onClose, onChanged }: PersonProfileModalProps) {
  const [stats, setStats] = useState<PersonStats | null>(null);
  const [feedback, setFeedback] = useState<PlayerFeedback | null>(null);
  const [received, setReceived] = useState<ReceivedEvaluation[]>([]);
  const [relation, setRelation] = useState(person.relation);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPersonStats(person.id)
      .then((value) => active && setStats(value))
      .catch(() => active && setStats(null));
    fetchPlayerFeedback(person.id)
      .then((value) => active && setFeedback(value))
      .catch(() => undefined);
    fetchReceivedEvaluations(person.id)
      .then((value) => active && setReceived(value))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [person.id]);

  const run = async (action: () => Promise<void>, next: typeof relation) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      setRelation(next);
      onChanged();
    } catch (caught) {
      setError(caught instanceof FriendServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setIsBusy(false);
    }
  };

  const foot = FOOT_OPTIONS.find((option) => option.value === person.dominantFoot)?.label;
  const place = [person.neighborhood, [person.city, person.state].filter(Boolean).join('/')].filter(Boolean).join(', ');
  const positionLabel = (value: string) => POSITION_OPTIONS.find((option) => option.value === value)?.label ?? value;

  const statTiles: { label: string; value: number }[] = stats
    ? [
        { label: 'Partidas jogadas', value: stats.matchesPlayed },
        { label: 'Como goleiro', value: stats.goalkeeperMatches },
        { label: 'Próximas partidas', value: stats.upcomingMatches },
        { label: 'Jogos com você', value: stats.sharedMatches },
        ...(feedback
          ? [
              { label: 'Gols', value: feedback.goals },
              { label: 'Assistências', value: feedback.assists },
              { label: 'Defesas', value: feedback.saves },
              { label: 'Campeonatos disputados', value: feedback.championships },
            ]
          : []),
      ]
    : [];

  return (
    <ModalShell titleId="person-profile-title" onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <PersonAvatar name={person.name} avatarUrl={person.avatarUrl} size="lg" />
          <div className="min-w-0">
            <h2 id="person-profile-title" className="truncate text-xl font-extrabold text-navy-900">
              {person.name}
            </h2>
            {person.age !== null && <p className="text-sm font-semibold text-navy-500">{person.age} anos</p>}
            {place && (
              <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-navy-500">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{place}</span>
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="overflow-y-auto p-5 sm:p-6">
        <div className="flex flex-wrap gap-1.5">
          {foot && <span className="rounded-full bg-navy-50 px-2.5 py-1 text-xs font-bold text-navy-700">{foot}</span>}
          {person.positions.map((item) => (
            <span key={item} className="rounded-full bg-pitch-50 px-2.5 py-1 text-xs font-bold text-pitch-800">
              {positionLabel(item)}
            </span>
          ))}
          {!foot && person.positions.length === 0 && <span className="text-sm text-navy-500">Sem detalhes de jogador ainda.</span>}
        </div>

        {feedback && (
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-navy-50 p-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-navy-500">Pontuação do perfil</p>
              <p className="text-2xl font-extrabold text-navy-900">{feedback.points}</p>
              {feedback.rank && <p className="text-xs font-semibold text-navy-500">{feedback.rank}º no ranking</p>}
            </div>
            <LevelBadge points={feedback.points} />
          </div>
        )}

        <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-navy-500">Estatísticas</h3>
        {stats ? (
          <>
            <dl className="mt-2 grid grid-cols-2 gap-3">
              {statTiles.map((tile) => (
                <div key={tile.label} className="rounded-2xl bg-navy-50 p-4">
                  <dd className="text-2xl font-extrabold text-navy-900">{tile.value}</dd>
                  <dt className="text-xs font-semibold text-navy-500">{tile.label}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-navy-500">
              {plural(stats.matchesPlayed, 'partida concluída', 'partidas concluídas')}. Gols e avaliações em breve.
            </p>
          </>
        ) : (
          <p className="mt-2 flex items-center gap-2 text-sm text-navy-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando…
          </p>
        )}

        {received.length > 0 && (
          <>
            <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-navy-500">Avaliações recebidas</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {received.slice(0, 10).map((item) => (
                <li key={item.id} className={`rounded-xl p-3 ring-1 ring-navy-100 ${item.voided ? 'opacity-50' : ''}`}>
                  <p className="text-xs font-bold text-navy-600">{item.evaluatorName} · {formatDayMonth(item.startsAt)}{item.voided ? ' · anulada' : ''}</p>
                  <div className="mt-1">
                    <EvaluationChips goals={item.goals} assists={item.assists} saves={item.saves} goodDefense={item.goodDefense} badGame={item.badGame} flatBall={item.flatBall} />
                  </div>
                  {item.comment && <p className="mt-1 text-xs italic text-navy-600">“{item.comment}”</p>}
                </li>
              ))}
            </ul>
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          {relation === 'none' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void run(() => sendFriendRequest(person.id), 'outgoing')}
              className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Adicionar amigo
            </button>
          )}
          {relation === 'outgoing' && (
            <>
              <span className="flex items-center gap-2 rounded-lg bg-navy-50 px-4 py-2.5 text-sm font-bold text-navy-600">
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                Pedido enviado
              </span>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void run(() => removeFriend(person.id), 'none')}
                className="rounded-lg px-3 py-2.5 text-sm font-bold text-navy-600 hover:bg-navy-50 disabled:opacity-60"
              >
                Cancelar pedido
              </button>
            </>
          )}
          {relation === 'incoming' && person.friendshipId && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void run(() => respondFriendRequest(person.friendshipId as string, true), 'friend')}
                className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
              >
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                Aceitar pedido
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void run(() => respondFriendRequest(person.friendshipId as string, false), 'none')}
                className="rounded-lg px-3 py-2.5 text-sm font-bold text-navy-600 hover:bg-navy-50 disabled:opacity-60"
              >
                Recusar
              </button>
            </>
          )}
          {relation === 'friend' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (window.confirm(`Remover ${person.name} dos seus amigos?`)) void run(() => removeFriend(person.id), 'none');
              }}
              className="flex items-center gap-2 rounded-lg bg-navy-50 px-4 py-2.5 text-sm font-bold text-navy-700 hover:bg-navy-100 disabled:opacity-60"
            >
              <UserMinus className="h-4 w-4" aria-hidden="true" />
              Desfazer amizade
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
