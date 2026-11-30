import { BellRing } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import InvitationCard from '@/components/players/InvitationCard';
import type { Court, MatchInvitation } from '@/types/futgiro';

type InvitationPopupProps = {
  invitations: MatchInvitation[];
  courts: Court[];
  onAnswered: () => void;
  onLater: () => void;
  onOpenManager: () => void;
};

// Appears on its own when a new invitation arrives.
export default function InvitationPopup({ invitations, courts, onAnswered, onLater, onOpenManager }: InvitationPopupProps) {
  const titleId = 'invitation-popup-title';
  // Answered cards stay on screen until the person closes, so a result is never yanked away.
  const stillPending = invitations.filter((item) => item.status === 'pending').length;

  return (
    <ModalShell titleId={titleId} onClose={onLater}>
      <div className="flex items-start gap-3 border-b border-navy-100 p-5 sm:p-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pitch-100 text-pitch-800">
          <BellRing className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            {stillPending === 0
              ? 'Convite respondido'
              : stillPending === 1
                ? 'Você recebeu um convite'
                : `Você recebeu ${stillPending} convites`}
          </h2>
          <p className="mt-1 text-sm text-navy-500">
            {stillPending === 0 ? 'Tudo certo por aqui.' : 'Aceite para entrar na partida ou responda depois.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 overflow-y-auto p-5 sm:p-6">
        {invitations.map((invitation) => (
          <InvitationCard
            key={invitation.id}
            invitation={invitation}
            courtName={courts.find((court) => court.id === invitation.courtId)?.name}
            onAnswered={onAnswered}
          />
        ))}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onLater}
            className="rounded-xl bg-navy-900 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-navy-700"
          >
            {stillPending === 0 ? 'Fechar' : 'Responder depois'}
          </button>
          <button
            type="button"
            onClick={onOpenManager}
            className="rounded-xl bg-navy-50 px-5 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100"
          >
            Ver meus convites
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
