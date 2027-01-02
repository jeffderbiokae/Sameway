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

import { clearCache } from '@/lib/cache';
import { clearOutbox } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

// Who is signed in, shared with every screen.
//
// Signing up and logging in are the same steps in SameWay: type your phone
// number, then type the 6-digit code that comes by SMS. If the number is
// new, Supabase makes the account and the database makes an empty profile.
// The app then asks for a name once.

export const NAME_MAX_LENGTH = 60;

export type AgeGroup = 'adult' | 'minor';

type AuthState = {
  /** True until the app knows whether someone is signed in. */
  isLoading: boolean;
  session: Session | null;
  /** The name others see. Empty until the person chooses one. Null if not loaded. */
  displayName: string | null;
  /**
   * 'adult' or 'minor' once the person has answered, null if they have not
   * yet, undefined if it could not be loaded.
   */
  ageGroup: AgeGroup | null | undefined;
  sendCode: (phone: string) => Promise<void>;
  verifyCode: (phone: string, code: string) => Promise<void>;
  saveName: (name: string) => Promise<void>;
  saveAgeGroup: (ageGroup: AgeGroup) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  // Goes up by one at every sign-in and sign-out, so the name is always
  // loaded fresh and never taken from an earlier sign-in on this phone.
  const [signInCount, setSignInCount] = useState(0);
  // Goes up when a failed name lookup should be tried again.
  const [retryCount, setRetryCount] = useState(0);
  // The last profile looked up, and for which sign-in. A name is null when
  // it could not be loaded.
  const [profile, setProfile] = useState<{
    key: string;
    displayName: string | null;
    ageGroup?: AgeGroup | null;
  } | null>(null);

  const userId = session?.user.id ?? null;
  const profileKey = userId ? `${userId}:${signInCount}` : null;
  const profileLoaded = profileKey !== null && profile?.key === profileKey;
  const displayName = profileLoaded ? profile.displayName : null;
  const ageGroup = profileLoaded ? profile.ageGroup : undefined;
  const profileFailed = profileLoaded && profile.displayName === null;

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSession(data.session);
      })
      // If the saved sign-in cannot be read, start signed out rather than
      // showing the loading spinner for ever.
      .catch(() => {})
      .finally(() => {
        if (active) setSessionLoaded(true);
      });
    const { data } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        setSignInCount((count) => count + 1);
      }
      // Also when Supabase signs someone out by itself (for example an
      // expired sign-in): leave nothing of theirs on the phone.
      if (event === 'SIGNED_OUT') {
        void Promise.all([clearCache(), clearOutbox()]);
      }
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
    if (!userId || !profileKey) return;
    let active = true;
    const done = (name: string | null, age?: AgeGroup | null) => {
      if (active) setProfile({ key: profileKey, displayName: name, ageGroup: age });
    };
    supabase
      .from('profiles')
      .select('display_name, age_group')
      .eq('id', userId)
      .maybeSingle()
      .then(
        ({ data, error }) =>
          error || !data ? done(null) : done(data.display_name ?? null, data.age_group ?? null),
        () => done(null),
      );
    return () => {
      active = false;
    };
  }, [userId, profileKey, retryCount]);

  // With no connection the name stays unknown (null) and the app shows the
  // home screen. Try again every 15 seconds, so a new person is still asked
  // for a name once the connection is back.
  useEffect(() => {
    if (!profileFailed) return;
    const timer = setTimeout(() => setRetryCount((count) => count + 1), 15_000);
    return () => clearTimeout(timer);
  }, [profileFailed, retryCount]);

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
      if (profileKey) {
        setProfile((last) => ({ key: profileKey, displayName: clean, ageGroup: last?.ageGroup }));
      }
    },
    [userId, profileKey],
  );

  const saveAgeGroup = useCallback(
    async (group: AgeGroup) => {
      const { error } = await supabase.rpc('set_age_group', { p_age_group: group });
      if (error && error.code !== 'SW008') throw error;
      if (error) {
        // Already saved, for example by a first try whose answer was lost on
        // a weak connection. Use what the server has.
        const { data, error: readError } = await supabase
          .from('profiles')
          .select('age_group')
          .eq('id', userId ?? '')
          .maybeSingle();
        if (readError || !data?.age_group) throw error;
        group = data.age_group as AgeGroup;
      }
      if (profileKey) {
        setProfile((last) => ({
          key: profileKey,
          displayName: last?.displayName ?? null,
          ageGroup: group,
        }));
      }
    },
    [profileKey, userId],
  );

  const signOut = useCallback(async () => {
    // "local" signs out this phone only, and works with no connection.
    await supabase.auth.signOut({ scope: 'local' });
    // Saved trips and unsent bookings belong to this person only. Phones
    // are often shared, so nothing is left for the next person.
    await Promise.all([clearCache(), clearOutbox()]);
  }, []);

  const isLoading = !sessionLoaded || (userId !== null && !profileLoaded);

  const value = useMemo(
    () => ({
      isLoading,
      session,
      displayName,
      ageGroup,
      sendCode,
      verifyCode,
      saveName,
      saveAgeGroup,
      signOut,
    }),
    [
      isLoading,
      session,
      displayName,
      ageGroup,
      sendCode,
      verifyCode,
      saveName,
      saveAgeGroup,
      signOut,
    ],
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
