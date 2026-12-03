import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, Search, UserPlus, Users, X } from 'lucide-react';
import { INPUT_CLASS } from '@/components/common/FormField';
import PersonCard from '@/components/friends/PersonCard';
import type { MatchTemplate } from '@/components/match/CreateMatchModal';
import PersonProfileModal from '@/components/friends/PersonProfileModal';
import {
  fetchFriendships,
  FriendServiceError,
  respondFriendRequest,
  searchPeople,
  sendFriendRequest,
  type Person,
} from '@/services/friendService';

type FriendsPageProps = {
  isSignedIn: boolean;
  viewerId: string | null;
  onCreateMatch: (template: MatchTemplate) => void;
  onLoginRequired: () => void;
};

type Tab = 'friends' | 'requests' | 'search';

const POLL_MS = 30_000;

export default function FriendsPage({ isSignedIn, viewerId, onCreateMatch, onLoginRequired }: FriendsPageProps) {
  const [tab, setTab] = useState<Tab>('friends');
  const [list, setList] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(isSignedIn);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Person[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [opened, setOpened] = useState<Person | null>(null);

  const reload = useCallback(async () => {
    if (!isSignedIn) return;
    try {
      setList(await fetchFriendships());
      setError(null);
    } catch (caught) {
      setError(caught instanceof FriendServiceError ? caught.message : 'Não foi possível carregar seus amigos.');
    } finally {
      setIsLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    void reload();
    if (!isSignedIn) return undefined;
    const timer = window.setInterval(() => void reload(), POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [reload, isSignedIn]);

  const friends = list.filter((person) => person.relation === 'friend');
  const incoming = list.filter((person) => person.relation === 'incoming');
  const outgoing = list.filter((person) => person.relation === 'outgoing');

  const runSearch = async (event: FormEvent) => {
    event.preventDefault();
    setIsSearching(true);
    setError(null);
    try {
      setResults(await searchPeople(query));
    } catch (caught) {
      setError(caught instanceof FriendServiceError ? caught.message : 'Não foi possível buscar. Tente novamente.');
    } finally {
      setIsSearching(false);
    }
  };

  const changed = () => {
    void reload();
    if (results) void searchPeople(query).then(setResults).catch(() => undefined);
  };

  const quickAdd = async (person: Person) => {
    try {
      await sendFriendRequest(person.id);
      changed();
    } catch (caught) {
      setError(caught instanceof FriendServiceError ? caught.message : 'Não foi possível enviar o pedido.');
    }
  };

  const answer = async (person: Person, accept: boolean) => {
    if (!person.friendshipId) return;
    try {
      await respondFriendRequest(person.friendshipId, accept);
      changed();
    } catch (caught) {
      setError(caught instanceof FriendServiceError ? caught.message : 'Não foi possível responder.');
    }
  };

  if (!isSignedIn) {
    return (
      <section className="rounded-2xl bg-white p-8 text-center ring-1 ring-navy-100">
        <Users className="mx-auto h-10 w-10 text-pitch-600" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-extrabold text-navy-900">Amigos</h1>
        <p className="mt-1 text-sm text-navy-600">Entre na sua conta para fazer amizades e convidar amigos para as partidas.</p>
        <button type="button" onClick={onLoginRequired} className="mt-4 rounded-lg bg-pitch-500 px-5 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400">
          Entrar
        </button>
      </section>
    );
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'friends', label: 'Meus amigos', count: friends.length },
    { id: 'requests', label: 'Pedidos', count: incoming.length },
    { id: 'search', label: 'Buscar pessoas' },
  ];

  return (
    <section aria-labelledby="friends-title">
      <h1 id="friends-title" className="text-2xl font-extrabold text-navy-900">Amigos</h1>
      <p className="mt-1 text-sm text-navy-600">Faça amizades, veja o perfil e as estatísticas e chame para as suas partidas.</p>

      <div role="tablist" className="mt-4 flex gap-1 overflow-x-auto border-b border-navy-100">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-3 text-sm font-bold ${
              tab === item.id ? 'border-pitch-600 text-navy-900' : 'border-transparent text-navy-500 hover:text-navy-800'
            }`}
          >
            {item.label}
            {item.count ? <span className="ml-1.5 rounded-full bg-pitch-100 px-2 py-0.5 text-xs text-pitch-800">{item.count}</span> : null}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {tab === 'friends' &&
          (isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-navy-400" aria-label="Carregando" />
          ) : friends.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">
              Você ainda não tem amigos aqui. Use <strong>Buscar pessoas</strong> para encontrar quem joga com você.
            </p>
          ) : (
            friends.map((person) => <PersonCard key={person.id} person={person} onOpen={() => setOpened(person)} />)
          ))}

        {tab === 'requests' && (
          <>
            {incoming.length === 0 && outgoing.length === 0 && (
              <p className="rounded-2xl bg-white p-6 text-sm text-navy-600 ring-1 ring-navy-100">Nenhum pedido pendente.</p>
            )}
            {incoming.map((person) => (
              <PersonCard
                key={person.id}
                person={person}
                onOpen={() => setOpened(person)}
                actions={
                  <>
                    <button type="button" onClick={() => void answer(person, true)} aria-label={`Aceitar ${person.name}`} className="flex h-10 w-10 items-center justify-center rounded-full bg-pitch-500 text-navy-900 hover:bg-pitch-400">
                      <Check className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => void answer(person, false)} aria-label={`Recusar ${person.name}`} className="flex h-10 w-10 items-center justify-center rounded-full bg-navy-50 text-navy-700 hover:bg-navy-100">
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </>
                }
              />
            ))}
            {outgoing.length > 0 && <h2 className="mt-2 text-sm font-extrabold uppercase tracking-wide text-navy-500">Enviados</h2>}
            {outgoing.map((person) => (
              <PersonCard key={person.id} person={person} onOpen={() => setOpened(person)} actions={<span className="text-xs font-bold text-navy-500">Aguardando</span>} />
            ))}
          </>
        )}

        {tab === 'search' && (
          <>
            <form onSubmit={(event) => void runSearch(event)} className="flex gap-2">
              <input
                className={INPUT_CLASS}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nome, bairro ou cidade"
                aria-label="Buscar pessoas"
              />
              <button type="submit" disabled={isSearching} className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
                {isSearching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
                Buscar
              </button>
            </form>
            {results && results.length === 0 && <p className="text-sm text-navy-600">Ninguém encontrado com esse nome.</p>}
            {results?.map((person) => (
              <PersonCard
                key={person.id}
                person={person}
                onOpen={() => setOpened(person)}
                actions={
                  person.relation === 'none' ? (
                    <button type="button" onClick={() => void quickAdd(person)} className="flex items-center gap-1.5 rounded-lg bg-pitch-500 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-pitch-400">
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      Adicionar
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-navy-500">
                      {person.relation === 'friend' ? 'Amigo' : person.relation === 'outgoing' ? 'Pedido enviado' : 'Quer ser seu amigo'}
                    </span>
                  )
                }
              />
            ))}
          </>
        )}
      </div>

      {opened && <PersonProfileModal person={opened} onClose={() => setOpened(null)} onChanged={changed} />}
    </section>
  );
}
