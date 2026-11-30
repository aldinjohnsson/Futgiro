import { ShieldCheck, Trophy } from 'lucide-react';
import type { AppMode } from '@/hooks/useAppMode';

type ModeSwitchProps = {
  mode: AppMode;
  onChange: (mode: AppMode) => void;
  className?: string;
};

const OPTIONS: { value: AppMode; label: string; icon: typeof Trophy }[] = [
  { value: 'player', label: 'Jogador', icon: Trophy },
  { value: 'owner', label: 'Dono de quadra', icon: ShieldCheck },
];

// Switches between playing and managing courts, for accounts that have both profiles.
export default function ModeSwitch({ mode, onChange, className = '' }: ModeSwitchProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Modo de uso do app"
      className={`flex rounded-full bg-navy-50 p-1 ring-1 ring-navy-100 ${className}`}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const checked = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(value)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold transition-colors ${
              checked ? 'bg-navy-900 text-white shadow-sm' : 'text-navy-600 hover:text-navy-900'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
