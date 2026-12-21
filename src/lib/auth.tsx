import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { supabase } from '@/lib/supabase';

// Who is signed in, shared with every screen.
//
// Signing up and logging in are the same steps in SameWay: type your phone
// number, then type the 6-digit code that comes by SMS. If the number is
// new, Supabase makes the account and the database makes an empty profile.
// The app then asks for a name once.

export const NAME_MAX_LENGTH = 60;

type AuthState = {
  /** True until the app knows whether someone is signed in. */
  isLoading: boolean;
  session: Session | null;
  /** The name others see. Empty until the person chooses one. Null if not loaded. */
  displayName: string | null;
  sendCode: (phone: string) => Promise<void>;
  verifyCode: (phone: string, code: string) => Promise<void>;
  saveName: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  // The last profile looked up, and for whom. A name is null when it
  // could not be loaded.
  const [profile, setProfile] = useState<{ userId: string; displayName: string | null } | null>(
    null,
  );

  const userId = session?.user.id ?? null;
  const profileLoaded = userId !== null && profile?.userId === userId;
  const displayName = profileLoaded ? profile.displayName : null;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setSessionLoaded(true);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setSessionLoaded(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Load the person's name once per sign-in.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        // With no connection the name stays unknown (null), and the app
        // goes on to the home screen instead of asking for a name again.
        setProfile({ userId, displayName: error ? null : (data?.display_name ?? null) });
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const sendCode = useCallback(async (phone: string) => {
    const { error } = await supabase.auth.signInWithOtp({ phone });
    if (error) throw error;
  }, []);

  const verifyCode = useCallback(async (phone: string, code: string) => {
    const { error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    if (error) throw error;
  }, []);

  const saveName = useCallback(
    async (name: string) => {
      const clean = name.trim();
      if (!userId) throw new Error('Not signed in');
      if (clean.length === 0 || clean.length > NAME_MAX_LENGTH) {
        throw new Error('Name length');
      }
      const { error } = await supabase
        .from('profiles')
        .update({ display_name: clean })
        .eq('id', userId);
      if (error) throw error;
      setProfile({ userId, displayName: clean });
    },
    [userId],
  );

  const signOut = useCallback(async () => {
    // "local" signs out this phone only, and works with no connection.
    await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const isLoading = !sessionLoaded || (userId !== null && !profileLoaded);

  const value = useMemo(
    () => ({ isLoading, session, displayName, sendCode, verifyCode, saveName, signOut }),
    [isLoading, session, displayName, sendCode, verifyCode, saveName, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const value = use(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
