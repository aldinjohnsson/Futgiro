import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';

const DEBOUNCE_MS = 400;
const POLL_INTERVAL_MS = 45_000;

// Calls `refresh` whenever a match or a match player changes anywhere (for example a player accepting an
// invitation), so open screens stay current without reloading the page. A slow poll and the window focus
// cover a dropped connection.
export function useRealtimeRefresh(refresh: () => Promise<void>) {
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refreshRef.current(), DEBOUNCE_MS);
    };

    const channel = supabase
      .channel('matches-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_players' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, schedule)
      .subscribe();

    const poll = window.setInterval(() => void refreshRef.current(), POLL_INTERVAL_MS);
    window.addEventListener('focus', schedule);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener('focus', schedule);
      void supabase.removeChannel(channel);
    };
  }, []);
}