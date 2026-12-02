// Profile levels. Points can go up and down (bad games and "bola murcha" take points away), never below zero.
export type ProfileLevel = { name: string; min: number; tone: string };

export const PROFILE_LEVELS: ProfileLevel[] = [
  { name: 'Comum', min: 0, tone: 'bg-navy-100 text-navy-800' },
  { name: 'Jogador de várzea', min: 300, tone: 'bg-amber-100 text-amber-900' },
  { name: 'Jogador amador', min: 600, tone: 'bg-sky-100 text-sky-900' },
  { name: 'Semiprofissional', min: 1100, tone: 'bg-indigo-100 text-indigo-900' },
  { name: 'Profissional', min: 1800, tone: 'bg-pitch-100 text-pitch-900' },
  { name: 'Craque', min: 2700, tone: 'bg-orange-100 text-orange-900' },
  { name: 'Lenda', min: 3800, tone: 'bg-yellow-200 text-yellow-900' },
];

export const FREE_MATCH_COST = 30;
export const EVALUATION_REWARD = 3;

export const SCORE_RULES: { label: string; points: number }[] = [
  { label: 'Gol', points: 8 },
  { label: 'Assistência', points: 5 },
  { label: 'Defesa', points: 5 },
  { label: 'Bom jogo', points: 3 },
  { label: 'Regular', points: 0 },
  { label: 'Bola murcha', points: -5 },
];

export function getLevel(points: number) {
  let index = 0;
  PROFILE_LEVELS.forEach((level, i) => {
    if (points >= level.min) index = i;
  });
  const level = PROFILE_LEVELS[index];
  const next = PROFILE_LEVELS[index + 1] ?? null;
  const progress = next ? Math.min(1, (points - level.min) / (next.min - level.min)) : 1;
  return { level, next, progress, missing: next ? next.min - points : 0 };
}
