import { TEAM_COLORS, type TeamColor } from '@/services/teamService';

type TeamBadgeProps = { name: string; color: TeamColor; size?: 'sm' | 'lg' };

// A shirt-colored dot with the team name.
export default function TeamBadge({ name, color, size = 'sm' }: TeamBadgeProps) {
  const dot = TEAM_COLORS.find((item) => item.value === color)?.dot ?? 'bg-pitch-500';
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={`shrink-0 rounded-full ${dot} ${size === 'lg' ? 'h-5 w-5' : 'h-3.5 w-3.5'}`} aria-hidden="true" />
      <span className={`truncate font-extrabold text-navy-900 ${size === 'lg' ? 'text-xl' : 'text-base'}`}>{name}</span>
    </span>
  );
}
