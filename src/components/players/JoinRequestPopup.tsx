import { UserPlus } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import JoinRequestCard from '@/components/players/JoinRequestCard';
import type { Court, JoinRequestForReview } from '@/types/futgiro';

type JoinRequestPopupProps = {
  requests: JoinRequestForReview[];
  courts: Court[];
  onAnswered: () => void;
  onLater: () => void;
  onOpenManager: () => void;
};

// Appears on its own when someone asks to join one of my public matches.
export default function JoinRequestPopup({ requests, courts, onAnswered, onLater, onOpenManager }: JoinRequestPopupProps) {
  const titleId = 'join-request-popup-title';
  const pending = requests.filter((item) => item.status === 'pending').length;

  return (
    <ModalShell titleId={titleId} onClose={onLater}>
      <div className="flex items-start gap-3 border-b border-navy-100 p-5 sm:p-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pitch-100 text-pitch-800">
          <UserPlus className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            {pending === 0
              ? 'Pedido respondido'
              : pending === 1
                ? 'Alguém quer jogar na sua partida'
                : `${pending} pessoas querem jogar nas suas partidas`}
          </h2>
          <p className="mt-1 text-sm text-navy-500">
            {pending === 0 ? 'Tudo certo por aqui.' : 'Veja o perfil e aceite ou recuse. Você também pode responder depois.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 overflow-y-auto p-5 sm:p-6">
        {requests.map((request) => (
          <JoinRequestCard
            key={request.id}
            request={request}
            courtName={courts.find((court) => court.id === request.courtId)?.name}
            onAnswered={onAnswered}
          />
        ))}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onLater}
            className="rounded-xl bg-navy-900 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-navy-700"
          >
            {pending === 0 ? 'Fechar' : 'Responder depois'}
          </button>
          <button
            type="button"
            onClick={onOpenManager}
            className="rounded-xl bg-navy-50 px-5 py-3 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100"
          >
            Ver todos os pedidos
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
