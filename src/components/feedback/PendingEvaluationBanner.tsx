import { Star } from 'lucide-react';

type PendingEvaluationBannerProps = { count: number; onEvaluate: () => void };

export const EVALUATE_EVENT = 'futgiro:evaluate';

// Easy way in from anywhere: opens the evaluation of the next match waiting.
export default function PendingEvaluationBanner({ count, onEvaluate }: PendingEvaluationBannerProps) {
  return (
    <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
      <p className="flex items-center gap-2 text-sm font-bold text-amber-900">
        <Star className="h-5 w-5 shrink-0" aria-hidden="true" />
        {count === 1 ? 'Você tem 1 partida para avaliar.' : `Você tem ${count} partidas para avaliar.`} Sem isso você não entra em outra partida.
      </p>
      <button type="button" onClick={onEvaluate} className="rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
        Avaliar agora
      </button>
    </div>
  );
}
