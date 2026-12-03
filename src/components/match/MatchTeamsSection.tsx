import { useEffect, useState } from 'react';
import { Loader2, Swords, Users } from 'lucide-react';
import TeamBadge from '@/components/teams/TeamBadge';
import TeamSearch from '@/components/teams/TeamSearch';
import { useAuth } from '@/hooks/useAuth';
import {
  challengeTeam,
  fetchMyTeams,
  inviteTeamToMatch,
  TeamServiceError,
  type Team,
} from '@/services/teamService';

type MatchTeamsSectionProps = {
  matchId: string;
  isPast: boolean;
  onChanged: () => void;
};

const RESULT_TEXT: Record<string, string> = {
  convidado: 'convidado',
  ja_convidado: 'já tinha convite',
  ja_na_partida: 'já está na partida',
  ocupado: 'tem outra partida nesse horário',
  nao_permitido: 'não pode ser convidado',
  partida_indisponivel: 'partida indisponível',
};

// For the match owner: bring a whole team to this match, or challenge another team (x1 of teams).
export default function MatchTeamsSection({ matchId, isPast, onChanged }: MatchTeamsSectionProps) {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? '';
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [challengingFrom, setChallengingFrom] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    fetchMyTeams()
      .then((list) => active && setTeams(list.filter((team) => team.myStatus === 'active' && team.captainId === viewerId)))
      .catch(() => active && setTeams([]));
    return () => {
      active = false;
    };
  }, [viewerId]);

  if (isPast || !teams || teams.length === 0) {
    return teams === null && !isPast ? <Loader2 className="mt-4 h-4 w-4 animate-spin text-navy-400" aria-label="Carregando" /> : null;
  }

  const bring = async (team: Team) => {
    setBusyId(team.id);
    setMessage(null);
    try {
      const results = await inviteTeamToMatch(matchId, team.id);
      const sent = [...results.values()].filter((value) => value === 'convidado').length;
      const problems = [...new Set([...results.values()].filter((value) => value !== 'convidado'))].map((value) => RESULT_TEXT[value] ?? value);
      setMessage({
        text: `${sent} convite${sent === 1 ? '' : 's'} enviado${sent === 1 ? '' : 's'} para o ${team.name}.${problems.length ? ` Outros: ${problems.join(', ')}.` : ''}`,
        isError: sent === 0 && results.size > 0,
      });
      onChanged();
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Algo deu errado.', isError: true });
    } finally {
      setBusyId(null);
    }
  };

  const challenge = async (myTeamId: string, otherTeamId: string, otherName: string) => {
    setBusyId(myTeamId);
    setMessage(null);
    try {
      await challengeTeam(matchId, myTeamId, otherTeamId);
      setMessage({ text: `Desafio enviado ao ${otherName}. Quando o capitão aceitar, o time dele é chamado.`, isError: false });
      setChallengingFrom(null);
      onChanged();
    } catch (caught) {
      setMessage({ text: caught instanceof TeamServiceError ? caught.message : 'Algo deu errado.', isError: true });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mt-6 border-t border-navy-100 pt-4" aria-label="Times">
      <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-navy-500">
        <Users className="h-4 w-4" aria-hidden="true" />
        Seus times
      </h3>
      {message && (
        <p role="status" className={`mt-3 rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>
          {message.text}
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-3">
        {teams.map((team) => (
          <li key={team.id} className="rounded-2xl bg-white p-3 ring-1 ring-navy-100">
            <TeamBadge name={team.name} color={team.color} />
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busyId === team.id} onClick={() => void bring(team)}
                className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
                <Users className="h-4 w-4" aria-hidden="true" />
                Chamar o time inteiro
              </button>
              <button type="button" onClick={() => setChallengingFrom(challengingFrom === team.id ? null : team.id)}
                className="flex items-center gap-1.5 rounded-lg bg-navy-900 px-3 py-2 text-xs font-bold text-white hover:bg-navy-700">
                <Swords className="h-4 w-4" aria-hidden="true" />
                Desafiar outro time
              </button>
            </div>
            {challengingFrom === team.id && (
              <div className="mt-3 rounded-xl bg-navy-50 p-3">
                <TeamSearch excludeId={team.id} actionLabel="Desafiar" onPick={(other) => void challenge(team.id, other.id, other.name)} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
