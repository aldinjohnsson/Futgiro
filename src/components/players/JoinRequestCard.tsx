import { useState } from 'react';
import { ChevronDown, Loader2, MapPin } from 'lucide-react';
import { STATUS_CLASSES } from '@/components/players/InvitationCard';
import { FOOT_OPTIONS, POSITION_OPTIONS, formatMatchWhen } from '@/lib/profileOptions';
import { JoinRequestServiceError, respondToJoinRequest } from '@/services/joinRequestService';
import type { JoinRequestForReview, JoinRequestStatus } from '@/types/futgiro';

const REVIEW_STATUS_LABELS: Record<JoinRequestStatus, string> = {
  pending: 'Aguardando você',
  accepted: 'Aceito',
  declined: 'Recusado',
  cancelled: 'Cancelado',
};

const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

type JoinRequestCardProps = {
  request: JoinRequestForReview;
  courtName: string | undefined;
  // Called after the answer was saved, or after a failure that means the request changed.
  onAnswered: () => void;
};

// A request to join one of my matches: who asked, their profile and stats, and Aceitar / Recusar.
export default function JoinRequestCard({ request, courtName, onAnswered }: JoinRequestCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const isPending = request.status === 'pending';

  const foot = FOOT_OPTIONS.find((option) => option.value === request.dominantFoot)?.label;
  const place = [request.neighborhood, [request.city, request.state].filter(Boolean).join('/')].filter(Boolean).join(', ');

  const answer = async (accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await respondToJoinRequest(request.id, accept);
      onAnswered();
    } catch (caught) {
      setError(caught instanceof JoinRequestServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      onAnswered();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
      <div className="flex gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-pitch-100 text-lg font-extrabold text-pitch-800">
          {request.avatarUrl ? (
            <img src={request.avatarUrl} alt={`Foto de ${request.requesterName}`} className="h-full w-full object-cover" />
          ) : (
            getInitials(request.requesterName)
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-extrabold text-navy-900">
              {request.requesterName}
              {request.age !== null && <span className="ml-2 font-semibold text-navy-500">{request.age} anos</span>}
            </p>
            {!isPending && (
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${STATUS_CLASSES[request.status]}`}>
                {REVIEW_STATUS_LABELS[request.status]}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm font-semibold text-navy-700">
            Quer jogar {formatMatchWhen(request.startsAt)} · {courtName ?? 'Quadra'} · {request.modality}
            {request.asGoalkeeper ? ' (como goleiro)' : ''}
          </p>
          {request.message && (
            <p className="mt-2 rounded-xl bg-navy-50 px-3 py-2 text-sm text-navy-700">“{request.message}”</p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowProfile((open) => !open)}
        aria-expanded={showProfile}
        className="mt-3 flex items-center gap-1.5 text-sm font-bold text-pitch-800"
      >
        Ver perfil do jogador
        <ChevronDown className={`h-4 w-4 transition-transform ${showProfile ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {showProfile && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl bg-navy-50 p-4">
          {place && (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-700">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              {place}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {foot && <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-navy-700">{foot}</span>}
            {request.positions.map((item) => (
              <span key={item} className="rounded-full bg-pitch-50 px-2.5 py-1 text-xs font-bold text-pitch-800">
                {POSITION_OPTIONS.find((option) => option.value === item)?.label ?? item}
              </span>
            ))}
          </div>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white p-3">
              <dt className="text-xs font-semibold text-navy-500">Partidas jogadas</dt>
              <dd className="text-lg font-extrabold text-navy-900">{request.matchesPlayed}</dd>
            </div>
            <div className="rounded-xl bg-white p-3">
              <dt className="text-xs font-semibold text-navy-500">Avaliações</dt>
              <dd className="text-sm font-bold text-navy-400">Em breve</dd>
            </div>
            <div className="rounded-xl bg-white p-3">
              <dt className="text-xs font-semibold text-navy-500">Feedbacks</dt>
              <dd className="text-sm font-bold text-navy-400">Em breve</dd>
            </div>
          </dl>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      {isPending && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void answer(true)}
            className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Aceitar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void answer(false)}
            className="rounded-lg bg-navy-50 px-4 py-2 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:opacity-60"
          >
            Recusar
          </button>
        </div>
      )}
    </article>
  );
}
