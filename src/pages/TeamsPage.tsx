import { Shield } from 'lucide-react';
import TeamsPanel from '@/components/teams/TeamsPanel';
import type { MatchTemplate } from '@/components/match/CreateMatchModal';

type TeamsPageProps = {
  isSignedIn: boolean;
  viewerId: string | null;
  onCreateMatch: (template: MatchTemplate) => void;
  onLoginRequired: () => void;
};

export default function TeamsPage({ isSignedIn, viewerId, onCreateMatch, onLoginRequired }: TeamsPageProps) {
  if (!isSignedIn || !viewerId) {
    return (
      <section className="rounded-2xl bg-white p-8 text-center ring-1 ring-navy-100">
        <Shield className="mx-auto h-10 w-10 text-pitch-600" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-extrabold text-navy-900">Times</h1>
        <p className="mt-1 text-sm text-navy-600">Monte seu time com seus amigos, entre nos horários juntos e desafie outros times.</p>
        <button type="button" onClick={onLoginRequired} className="mt-4 rounded-lg bg-pitch-500 px-5 py-2.5 text-sm font-bold text-navy-900 hover:bg-pitch-400">
          Entrar
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="teamspage-title">
      <h1 id="teamspage-title" className="text-2xl font-extrabold text-navy-900">Times</h1>
      <p className="mt-1 text-sm text-navy-600">Monte seu time com seus amigos, entre nos horários juntos e desafie outros times.</p>
      <div className="mt-4">
        <TeamsPanel viewerId={viewerId} onCreateMatch={onCreateMatch} />
      </div>
    </section>
  );
}
