import { useCallback, useEffect, useState } from 'react';
import { Flag, Loader2, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import EvaluationChips from '@/components/feedback/EvaluationChips';
import {
  fetchMatchEvaluations,
  fetchMatchScores,
  FeedbackServiceError,
  reportEvaluation,
  type MatchScore,
  type PublicEvaluation,
} from '@/services/feedbackService';

type MatchEvaluationsModalProps = {
  matchId: string;
  title: string;
  viewerId: string | null;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
};

const REPORT_LABEL: Record<string, string> = { open: 'Denúncia em análise', kept: 'Denúncia analisada: mantida', voided: 'Anulada pelo administrador' };

// Everybody signed in sees the result of a match and how each person voted. Players of the match can report a vote.
export default function MatchEvaluationsModal({ matchId, title, viewerId, canEdit, onEdit, onClose }: MatchEvaluationsModalProps) {
  const [scores, setScores] = useState<MatchScore[]>([]);
  const [votes, setVotes] = useState<PublicEvaluation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [isSending, setIsSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, v] = await Promise.all([fetchMatchScores(matchId), fetchMatchEvaluations(matchId)]);
      setScores(s);
      setVotes(v);
      setError(null);
    } catch (caught) {
      setError(caught instanceof FeedbackServiceError ? caught.message : 'Não foi possível carregar.');
    } finally {
      setIsLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendReport = async (id: string) => {
    setIsSending(true);
    setError(null);
    try {
      await reportEvaluation(id, reason);
      setReporting(null);
      setReason('');
      await load();
    } catch (caught) {
      setError(caught instanceof FeedbackServiceError ? caught.message : 'Não foi possível denunciar.');
    } finally {
      setIsSending(false);
    }
  };

  const targets = [...new Set(votes.map((vote) => vote.targetId))];

  return (
    <ModalShell titleId="match-evals-title" onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <h2 id="match-evals-title" className="text-xl font-extrabold text-navy-900">Avaliações da partida</h2>
          <p className="mt-1 text-sm text-navy-500">{title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="overflow-y-auto p-5 sm:p-6">
        {canEdit && (
          <button type="button" onClick={onEdit} className="mb-4 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
            Editar minha avaliação
          </button>
        )}
        {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
        {isLoading && <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />}

        {!isLoading && votes.length === 0 && <p className="text-sm text-navy-600">Ninguém avaliou esta partida ainda.</p>}

        {scores.length > 0 && (
          <>
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Resultado</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {scores.map((score) => (
                <li key={score.targetId} className="rounded-xl bg-navy-50 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-extrabold text-navy-900">{score.name}</span>
                    <span className={`text-sm font-extrabold ${score.points < 0 ? 'text-red-700' : 'text-pitch-800'}`}>
                      {score.points > 0 ? '+' : ''}{score.points} pts
                    </span>
                  </div>
                  <div className="mt-1">
                    <EvaluationChips goals={score.goals} assists={score.assists} saves={score.saves} goodDefense={score.goodDefense} badGame={score.badGame} flatBall={score.flatBall} />
                  </div>
                  <p className="mt-1 text-[11px] text-navy-500">{score.voters} {score.voters === 1 ? 'avaliação' : 'avaliações'}</p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-navy-500">Só conta pontos com avaliações suficientes (2 pessoas, ou 1 quando só há 2 jogadores com conta).</p>
          </>
        )}

        {targets.length > 0 && <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-navy-500">Como cada um votou</h3>}
        {targets.map((targetId) => {
          const list = votes.filter((vote) => vote.targetId === targetId);
          return (
            <section key={targetId} className="mt-3">
              <h4 className="text-sm font-extrabold text-navy-900">{list[0].targetName}</h4>
              <ul className="mt-1 flex flex-col gap-2">
                {list.map((vote) => (
                  <li key={vote.id} className={`rounded-xl p-3 ring-1 ring-navy-100 ${vote.voided ? 'opacity-60' : 'bg-white'}`}>
                    <p className="text-xs font-bold text-navy-600">{vote.evaluatorName} votou:</p>
                    <div className="mt-1"><EvaluationChips goals={vote.goals} assists={vote.assists} saves={vote.saves} goodDefense={vote.goodDefense} badGame={vote.badGame} flatBall={vote.flatBall} /></div>
                    {vote.comment && <p className="mt-1 text-xs italic text-navy-600">“{vote.comment}”</p>}
                    {vote.voided && <p className="mt-1 text-xs font-bold text-red-700">Avaliação anulada{vote.voidNote ? `: ${vote.voidNote}` : ''}</p>}
                    {!vote.voided && vote.reportStatus && <p className="mt-1 text-xs font-bold text-amber-800">{REPORT_LABEL[vote.reportStatus]}</p>}
                    {viewerId && vote.evaluatorId !== viewerId && !vote.voided && !vote.reportedByMe && reporting !== vote.id && (
                      <button type="button" onClick={() => { setReporting(vote.id); setReason(''); }} className="mt-2 flex items-center gap-1 text-xs font-bold text-navy-600 hover:text-red-700">
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" /> Denunciar avaliação
                      </button>
                    )}
                    {vote.reportedByMe && <p className="mt-1 text-xs text-navy-500">Você denunciou esta avaliação.</p>}
                    {reporting === vote.id && (
                      <div className="mt-2">
                        <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={2}
                          placeholder="Por que esta avaliação está errada?" aria-label="Motivo da denúncia"
                          className="w-full rounded-lg border border-navy-200 px-3 py-2 text-sm" />
                        <div className="mt-1 flex gap-2">
                          <button type="button" disabled={isSending} onClick={() => void sendReport(vote.id)} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Enviar denúncia</button>
                          <button type="button" onClick={() => setReporting(null)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-navy-600 hover:bg-navy-50">Cancelar</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </ModalShell>
  );
}
