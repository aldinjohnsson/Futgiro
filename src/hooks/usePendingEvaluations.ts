import { useCallback, useEffect, useState } from 'react';
import { fetchEvaluationMatches, type EvaluationMatch } from '@/services/feedbackService';

const POLL_MS = 60_000;

// Matches the signed-in player still has to evaluate (open window, not yet answered, someone to evaluate).
export function usePendingEvaluations(userId: string | null, enabled: boolean) {
  const [pending, setPending] = useState<EvaluationMatch[]>([]);

  const reload = useCallback(async () => {
    if (!userId || !enabled) {
      setPending([]);
      return;
    }
    try {
      const all = await fetchEvaluationMatches();
      setPending(
        all
          .filter((item) => item.isOpen && !item.submitted && item.othersCount > 0)
          .sort((a, b) => new Date(a.closesAt).getTime() - new Date(b.closesAt).getTime()),
      );
    } catch {
      // The banner is a convenience; a failed load simply hides it.
    }
  }, [userId, enabled]);

  useEffect(() => {
    void reload();
    if (!userId || !enabled) return undefined;
    const timer = window.setInterval(() => void reload(), POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [reload, userId, enabled]);

  return { pending, reload };
}
