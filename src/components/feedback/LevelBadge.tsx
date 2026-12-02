import { getLevel } from '@/lib/profileLevels';

export default function LevelBadge({ points }: { points: number }) {
  const { level } = getLevel(points);
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-extrabold ${level.tone}`}>{level.name}</span>;
}
