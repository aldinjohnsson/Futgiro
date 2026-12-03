import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Clock, Loader2, Repeat, Send, UserCheck, Users } from 'lucide-react';
import PersonAvatar from '@/components/friends/PersonAvatar';
import MatchTeamsSection from '@/components/match/MatchTeamsSection';
import PersonProfileModal from '@/components/friends/PersonProfileModal';
import {
  fetchFriendships,
  fetchMatchInvitees,
  fetchRecurringRoster,
  FriendServiceError,
  inviteToMatch,
  setRecurringRoster,
  type InviteResult,
  type Person,
} from '@/services/friendService';
import type { Match } from '@/types/futgiro';

type MatchFriendsPanelProps = {
  match: Match;
  // Only the match owner invites; everybody else does not see this tab.
  onChanged: () => void;
};

type InviteState = 'pending' | 'accepted' | 'declined';

const RESULT_TEXT: Record<InviteResult, string> = {
  convidado: 'convidado',
  ja_convidado: 'já tinha convite',
  ja_na_partida: 'já está na partida',
  ocupado: 'tem outra partida nesse horário',
  nao_permitido: 'não pode ser convidado',
  partida_indisponivel: 'partida indisponível',
};

export default function MatchFriendsPanel({ match, onChanged }: MatchFriendsPanelProps) {
  const [friends, setFriends] = useState<Person[]>([]);
  const [invitees, setInvitees] = useState<Map<string, InviteState>>(new Map());
  const [roster, setRoster] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [opened, setOpened] = useState<Person | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const isFixed = Boolean(match.recurringId);
  const isPast = new Date(match.startsAt).getTime() <= Date.now();
  const inMatch = useMemo(() => new Set(match.players.map((player) => player.userId).filter(Boolean) as string[]), [match.players]);

  const load = useCallback(async () => {
    try {
      const [list, sent, fixed] = await Promise.all([
        fetchFriendships(),
        fetchMatchInvitees(match.id),
        match.recurringId ? fetchRecurringRoster(match.recurringId) : Promise.resolve(new Set<string>()),
      ]);
      setFriends(list.filter((person) => person.relation === 'friend'));
      setInvitees(sent);
      setRoster(fixed);
    } catch (caught) {
      setMessage({ text: caught instanceof FriendServiceError ? caught.message : 'Não foi possível carregar.', isError: true });
    } finally {
      setIsLoading(false);
    }
  }, [match.id, match.recurringId]);

  useEffect(() => {
    void load();
  }, [load, match.players.length]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const send = async () => {
    setIsSending(true);
    setMessage(null);
    try {
      const results = await inviteToMatch(match.id, [...selected]);
      const sent = [...results.values()].filter((value) => value === 'convidado').length;
      const problems = [...results.entries()]
        .filter(([, value]) => value !== 'convidado')
        .map(([id, value]) => `${friends.find((person) => person.id === id)?.name ?? 'Jogador'}: ${RESULT_TEXT[value]}`);
      setMessage({
        text: [sent > 0 ? `${sent} convite${sent === 1 ? '' : 's'} enviado${sent === 1 ? '' : 's'}.` : '', ...problems].filter(Boolean).join(' '),
        isError: sent === 0,
      });
      setSelected(new Set());
      await load();
      onChanged();
    } catch (caught) {
      setMessage({ text: caught instanceof FriendServiceError ? caught.message : 'Algo deu errado.', isError: true });
    } finally {
      setIsSending(false);
    }
  };

  const toggleRoster = async (person: Person) => {
    if (!match.recurringId) return;
    const wants = !roster.has(person.id);
    try {
      await setRecurringRoster(match.recurringId, person.id, wants);
      setRoster((current) => {
        const next = new Set(current);
        if (wants) next.add(person.id);
        else next.delete(person.id);
        return next;
      });
      setMessage({
        text: wants ? `${person.name} entrou no elenco fixo e recebe convite toda semana.` : `${person.name} saiu do elenco fixo.`,
        isError: false,
      });
      if (wants) await load();
    } catch (caught) {
      setMessage({ text: caught instanceof FriendServiceError ? caught.message : 'Algo deu errado.', isError: true });
    }
  };

  const statusOf = (person: Person) => {
    if (inMatch.has(person.id)) return { text: 'Confirmado', tone: 'text-pitch-800', icon: UserCheck };
    const state = invitees.get(person.id);
    if (state === 'pending') return { text: 'Convite enviado', tone: 'text-navy-600', icon: Clock };
    if (state === 'declined') return { text: 'Recusou', tone: 'text-red-700', icon: Clock };
    return null;
  };

  if (isLoading) return <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />;

  return (
    <div>
      <p className="text-sm text-navy-600">
        {isPast
          ? 'Esta partida já aconteceu.'
          : 'Convide seus amigos. Eles recebem o convite e confirmam se vão jogar.'}
      </p>
      {isFixed && (
        <p className="mt-2 flex items-start gap-2 rounded-lg bg-pitch-50 p-3 text-xs font-semibold text-pitch-900">
          <Repeat className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Horário fixo: marque "Elenco fixo" nos amigos que jogam toda semana. Eles recebem um convite em cada nova data e confirmam.
        </p>
      )}

      {message && (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>
          {message.text}
        </p>
      )}

      {friends.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 rounded-2xl bg-navy-50 p-4 text-sm text-navy-600">
          <Users className="h-5 w-5 shrink-0" aria-hidden="true" />
          Você ainda não tem amigos. Faça amizades na aba Amigos do menu.
        </p>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {friends.map((person) => {
            const status = statusOf(person);
            const canSelect = !isPast && !inMatch.has(person.id) && invitees.get(person.id) !== 'pending';
            return (
              <li key={person.id} className="flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-navy-100">
                <input
                  type="checkbox"
                  disabled={!canSelect}
                  checked={selected.has(person.id)}
                  onChange={() => toggle(person.id)}
                  aria-label={`Convidar ${person.name}`}
                  className="h-4 w-4 rounded border-navy-300"
                />
                <button type="button" onClick={() => setOpened(person)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <PersonAvatar name={person.name} avatarUrl={person.avatarUrl} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-extrabold text-navy-900">{person.name}</span>
                    {status && (
                      <span className={`flex items-center gap-1 text-xs font-bold ${status.tone}`}>
                        <status.icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {status.text}
                      </span>
                    )}
                  </span>
                </button>
                {isFixed && (
                  <button
                    type="button"
                    onClick={() => void toggleRoster(person)}
                    aria-pressed={roster.has(person.id)}
                    className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                      roster.has(person.id) ? 'bg-pitch-500 text-navy-900' : 'bg-navy-50 text-navy-700 hover:bg-navy-100'
                    }`}
                  >
                    {roster.has(person.id) && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    Elenco fixo
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!isPast && friends.length > 0 && (
        <button
          type="button"
          disabled={isSending || selected.size === 0}
          onClick={() => void send()}
          className="mt-4 flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60"
        >
          {isSending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          Convidar selecionados{selected.size > 0 ? ` (${selected.size})` : ''}
        </button>
      )}

      <MatchTeamsSection matchId={match.id} isPast={isPast} onChanged={() => { void load(); onChanged(); }} />

      {opened && <PersonProfileModal person={opened} onClose={() => setOpened(null)} onChanged={() => void load()} />}
    </div>
  );
}
