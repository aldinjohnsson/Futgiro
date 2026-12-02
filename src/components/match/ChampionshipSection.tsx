import { useState } from 'react';
import { Loader2, Trophy } from 'lucide-react';
import { FeedbackServiceError, setMatchChampionship } from '@/services/feedbackService';
import type { Match } from '@/types/futgiro';

type ChampionshipSectionProps = { match: Match; onChanged: () => void };

// The match owner tags the match as part of a championship; it appears in the players' statistics.
export default function ChampionshipSection({ match, onChanged }: ChampionshipSectionProps) {
  const [name, setName] = useState(match.championshipName ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const save = async () => {
    setIsSaving(true);
    setMessage(null);
    try {
      await setMatchChampionship(match.id, name);
      setMessage({ text: name.trim() ? 'Campeonato salvo.' : 'Campeonato removido.', isError: false });
      onChanged();
    } catch (caught) {
      setMessage({ text: caught instanceof FeedbackServiceError ? caught.message : 'Algo deu errado.', isError: true });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="rounded-2xl bg-navy-50 p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-navy-900">
        <Trophy className="h-4 w-4 text-pitch-600" aria-hidden="true" /> Campeonato
      </p>
      <p className="mt-1 text-xs text-navy-600">Se esta partida faz parte de um campeonato, informe o nome. Conta nas estatísticas de quem jogou.</p>
      <div className="mt-2 flex gap-2">
        <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Copa do Bairro 2026"
          aria-label="Nome do campeonato" className="min-w-0 flex-1 rounded-lg border border-navy-200 px-3 py-2 text-sm" />
        <button type="button" disabled={isSaving} onClick={() => void save()} className="flex items-center gap-2 rounded-lg bg-pitch-500 px-4 text-sm font-bold text-navy-900 hover:bg-pitch-400 disabled:opacity-60">
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Salvar
        </button>
      </div>
      {message && <p role="status" className={`mt-2 text-xs font-semibold ${message.isError ? 'text-red-700' : 'text-pitch-800'}`}>{message.text}</p>}
    </div>
  );
}
