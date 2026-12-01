import { useState } from 'react';
import { Globe, Loader2, Lock } from 'lucide-react';
import { MatchServiceError, setMatchPublic } from '@/services/matchService';
import type { Match } from '@/types/futgiro';

type MatchVisibilitySectionProps = {
  match: Match;
  onChanged: () => void;
};

// Lets the organizer switch a match between public (people ask to join) and invite-only.
export default function MatchVisibilitySection({ match, onChanged }: MatchVisibilitySectionProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await setMatchPublic(match.id, !match.isPublic);
      onChanged();
    } catch (caught) {
      setError(caught instanceof MatchServiceError ? caught.message : 'Algo deu errado. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const Icon = match.isPublic ? Globe : Lock;

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-navy-50 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-pitch-700 shadow-sm">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-navy-900">
            {match.isPublic ? 'Divulgada: precisa de jogadores' : 'Somente com convite (não aparece para ninguém)'}
          </p>
          <p className="text-xs text-navy-500">
            {match.isPublic
              ? 'Aparece na busca de partidas com o aviso "Precisa de jogadores". Quem quiser pede para jogar e você aceita ou recusa.'
              : 'Só você e quem você convidou veem esta partida. Divulgue quando quiser jogadores.'}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggle()}
          className="flex shrink-0 items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-bold text-navy-800 ring-1 ring-navy-100 transition-colors hover:bg-navy-100 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {match.isPublic ? 'Parar de divulgar' : 'Divulgar'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}