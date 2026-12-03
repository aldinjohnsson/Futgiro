import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, Plus, Swords, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import type { MatchTemplate } from '@/components/match/CreateMatchModal';
import TeamBadge from '@/components/teams/TeamBadge';
import TeamModal from '@/components/teams/TeamModal';
import { formatMatchWhen } from '@/lib/profileOptions';
import {
  createTeam,
  fetchMyTeams,
  fetchTeamChallenges,
  respondTeamChallenge,
  respondTeamInvite,
  TEAM_COLORS,
  TeamServiceError,
  type Team,
  type TeamChallenge,
  type TeamColor,
} from '@/services/teamService';

type TeamsPanelProps = {
  viewerId: string;
  onCreateMatch: (template: MatchTemplate) => void;
};

const POLL_MS = 30_000;

export default function TeamsPanel({ viewerId, onCreateMatch }: TeamsPanelProps) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [challenges, setChallenges] = useState<TeamChallenge[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [color, setColor] = useState<TeamColor>('green');
  const [isSaving, setIsSaving] = useState(false);
  const [opened, setOpened] = useState<Team | null>(null);

  const reload = useCallback(async () => {
    try {
      const [list, challengeList] = await Promise.all([fetchMyTeams(), fetchTeamChallenges()]);
      setTeams(list);
      setChallenges(challengeList);
      setError(null);
    } catch (caught) {
      setError(caught instanceof TeamServiceError ? caught.message : 'Não foi possível carregar seus times.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [reload]);

  const invites = teams.filter((team) => team.myStatus === 'invited');
  const myTeams = teams.filter((team) => team.myStatus === 'active');
  const incoming = challenges.filter((item) => item.direction === 'incoming' && item.status === 'pending');
  const others = challenges.filter((item) => !(item.direction === 'incoming' && item.status === 'pending'));

  const guard = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
      await reload();
    } catch (caught) {
      setError(caught instanceof TeamServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await createTeam(name, city, color);
      setName('');
      setCity('');
      setIsCreating(false);
      await reload();
    } catch (caught) {
      setError(caught instanceof TeamServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />;

  return (
    <div className="flex flex-col gap-4">
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}

      {incoming.map((item) => (
        <article key={item.id} className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
            <Swords className="h-4 w-4" aria-hidden="true" />
            {item.otherTeamName} desafiou o {item.myTeamName}
          </p>
          <p className="mt-1 text-xs font-semibold text-amber-900">{formatMatchWhen(item.startsAt)} · {item.modality} · capitão {item.otherCaptainName}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void guard(() => respondTeamChallenge(item.id, true))} className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
              <Check className="h-4 w-4" aria-hidden="true" />
              Aceitar desafio
            </button>
            <button type="button" onClick={() => void guard(() => respondTeamChallenge(item.id, false))} className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-bold text-navy-800 ring-1 ring-navy-200 hover:bg-navy-50">
              <X className="h-4 w-4" aria-hidden="true" />
              Recusar
            </button>
          </div>
        </article>
      ))}

      {invites.map((team) => (
        <article key={team.id} className="rounded-2xl bg-white p-4 ring-1 ring-pitch-300">
          <p className="text-sm font-bold text-navy-700">Convite para entrar no time</p>
          <div className="mt-1"><TeamBadge name={team.name} color={team.color} /></div>
          <p className="text-xs text-navy-500">Capitão {team.captainName}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void guard(() => respondTeamInvite(team.id, true))} className="rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">Entrar no time</button>
            <button type="button" onClick={() => void guard(() => respondTeamInvite(team.id, false))} className="rounded-lg bg-navy-50 px-4 py-2 text-sm font-bold text-navy-800 hover:bg-navy-100">Recusar</button>
          </div>
        </article>
      ))}

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Meus times</h2>
        <button type="button" onClick={() => setIsCreating((value) => !value)} className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-3 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Criar time
        </button>
      </div>

      {isCreating && (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
          <input className={INPUT_CLASS} value={name} onChange={(event) => setName(event.target.value)} maxLength={30} placeholder="Nome do time" aria-label="Nome do time" />
          <input className={INPUT_CLASS} value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} placeholder="Cidade (opcional)" aria-label="Cidade do time" />
          <div>
            <p className="mb-1 text-xs font-bold text-navy-600">Cor da camisa</p>
            <div className="flex flex-wrap gap-2">
              {TEAM_COLORS.map((option) => (
                <button key={option.value} type="button" onClick={() => setColor(option.value)} aria-label={option.label} aria-pressed={color === option.value}
                  className={`h-9 w-9 rounded-full ${option.dot} ${color === option.value ? 'outline outline-2 outline-offset-2 outline-navy-900' : ''}`} />
              ))}
            </div>
          </div>
          <button type="submit" disabled={isSaving} className="flex items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Criar time
          </button>
          <p className="text-xs text-navy-500">Você vira o capitão. Depois é só chamar seus amigos.</p>
        </form>
      )}

      {myTeams.length === 0 && !isCreating && (
        <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">
          Você ainda não está em nenhum time. Crie o seu, chame seus amigos e entrem juntos nos horários.
        </p>
      )}

      {myTeams.map((team) => (
        <button key={team.id} type="button" onClick={() => setOpened(team)} className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-navy-100 hover:ring-pitch-400">
          <span className="min-w-0">
            <TeamBadge name={team.name} color={team.color} />
            <span className="mt-0.5 block truncate text-xs text-navy-500">
              {[team.city, team.captainId === viewerId ? 'Você é o capitão' : `Capitão ${team.captainName}`, `${team.membersCount} jogadores`].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="text-xs font-bold text-pitch-700">Abrir</span>
        </button>
      ))}

      {others.length > 0 && (
        <>
          <h2 className="mt-2 text-sm font-extrabold uppercase tracking-wide text-navy-500">Desafios</h2>
          {others.map((item) => (
            <article key={item.id} className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
              <p className="text-sm font-extrabold text-navy-900">{item.myTeamName} x {item.otherTeamName}</p>
              <p className="text-xs text-navy-500">
                {formatMatchWhen(item.startsAt)} · {item.modality} ·{' '}
                {item.status === 'accepted' ? 'Desafio aceito' : item.direction === 'outgoing' ? `Aguardando ${item.otherCaptainName}` : 'Aguardando resposta'}
              </p>
            </article>
          ))}
        </>
      )}

      {opened && (
        <TeamModal
          team={opened}
          viewerId={viewerId}
          onClose={() => setOpened(null)}
          onChanged={() => void reload()}
          onCreateMatch={(template) => {
            setOpened(null);
            onCreateMatch(template);
          }}
        />
      )}
    </div>
  );
}
