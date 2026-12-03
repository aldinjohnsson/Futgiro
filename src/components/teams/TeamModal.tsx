import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Crown, Loader2, Swords, UserMinus, UserPlus, X } from 'lucide-react';
import ModalShell from '@/components/common/ModalShell';
import PersonAvatar from '@/components/friends/PersonAvatar';
import TeamLineup from '@/components/teams/TeamLineup';
import TeamBadge from '@/components/teams/TeamBadge';
import TeamSearch from '@/components/teams/TeamSearch';
import type { MatchTemplate } from '@/components/match/CreateMatchModal';
import { fetchFriendships, type Person } from '@/services/friendService';
import {
  disbandTeam,
  fetchTeamMembers,
  inviteToTeam,
  leaveTeam,
  removeTeamMember,
  TeamServiceError,
  transferCaptain,
  type Team,
  type TeamMember,
} from '@/services/teamService';

type TeamModalProps = {
  team: Team;
  viewerId: string;
  onClose: () => void;
  onChanged: () => void;
  // Opens the create-match form already carrying the team (and the challenge, when there is one).
  onCreateMatch: (template: MatchTemplate) => void;
};

const MAX_MEMBERS = 30;

export default function TeamModal({ team, viewerId, onClose, onChanged, onCreateMatch }: TeamModalProps) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [friends, setFriends] = useState<Person[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isChallenging, setIsChallenging] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [tab, setTab] = useState<'lineup' | 'squad' | 'actions'>('lineup');
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const isCaptain = team.captainId === viewerId;

  const load = useCallback(async () => {
    try {
      const [list, friendList] = await Promise.all([fetchTeamMembers(team.id), isCaptain ? fetchFriendships() : Promise.resolve([])]);
      setMembers(list);
      setFriends(friendList.filter((person) => person.relation === 'friend'));
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Não foi possível carregar o time.', isError: true });
    }
  }, [team.id, isCaptain]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<void>, success: string | null, closeAfter = false) => {
    setIsBusy(true);
    setMessage(null);
    try {
      await action();
      onChanged();
      if (closeAfter) {
        onClose();
        return;
      }
      if (success) setMessage({ text: success, isError: false });
      await load();
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Algo deu errado. Tente novamente.', isError: true });
    } finally {
      setIsBusy(false);
    }
  };

  const active = (members ?? []).filter((member) => member.status === 'active');
  const inTeam = new Set((members ?? []).map((member) => member.userId));
  const candidates = friends.filter((person) => !inTeam.has(person.id));
  const teammateIds = active.filter((member) => member.userId !== viewerId).map((member) => member.userId);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sendInvites = () =>
    run(async () => {
      await inviteToTeam(team.id, [...selected]);
      setSelected(new Set());
    }, 'Convites enviados. Cada amigo precisa aceitar para entrar no time.');

  return (
    <ModalShell titleId="team-title" onClose={onClose}>
      <div className="flex items-start justify-between gap-4 border-b border-navy-100 p-5 sm:p-6">
        <div className="min-w-0">
          <h2 id="team-title" className="sr-only">Time {team.name}</h2>
          <TeamBadge name={team.name} color={team.color} size="lg" />
          <p className="mt-1 text-sm text-navy-500">
            {[team.city, `Capitão: ${team.captainName}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="overflow-y-auto p-5 sm:p-6">
        {message && (
          <p role={message.isError ? 'alert' : 'status'} className={`mb-4 rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>
            {message.text}
          </p>
        )}

        <div role="tablist" className="mb-5 flex gap-1 border-b border-navy-100">
          {([['lineup', 'Escalação'], ['squad', 'Elenco'], ['actions', 'Partidas e ajustes']] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${tab === id ? 'border-pitch-600 text-navy-900' : 'border-transparent text-navy-500 hover:text-navy-800'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'lineup' && <TeamLineup teamId={team.id} color={team.color} isCaptain={isCaptain} reloadKey={active.length} />}

        {tab === 'actions' && isCaptain && (
          <div className="mb-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={active.length < 2}
              onClick={() => onCreateMatch({ courtId: '', modality: '', totalSpots: 0, isPublic: false, inviteUserIds: teammateIds })}
              className="flex items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-3 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-50"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Marcar horário com o time inteiro
            </button>
            <button
              type="button"
              disabled={active.length < 2}
              onClick={() => setIsChallenging((value) => !value)}
              className="flex items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-700 disabled:opacity-50"
            >
              <Swords className="h-4 w-4" aria-hidden="true" />
              Desafiar outro time (x1 de times)
            </button>
            {active.length < 2 && <p className="text-xs text-navy-500">Convide pelo menos um amigo e espere ele aceitar para usar essas opções.</p>}
            {isChallenging && (
              <div className="rounded-2xl bg-navy-50 p-3">
                <p className="mb-2 text-sm font-bold text-navy-800">Qual time você quer desafiar?</p>
                <TeamSearch
                  excludeId={team.id}
                  actionLabel="Desafiar"
                  onPick={(other) =>
                    onCreateMatch({ courtId: '', modality: '', totalSpots: 0, isPublic: false, inviteUserIds: [], challenge: { myTeamId: team.id, otherTeamId: other.id, otherTeamName: other.name } })
                  }
                />
              </div>
            )}
          </div>
        )}

        {tab === 'squad' && (<>
        <h3 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">
          Jogadores ({active.length}/{MAX_MEMBERS})
        </h3>
        {!members ? (
          <Loader2 className="mt-3 h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {members.map((member) => (
              <li key={member.userId} className="flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-navy-100">
                <PersonAvatar name={member.name} avatarUrl={member.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-extrabold text-navy-900">
                    {member.name}
                    {member.isCaptain && <Crown className="h-4 w-4 text-yellow-500" aria-label="Capitão" />}
                  </p>
                  <p className="text-xs text-navy-500">
                    {member.status === 'invited' ? 'Convite pendente' : `${member.matchesPlayed} ${member.matchesPlayed === 1 ? 'partida' : 'partidas'}`}
                  </p>
                </div>
                {isCaptain && !member.isCaptain && (
                  <div className="flex shrink-0 gap-1">
                    {member.status === 'active' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (window.confirm(`Passar a capitania para ${member.name}?`)) void run(() => transferCaptain(team.id, member.userId), 'Capitania passada.');
                        }}
                        aria-label={`Passar a capitania para ${member.name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100"
                      >
                        <Crown className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void run(() => removeTeamMember(team.id, member.userId), `${member.name} saiu do time.`)}
                      aria-label={`Remover ${member.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-50 text-red-600 hover:bg-red-50"
                    >
                      <UserMinus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        </>)}

        {tab === 'squad' && isCaptain && (
          <div className="mt-6">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Chamar amigos</h3>
            {candidates.length === 0 ? (
              <p className="mt-2 rounded-xl bg-navy-50 p-3 text-sm text-navy-600">
                Nenhum amigo para chamar agora. Só amigos entram no time: faça amizades na aba Amigos.
              </p>
            ) : (
              <>
                <ul className="mt-2 flex flex-col gap-2">
                  {candidates.map((person) => (
                    <li key={person.id} className="flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-navy-100">
                      <input type="checkbox" checked={selected.has(person.id)} onChange={() => toggle(person.id)} aria-label={`Chamar ${person.name}`} className="h-4 w-4 rounded border-navy-300" />
                      <PersonAvatar name={person.name} avatarUrl={person.avatarUrl} />
                      <span className="truncate text-sm font-extrabold text-navy-900">{person.name}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={isBusy || selected.size === 0}
                  onClick={() => void sendInvites()}
                  className="mt-3 flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Convidar para o time{selected.size > 0 ? ` (${selected.size})` : ''}
                </button>
              </>
            )}
          </div>
        )}

        {tab === 'actions' && (
        <div className="mt-6 border-t border-navy-100 pt-4">
          {isCaptain ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (window.confirm(`Desfazer o time ${team.name}? Isso remove todos os jogadores e os desafios pendentes.`)) void run(() => disbandTeam(team.id), null, true);
              }}
              className="rounded-lg px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
            >
              Desfazer o time
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (window.confirm(`Sair do time ${team.name}?`)) void run(() => leaveTeam(team.id), null, true);
              }}
              className="rounded-lg px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50"
            >
              Sair do time
            </button>
          )}
        </div>
        )}
      </div>
    </ModalShell>
  );
}
