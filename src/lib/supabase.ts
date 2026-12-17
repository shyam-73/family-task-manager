import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = Boolean(url && anon && /^https?:\/\//.test(url));
export const functionsUrl = (import.meta.env.VITE_FUNCTIONS_URL as string | undefined) ?? `${url}/functions/v1`;

// Only the public anon key ever reaches the browser. All authorisation is enforced by RLS + SECURITY DEFINER RPCs.
export const supabase = createClient(url ?? 'http://localhost:54321', anon ?? 'missing-anon-key', {
  // PKCE puts the one-time code in the query string, so email links never clash with the #/hash router.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});
