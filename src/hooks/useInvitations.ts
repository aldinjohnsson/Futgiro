import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { formatMatchWhen } from '@/lib/profileOptions';
import { fetchReceivedInvitations, fetchSentInvitations, markResponsesSeen } from '@/services/playerService';
import type { MatchInvitation, SentInvitation } from '@/types/futgiro';

type UseInvitationsOptions = {
  userId: string | null;
  enabled: boolean;
  // While true (the manager is open) new invitations do not open the pop-up.
  suppressPopup: boolean;
  onResponses: (message: string) => void;
};

const POLL_INTERVAL_MS = 30_000;
const POPUP_STORAGE_PREFIX = 'futgiro.invitationsShown.';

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

const describeResponses = (responses: SentInvitation[]) => {
  if (responses.length === 1) {
    const item = responses[0];
    const verb = item.status === 'accepted' ? 'aceitou' : 'recusou';
    return `${item.inviteeName} ${verb} seu convite para ${formatMatchWhen(item.startsAt)}.`;
  }
  return `${responses.length} jogadores responderam aos seus convites.`;
};

export function useInvitations({ userId, enabled, suppressPopup, onResponses }: UseInvitationsOptions) {
  const [received, setReceived] = useState<MatchInvitation[]>([]);
  const [sent, setSent] = useState<SentInvitation[]>([]);
  const [popupIds, setPopupIds] = useState<string[] | null>(null);
  const announcedResponses = useRef<Set<string>>(new Set());
  const suppressRef = useRef(suppressPopup);
  const onResponsesRef = useRef(onResponses);

  useEffect(() => {
    suppressRef.current = suppressPopup;
    onResponsesRef.current = onResponses;
  }, [suppressPopup, onResponses]);

  const reload = useCallback(async () => {
    if (!userId || !enabled) {
      setReceived([]);
      setSent([]);
      return;
    }
    try {
      const [nextReceived, nextSent] = await Promise.all([fetchReceivedInvitations(), fetchSentInvitations()]);
      setReceived(nextReceived);
      setSent(nextSent);

      // New invitation: open the pop-up once per invitation in this browser session.
      const shownKey = `${POPUP_STORAGE_PREFIX}${userId}`;
      const shown = readShown(shownKey);
      const fresh = nextReceived.filter((item) => item.status === 'pending' && !shown.has(item.id));
      if (fresh.length > 0) {
        fresh.forEach((item) => shown.add(item.id));
        writeShown(shownKey, shown);
        if (!suppressRef.current) setPopupIds(fresh.map((item) => item.id));
      }

      // Answers to invitations this account sent: tell the person once per answer.
      const unseen = nextSent.filter(
        (item) => (item.status === 'accepted' || item.status === 'declined') && !item.seen,
      );
      const toAnnounce = unseen.filter((item) => !announcedResponses.current.has(item.id));
      if (toAnnounce.length > 0) {
        toAnnounce.forEach((item) => announcedResponses.current.add(item.id));
        onResponsesRef.current(describeResponses(toAnnounce));
      }
    } catch {
      // Keeps the last known lists; the next refresh tries again.
    }
  }, [userId, enabled]);

  useEffect(() => {
    announcedResponses.current = new Set();
    setPopupIds(null);
    void reload();
    if (!userId || !enabled) return;

    const timer = window.setInterval(() => void reload(), POLL_INTERVAL_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);

    // Live updates; the interval above covers a dropped connection.
    const channel = supabase
      .channel(`invitations:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_invitations', filter: `invitee_id=eq.${userId}` },
        () => void reload(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_invitations', filter: `inviter_id=eq.${userId}` },
        () => void reload(),
      )
      .subscribe();

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [reload, userId, enabled]);

  const markSeen = useCallback(async () => {
    await markResponsesSeen();
    await reload();
  }, [reload]);

  const dismissPopup = useCallback(() => setPopupIds(null), []);
  // Live list, so an answered invitation shows its new status inside the pop-up.
  const popup = popupIds ? received.filter((item) => popupIds.includes(item.id)) : null;

  const pendingCount = received.filter((item) => item.status === 'pending').length;
  const unseenResponseCount = sent.filter(
    (item) => (item.status === 'accepted' || item.status === 'declined') && !item.seen,
  ).length;

  return { received, sent, popup, dismissPopup, reload, markSeen, pendingCount, unseenResponseCount };
}
