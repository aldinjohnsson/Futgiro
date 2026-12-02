import { useEffect, useState } from 'react';
import { ChevronLeft, Loader2, Minus, Plus, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import PersonAvatar from '@/components/friends/PersonAvatar';
import { EVALUATION_REWARD } from '@/lib/profileLevels';
import {
  fetchRoster,
  FeedbackServiceError,
  submitEvaluations,
  type Performance,
  type RosterEntry,
} from '@/services/feedbackService';

type EvaluateMatchModalProps = {
  matchId: string;
  title: string;
  onClose: () => void;
  onDone: (earned: number) => void;
};

type Counter = 'goals' | 'assists' | 'saves';

const COUNTER_LABEL: Record<Counter, string> = { goals: 'Gols', assists: 'Assistências', saves: 'Defesas' };
const COUNTER_MAX: Record<Counter, number> = { goals: 15, assists: 15, saves: 40 };

const PERFORMANCE_OPTIONS: { value: Performance; label: string; hint: string; on: string }[] = [
  { value: 'good', label: 'Bom', hint: '+3 pontos', on: 'bg-pitch-500 text-navy-900 ring-pitch-600' },
  { value: 'regular', label: 'Regular', hint: 'sem pontos', on: 'bg-navy-200 text-navy-900 ring-navy-400' },
  { value: 'flat', label: 'Bola murcha', hint: '-5 pontos', on: 'bg-red-500 text-white ring-red-600' },
];

// One player at a time, in two parts: (1) numbers, (2) how the match was.
export default function EvaluateMatchModal({ matchId, title, onClose, onDone }: EvaluateMatchModalProps) {
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [part, setPart] = useState<1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetchRoster(matchId)
      .then((rows) => active && setRoster(rows))
      .catch((caught) => active && setError(caught instanceof FeedbackServiceError ? caught.message : 'Não foi possível carregar.'));
    return () => {
      active = false;
    };
  }, [matchId]);

  const player = roster?.[index];
  const total = roster?.length ?? 0;
  const isLast = index === total - 1;
  // A goalkeeper is evaluated on saves and assists; everybody else on goals and assists.
  const counters: Counter[] = player?.isGoalkeeper ? ['saves', 'assists'] : ['goals', 'assists'];

  const update = (patch: Partial<RosterEntry>) =>
    setRoster((current) => current?.map((row, i) => (i === index ? { ...row, ...patch } : row)) ?? null);

  const back = () => {
    setError(null);
    if (part === 2) {
      setPart(1);
    } else if (index > 0) {
      setIndex(index - 1);
      setPart(2);
    }
  };

  const send = async () => {
    if (!roster) return;
    setIsSaving(true);
    setError(null);
    try {
      const earned = await submitEvaluations(matchId, roster);
      onDone(earned);
    } catch (caught) {
      setError(caught instanceof FeedbackServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
      setIsSaving(false);
    }
  };

  const next = () => {
    if (!player) return;
    if (part === 1) {
      setPart(2);
      return;
    }
    if (!player.performance) {
      setError('Escolha como foi a partida dele: bom, regular ou bola murcha.');
      return;
    }
    setError(null);
    if (isLast) {
      void send();
    } else {
      setIndex(index + 1);
      setPart(1);
    }
  };

  return (
    <ModalShell titleId="evaluate-title" onClose={onClose} persistent>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <h2 id="evaluate-title" className="text-xl font-extrabold text-navy-900">Avaliar jogadores</h2>
          <p className="mt-1 text-sm text-navy-500">{title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="overflow-y-auto p-5 sm:p-6">
        {!roster && !error && <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />}

        {roster && roster.length === 0 && (
          <p className="rounded-lg bg-navy-50 p-3 text-sm text-navy-600">Não há outros jogadores com conta nesta partida para avaliar.</p>
        )}

        {player && (
          <>
            <div className="flex items-center justify-between text-xs font-bold text-navy-500">
              <span>Jogador {index + 1} de {total}</span>
              <span>Parte {part} de 2</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-navy-100" aria-hidden="true">
              <div className="h-full rounded-full bg-pitch-500 transition-all" style={{ width: `${((index * 2 + part) / (total * 2)) * 100}%` }} />
            </div>

            <div className="mt-5 flex items-center gap-3">
              <PersonAvatar name={player.name} avatarUrl={player.avatarUrl} />
              <div className="min-w-0">
                <p className="truncate text-lg font-extrabold text-navy-900">{player.name}</p>
                {player.isGoalkeeper && <p className="text-xs font-bold text-indigo-700">Goleiro nesta partida</p>}
              </div>
            </div>

            {part === 1 ? (
              <div className="mt-5">
                <p className="text-sm font-bold text-navy-800">
                  Quantos {player.isGoalkeeper ? 'defesas e assistências' : 'gols e assistências'} ele fez?
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {counters.map((key) => (
                    <div key={key} className="rounded-xl bg-navy-50 p-3 text-center">
                      <p className="text-xs font-bold text-navy-600">{COUNTER_LABEL[key]}</p>
                      <div className="mt-2 flex items-center justify-between">
                        <button type="button" aria-label={`Menos ${COUNTER_LABEL[key]}`} disabled={player[key] <= 0}
                          onClick={() => update({ [key]: player[key] - 1 })}
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-navy-700 disabled:opacity-40">
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="text-2xl font-extrabold text-navy-900">{player[key]}</span>
                        <button type="button" aria-label={`Mais ${COUNTER_LABEL[key]}`} disabled={player[key] >= COUNTER_MAX[key]}
                          onClick={() => update({ [key]: player[key] + 1 })}
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-navy-700 disabled:opacity-40">
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-navy-500">Na dúvida, deixe em zero. O resultado da partida é a média de todas as avaliações.</p>
              </div>
            ) : (
              <div className="mt-5">
                <p className="text-sm font-bold text-navy-800">Como foi a partida dele?</p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {PERFORMANCE_OPTIONS.map((option) => {
                    const selected = player.performance === option.value;
                    return (
                      <button key={option.value} type="button" aria-pressed={selected} onClick={() => { setError(null); update({ performance: option.value }); }}
                        className={`rounded-xl px-2 py-3 text-center text-sm font-extrabold ring-1 ${selected ? option.on : 'bg-white text-navy-700 ring-navy-200 hover:bg-navy-50'}`}>
                        {option.label}
                        <span className="mt-0.5 block text-[11px] font-semibold opacity-80">{option.hint}</span>
                      </button>
                    );
                  })}
                </div>
                <input
                  value={player.comment}
                  maxLength={200}
                  onChange={(event) => update({ comment: event.target.value })}
                  placeholder="Comentário (opcional)"
                  aria-label={`Comentário sobre ${player.name}`}
                  className="mt-3 w-full rounded-lg border border-navy-200 px-3 py-2 text-sm"
                />
                <p className="mt-2 text-xs text-navy-500">
                  Todos veem quem votou o quê e podem denunciar. Avaliando todos você ganha {EVALUATION_REWARD} pontos de desconto.
                </p>
              </div>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
            {error}
          </p>
        )}

        {player && (
          <div className="mt-5 flex items-center gap-3">
            {(part === 2 || index > 0) && (
              <button type="button" onClick={back} disabled={isSaving} className="flex items-center gap-1 rounded-lg px-3 py-3 text-sm font-bold text-navy-600 hover:bg-navy-50 disabled:opacity-60">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Voltar
              </button>
            )}
            <button type="button" disabled={isSaving} onClick={next}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-pitch-500 px-5 py-3 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {part === 1 ? 'Continuar' : isLast ? 'Enviar avaliação' : 'Próximo jogador'}
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
