import { useCallback, useEffect, useState } from 'react';
import { Loader2, Repeat } from 'lucide-react';
import RecurringTermModal from '@/components/match/RecurringTermModal';
import { WEEKDAY_NAMES, formatTime } from '@/lib/format';
import {
  cancelRecurringRequest,
  fetchRecurringRequests,
  RulesServiceError,
} from '@/services/calendarRulesService';
import type { Match, RecurringRequest } from '@/types/futgiro';

type RecurringSectionProps = {
  match: Match;
  courtName: string;
  onChanged: () => void;
};

const weekdayName = (startsAt: string) =>
  WEEKDAY_NAMES[new Date(new Date(startsAt).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).getDay()].toLowerCase();

// For the match creator: ask for a fixed weekly time, follow the answer, or end the fixed time.
export default function RecurringSection({ match, courtName, onChanged }: RecurringSectionProps) {
  const [requests, setRequests] = useState<RecurringRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isTermOpen, setIsTermOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setRequests(await fetchRecurringRequests());
    } catch {
      setRequests([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mine = requests.filter((request) => request.matchId === match.id);
  const pending = mine.find((request) => request.status === 'pending');
  const declined = mine.find((request) => request.status === 'declined');
  const summary = `toda ${weekdayName(match.startsAt)} às ${formatTime(match.startsAt)} na ${courtName}`;
  const upcoming = Date.parse(match.startsAt) > Date.now();

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ text: success, isError: false });
      await load();
      onChanged();
    } catch (caught) {
      setMessage({ text: caught instanceof RulesServiceError ? caught.message : 'Algo deu errado. Tente novamente.', isError: true });
    } finally {
      setBusy(false);
    }
  };

  let content;
  if (isLoading) {
    content = (
      <p className="flex items-center gap-2 text-xs font-semibold text-navy-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Carregando...
      </p>
    );
  } else if (match.recurringId) {
    content = (
      <p className="text-xs text-navy-500">
        Esta partida é um horário fixo: {summary}. Ela é criada toda semana para você. Para cancelar o fixo, use "Meus fixos"
        (a quadra precisa aprovar).
      </p>
    );
  } else if (pending) {
    content = (
      <>
        <p className="text-xs text-navy-500">
          Pedido enviado e assinado por {pending.signedName}. Aguardando a quadra aprovar o horário fixo ({summary}).
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => cancelRecurringRequest(pending.id), 'Pedido cancelado.')}
          className="self-start rounded-xl px-3 py-2 text-xs font-bold text-navy-700 ring-1 ring-navy-200 hover:bg-navy-100 disabled:opacity-60"
        >
          Cancelar pedido
        </button>
      </>
    );
  } else if (!upcoming || match.bookingStatus === 'rejected') {
    content = null;
  } else {
    content = (
      <>
        <p className="text-xs text-navy-500">
          Quer jogar sempre neste dia e horário ({summary})? Peça à quadra para deixar fixo. Você assina um termo e a quadra decide (primeiro ela aprova a partida, depois o horário fixo).
        </p>
        {declined && (
          <p className="text-xs font-semibold text-red-700">
            A quadra recusou o último pedido.{declined.decisionReason ? ` Motivo: ${declined.decisionReason}` : ''}
          </p>
        )}
        <button
          type="button"
          onClick={() => setIsTermOpen(true)}
          className="flex items-center justify-center gap-2 self-start rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-navy-700"
        >
          <Repeat className="h-4 w-4" aria-hidden="true" />
          Pedir horário fixo
        </button>
      </>
    );
  }

  if (content === null) return null;

  return (
    <section aria-label="Horário fixo" className="flex flex-col gap-2 rounded-2xl bg-navy-50 p-4 ring-1 ring-navy-100">
      <h3 className="flex items-center gap-2 text-sm font-extrabold text-navy-900">
        <Repeat className="h-4 w-4 text-pitch-700" aria-hidden="true" />
        Horário fixo
      </h3>
      {content}
      {message && (
        <p role={message.isError ? 'alert' : 'status'} className={`text-xs font-semibold ${message.isError ? 'text-red-700' : 'text-pitch-800'}`}>
          {message.text}
        </p>
      )}
      {isTermOpen && (
        <RecurringTermModal
          matchId={match.id}
          summary={summary}
          onClose={() => setIsTermOpen(false)}
          onRequested={() => {
            setIsTermOpen(false);
            setMessage({ text: 'Pedido enviado! A quadra foi avisada.', isError: false });
            void load();
          }}
        />
      )}
    </section>
  );
}