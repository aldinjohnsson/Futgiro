import { useState } from 'react';
import { Repeat, Shirt, UserPlus, Users, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import DeleteMatchSection from '@/components/match/DeleteMatchSection';
import RecurringSection from '@/components/match/RecurringSection';
import MatchVisibilitySection from '@/components/match/MatchVisibilitySection';
import MatchFriendsPanel from '@/components/match/MatchFriendsPanel';
import MatchPlayersPanel from '@/components/match/MatchPlayersPanel';
import TeamDrawPanel from '@/components/match/TeamDrawPanel';
import { formatDayMonth, formatTime, formatWeekday } from '@/lib/format';
import type { Court, ManageRole, Match } from '@/types/futgiro';

type MatchManageModalProps = {
  match: Match;
  court: Court;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  role: ManageRole;
  viewerId: string | null;
  // Opens the create form with this match's data and people (for matches that already happened).
  onRepeat?: (match: Match) => void;
};

type ManageTab = 'players' | 'friends' | 'teams';

const TABS: { id: ManageTab; label: string; icon: typeof Users }[] = [
  { id: 'players', label: 'Jogadores e pagamento', icon: Users },
  { id: 'friends', label: 'Amigos', icon: UserPlus },
  { id: 'teams', label: 'Times', icon: Shirt },
];

const PLAYERS_LABELS: Record<ManageRole, string> = {
  owner: 'Jogadores e pagamento',
  courtOwner: 'Pagamentos',
  participant: 'Jogadores',
};

export default function MatchManageModal({ match, court, onClose, onChanged, onDeleted, role, viewerId, onRepeat }: MatchManageModalProps) {
  const [tab, setTab] = useState<ManageTab>('players');
  const isOwner = role === 'owner';
  const isPast = new Date(match.startsAt).getTime() + 60 * 60 * 1000 <= Date.now();
  // The court owner only handles payments; teams are for the owner and the people playing.
  const tabs = TABS.filter((item) => (item.id === 'friends' ? isOwner : item.id === 'players' || role !== 'courtOwner')).map((item) =>
    item.id === 'players' ? { ...item, label: PLAYERS_LABELS[role] } : item,
  );

  return (
    <ModalShell titleId="match-manage-title" onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-pitch-700">{match.modality}</p>
          <h2 id="match-manage-title" className="mt-1 truncate text-xl font-extrabold text-navy-900">
            {court.name}
          </h2>
          <p className="mt-1 text-sm text-navy-500">
            {formatWeekday(match.startsAt)}, {formatDayMonth(match.startsAt)} às {formatTime(match.startsAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 transition-colors hover:bg-navy-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div role="tablist" aria-label="Seções da partida" className="flex gap-2 border-b border-navy-100 px-5 pt-3 sm:px-6">
        {tabs.map(({ id, label, icon: Icon }) => {
          const isActive = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(id)}
              className={`-mb-px flex items-center gap-2 border-b-2 px-3 pb-3 text-sm font-bold transition-colors ${
                isActive ? 'border-pitch-600 text-navy-900' : 'border-transparent text-navy-500 hover:text-navy-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="overflow-y-auto p-5 sm:p-6">
        {tab === 'players' ? (
          <MatchPlayersPanel
            match={match}
            onChanged={onChanged}
            access={isOwner ? 'full' : role === 'courtOwner' ? 'payments' : 'readonly'}
            viewerId={viewerId}
          />
        ) : tab === 'friends' ? (
          <MatchFriendsPanel match={match} onChanged={onChanged} />
        ) : (
          <TeamDrawPanel match={match} onChanged={onChanged} readOnly={!isOwner} />
        )}
      </div>

      {isOwner && (
        <div className="flex flex-col gap-4 border-t border-navy-100 p-5 sm:px-6">
          {isPast && onRepeat && !match.recurringId && (
            <div className="rounded-2xl bg-pitch-50 p-4">
              <p className="text-sm font-bold text-pitch-900">Partida avulsa já realizada</p>
              <p className="mt-1 text-xs text-pitch-900">Marque uma nova data com a mesma quadra, modalidade e as mesmas pessoas.</p>
              <button
                type="button"
                onClick={() => onRepeat(match)}
                className="mt-3 flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400"
              >
                <Repeat className="h-4 w-4" aria-hidden="true" />
                Repetir partida
              </button>
            </div>
          )}
          <RecurringSection match={match} courtName={court.name} onChanged={onChanged} />
          <MatchVisibilitySection match={match} onChanged={onChanged} />
          <DeleteMatchSection match={match} onDeleted={onDeleted} />
        </div>
      )}
    </ModalShell>
  );
}