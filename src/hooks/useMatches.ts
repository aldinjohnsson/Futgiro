import { useCallback, useEffect, useState } from 'react';
import { fetchMatches } from '@/services/matchService';
import type { Match } from '@/types/futgiro';

export function useMatches() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setIsLoading(true);
    try {
      setMatches(await fetchMatches());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível carregar as partidas.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Background refresh: updates the list without showing the loading state.
  const refresh = useCallback(async () => {
    try {
      setMatches(await fetchMatches());
      setError(null);
    } catch {
      // Keeps the list on screen; the next refresh tries again.
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { matches, isLoading, error, reload, refresh };
}