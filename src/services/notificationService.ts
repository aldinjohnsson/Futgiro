import { supabase } from '@/lib/supabase';
import type { AppNotification } from '@/types/futgiro';

type Row = {
  id: string;
  kind: string;
  title: string;
  body: string;
  match_id: string | null;
  created_at: string;
};

export async function fetchUnreadNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('user_notifications')
    .select('id, kind, title, body, match_id, created_at')
    .is('read_at', null)
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) throw new Error('Não foi possível carregar os avisos.');
  return (data as Row[]).map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    matchId: row.match_id,
    createdAt: row.created_at,
  }));
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await supabase.rpc('mark_notifications_read', { p_ids: ids });
}
