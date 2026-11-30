import { useState } from 'react';
import { Check, Clock, Loader2, Lock, Send } from 'lucide-react';
import { getAvailableSpots } from '@/lib/format';
import { JoinRequestServiceError, requestToJoin } from '@/services/joinRequestService';
import type { Match, MyJoinRequest } from '@/types/futgiro';

type JoinMatchSectionProps = {
  match: Match;
  viewerId: string | null;
  isEmailConfirmed: boolean;
  // The signed-in account's request for this match, when there is one.
  myRequest: MyJoinRequest | undefined;
  canManage: boolean;
  // False in court-owner mode, where the account manages instead of asking to play.
  canJoin: boolean;
  onLoginRequired: () => void;
  onRequested: () => void;
};

const Notice = ({ icon: Icon, children }: { icon: typeof Lock; children: string }) => (
  <p className="flex items-center gap-2 rounded-2xl bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-700">
    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
    {children}
  </p>
);

// What a visitor can do about joining: ask to play (public match), or why they cannot.
export default function JoinMatchSection({
  match,
  viewerId,
  isEmailConfirmed,
  myRequest,
  canManage,
  canJoin,
  onLoginRequired,
  onRequested,
}: JoinMatchSectionProps) {
  const [asGoalkeeper, setAsGoalkeeper] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startsInPast = Date.parse(match.startsAt) + 60 * 60 * 1000 <= Date.now();
  if (canManage || !canJoin || startsInPast) return null;

  if (viewerId && match.players.some((player) => player.userId === viewerId)) {
    return <Notice icon={Check}>Você está nesta partida.</Notice>;
  }
  if (match.bookingStatus === 'pending') {
    return <Notice icon={Clock}>Aguardando a quadra aprovar o horário. Depois disso dá para pedir vaga.</Notice>;
  }
  if (match.bookingStatus === 'rejected') return <Notice icon={Lock}>A quadra recusou o horário desta partida.</Notice>;
  if (!match.isPublic) {
    return <Notice icon={Lock}>Partida somente com convite: o organizador chama quem quiser.</Notice>;
  }
  if (getAvailableSpots(match) <= 0) return <Notice icon={Clock}>Esta partida está cheia.</Notice>;
  if (myRequest?.status === 'pending') {
    return <Notice icon={Clock}>Pedido enviado. Aguardando o organizador responder.</Notice>;
  }
  if (myRequest?.status === 'declined') {
    return <Notice icon={Lock}>O organizador recusou seu pedido para esta partida.</Notice>;
  }
  if (!viewerId) {
    return (
      <button
        type="button"
        onClick={onLoginRequired}
        className="rounded-xl bg-pitch-500 px-5 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400"
      >
        Entrar para pedir para jogar
      </button>
    );
  }
  if (!isEmailConfirmed) return <Notice icon={Lock}>Confirme seu e-mail para pedir para jogar.</Notice>;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestToJoin(match.id, asGoalkeeper, message);
      onRequested();
    } catch (caught) {
      setError(caught instanceof JoinRequestServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-pitch-50 p-4 ring-1 ring-pitch-200">
      <div>
        <p className="text-sm font-extrabold text-pitch-900">Quer jogar nesta partida?</p>
        <p className="text-xs text-pitch-800">O organizador vê seu perfil e decide se você entra.</p>
      </div>
      <textarea
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        maxLength={200}
        rows={2}
        placeholder="Mensagem para o organizador (opcional)"
        aria-label="Mensagem para o organizador"
        className="w-full rounded-xl border border-navy-100 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-navy-400 focus:border-pitch-500 focus:outline-none focus:ring-2 focus:ring-pitch-200"
      />
      {match.goalkeeperSpots > 0 && (
        <label className="flex items-center gap-2 text-sm font-semibold text-navy-700">
          <input
            type="checkbox"
            checked={asGoalkeeper}
            onChange={(event) => setAsGoalkeeper(event.target.checked)}
            className="h-4 w-4 rounded border-navy-300"
          />
          Quero jogar como goleiro
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void send()}
        className="flex items-center justify-center gap-2 self-start rounded-xl bg-pitch-500 px-5 py-3 text-sm font-bold text-navy-900 transition-colors hover:bg-pitch-400 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
        Pedir para jogar
      </button>
    </div>
  );
}