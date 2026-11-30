import { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { MatchServiceError, deleteMatch } from '@/services/matchService';
import type { Match } from '@/types/futgiro';

type DeleteMatchSectionProps = {
  match: Match;
  onDeleted: () => void;
};

// Two steps on purpose: deleting removes the players and the invitations too.
export default function DeleteMatchSection({ match, onDeleted }: DeleteMatchSectionProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerCount = match.players.length;
  const paidCount = match.players.filter((player) => player.isPaid).length;

  const handleDelete = async () => {
    setIsDeleting(true);
    setError(null);
    try {
      await deleteMatch(match.id);
      onDeleted();
    } catch (caught) {
      setError(caught instanceof MatchServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      setIsDeleting(false);
    }
  };

  if (!isConfirming) {
    return (
      <button
        type="button"
        onClick={() => setIsConfirming(true)}
        className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-red-700 transition-colors hover:bg-red-50"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        Apagar partida
      </button>
    );
  }

  return (
    <div role="alertdialog" aria-label="Confirmar exclusão da partida" className="flex flex-col gap-3 rounded-2xl bg-red-50 p-4 ring-1 ring-red-100">
      <p className="text-sm font-extrabold text-red-800">Apagar esta partida?</p>
      <ul className="list-disc pl-5 text-sm text-red-800">
        <li>O horário volta a ficar livre para novas partidas.</li>
        <li>Os convites enviados e ainda abertos são desfeitos.</li>
        {playerCount > 0 && (
          <li>
            {playerCount === 1 ? '1 jogador será removido' : `${playerCount} jogadores serão removidos`} da partida.
          </li>
        )}
        {paidCount > 0 && (
          <li className="font-bold">
            {paidCount === 1 ? '1 jogador já está marcado como pago' : `${paidCount} jogadores já estão marcados como pagos`}:
            combine a devolução com eles antes de apagar.
          </li>
        )}
      </ul>
      <p className="text-xs font-semibold text-red-700">Essa ação não pode ser desfeita.</p>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={isDeleting}
          onClick={() => void handleDelete()}
          className="flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
        >
          {isDeleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Sim, apagar partida
        </button>
        <button
          type="button"
          disabled={isDeleting}
          onClick={() => {
            setIsConfirming(false);
            setError(null);
          }}
          className="rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-navy-800 ring-1 ring-navy-100 transition-colors hover:bg-navy-50 disabled:opacity-60"
        >
          Manter partida
        </button>
      </div>
    </div>
  );
}
