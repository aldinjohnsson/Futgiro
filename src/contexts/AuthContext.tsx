import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { AuthContext } from '@/contexts/authContextValue';
import { fetchProfile, signOut as signOutAccount, uploadPendingAvatar } from '@/services/authService';
import type { AccountProfile } from '@/types/futgiro';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      return;
    }
    try {
      let loaded = await fetchProfile(userId);
      if (loaded && !loaded.avatarUrl) {
        const avatarUrl = await uploadPendingAvatar(userId);
        if (avatarUrl) loaded = { ...loaded, avatarUrl };
      }
      setProfile(loaded);
    } catch {
      setProfile(null);
    }
  }, []);

  // Reads the live session instead of the one captured in the closure, so it works right after sign-up.
  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await loadProfile(data.session?.user.id);
  }, [loadProfile]);

  useEffect(() => {
    let isActive = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!isActive) return;
      setSession(data.session);
      void loadProfile(data.session?.user.id).finally(() => {
        if (isActive) setIsLoading(false);
      });
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      (async () => {
        await loadProfile(nextSession?.user.id);
      })();
    });

    return () => {
      isActive = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    await signOutAccount();
    setProfile(null);
  }, []);

  const value = useMemo(
    () => ({ session, profile, isLoading, refreshProfile, signOut }),
    [session, profile, isLoading, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}