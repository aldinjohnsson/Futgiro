import { CalendarClock, ChartColumn, House, Trophy, User, type LucideIcon } from 'lucide-react';

export type SectionId = 'home' | 'matches' | 'schedule' | 'stats' | 'profile';

export type NavItem = {
  id: SectionId;
  label: string;
  icon: LucideIcon;
};

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Início', icon: House },
  { id: 'matches', label: 'Partidas', icon: Trophy },
  { id: 'stats', label: 'Estatísticas', icon: ChartColumn },
  { id: 'profile', label: 'Perfil', icon: User },
];

// Court-owner mode adds the schedule manager between matches and stats.
export const OWNER_NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Início', icon: House },
  { id: 'matches', label: 'Partidas', icon: Trophy },
  { id: 'schedule', label: 'Horários', icon: CalendarClock },
  { id: 'stats', label: 'Estatísticas', icon: ChartColumn },
  { id: 'profile', label: 'Perfil', icon: User },
];