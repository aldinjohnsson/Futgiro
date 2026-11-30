import { Bell, Loader2, User, Users } from 'lucide-react';
import Logo from '@/components/layout/Logo';
import ModeSwitch from '@/components/layout/ModeSwitch';
import type { AppMode } from '@/hooks/useAppMode';
import { formatAvailabilityWindow, isAvailabilityActive, publicName } from '@/lib/profileOptions';
import type { AccountProfile } from '@/types/futgiro';

type AppHeaderProps = {
  profile: AccountProfile | null;
  onNotificationsClick: () => void;
  onProfileClick: () => void;
  onOpenPlayers: () => void;
  onToggleAvailability: () => void;
  isAvailabilityBusy: boolean;
  hasInvitations: boolean;
  mode: AppMode;
  hasBothRoles: boolean;
  onModeChange: (mode: AppMode) => void;
};

type AvailabilityToggleProps = {
  active: boolean;
  windowText: string | null;
  busy: boolean;
  onToggle: () => void;
  className?: string;
};

function AvailabilityToggle({ active, windowText, busy, onToggle, className = '' }: AvailabilityToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={busy}
      onClick={onToggle}
      aria-haspopup="dialog"
      className={`flex items-center gap-3 rounded-full px-3 py-1.5 text-sm font-bold ring-1 transition-colors disabled:opacity-60 ${
        active ? 'bg-pitch-50 text-pitch-800 ring-pitch-300' : 'bg-navy-50 text-navy-600 ring-navy-100 hover:bg-navy-100'
      } ${className}`}
    >
      <span className="flex flex-col items-start text-left leading-tight">
        <span>Estou disponível pra jogo</span>
        {active && windowText && <span className="text-xs font-semibold">{windowText}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`relative flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          active ? 'bg-pitch-500' : 'bg-navy-300'
        }`}
      >
        {busy ? (
          <Loader2 className="mx-auto h-3 w-3 animate-spin text-white" />
        ) : (
          <span
            className={`absolute h-4 w-4 rounded-full bg-white shadow transition-transform ${
              active ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        )}
      </span>
    </button>
  );
}

export default function AppHeader({
  profile,
  onNotificationsClick,
  onProfileClick,
  onOpenPlayers,
  onToggleAvailability,
  isAvailabilityBusy,
  hasInvitations,
  mode,
  hasBothRoles,
  onModeChange,
}: AppHeaderProps) {
  // Availability to play belongs to the player side of the app.
  const showAvailability = Boolean(profile?.isPlayer) && mode === 'player';
  const availabilityActive = profile ? isAvailabilityActive(profile) : false;
  const windowText =
    availabilityActive && profile?.availableFrom && profile.availableUntil
      ? formatAvailabilityWindow(profile.availableFrom, profile.availableUntil)
      : null;
  const greetingName = profile ? publicName(profile) : '';

  return (
    <header className="sticky top-0 z-30 border-b border-navy-100 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="min-w-0 lg:hidden">
          <Logo showSlogan />
        </div>
        <div className="hidden min-w-0 lg:block">
          <p className="truncate text-lg font-extrabold text-navy-800">{greetingName ? `Olá, ${greetingName}` : 'Bem-vindo'}</p>
          <p className="truncate text-xs font-semibold text-navy-500">Bora jogar hoje?</p>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {hasBothRoles && <ModeSwitch mode={mode} onChange={onModeChange} className="hidden md:flex" />}
          {showAvailability && (
            <AvailabilityToggle
              active={availabilityActive}
              windowText={windowText}
              busy={isAvailabilityBusy}
              onToggle={onToggleAvailability}
              className="hidden md:flex"
            />
          )}
          <button
            type="button"
            onClick={onOpenPlayers}
            aria-label="Buscar jogadores"
            className="flex h-10 items-center justify-center gap-2 rounded-full bg-navy-900 px-3 text-sm font-bold text-white transition-colors hover:bg-navy-700 md:px-4"
          >
            <Users className="h-5 w-5" aria-hidden="true" />
            <span className="hidden md:inline">Buscar jogadores</span>
          </button>
          <button
            type="button"
            onClick={onNotificationsClick}
            aria-label={hasInvitations ? 'Notificações: você tem convites' : 'Notificações'}
            className="relative flex h-10 w-10 items-center justify-center rounded-full bg-navy-50 text-navy-700 ring-1 ring-navy-100 transition-colors hover:bg-navy-100"
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
            {hasInvitations && (
              <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-pitch-500 ring-2 ring-white" />
            )}
          </button>

          <button
            type="button"
            onClick={onProfileClick}
            aria-label="Abrir perfil"
            className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-pitch-100 text-pitch-800 ring-2 ring-pitch-400 ring-offset-2 transition-transform hover:scale-105"
          >
            {profile?.avatarUrl ? (
              <img src={profile.avatarUrl} alt="" aria-hidden="true" className="h-full w-full object-cover" />
            ) : (
              <User className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
      {hasBothRoles && (
        <div className="border-t border-navy-100 px-4 py-2 md:hidden">
          <ModeSwitch mode={mode} onChange={onModeChange} />
        </div>
      )}
      {showAvailability && (
        <div className="border-t border-navy-100 px-4 py-2 md:hidden">
          <AvailabilityToggle
            active={availabilityActive}
              windowText={windowText}
            busy={isAvailabilityBusy}
            onToggle={onToggleAvailability}
            className="w-full justify-between"
          />
        </div>
      )}
    </header>
  );
}