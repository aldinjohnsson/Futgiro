import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Globe, ImagePlus, Loader2, Lock, Plus, Trophy, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import { ImageProcessingError } from '@/lib/image';
import { processCover } from '@/lib/coverImage';
import ChampionshipDetail from '@/components/teams/ChampionshipDetail';
import {
  ChampionshipServiceError,
  createChampionship,
  uploadChampionshipCover,
  respondChampionshipInvite,
  fetchChampionships,
  FORMAT_LABEL,
  STATUS_LABEL,
  type Championship,
  type ChampionshipFormat,
} from '@/services/championshipService';

type ChampionshipsPanelProps = { viewerId: string };

const POLL_MS = 45_000;
const MODALITIES = ['Futebol Society', 'Futsal', 'Campo', 'Areia'];

export default function ChampionshipsPanel({ viewerId }: ChampionshipsPanelProps) {
  const [items, setItems] = useState<Championship[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [opened, setOpened] = useState<Championship | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('');
  const [modality, setModality] = useState(MODALITIES[0]);
  const [format, setFormat] = useState<ChampionshipFormat>('league');
  const [maxTeams, setMaxTeams] = useState(8);
  const [isOpen, setIsOpen] = useState(true);
  const [rules, setRules] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [minPlayers, setMinPlayers] = useState(5);

  const reload = useCallback(async () => {
    try {
      setItems(await fetchChampionships());
      setError(null);
    } catch (caught) {
      setError(caught instanceof ChampionshipServiceError ? caught.message : 'Não foi possível carregar os campeonatos.');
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

  // Keep the open dialog in sync with the refreshed list.
  useEffect(() => {
    setOpened((current) => (current ? items.find((item) => item.id === current.id) ?? null : current));
  }, [items]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const newId = await createChampionship({ name, description, city, modality, format, maxTeams, isOpen, rules, minPlayers });
      if (coverFile) {
        try {
          await uploadChampionshipCover(newId, await processCover(coverFile));
        } catch (coverError) {
          // The championship exists already; the photo can be added from its page.
          setError(`Campeonato criado, mas a foto não foi enviada: ${coverError instanceof ImageProcessingError || coverError instanceof ChampionshipServiceError ? coverError.message : 'tente de novo na página do campeonato.'}`);
        }
      }
      setCoverFile(null);
      setCoverPreview(null);
      setName('');
      setDescription('');
      setCity('');
      setRules('');
      setIsCreating(false);
      await reload();
    } catch (caught) {
      setError(caught instanceof ChampionshipServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const answerInvite = async (item: Championship, accept: boolean) => {
    if (!item.inviteTeamId) return;
    setError(null);
    try {
      await respondChampionshipInvite(item.id, item.inviteTeamId, accept);
      await reload();
    } catch (caught) {
      setError(caught instanceof ChampionshipServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    }
  };

  if (isLoading) return <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />;

  const invites = items.filter((item) => item.inviteTeamId && item.status === 'registration');
  if (opened) {
    return <ChampionshipDetail championship={opened} viewerId={viewerId} onBack={() => setOpened(null)} onChanged={() => void reload()} />;
  }

  const mine = items.filter((item) => item.involved);
  const others = items.filter((item) => !item.involved);

  const card = (item: Championship) => (
    <button key={item.id} type="button" onClick={() => setOpened(item)} className="flex flex-col overflow-hidden rounded-2xl bg-white text-left ring-1 ring-navy-100 hover:ring-pitch-400">
      {item.coverUrl && <img src={item.coverUrl} alt="" className="aspect-[16/7] w-full object-cover" loading="lazy" />}
      <span className="flex items-center justify-between gap-3 p-4">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-base font-extrabold text-navy-900">
            <Trophy className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span className="truncate">{item.name}</span>
            {!item.isOpen && <Lock className="h-3.5 w-3.5 shrink-0 text-navy-400" aria-label="Só com convite" />}
          </span>
          <span className="mt-0.5 block truncate text-xs text-navy-500">
            {[FORMAT_LABEL[item.format], item.modality, item.city, `${item.teamsCount}/${item.maxTeams} times`].filter(Boolean).join(' · ')}
          </span>
          <span className="mt-0.5 block text-xs font-semibold text-navy-600">
            {item.status === 'finished' && item.championName ? `Campeão: ${item.championName}` : STATUS_LABEL[item.status]}
            {item.pendingCount > 0 && ` · ${item.pendingCount} inscrição(ões) para aprovar`}
          </span>
        </span>
        <span className="text-xs font-bold text-pitch-700">Abrir</span>
      </span>
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}

      {invites.map((item) => (
        <article key={item.id} className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
            <Trophy className="h-4 w-4" aria-hidden="true" />
            O time {item.inviteTeamName} foi convidado para o {item.name}
          </p>
          <p className="mt-1 text-xs font-semibold text-amber-900">{[FORMAT_LABEL[item.format], item.modality, `Organizador ${item.ownerName}`].join(' · ')}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void answerInvite(item, true)} className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-4 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
              <Check className="h-4 w-4" aria-hidden="true" />
              Aceitar
            </button>
            <button type="button" onClick={() => void answerInvite(item, false)} className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-bold text-navy-800 ring-1 ring-navy-200 hover:bg-navy-50">
              <X className="h-4 w-4" aria-hidden="true" />
              Recusar
            </button>
          </div>
        </article>
      ))}

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-extrabold uppercase tracking-wide text-navy-500">Campeonatos</h2>
        <button type="button" onClick={() => setIsCreating((value) => !value)} className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-3 py-2 text-sm font-bold text-navy-900 hover:bg-pitch-400">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Criar campeonato
        </button>
      </div>

      {isCreating && (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-navy-100">
          <input className={INPUT_CLASS} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Nome do campeonato" aria-label="Nome do campeonato" />
          <input className={INPUT_CLASS} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} placeholder="Descrição ou regras (opcional)" aria-label="Descrição" />
          <input className={INPUT_CLASS} value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} placeholder="Cidade (opcional)" aria-label="Cidade" />
          <select className={INPUT_CLASS} value={modality} onChange={(event) => setModality(event.target.value)} aria-label="Modalidade">
            {MODALITIES.map((option) => <option key={option}>{option}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Formato">
            {(['league', 'knockout'] as const).map((option) => (
              <button key={option} type="button" role="radio" aria-checked={format === option} onClick={() => setFormat(option)}
                className={`rounded-lg px-3 py-2 text-sm font-bold ${format === option ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-800 hover:bg-navy-100'}`}>
                {FORMAT_LABEL[option]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Quem pode participar">
            {([true, false] as const).map((option) => (
              <button key={String(option)} type="button" role="radio" aria-checked={isOpen === option} onClick={() => setIsOpen(option)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${isOpen === option ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-800 hover:bg-navy-100'}`}>
                {option ? <Globe className="h-4 w-4" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}
                {option ? 'Aberto' : 'Só com convite'}
              </button>
            ))}
          </div>
          <p className="-mt-1 text-xs text-navy-500">
            {isOpen ? 'Aparece para todos; os capitães pedem para entrar e você aprova.' : 'Só aparece para os times que você convidar.'}
          </p>
          <label className="flex items-center justify-between gap-3 text-sm font-bold text-navy-700">
            Máximo de times
            <input type="number" min={3} max={16} value={maxTeams} onChange={(event) => setMaxTeams(Math.min(16, Math.max(3, Number(event.target.value) || 3)))} className={`${INPUT_CLASS} w-24`} />
          </label>
          <div>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg bg-navy-50 p-2 text-sm font-bold text-navy-700 hover:bg-navy-100">
              {coverPreview ? <img src={coverPreview} alt="Prévia da foto" className="h-14 w-24 rounded-md object-cover" /> : <ImagePlus className="h-6 w-6 text-navy-500" aria-hidden="true" />}
              {coverPreview ? 'Trocar foto do campeonato' : 'Adicionar foto do campeonato (opcional)'}
              <input type="file" accept="image/*" className="sr-only" onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = '';
                setCoverFile(file);
                setCoverPreview((previous) => {
                  if (previous) URL.revokeObjectURL(previous);
                  return file ? URL.createObjectURL(file) : null;
                });
              }} />
            </label>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm font-bold text-navy-700">
            Mínimo de jogadores por time
            <input type="number" min={2} max={15} value={minPlayers} onChange={(event) => setMinPlayers(Math.min(15, Math.max(2, Number(event.target.value) || 2)))} className={`${INPUT_CLASS} w-24`} />
          </label>
          <textarea className={`${INPUT_CLASS} min-h-24`} value={rules} onChange={(event) => setRules(event.target.value)} maxLength={2000} placeholder="Regras (opcional): duração dos jogos, cartões, WO, desempate..." aria-label="Regras" />
          <button type="submit" disabled={isSaving} className="flex items-center justify-center gap-2 rounded-lg bg-pitch-500 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Criar campeonato
          </button>
          <p className="text-xs text-navy-500">Você será o organizador: aprova os times, sorteia os jogos e lança os resultados.</p>
        </form>
      )}

      {mine.length > 0 && (
        <>
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-navy-400">Os meus</h3>
          {mine.map(card)}
        </>
      )}
      {others.length > 0 && (
        <>
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-navy-400">Outros campeonatos</h3>
          {others.map(card)}
        </>
      )}
      {items.length === 0 && !isCreating && (
        <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">
          Nenhum campeonato por aqui ainda. Crie o primeiro e chame os capitães dos outros times.
        </p>
      )}

    </div>
  );
}
