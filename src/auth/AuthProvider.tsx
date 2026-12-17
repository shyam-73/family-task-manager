import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { AccountType, Profile } from '../types';

interface Ctx {
  session: Session | null; profile: Profile | null; loading: boolean; recovery: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string, type: AccountType) => Promise<{ needsVerification: boolean }>;
  signOut: () => Promise<void>; resetPassword: (email: string) => Promise<void>; updatePassword: (pw: string) => Promise<void>;
  reloadProfile: () => Promise<void>;
}
const C = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(C);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(false);

  const loadProfile = useCallback(async (uid: string | undefined) => {
    if (!uid) { setProfile(null); return; }
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile((data as Profile) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => { setSession(data.session); await loadProfile(data.session?.user.id); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setSession(s); if (ev === 'PASSWORD_RECOVERY') setRecovery(true);
      // never call supabase inside the callback synchronously (deadlock risk) — defer
      setTimeout(() => void loadProfile(s?.user.id), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const value = useMemo<Ctx>(() => ({
    session, profile, loading, recovery,
    signIn: async (email, password) => { const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password }); if (error) throw error; },
    signUp: async (email, password, name, type) => {
      const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { data: { display_name: name.trim(), account_type: type }, emailRedirectTo: window.location.origin + window.location.pathname } });
      if (error) throw error; return { needsVerification: !data.session };
    },
    signOut: async () => { await supabase.auth.signOut(); setProfile(null); },
    resetPassword: async (email) => { const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: window.location.origin + window.location.pathname }); if (error) throw error; },
    updatePassword: async (pw) => { const { error } = await supabase.auth.updateUser({ password: pw }); if (error) throw error; setRecovery(false); },
    reloadProfile: () => loadProfile(session?.user.id),
  }), [session, profile, loading, recovery, loadProfile]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
