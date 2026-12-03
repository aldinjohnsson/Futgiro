import { useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { ImageProcessingError } from '@/lib/image';
import { processCover } from '@/lib/coverImage';
import { ChampionshipServiceError, removeChampionshipCover, uploadChampionshipCover } from '@/services/championshipService';

type Props = { championshipId: string; coverUrl: string | null; name: string; isOwner: boolean; onChanged: () => void };

// Photo at the top of the championship page. The organizer can add, change or remove it.
export default function ChampionshipBanner({ championshipId, coverUrl, name, isOwner, onChanged }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsBusy(true);
    setError(null);
    try {
      await uploadChampionshipCover(championshipId, await processCover(file));
      onChanged();
    } catch (caught) {
      setError(caught instanceof ImageProcessingError || caught instanceof ChampionshipServiceError ? caught.message : 'Não foi possível salvar a foto.');
    } finally {
      setIsBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Remover a foto do campeonato?')) return;
    setIsBusy(true);
    setError(null);
    try {
      await removeChampionshipCover(championshipId);
      onChanged();
    } catch (caught) {
      setError(caught instanceof ChampionshipServiceError ? caught.message : 'Não foi possível remover a foto.');
    } finally {
      setIsBusy(false);
    }
  };

  if (!coverUrl && !isOwner) return null;

  const input = <input ref={inputRef} type="file" accept="image/*" className="sr-only" onChange={(event) => void pick(event)} aria-label="Escolher foto do campeonato" tabIndex={-1} />;

  return (
    <div>
      {coverUrl ? (
        <div className="relative overflow-hidden rounded-2xl bg-navy-100">
          <img src={coverUrl} alt={`Foto do campeonato ${name}`} className="aspect-[16/7] w-full object-cover" />
          {isOwner && (
            <div className="absolute bottom-2 right-2 flex gap-2">
              <button type="button" disabled={isBusy} onClick={() => inputRef.current?.click()} className="flex items-center gap-1.5 rounded-lg bg-navy-900/80 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-900 disabled:opacity-60">
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />}
                Trocar foto
              </button>
              <button type="button" disabled={isBusy} onClick={() => void remove()} aria-label="Remover foto" className="rounded-lg bg-navy-900/80 p-1.5 text-white hover:bg-red-700 disabled:opacity-60">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <button type="button" disabled={isBusy} onClick={() => inputRef.current?.click()}
          className="flex aspect-[16/5] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-navy-200 bg-white text-sm font-bold text-navy-600 hover:border-pitch-400 hover:text-navy-900 disabled:opacity-60">
          {isBusy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-5 w-5" aria-hidden="true" />}
          Adicionar foto do campeonato
        </button>
      )}
      {input}
      {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
    </div>
  );
}
