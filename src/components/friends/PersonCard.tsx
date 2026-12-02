import { MapPin } from 'lucide-react';
import PersonAvatar from '@/components/friends/PersonAvatar';
import { POSITION_OPTIONS } from '@/lib/profileOptions';
import type { Person } from '@/services/friendService';

type PersonCardProps = {
  person: Person;
  onOpen: () => void;
  // Optional action area (accept / decline, etc.).
  actions?: React.ReactNode;
};

export default function PersonCard({ person, onOpen, actions }: PersonCardProps) {
  const place = [person.neighborhood, person.city].filter(Boolean).join(', ');
  const positions = person.positions.map((value) => POSITION_OPTIONS.find((option) => option.value === value)?.label ?? value);
  return (
    <article className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-navy-100">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Ver perfil de ${person.name}`}>
        <PersonAvatar name={person.name} avatarUrl={person.avatarUrl} />
        <span className="min-w-0">
          <span className="block truncate text-base font-extrabold text-navy-900">{person.name}</span>
          {place && (
            <span className="flex items-center gap-1 text-xs font-semibold text-navy-500">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{place}</span>
            </span>
          )}
          <span className="block truncate text-xs text-navy-500">
            {positions.length > 0 ? positions.join(' · ') : 'Sem posição'} · {person.matchesPlayed} {person.matchesPlayed === 1 ? 'partida' : 'partidas'}
          </span>
        </span>
      </button>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </article>
  );
}
