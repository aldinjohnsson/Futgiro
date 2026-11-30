import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import InvitationCard, { STATUS_CLASSES, STATUS_LABELS } from '@/components/players/InvitationCard';
import JoinRequestCard from '@/components/players/JoinRequestCard';
import { formatMatchWhen } from '@/lib/profileOptions';
import { JoinRequestServiceError, cancelJoinRequest } from '@/services/joinRequestService';
import { PlayerServiceError, cancelInvitation } from '@/services/playerService';
import type { Court, JoinRequestForReview, MatchInvitation, MyJoinRequest, SentInvitation } from '@/types/futgiro';

type Tab = 'received' | 'sent' | 'requests';

type InvitationsManagerProps = {
  received: MatchInvitation[];
  sent: SentInvitation[];
  reviewRequests: JoinRequestForReview[];
  myRequests: MyJoinRequest[];
  courts: Court[];
  onClose: () => void;
  onChanged: () => void;
  onMarkSeen: () => void;
  onRequestsChanged: () => void;
  onMarkRequestsSeen: () => void;
  initialTab?: Tab;
};

export default function InvitationsManager({
  received,
  sent,
  reviewRequests,
  myRequests,
  courts,
  onClose,
  onChanged,
  onMarkSeen,
  onRequestsChanged,
  onMarkRequestsSeen,
  initialTab,
}: InvitationsManagerProps) {
  const titleId = 'invitations-manager-title';
  const pendingReceived = received.filter((item) => item.status === 'pending').length;
  const pendingReview = reviewRequests.filter((item) => item.status === 'pending').length;
  const [tab, setTab] = useState<Tab>(
    initialTab ??
      (pendingReceived > 0
        ? 'received'
        : pendingReview > 0
          ? 'requests'
          : sent.length === 0 && myRequests.length > 0
            ? 'requests'
            : sent.length === 0
              ? 'received'
              : 'sent'),
  );
  const [cancelingRequestId, setCancelingRequestId] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  // Answers that were new when the list opened keep a "Novo" tag until it is closed.
  const newIds = useRef<Set<string>>(
    new Set(sent.filter((item) => item.status !== 'pending' && item.status !== 'cancelled' && !item.seen).map((item) => item.id)),
  );

  const unseenMine = myRequests.filter((item) => (item.status === 'accepted' || item.status === 'declined') && !item.seen);
  const newMineIds = useRef<Set<string>>(new Set(unseenMine.map((item) => item.id)));

  useEffect(() => {
    if (tab === 'requests' && unseenMine.length > 0) onMarkRequestsSeen();
  }, [tab, unseenMine.length, onMarkRequestsSeen]);

  useEffect(() => {
    if (tab === 'sent' && sent.some((item) => !item.seen)) onMarkSeen();
  }, [tab, sent, onMarkSeen]);

  const courtName = (courtId: string) => courts.find((court) => court.id === courtId)?.name;

  const cancel = async (invitation: SentInvitation) => {
    setCancelingId(invitation.id);
    setMessage(null);
    try {
      await cancelInvitation(invitation.id);
      setMessage({ text: `Convite para ${invitation.inviteeName} cancelado.`, isError: false });
    } catch (caught) {
      setMessage({
        text: caught instanceof PlayerServiceError ? caught.message : 'Não foi possível cancelar o convite.',
        isError: true,
      });
    } finally {
      onChanged();
      setCancelingId(null);
    }
  };

  const cancelMine = async (request: MyJoinRequest) => {
    setCancelingRequestId(request.id);
    setMessage(null);
    try {
      await cancelJoinRequest(request.id);
      setMessage({ text: 'Pedido cancelado.', isError: false });
    } catch (caught) {
      setMessage({
        text: caught instanceof JoinRequestServiceError ? caught.message : 'Não foi possível cancelar o pedido.',
        isError: true,
      });
    } finally {
      onRequestsChanged();
      setCancelingRequestId(null);
    }
  };

  const tabs: { id: Tab; label: string; badge: number }[] = [
    { id: 'received', label: 'Recebidos', badge: pendingReceived },
    { id: 'sent', label: 'Enviados', badge: sent.filter((item) => newIds.current.has(item.id)).length },
    { id: 'requests', label: 'Pedidos', badge: pendingReview + newMineIds.current.size },
  ];

  return (
    <ModalShell titleId={titleId} onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-extrabold text-navy-900">
            Convites
          </h2>
          <p className="mt-1 text-sm text-navy-500">Convites, pedidos para jogar e respostas, tudo em um só lugar.</p>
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

      <div role="tablist" aria-label="Tipo de convite" className="grid grid-cols-3 gap-2 p-5 pb-0 sm:px-6">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setTab(item.id);
              setMessage(null);
            }}
            className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${
              tab === item.id ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'
            }`}
          >
            {item.label}
            {item.badge > 0 && (
              <span className="rounded-full bg-pitch-500 px-2 py-0.5 text-xs font-extrabold text-navy-900">{item.badge}</span>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 overflow-y-auto p-5 sm:p-6">
        {message && (
          <p
            role={message.isError ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${
              message.isError ? 'bg-red-50 text-red-700 ring-red-100' : 'bg-pitch-50 text-pitch-800 ring-pitch-200'
            }`}
          >
            {message.text}
          </p>
        )}

        {tab === 'received' && (
          <>
            {received.length === 0 && (
              <p className="py-8 text-center text-sm text-navy-500">Você ainda não recebeu convites.</p>
            )}
            {received.map((invitation) => (
              <InvitationCard
                key={invitation.id}
                invitation={invitation}
                courtName={courtName(invitation.courtId)}
                onAnswered={onChanged}
              />
            ))}
          </>
        )}

        {tab === 'sent' && (
          <>
            {sent.length === 0 && (
              <p className="py-8 text-center text-sm text-navy-500">
                Você ainda não convidou ninguém. Use “Buscar jogadores” para chamar quem está disponível.
              </p>
            )}
            {sent.map((invitation) => (
              <article key={invitation.id} className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-extrabold text-navy-900">
                    {invitation.inviteeName}
                    {newIds.current.has(invitation.id) && (
                      <span className="ml-2 rounded-full bg-pitch-500 px-2 py-0.5 text-xs font-extrabold text-navy-900">
                        Novo
                      </span>
                    )}
                  </p>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${STATUS_CLASSES[invitation.status]}`}
                  >
                    {STATUS_LABELS[invitation.status]}
                  </span>
                </div>
                <p className="mt-1 text-sm font-semibold text-navy-700">
                  {formatMatchWhen(invitation.startsAt)} · {courtName(invitation.courtId) ?? 'Quadra'} · {invitation.modality}
                </p>
                {invitation.asGoalkeeper && <p className="mt-0.5 text-xs text-navy-500">Convidado como goleiro</p>}
                {invitation.status === 'pending' && (
                  <button
                    type="button"
                    disabled={cancelingId === invitation.id}
                    onClick={() => void cancel(invitation)}
                    className="mt-3 flex items-center gap-2 rounded-lg bg-navy-50 px-4 py-2 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:opacity-60"
                  >
                    {cancelingId === invitation.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Cancelar convite
                  </button>
                )}
              </article>
            ))}
          </>
        )}

        {tab === 'requests' && (
          <>
            <h3 className="text-sm font-extrabold text-navy-900">Pedidos para as minhas partidas</h3>
            {reviewRequests.length === 0 && (
              <p className="rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-500">
                Ninguém pediu para jogar ainda. Só partidas públicas recebem pedidos.
              </p>
            )}
            {reviewRequests.map((request) => (
              <JoinRequestCard
                key={request.id}
                request={request}
                courtName={courtName(request.courtId)}
                onAnswered={() => {
                  onRequestsChanged();
                  onChanged();
                }}
              />
            ))}

            <h3 className="mt-3 text-sm font-extrabold text-navy-900">Meus pedidos para jogar</h3>
            {myRequests.length === 0 && (
              <p className="rounded-xl bg-navy-50 px-4 py-3 text-sm text-navy-500">
                Você ainda não pediu para jogar em nenhuma partida pública.
              </p>
            )}
            {myRequests.map((request) => (
              <article key={request.id} className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-extrabold text-navy-900">
                    {formatMatchWhen(request.startsAt)} · {courtName(request.courtId) ?? 'Quadra'} · {request.modality}
                    {newMineIds.current.has(request.id) && (
                      <span className="ml-2 rounded-full bg-pitch-500 px-2 py-0.5 text-xs font-extrabold text-navy-900">
                        Novo
                      </span>
                    )}
                  </p>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${STATUS_CLASSES[request.status]}`}>
                    {STATUS_LABELS[request.status]}
                  </span>
                </div>
                {request.asGoalkeeper && <p className="mt-0.5 text-xs text-navy-500">Pedido como goleiro</p>}
                {request.status === 'pending' && (
                  <button
                    type="button"
                    disabled={cancelingRequestId === request.id}
                    onClick={() => void cancelMine(request)}
                    className="mt-3 flex items-center gap-2 rounded-lg bg-navy-50 px-4 py-2 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-100 disabled:opacity-60"
                  >
                    {cancelingRequestId === request.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Cancelar pedido
                  </button>
                )}
              </article>
            ))}
          </>
        )}
      </div>
    </ModalShell>
  );
}