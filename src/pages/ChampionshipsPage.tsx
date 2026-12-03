import { Trophy } from 'lucide-react';
import ChampionshipsPanel from '@/components/teams/ChampionshipsPanel';

type ChampionshipsPageProps = {
  isSignedIn: boolean;
  viewerId: string | null;
  onLoginRequired: () => void;
};

export default function ChampionshipsPage({ isSignedIn, viewerId, onLoginRequired }: ChampionshipsPageProps) {
  if (!isSignedIn || !viewerId) {
    return (
      <section className="rounded-2xl bg-white p-8 text-center ring-1 ring-navy-100">
        <Trophy className="mx-auto h-10 w-10 text-pitch-600" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-extrabold text-navy-900">Campeonatos</h1>
        <p className="mt-1 text-sm text-navy-600">Crie campeonatos, inscreva seu time e acompanhe tabela e jogos.</p>
        <button type="button" onClick={onLoginRequired} className="mt-4 rounded-lg bg-pitch-500 px-5 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400">
          Entrar
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="championshipspage-title">
      <h1 id="championshipspage-title" className="text-2xl font-extrabold text-navy-900">Campeonatos</h1>
      <p className="mt-1 text-sm text-navy-600">Crie campeonatos, inscreva seu time e acompanhe tabela e jogos.</p>
      <div className="mt-4">
        <ChampionshipsPanel viewerId={viewerId} />
      </div>
    </section>
  );
}
