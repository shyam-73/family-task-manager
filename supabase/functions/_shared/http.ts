import { createClient, SupabaseClient, User } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
export const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('https://gbcyqhbtpwworilutojg.supabase.co')!, Deno.env.get('sb_publishable_deLyubF2pbBWRTeI-p7Rjg_0-01QJuX')!, { auth: { persistSession: false } });
}
/** Verifies the caller's JWT with Supabase Auth; returns the user and a client acting AS that user (RLS applies). */
export async function authenticate(req: Request): Promise<{ user: User; userClient: SupabaseClient } | null> {
  const authz = req.headers.get('Authorization');
  if (!authz?.startsWith('Bearer ')) return null;
  const userClient = createClient(Deno.env.get('https://gbcyqhbtpwworilutojg.supabase.co')!, Deno.env.get('sb_publishable_deLyubF2pbBWRTeI-p7Rjg_0-01QJuX')!, {
    global: { headers: { Authorization: authz } }, auth: { persistSession: false },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return null;
  return { user: data.user, userClient };
}
export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
