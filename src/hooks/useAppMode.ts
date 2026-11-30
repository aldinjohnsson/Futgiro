import { useCallback, useEffect, useState } from 'react';
import type { AccountProfile } from '@/types/futgiro';

export type AppMode = 'player' | 'owner';

const STORAGE_PREFIX = 'futgiro.mode.';

const readStored = (userId: string): AppMode | null => {
  try {
    const value = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    return value === 'player' || value === 'owner' ? value : null;
  } catch {
    return null;
  }
};

// Which side of the app the account is using. Accounts with a single profile are fixed to it; accounts
// with both choose, and the choice is remembered on this device.
export function useAppMode(userId: string | null, profile: AccountProfile | null) {
  const [preferred, setPreferred] = useState<AppMode>('player');

  useEffect(() => {
    setPreferred((userId && readStored(userId)) || 'player');
  }, [userId]);

  const hasBothRoles = Boolean(profile?.isPlayer && profile?.isCourtOwner);
  const mode: AppMode = !profile ? 'player' : hasBothRoles ? preferred : profile.isCourtOwner ? 'owner' : 'player';

  const setMode = useCallback(
    (next: AppMode) => {
      setPreferred(next);
      if (!userId) return;
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${userId}`, next);
      } catch {
        // The choice just is not remembered after a reload.
      }
    },
    [userId],
  );

  return { mode, setMode, hasBothRoles };
}
