import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Globe, Loader2, Lock, Play, Trash2, Trophy, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import ChampionshipBanner from '@/components/teams/ChampionshipBanner';
import ChampionshipBracket from '@/components/teams/ChampionshipBracket';
import ChampionshipStatsTab from '@/components/teams/ChampionshipStatsTab';
import FixtureEditor from '@/components/teams/FixtureEditor';
import TeamBadge from '@/components/teams/TeamBadge';
import TeamReviewCard from '@/components/teams/TeamReviewCard';
import TeamSearch from '@/components/teams/TeamSearch';
import {
  ChampionshipServiceError,
  decideEnrollment,
  deleteChampionship,
  enrollTeam,
  fetchChampionshipStats,
  fetchChampionshipTeams,
  fetchFixtures,
  fetchFixtureStats,
  FORMAT_LABEL,
  inviteTeamToChampionship,
  setChampionshipOpen,
  startChampionship,
  STATUS_LABEL,
  updateChampionshipInfo,
  withdrawTeam,
  type Championship,
  type ChampionshipTeam,
  type Fixture,
  type FixtureStat,
  type PlayerTotals,
} from '@/services/championshipService';
import { fetchMyTeams, type Team } from '@/services/teamService';

type Props = { championship: Championship; viewerId: string; onBack: () => void; onChanged: () => void };
type Tab = 'overview' | 'teams' | 'games' | 'stats' | 'settings';

const POLL_MS = 30_000;

export default function ChampionshipDetail({ championship, viewerId, onBack, onChanged }: Props) {
  const isOwner = championship.ownerId === viewerId;
  const isKnockout = championship.format === 'knockout';
  const started = championship.status !== 'registration';

  const [tab, setTab] = useState<Tab>('overview');
  const [teams, setTeams] = useState<ChampionshipTeam[] | null>(null);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [fixtureStats, setFixtureStats] = useState<FixtureStat[]>([]);
  const [totals, setTotals] = useState<PlayerTotals[]>([]);
  const [myTeams, setMyTeams] = useState<Team[]>([]);
  const [chosenTeam, setChosenTeam] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const [description, setDescription] = useState(championship.description);
  const [city, setCity] = useState(championship.city);
  const [rules, setRules] = useState(championship.rules);
  const [minPlayers, setMinPlayers] = useState(championship.minPlayers);

  const load = useCallback(async () => {
    try {
      const [teamList, fixtureList, mine] = await Promise.all([fetchChampionshipTeams(championship.id), fetchFixtures(championship.id), fetchMyTeams()]);
      setTeams(teamList);
      setFixtures(fixtureList);
      setMyTeams(mine.filter((team) => team.myStatus === 'active' && team.captainId === viewerId));
      if (championship.status !== 'registration') {
        const [perGame, perPlayer] = await Promise.all([fetchFixtureStats(championship.id), fetchChampionshipStats(championship.id)]);
        setFixtureStats(perGame);
        setTotals(perPlayer);
      }
    } catch (caught) {
      setMessage({ text: caught instanceof Error ? caught.message : 'Não foi possível carregar o campeonato.', isError: true });
    }
  }, [championship.id, championship.status, viewerId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const act = async (action: () => Promise<void>, success?: string, leaveAfter = false) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      onChanged();
      if (leaveAfter) {
        onBack();
        return;
      }
      await load();
      if (success) setMessage({ text: success, isError: false });
    } catch (caught) {
      setMessage({ text: caught instanceof ChampionshipServiceError ? caught.message : 'Algo deu errado. Tente novamente.', isError: true });
    } finally {
      setBusy(false);
    }
  };

  const approved = useMemo(() => (teams ?? []).filter((team) => team.status === 'approved'), [teams]);
  const pending = useMemo(() => (teams ?? []).filter((team) => team.status === 'pending'), [teams]);
  const invited = useMemo(() => (teams ?? []).filter((team) => team.status === 'invited'), [teams]);
  const enrolledIds = new Set((teams ?? []).filter((team) => team.status !== 'rejected').map((team) => team.teamId));
  const availableTeams = myTeams.filter((team) => !enrolledIds.has(team.id));
  const myEntries = (teams ?? []).filter((team) => team.captainId === viewerId && team.status !== 'rejected');
  const editing = fixtures.find((item) => item.id === editingId) ?? null;
  const settingsChanged = description !== championship.description || city !== championship.city || rules !== championship.rules || minPlayers !== championship.minPlayers;

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Visão geral' },
    { id: 'teams', label: `Times (${approved.length})` },
    { id: 'games', label: isKnockout ? 'Chaveamento' : 'Tabela e jogos' },
    { id: 'stats', label: 'Artilheiros' },
    ...(isOwner ? [{ id: 'settings' as const, label: 'Ajustes' }] : []),
  ];

  return (
    <section aria-labelledby="championship-title" className="flex flex-col gap-4">
      <ChampionshipBanner championshipId={championship.id} coverUrl={championship.coverUrl} name={championship.name} isOwner={isOwner} onChanged={onChanged} />
      <div>
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-sm font-bold text-navy-600 hover:text-navy-900">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Todos os campeonatos
        </button>
        <h1 id="championship-title" className="mt-2 flex items-center gap-2 text-2xl font-extrabold text-navy-900">
          <Trophy className="h-6 w-6 shrink-0 text-amber-500" aria-hidden="true" />
          <span className="min-w-0 truncate">{championship.name}</span>
          {!championship.isOpen && <Lock className="h-4 w-4 shrink-0 text-navy-400" aria-label="Só com convite" />}
        </h1>
        <p className="text-sm text-navy-500">
          {[FORMAT_LABEL[championship.format], championship.modality, championship.city, `Organizador ${championship.ownerName}`].filter(Boolean).join(' · ')}
        </p>
        <p className="mt-1 text-xs font-bold text-navy-700">{STATUS_LABEL[championship.status]}</p>
      </div>

      {message && <p role={message.isError ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm font-semibold ${message.isError ? 'bg-red-50 text-red-700' : 'bg-pitch-50 text-pitch-900'}`}>{message.text}</p>}

      {championship.status === 'finished' && championship.championName && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-base font-extrabold text-amber-900 ring-1 ring-amber-200">
          <Trophy className="h-5 w-5" aria-hidden="true" />
          Campeão: {championship.championName}
        </p>
      )}

      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-navy-100">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${tab === item.id ? 'border-pitch-600 text-navy-900' : 'border-transparent text-navy-500 hover:text-navy-800'}`}>
            {item.label}
            {item.id === 'teams' && isOwner && pending.length > 0 && <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-navy-900">{pending.length}</span>}
          </button>
        ))}
      </div>

      {teams === null && !message && <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />}

      {teams !== null && tab === 'overview' && (
        <div className="flex flex-col gap-4">
          {championship.description && <p className="text-sm text-navy-700">{championship.description}</p>}
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {[
              ['Vagas', `${approved.length}/${championship.maxTeams} times`],
              ['Mínimo por time', `${championship.minPlayers} jogadores`],
              ['Formato', FORMAT_LABEL[championship.format]],
              ['Participação', championship.isOpen ? 'Aberto' : 'Só com convite'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-white p-3 ring-1 ring-navy-100">
                <dt className="text-xs font-bold text-navy-500">{label}</dt>
                <dd className="font-extrabold text-navy-900">{value}</dd>
              </div>
            ))}
          </dl>

          <section aria-label="Regras" className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Regras</h2>
            {championship.rules ? (
              <p className="mt-2 whitespace-pre-wrap text-sm text-navy-800">{championship.rules}</p>
            ) : (
              <p className="mt-2 text-sm text-navy-500">{isOwner ? 'Você ainda não escreveu as regras. Faça isso na aba Ajustes.' : 'O organizador ainda não publicou as regras.'}</p>
            )}
          </section>

          {championship.status === 'registration' && (
            <section aria-label="Inscrição" className="rounded-2xl bg-white p-4 ring-1 ring-navy-100">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Inscrição</h2>
              {championship.isOpen && availableTeams.length > 0 && (
                <div className="mt-2 flex gap-2">
                  <select value={chosenTeam} onChange={(event) => setChosenTeam(event.target.value)} className={`${INPUT_CLASS} min-w-0 flex-1`} aria-label="Time para inscrever">
                    <option value="">Inscrever um time seu…</option>
                    {availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name} ({team.membersCount} jogadores)</option>)}
                  </select>
                  <button type="button" disabled={busy || !chosenTeam} onClick={() => void act(async () => { await enrollTeam(championship.id, chosenTeam); setChosenTeam(''); }, 'Inscrição enviada. O organizador vai avaliar.')}
                    className="rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">Inscrever</button>
                </div>
              )}
              {championship.isOpen && availableTeams.length === 0 && myEntries.length === 0 && !isOwner && (
                <p className="mt-2 text-sm text-navy-600">Para inscrever um time você precisa ser capitão de um (mínimo {championship.minPlayers} jogadores). Crie o seu em Times.</p>
              )}
              {!championship.isOpen && myEntries.length === 0 && !isOwner && <p className="mt-2 text-sm text-navy-600">Campeonato só com convite do organizador.</p>}
              {myEntries.map((team) => (
                <p key={team.teamId} className="mt-2 flex items-center justify-between gap-2 text-sm text-navy-700">
                  <span>{team.name}: {team.status === 'approved' ? 'aprovado' : team.status === 'invited' ? 'convidado (responda na lista de campeonatos)' : 'aguardando aprovação'}</span>
                  <button type="button" disabled={busy} onClick={() => void act(() => withdrawTeam(championship.id, team.teamId))} className="text-xs font-bold text-red-700 hover:underline">Retirar</button>
                </p>
              ))}
            </section>
          )}
        </div>
      )}

      {teams !== null && tab === 'teams' && (
        <div className="flex flex-col gap-5">
          {isOwner && pending.length > 0 && (
            <section aria-label="Inscrições pendentes" className="flex flex-col gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Inscrições para aprovar</h2>
              <p className="text-xs text-navy-500">Toque no time para ver os jogadores, gols, assistências e ranking antes de decidir.</p>
              <ul className="flex flex-col gap-2">
                {pending.map((team) => {
                  const short = team.playersCount < championship.minPlayers;
                  return (
                    <TeamReviewCard key={team.teamId} championshipId={championship.id} team={team} minPlayers={championship.minPlayers}
                      actions={
                        <>
                          <button type="button" disabled={busy || short} onClick={() => void act(() => decideEnrollment(championship.id, team.teamId, true))} aria-label={`Aprovar ${team.name}`} title={short ? `Faltam jogadores (mínimo ${championship.minPlayers})` : 'Aprovar'} className="rounded-lg bg-pitch-500 p-2 text-navy-900 hover:bg-pitch-400 disabled:opacity-40"><Check className="h-4 w-4" aria-hidden="true" /></button>
                          <button type="button" disabled={busy} onClick={() => void act(() => decideEnrollment(championship.id, team.teamId, false))} aria-label={`Recusar ${team.name}`} className="rounded-lg bg-white p-2 text-navy-800 ring-1 ring-navy-200 hover:bg-navy-50"><X className="h-4 w-4" aria-hidden="true" /></button>
                        </>
                      } />
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-label="Times aprovados" className="flex flex-col gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Times aprovados ({approved.length}/{championship.maxTeams})</h2>
            {approved.length === 0 ? <p className="text-sm text-navy-600">Nenhum time aprovado ainda.</p> : (
              <ul className="flex flex-col gap-2">
                {approved.map((team) => <TeamReviewCard key={team.teamId} championshipId={championship.id} team={team} minPlayers={championship.minPlayers} />)}
              </ul>
            )}
          </section>

          {isOwner && championship.status === 'registration' && (
            <section aria-label="Convidar times" className="flex flex-col gap-3 rounded-2xl bg-navy-50 p-4">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Buscar e convidar times</h2>
              <TeamSearch actionLabel="Convidar" onPick={(team) => void act(() => inviteTeamToChampionship(championship.id, team.id), `Convite enviado para ${team.name}.`)} />
              {invited.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {invited.map((team) => (
                    <li key={team.teamId} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-navy-100">
                      <TeamBadge name={team.name} color={team.color} />
                      <span className="shrink-0 text-xs font-bold text-navy-500">Convite enviado</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {teams !== null && tab === 'games' && (
        <div className="flex flex-col gap-5">
          {!isKnockout && started && (
            <section aria-label="Classificação">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Classificação</h2>
              <div className="mt-2 overflow-x-auto rounded-xl bg-white ring-1 ring-navy-100">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-navy-500">
                    <tr><th className="px-3 py-2">#</th><th className="py-2">Time</th><th className="px-2 py-2">P</th><th className="px-2 py-2">J</th><th className="px-2 py-2">V</th><th className="px-2 py-2">E</th><th className="px-2 py-2">D</th><th className="px-2 py-2">SG</th></tr>
                  </thead>
                  <tbody>
                    {approved.map((team, index) => (
                      <tr key={team.teamId} className="border-t border-navy-100">
                        <td className="px-3 py-2 font-bold text-navy-500">{index + 1}</td>
                        <td className="py-2"><TeamBadge name={team.name} color={team.color} /></td>
                        <td className="px-2 py-2 font-extrabold text-navy-900">{team.points}</td>
                        <td className="px-2 py-2">{team.played}</td>
                        <td className="px-2 py-2">{team.wins}</td>
                        <td className="px-2 py-2">{team.draws}</td>
                        <td className="px-2 py-2">{team.losses}</td>
                        <td className="px-2 py-2">{team.goalsFor - team.goalsAgainst}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-xs text-navy-500">Vitória 3 pontos, empate 1. Desempate: saldo de gols, depois gols marcados.</p>
            </section>
          )}
          {isOwner && started && <p className="text-xs font-semibold text-navy-600">Toque em um jogo para definir data e local, lançar o placar e registrar gols, assistências e cartões.</p>}
          <ChampionshipBracket fixtures={fixtures} format={championship.format} onSelect={isOwner && started ? (fixture) => setEditingId(fixture.id) : undefined} />
        </div>
      )}

      {teams !== null && tab === 'stats' && (
        started ? <ChampionshipStatsTab stats={totals} /> : <p className="rounded-xl bg-white p-4 text-sm text-navy-600 ring-1 ring-navy-100">As estatísticas aparecem depois que o campeonato começar.</p>
      )}

      {teams !== null && tab === 'settings' && isOwner && (
        <div className="flex flex-col gap-4">
          <section aria-label="Informações" className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Informações e regras</h2>
            <input className={INPUT_CLASS} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} placeholder="Descrição curta" aria-label="Descrição" />
            <input className={INPUT_CLASS} value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} placeholder="Cidade" aria-label="Cidade" />
            <label className="flex flex-col gap-1 text-sm font-bold text-navy-700">
              Regras do campeonato
              <textarea className={`${INPUT_CLASS} min-h-40`} value={rules} onChange={(event) => setRules(event.target.value)} maxLength={2000}
                placeholder={'Ex.: jogos de 20 minutos; 2 cartões amarelos = expulsão; WO após 10 min de atraso; empate no mata-mata vai para os pênaltis...'} />
              <span className="self-end text-xs font-normal text-navy-500">{rules.length}/2000</span>
            </label>
            <label className="flex items-center justify-between gap-3 text-sm font-bold text-navy-700">
              Mínimo de jogadores por time
              <input type="number" min={2} max={15} disabled={started} value={minPlayers} onChange={(event) => setMinPlayers(Math.min(15, Math.max(2, Number(event.target.value) || 2)))} className={`${INPUT_CLASS} w-24 disabled:opacity-60`} />
            </label>
            {started && <p className="-mt-2 text-xs text-navy-500">O mínimo só muda antes de começar.</p>}
            <button type="button" disabled={busy || !settingsChanged} onClick={() => void act(() => updateChampionshipInfo(championship.id, { description, city, rules, minPlayers }), 'Alterações salvas.')}
              className="flex items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Salvar alterações
            </button>
          </section>

          {championship.status === 'registration' && (
            <section aria-label="Participação" className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Quem pode participar</h2>
              <button type="button" disabled={busy} onClick={() => void act(() => setChampionshipOpen(championship.id, !championship.isOpen), championship.isOpen ? 'Agora só entra quem você convidar.' : 'Agora qualquer capitão pode pedir para entrar.')}
                className="flex items-center justify-center gap-2 rounded-lg bg-navy-50 px-4 py-2.5 text-sm font-bold text-navy-800 hover:bg-navy-100 disabled:opacity-60">
                {championship.isOpen ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Globe className="h-4 w-4" aria-hidden="true" />}
                {championship.isOpen ? 'Aberto: tornar só com convite' : 'Só com convite: abrir para todos'}
              </button>
            </section>
          )}

          <div className="flex flex-wrap gap-2">
            {championship.status === 'registration' && (
              <button type="button" disabled={busy || approved.length < 3} onClick={() => void act(() => startChampionship(championship.id), 'Campeonato iniciado! Jogos sorteados.')}
                className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
                <Play className="h-4 w-4" aria-hidden="true" />
                Iniciar e sortear jogos
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => { if (window.confirm('Apagar este campeonato, os jogos e as estatísticas?')) void act(() => deleteChampionship(championship.id), undefined, true); }}
              className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-2.5 text-sm font-bold text-red-700 hover:bg-red-100 disabled:opacity-60">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Apagar campeonato
            </button>
            {championship.status === 'registration' && approved.length < 3 && <p className="w-full text-xs text-navy-500">Aprove pelo menos 3 times para poder iniciar. Inscrições e convites sem resposta ao iniciar são cancelados.</p>}
          </div>
        </div>
      )}

      {editing && (
        <FixtureEditor
          key={`${editing.id}-${editing.status}-${fixtureStats.length}`}
          fixture={editing}
          isKnockout={isKnockout}
          championshipId={championship.id}
          canRecordResult={championship.status === 'running'}
          stats={fixtureStats.filter((item) => item.fixtureId === editing.id)}
          onClose={() => setEditingId(null)}
          onSaved={() => { onChanged(); void load(); }}
        />
      )}
    </section>
  );
}
