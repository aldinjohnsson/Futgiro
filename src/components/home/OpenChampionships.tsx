import { useEffect, useState } from 'react';
import { ArrowRight, Lock, Trophy } from 'lucide-react';
import { fetchChampionships, FORMAT_LABEL, STATUS_LABEL, type Championship } from '@/services/championshipService';

type OpenChampionshipsProps = { isSignedIn: boolean; onViewAll: () => void };

// Home shelf: championships taking enrollments or already rolling.
export default function OpenChampionships({ isSignedIn, onViewAll }: OpenChampionshipsProps) {
  const [items, setItems] = useState<Championship[]>([]);

  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    fetchChampionships()
      .then((list) => {
        if (!cancelled) setItems(list.filter((item) => item.status !== 'finished').slice(0, 6));
      })
      .catch(() => {
        // The shelf is optional: stay hidden if it cannot load (for example before the migration runs).
      });
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  if (!isSignedIn || items.length === 0) return null;

  return (
    <section aria-labelledby="home-championships-title" className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 id="home-championships-title" className="text-xl font-extrabold text-navy-900">Campeonatos rolando</h2>
        <button type="button" onClick={onViewAll} className="flex items-center gap-1 text-xs font-bold text-pitch-700 hover:underline">
          Ver todos
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <ul className="flex gap-3 overflow-x-auto pb-1">
        {items.map((item) => (
          <li key={item.id} className="w-64 shrink-0">
            <button type="button" onClick={onViewAll} className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-white text-left ring-1 ring-navy-100 hover:ring-pitch-400">
              {item.coverUrl ? (
                <img src={item.coverUrl} alt="" className="aspect-[16/8] w-full object-cover" loading="lazy" />
              ) : (
                <span className="flex aspect-[16/8] w-full items-center justify-center bg-gradient-to-br from-pitch-600 to-navy-900" aria-hidden="true">
                  <Trophy className="h-8 w-8 text-white/70" />
                </span>
              )}
              <span className="flex flex-col gap-1 p-4">
              <span className="flex items-center gap-2 text-base font-extrabold text-navy-900">
                <Trophy className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
                <span className="truncate">{item.name}</span>
                {!item.isOpen && <Lock className="h-3.5 w-3.5 shrink-0 text-navy-400" aria-label="Só com convite" />}
              </span>
              <span className="truncate text-xs text-navy-500">{[FORMAT_LABEL[item.format], item.modality, item.city].filter(Boolean).join(' · ')}</span>
              <span className="text-xs font-semibold text-navy-700">
                {STATUS_LABEL[item.status]} · {item.teamsCount}/{item.maxTeams} times
              </span>
              <span className="mt-1 text-xs font-bold text-pitch-700">
                {item.inviteTeamId ? 'Você foi convidado' : item.status === 'registration' && item.isOpen ? 'Inscreva seu time' : 'Ver detalhes'}
              </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
