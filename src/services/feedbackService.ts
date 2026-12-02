import { supabase } from '@/lib/supabase';

export class FeedbackServiceError extends Error {}

const DATABASE_RAISE_CODE = 'P0001';
const toError = (error: { code?: string; message: string }, fallback: string) =>
  new FeedbackServiceError(error.code === DATABASE_RAISE_CODE ? error.message : fallback);

export type EvaluationMatch = {
  matchId: string;
  courtId: string;
  startsAt: string;
  modality: string;
  closesAt: string;
  othersCount: number;
  submitted: boolean;
  isOpen: boolean;
};

export type Performance = 'good' | 'regular' | 'flat';

export type RosterEntry = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  position: string | null;
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
  // How the player's match was. Null until the evaluator answers.
  performance: Performance | null;
  isGoalkeeper: boolean;
  comment: string;
  evaluated: boolean;
};

export type PublicEvaluation = {
  id: string;
  evaluatorId: string;
  evaluatorName: string;
  targetId: string;
  targetName: string;
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
  comment: string;
  voided: boolean;
  voidNote: string | null;
  reportStatus: 'open' | 'kept' | 'voided' | null;
  reportedByMe: boolean;
};

export type MatchScore = {
  targetId: string;
  name: string;
  avatarUrl: string | null;
  points: number;
  voters: number;
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
};

export type PlayerFeedback = {
  points: number;
  goals: number;
  assists: number;
  saves: number;
  evaluationsReceived: number;
  championships: number;
  rank: number | null;
  discountPoints: number | null;
};

export type ReceivedEvaluation = {
  id: string;
  matchId: string;
  startsAt: string;
  evaluatorName: string;
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
  comment: string;
  voided: boolean;
};

export type LeaderboardEntry = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  city: string;
  points: number;
  goals: number;
  matchesPlayed: number;
};

export type PendingReport = {
  reportId: string;
  evaluationId: string;
  matchId: string;
  courtId: string;
  startsAt: string;
  reason: string;
  reporterName: string;
  evaluatorName: string;
  targetName: string;
  goals: number;
  assists: number;
  saves: number;
  goodDefense: boolean;
  badGame: boolean;
  flatBall: boolean;
  comment: string;
};

export type RatingInput = {
  user_id: string;
  goals: number;
  assists: number;
  saves: number;
  performance: Performance | null;
  comment: string;
};

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call<T>(name: string, args: Row | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toError(error, fallback);
  return data as T;
}

export async function fetchEvaluationMatches(): Promise<EvaluationMatch[]> {
  const rows = await call<Row[]>('my_evaluation_matches', undefined, 'Não foi possível carregar suas partidas.');
  return rows.map((r) => ({
    matchId: r.match_id, courtId: r.court_id, startsAt: r.starts_at, modality: r.modality, closesAt: r.closes_at,
    othersCount: r.others_count, submitted: r.submitted, isOpen: r.is_open,
  }));
}

export async function fetchRoster(matchId: string): Promise<RosterEntry[]> {
  const rows = await call<Row[]>('match_evaluation_roster', { p_match_id: matchId }, 'Não foi possível carregar os jogadores.');
  return rows.map((r) => ({
    userId: r.user_id, name: r.display_name, avatarUrl: r.avatar_url, position: r.player_position,
    goals: r.goals, assists: r.assists, saves: r.saves, goodDefense: r.good_defense, badGame: r.bad_game,
    flatBall: r.flat_ball, comment: r.comment ?? '', evaluated: r.evaluated,
    isGoalkeeper: r.player_position === 'goalkeeper',
    performance: !r.evaluated ? null : r.flat_ball ? 'flat' : r.good_defense ? 'good' : 'regular',
  }));
}

export async function submitEvaluations(matchId: string, entries: RosterEntry[]): Promise<number> {
  const ratings: RatingInput[] = entries.map((entry) => ({
    user_id: entry.userId,
    goals: entry.goals,
    assists: entry.assists,
    saves: entry.saves,
    performance: entry.performance,
    comment: entry.comment,
  }));
  return call<number>('submit_evaluations', { p_match_id: matchId, p_ratings: ratings }, 'Não foi possível enviar a avaliação.');
}

export async function fetchMatchEvaluations(matchId: string): Promise<PublicEvaluation[]> {
  const rows = await call<Row[]>('match_evaluations_public', { p_match_id: matchId }, 'Não foi possível carregar as avaliações.');
  return rows.map((r) => ({
    id: r.id, evaluatorId: r.evaluator_id, evaluatorName: r.evaluator_name, targetId: r.target_id, targetName: r.target_name,
    goals: r.goals, assists: r.assists, saves: r.saves, goodDefense: r.good_defense, badGame: r.bad_game, flatBall: r.flat_ball,
    comment: r.comment ?? '', voided: r.voided, voidNote: r.void_note, reportStatus: r.report_status, reportedByMe: r.reported_by_me,
  }));
}

export async function fetchMatchScores(matchId: string): Promise<MatchScore[]> {
  const rows = await call<Row[]>('match_scores_public', { p_match_id: matchId }, 'Não foi possível carregar a pontuação.');
  return rows.map((r) => ({
    targetId: r.target_id, name: r.target_name, avatarUrl: r.avatar_url, points: r.points, voters: Number(r.voters),
    goals: r.goals, assists: r.assists, saves: r.saves, goodDefense: r.good_defense, badGame: r.bad_game, flatBall: r.flat_ball,
  }));
}

export async function fetchPlayerFeedback(userId: string): Promise<PlayerFeedback> {
  const rows = await call<Row[]>('player_feedback', { p_user_id: userId }, 'Não foi possível carregar o desempenho.');
  const r = rows[0] ?? {};
  return {
    points: r.points ?? 0, goals: r.goals ?? 0, assists: r.assists ?? 0, saves: r.saves ?? 0,
    evaluationsReceived: r.evaluations_received ?? 0, championships: r.championships ?? 0,
    rank: r.rank_position ?? null, discountPoints: r.discount_points ?? null,
  };
}

export async function fetchReceivedEvaluations(userId: string): Promise<ReceivedEvaluation[]> {
  const rows = await call<Row[]>('received_evaluations', { p_user_id: userId }, 'Não foi possível carregar as avaliações.');
  return rows.map((r) => ({
    id: r.id, matchId: r.match_id, startsAt: r.starts_at, evaluatorName: r.evaluator_name, goals: r.goals, assists: r.assists,
    saves: r.saves, goodDefense: r.good_defense, badGame: r.bad_game, flatBall: r.flat_ball, comment: r.comment ?? '', voided: r.voided,
  }));
}

export async function fetchLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
  const rows = await call<Row[]>('leaderboard', { p_limit: limit }, 'Não foi possível carregar o ranking.');
  return rows.map((r) => ({
    userId: r.user_id, name: r.display_name, avatarUrl: r.avatar_url, city: r.city ?? '', points: r.points, goals: r.goals,
    matchesPlayed: r.matches_played,
  }));
}

export async function reportEvaluation(evaluationId: string, reason: string): Promise<void> {
  await call<null>('report_evaluation', { p_evaluation_id: evaluationId, p_reason: reason }, 'Não foi possível enviar a denúncia.');
}

export async function fetchReportsToDecide(): Promise<PendingReport[]> {
  const rows = await call<Row[]>('list_reports_to_decide', undefined, 'Não foi possível carregar as denúncias.');
  return rows.map((r) => ({
    reportId: r.report_id, evaluationId: r.evaluation_id, matchId: r.match_id, courtId: r.court_id, startsAt: r.starts_at,
    reason: r.reason, reporterName: r.reporter_name, evaluatorName: r.evaluator_name, targetName: r.target_name, goals: r.goals,
    assists: r.assists, saves: r.saves, goodDefense: r.good_defense, badGame: r.bad_game, flatBall: r.flat_ball, comment: r.comment ?? '',
  }));
}

export async function decideReport(reportId: string, voidIt: boolean, note: string): Promise<void> {
  await call<null>('decide_report', { p_report_id: reportId, p_void: voidIt, p_note: note }, 'Não foi possível salvar a decisão.');
}

export async function useFreeMatch(matchId: string): Promise<void> {
  await call<null>('use_free_match', { p_match_id: matchId }, 'Não foi possível usar a partida grátis.');
}

export async function setMatchChampionship(matchId: string, name: string): Promise<void> {
  await call<null>('set_match_championship', { p_match_id: matchId, p_name: name }, 'Não foi possível salvar o campeonato.');
}
