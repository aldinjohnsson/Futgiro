import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Award, Gift, Loader2, Trophy } from 'lucide-react';
import EvaluateMatchModal from '@/components/feedback/EvaluateMatchModal';
import EvaluationChips from '@/components/feedback/EvaluationChips';
import LevelBadge from '@/components/feedback/LevelBadge';
import MatchEvaluationsModal from '@/components/feedback/MatchEvaluationsModal';
import PersonAvatar from '@/components/friends/PersonAvatar';
import { formatDayMonth, formatTime } from '@/lib/format';
import { EVALUATION_REWARD, FREE_MATCH_COST, getLevel, PROFILE_LEVELS, SCORE_RULES } from '@/lib/profileLevels';
import { fetchPersonStats } from '@/services/friendService';
import {
  decideReport,
  fetchEvaluationMatches,
  fetchLeaderboard,
  fetchPlayerFeedback,
  fetchReportsToDecide,
  FeedbackServiceError,
  useFreeMatch,
  type EvaluationMatch,
  type LeaderboardEntry,
  type PendingReport,
  type PlayerFeedback,
} from '@/services/feedbackService';
import type { Court, Match } from '@/types/futgiro';

type PerformancePageProps = {
  userId: string | null;
  courts: Court[];
  // Matches the account is involved with (used to offer the free match).
  myMatches: Match[];
  onLoginRequired: () => void;
  onMatchesChanged: () => void;
  // The match statistics that already existed.
  children: ReactNode;
};

type Tab = 'me' | 'evaluate' | 'ranking' | 'reports' | 'matches';

const POLL_MS = 60_000;

export default function PerformancePage({ userId, courts, myMatches, onLoginRequired, onMatchesChanged, children }: PerformancePageProps) {
  const [tab, setTab] = useState<Tab>('me');
  const [feedback, setFeedback] = useState<PlayerFeedback | null>(null);
  const [played, setPlayed] = useState(0);
  const [evaluationMatches, setEvaluationMatches] = useState<EvaluationMatch[]>([]);
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [reports, setReports] = useState<PendingReport[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(Boolean(userId));
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [evaluating, setEvaluating] = useState<EvaluationMatch | null>(null);
  const [viewing, setViewing] = useState<EvaluationMatch | null>(null);

  const fail = (caught: unknown, fallback: string) =>
    setMessage({ text: caught instanceof FeedbackServiceError ? caught.message : fallback, isError: true });

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [fb, list, board, pending, stats] = await Promise.all([
        fetchPlayerFeedback(userId),
        fetchEvaluationMatches(),
        fetchLeaderboard(20),
        fetchReportsToDecide(),
        fetchPersonStats(userId),
      ]);
      setFeedback(fb);
      setEvaluationMatches(list);
      setLeaders(board);
      setReports(pending);
      setPlayed(stats.matchesPlayed);
    } catch (caught) {
      fail(caught, 'Não foi possível carregar seu desempenho.');
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
    if (!userId) return undefined;
    const timer = window.setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load, userId]);

  if (!userId) {
    return (
      <section className="rounded-2xl bg-white p-8 text-center ring-1 ring-navy-100">
        <Trophy className="mx-auto h-10 w-10 text-pitch-600" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-extrabold text-navy-900">Desempenho</h1>
        <p className="mt-1 text-sm text-navy-600">Entre na sua conta para ver pontos, nível, avaliações e ranking.</p>
        <button type="button" onClick={onLoginRequired} className="mt-4 rounded-lg bg-pitch-500 px-5 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400">Entrar</button>
      </section>
    );
  }

  const points = feedback?.points ?? 0;
  const { level, next, progress, missing } = getLevel(points);
  const discount = feedback?.discountPoints ?? 0;
  const pendingEvaluations = evaluationMatches.filter((item) => item.isOpen && !item.submitted && item.othersCount > 0);
  const courtName = (id: string) => courts.find((court) => court.id === id)?.name ?? 'Quadra';
  const when = (iso: string) => `${formatDayMonth(iso)} às ${formatTime(iso)}`;
  const upcomingForFree = myMatches.filter(
    (match) => new Date(match.startsAt).getTime() > Date.now() && match.bookingStatus !== 'rejected' &&
      match.players.some((player) => player.userId === userId && !player.isExempt),
  );

  const spendFree = async (matchId: string) => {
    try {
      await useFreeMatch(matchId);
      setMessage({ text: 'Partida grátis ativada! Você está isento do pagamento nessa partida.', isError: false });
      await load();
      onMatchesChanged();
    } catch (caught) {
      fail(caught, 'Não foi possível usar a partida grátis.');
    }
  };

  const decide = async (report: PendingReport, voidIt: boolean) => {
    try {
      await decideReport(report.reportId, voidIt, notes[report.reportId] ?? '');
      setMessage({ text: voidIt ? 'Avaliação anulada. Os envolvidos foram avisados.' : 'Avaliação mantida. Os envolvidos foram avisados.', isError: false });
      await load();
    } catch (caught) {
      fail(caught, 'Não foi possível decidir a denúncia.');
    }
  };

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'me', label: 'Meu desempenho' },
    { id: 'evaluate', label: 'Avaliar', count: pendingEvaluations.length },
    { id: 'ranking', label: 'Ranking' },
    ...(reports.length > 0 ? [{ id: 'reports' as Tab, label: 'Denúncias', count: reports.length }] : []),
    { id: 'matches', label: 'Partidas' },
  ];

  const tile = (label: string, value: number | string) => (
    <div key={label} className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
      <p className="text-2xl font-extrabold text-navy-900">{value}</p>
      <p className="text-xs font-semibold text-navy-500">{label}</p>
    </div>
  );

  return (
    <section aria-labelledby="performance-title">
      <h1 id="performance-title" className="text-2xl font-extrabold text-navy-900">Desempenho</h1>

      <div role="tablist" className="mt-4 flex gap-1 overflow-x-auto border-b border-navy-100">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}
            className={`-mb-px shrink-0 border-b-2 px-3 pb-3 text-sm font-bold ${tab === item.id ? 'border-pitch-600 text-navy-900' : 'border-transparent text-navy-500 hover:text-navy-800'}`}>
            {item.label}
            {item.count ? <span className="ml-1.5 rounded-full bg-pitch-100 px-2 py-0.5 text-xs text-pitch-800">{item.count}</span> : null}
          </button>
        ))}
      </div>

      {message && (
        <p role="status" className={`mt-4 rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>{message.text}</p>
      )}

      {isLoading && tab !== 'matches' && <Loader2 className="mt-4 h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />}

      {tab === 'me' && !isLoading && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="rounded-2xl bg-white p-5 ring-1 ring-navy-100">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-navy-500">Pontuação do perfil</p>
                <p className="text-4xl font-extrabold text-navy-900">{points}</p>
              </div>
              <div className="text-right">
                <span className={`inline-block rounded-full px-3 py-1.5 text-sm font-extrabold ${level.tone}`}>{level.name}</span>
                {feedback?.rank && <p className="mt-1 text-xs font-semibold text-navy-500">{feedback.rank}º no ranking geral</p>}
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-navy-100" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-pitch-500" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs text-navy-500">{next ? `Faltam ${missing} pontos para ${next.name}.` : 'Você está no nível máximo.'}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tile('Partidas jogadas', played)}
            {tile('Gols', feedback?.goals ?? 0)}
            {tile('Assistências', feedback?.assists ?? 0)}
            {tile('Defesas', feedback?.saves ?? 0)}
            {tile('Campeonatos disputados', feedback?.championships ?? 0)}
            {tile('Avaliações recebidas', feedback?.evaluationsReceived ?? 0)}
          </div>

          <div className="rounded-2xl bg-white p-5 ring-1 ring-navy-100">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-navy-900">
              <Gift className="h-5 w-5 text-pitch-600" aria-hidden="true" /> Pontos de desconto
            </h2>
            <p className="mt-1 text-3xl font-extrabold text-navy-900">{discount}<span className="text-base font-semibold text-navy-500"> / {FREE_MATCH_COST}</span></p>
            <p className="text-xs text-navy-500">Cada partida avaliada dá {EVALUATION_REWARD} pontos. Com {FREE_MATCH_COST} pontos você joga uma partida grátis.</p>
            {discount >= FREE_MATCH_COST ? (
              upcomingForFree.length === 0 ? (
                <p className="mt-3 text-sm font-semibold text-pitch-800">Você já pode ganhar uma partida grátis! Entre em uma próxima partida para usar.</p>
              ) : (
                <div className="mt-3 flex flex-col gap-2">
                  <p className="text-sm font-semibold text-pitch-800">Você tem uma partida grátis. Escolha onde usar:</p>
                  {upcomingForFree.map((match) => (
                    <button key={match.id} type="button" onClick={() => void spendFree(match.id)} className="rounded-lg bg-pitch-500 px-4 py-2 text-left text-sm font-bold text-navy-900 hover:bg-pitch-400">
                      Usar em {courtName(match.courtId)} · {when(match.startsAt)}
                    </button>
                  ))}
                </div>
              )
            ) : (
              <p className="mt-2 text-xs font-semibold text-navy-600">Faltam {FREE_MATCH_COST - discount} pontos.</p>
            )}
          </div>

          <details className="rounded-2xl bg-white p-5 ring-1 ring-navy-100">
            <summary className="cursor-pointer text-sm font-extrabold text-navy-900">Como a pontuação funciona</summary>
            <ul className="mt-3 grid grid-cols-2 gap-1 text-sm text-navy-700">
              {SCORE_RULES.map((rule) => (
                <li key={rule.label}>{rule.label}: <strong>{rule.points > 0 ? '+' : ''}{rule.points}</strong></li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-navy-500">O líder do ranking de cada mês ganha +50 pontos extras. Os pontos podem subir e descer, nunca abaixo de zero.</p>
            <ul className="mt-3 flex flex-col gap-1 text-sm">
              {PROFILE_LEVELS.map((item, index) => (
                <li key={item.name} className="flex items-center justify-between">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${item.tone}`}>{item.name}</span>
                  <span className="text-xs text-navy-600">{PROFILE_LEVELS[index + 1] ? `${item.min} a ${PROFILE_LEVELS[index + 1].min - 1}` : `${item.min}+`} pontos</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}

      {tab === 'evaluate' && !isLoading && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-navy-600">Avalie quem jogou com você em até 7 dias depois da partida e ganhe {EVALUATION_REWARD} pontos de desconto. Todos veem como cada um votou.</p>
          {evaluationMatches.length === 0 && <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">Você ainda não tem partidas encerradas.</p>}
          {evaluationMatches.map((item) => {
            const canEvaluate = item.isOpen && item.othersCount > 0;
            return (
              <article key={item.matchId} className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-navy-900">{courtName(item.courtId)}</p>
                  <p className="text-xs text-navy-500">{item.modality} · {when(item.startsAt)}</p>
                  <p className="text-xs font-semibold text-navy-600">
                    {item.submitted ? 'Você avaliou' : canEvaluate ? `Avaliar até ${formatDayMonth(item.closesAt)}` : item.othersCount === 0 ? 'Sem outros jogadores com conta' : 'Prazo encerrado'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {canEvaluate && !item.submitted && (
                    <button type="button" onClick={() => setEvaluating(item)} className="rounded-lg bg-pitch-500 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-pitch-400">Avaliar</button>
                  )}
                  <button type="button" onClick={() => setViewing(item)} className="rounded-lg bg-navy-50 px-3 py-2 text-xs font-bold text-navy-700 hover:bg-navy-100">Ver votos</button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === 'ranking' && !isLoading && (
        <div className="mt-4 flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm text-navy-600"><Award className="h-4 w-4 text-pitch-600" aria-hidden="true" /> O líder de cada mês ganha +50 pontos no perfil.</p>
          {leaders.length === 0 && <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">O ranking aparece depois das primeiras avaliações.</p>}
          {leaders.map((entry, index) => (
            <article key={entry.userId} className={`flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ${entry.userId === userId ? 'ring-pitch-500' : 'ring-navy-100'}`}>
              <span className="w-7 text-center text-base font-extrabold text-navy-500">{index + 1}º</span>
              <PersonAvatar name={entry.name} avatarUrl={entry.avatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-navy-900">{entry.name}{entry.userId === userId ? ' (você)' : ''}</p>
                <p className="text-xs text-navy-500">{entry.matchesPlayed} partidas · {entry.goals} gols{entry.city ? ` · ${entry.city}` : ''}</p>
              </div>
              <div className="text-right">
                <p className="text-base font-extrabold text-navy-900">{entry.points}</p>
                <LevelBadge points={entry.points} />
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-navy-600">Denúncias de avaliações das suas partidas. Anular faz a avaliação deixar de contar pontos.</p>
          {reports.map((report) => (
            <article key={report.reportId} className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
              <p className="text-xs font-bold text-navy-500">{courtName(report.courtId)} · {when(report.startsAt)}</p>
              <p className="mt-1 text-sm text-navy-800"><strong>{report.evaluatorName}</strong> avaliou <strong>{report.targetName}</strong>:</p>
              <div className="mt-1"><EvaluationChips goals={report.goals} assists={report.assists} saves={report.saves} goodDefense={report.goodDefense} badGame={report.badGame} flatBall={report.flatBall} /></div>
              {report.comment && <p className="mt-1 text-xs italic text-navy-600">“{report.comment}”</p>}
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><strong>{report.reporterName}</strong> denunciou: {report.reason}</p>
              <input value={notes[report.reportId] ?? ''} maxLength={300} onChange={(event) => setNotes((current) => ({ ...current, [report.reportId]: event.target.value }))}
                placeholder="Observação (opcional)" aria-label="Observação da decisão" className="mt-2 w-full rounded-lg border border-navy-200 px-3 py-2 text-sm" />
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => void decide(report, true)} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white">Anular avaliação</button>
                <button type="button" onClick={() => void decide(report, false)} className="rounded-lg bg-navy-50 px-3 py-2 text-xs font-bold text-navy-700 hover:bg-navy-100">Manter avaliação</button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === 'matches' && <div className="mt-4">{children}</div>}

      {evaluating && (
        <EvaluateMatchModal
          matchId={evaluating.matchId}
          title={`${courtName(evaluating.courtId)} · ${when(evaluating.startsAt)}`}
          onClose={() => setEvaluating(null)}
          onDone={(earned) => {
            setEvaluating(null);
            setMessage({ text: earned > 0 ? `Avaliação enviada! Você ganhou ${earned} pontos de desconto.` : 'Avaliação atualizada.', isError: false });
            void load();
          }}
        />
      )}

      {viewing && (
        <MatchEvaluationsModal
          matchId={viewing.matchId}
          title={`${courtName(viewing.courtId)} · ${when(viewing.startsAt)}`}
          viewerId={userId}
          canEdit={viewing.isOpen && viewing.submitted}
          onEdit={() => {
            setEvaluating(viewing);
            setViewing(null);
          }}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
