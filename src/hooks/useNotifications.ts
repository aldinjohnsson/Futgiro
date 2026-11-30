import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchUnreadNotifications, markNotificationsRead } from '@/services/notificationService';
import type { AppNotification } from '@/types/futgiro';

const POLL_INTERVAL_MS = 30_000;

// Unread warnings (booking requests, answers, payment charges), live through Realtime with a polling fallback.
export function useNotifications(userId: string | null, onNew?: (items: AppNotification[]) => void) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const seen = useRef(new Set<string>());
  const onNewRef = useRef(onNew);

  useEffect(() => {
    onNewRef.current = onNew;
  }, [onNew]);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const unread = await fetchUnreadNotifications();
      setItems(unread);
      const fresh = unread.filter((item) => !seen.current.has(item.id));
      fresh.forEach((item) => seen.current.add(item.id));
      if (fresh.length > 0) onNewRef.current?.(fresh);
    } catch {
      // The next poll tries again.
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setItems([]);
      seen.current.clear();
      return;
    }
    void load();
    const channel = supabase
      .channel(`notifications-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .subscribe();
    const poll = window.setInterval(() => void load(), POLL_INTERVAL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [userId, load]);

  const dismiss = useCallback(async (ids: string[]) => {
    setItems((current) => current.filter((item) => !ids.includes(item.id)));
    await markNotificationsRead(ids);
  }, []);

  return { items, dismiss, reload: load };
}
