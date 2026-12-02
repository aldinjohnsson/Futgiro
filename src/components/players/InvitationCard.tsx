import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { formatMatchWhen } from '@/lib/profileOptions';
import { PlayerServiceError, respondToInvitation } from '@/services/playerService';
import type { InvitationStatus, MatchInvitation } from '@/types/futgiro';

export const STATUS_LABELS: Record<InvitationStatus, string> = {
  pending: 'Aguardando resposta',
  accepted: 'Aceito',
  declined: 'Recusado',
  cancelled: 'Cancelado',
};

export const STATUS_CLASSES: Record<InvitationStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-100',
  accepted: 'bg-pitch-50 text-pitch-800 ring-pitch-200',
  declined: 'bg-navy-50 text-navy-600 ring-navy-100',
  cancelled: 'bg-navy-50 text-navy-500 ring-navy-100',
};

type InvitationCardProps = {
  invitation: MatchInvitation;
  courtName: string | undefined;
  // Called after the answer was saved, or after a failure that means the invitation changed.
  onAnswered: () => void;
};

// An invitation received, with Aceitar / Recusar while it is still pending.
export default function InvitationCard({ invitation, courtName, onAnswered }: InvitationCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isPending = invitation.status === 'pending';

  const answer = async (accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await respondToInvitation(invitation.id, accept);
      onAnswered();
    } catch (caught) {
      setError(caught instanceof PlayerServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      onAnswered();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-extrabold text-navy-900">{invitation.inviterName} chamou você para jogar</p>
        {!isPending && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${STATUS_CLASSES[invitation.status]}`}>
            {STATUS_LABELS[invitation.status]}
          </span>
        )}
      </div>
      <p className="mt-1 text-sm font-semibold text-navy-700">
        {formatMatchWhen(invitation.startsAt)} · {courtName ?? 'Quadra'} · {invitation.modality}
      </p>
      <p className="mt-0.5 text-xs text-navy-500">
        {invitation.requiresPayment ? 'Partida com pagamento pelo app' : 'Sem pagamento pelo app'}
        {invitation.asGoalkeeper ? ' · Como goleiro' : ''}
      </p>
      {error && (
        <div role="alert" className="mt-2">
          <p className="text-xs font-semibold text-red-700">{error}</p>
          {error.startsWith('Avalie') && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('futgiro:evaluate'))}
              className="mt-2 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400"
            >
              Avaliar agora
            </button>
          )}
        </div>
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
