import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { formatMatchWhen } from '@/lib/profileOptions';
import { fetchMyJoinRequests, fetchRequestsToReview, markJoinResponsesSeen } from '@/services/joinRequestService';
import type { JoinRequestForReview, MyJoinRequest } from '@/types/futgiro';

type UseJoinRequestsOptions = {
  userId: string | null;
  enabled: boolean;
  // While true (the requests screen is open) a new request does not open the pop-up.
  suppressPopup: boolean;
  onResponses: (message: string) => void;
};

const POLL_INTERVAL_MS = 30_000;
const POPUP_STORAGE_PREFIX = 'futgiro.joinRequestsShown.';

const readShown = (key: string): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(key) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

const writeShown = (key: string, ids: Set<string>) => {
  try {
    sessionStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Without storage the pop-up may show again after a reload; that is acceptable.
  }
};

const describeResponses = (responses: MyJoinRequest[]) => {
  if (responses.length === 1) {
    const item = responses[0];
    return item.status === 'accepted'
      ? `Seu pedido para jogar ${formatMatchWhen(item.startsAt)} foi aceito. Você está na partida!`
      : `Seu pedido para jogar ${formatMatchWhen(item.startsAt)} foi recusado.`;
  }
  return `${responses.length} pedidos seus para jogar foram respondidos.`;
};

export function useJoinRequests({ userId, enabled, suppressPopup, onResponses }: UseJoinRequestsOptions) {
  const [toReview, setToReview] = useState<JoinRequestForReview[]>([]);
  const [mine, setMine] = useState<MyJoinRequest[]>([]);
  const [popupIds, setPopupIds] = useState<string[] | null>(null);
  const announced = useRef<Set<string>>(new Set());
  const suppressRef = useRef(suppressPopup);
  const onResponsesRef = useRef(onResponses);

  useEffect(() => {
    suppressRef.current = suppressPopup;
    onResponsesRef.current = onResponses;
  }, [suppressPopup, onResponses]);

  const reload = useCallback(async () => {
    if (!userId || !enabled) {
      setToReview([]);
      setMine([]);
      return;
    }
    try {
      const [nextReview, nextMine] = await Promise.all([fetchRequestsToReview(), fetchMyJoinRequests()]);
      setToReview(nextReview);
      setMine(nextMine);

      // New request for a match I manage: open the pop-up once per request in this browser session.
      const shownKey = `${POPUP_STORAGE_PREFIX}${userId}`;
      const shown = readShown(shownKey);
      const fresh = nextReview.filter((item) => item.status === 'pending' && !shown.has(item.id));
      if (fresh.length > 0) {
        fresh.forEach((item) => shown.add(item.id));
        writeShown(shownKey, shown);
        if (!suppressRef.current) setPopupIds(fresh.map((item) => item.id));
      }

      // Answers to my own requests: tell me once per answer.
      const unseen = nextMine.filter((item) => (item.status === 'accepted' || item.status === 'declined') && !item.seen);
      const toAnnounce = unseen.filter((item) => !announced.current.has(item.id));
      if (toAnnounce.length > 0) {
        toAnnounce.forEach((item) => announced.current.add(item.id));
        onResponsesRef.current(describeResponses(toAnnounce));
      }
    } catch {
      // Keeps the last known lists; the next refresh tries again.
    }
  }, [userId, enabled]);

  useEffect(() => {
    announced.current = new Set();
    setPopupIds(null);
    void reload();
    if (!userId || !enabled) return;

    const timer = window.setInterval(() => void reload(), POLL_INTERVAL_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);

    // Live updates; the row policy only delivers requests this account can see (its own, or for its matches).
    const channel = supabase
      .channel(`join-requests:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_join_requests' }, () => void reload())
      .subscribe();

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [reload, userId, enabled]);

  const markSeen = useCallback(async () => {
    await markJoinResponsesSeen();
    await reload();
  }, [reload]);

  const dismissPopup = useCallback(() => setPopupIds(null), []);
  // Live list, so an answered request shows its new status inside the pop-up.
  const popup = popupIds ? toReview.filter((item) => popupIds.includes(item.id)) : null;

  const pendingReviewCount = toReview.filter((item) => item.status === 'pending').length;
  const unseenAnswerCount = mine.filter(
    (item) => (item.status === 'accepted' || item.status === 'declined') && !item.seen,
  ).length;

  return { toReview, mine, popup, dismissPopup, reload, markSeen, pendingReviewCount, unseenAnswerCount };
}
