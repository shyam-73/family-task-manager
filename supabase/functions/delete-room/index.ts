// Edge Function: owner-only room deletion, including every stored proof file (SQL alone cannot delete storage files).
import { adminClient, authenticate, cors, isUuid, json } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = await authenticate(req);
  if (!auth) return json({ ok: false, error: 'not_authenticated' }, 401);
  const body = await req.json().catch(() => null);
  if (!body || !isUuid(body.room_id) || body.confirm !== true) return json({ ok: false, error: 'invalid_request' }, 400);

  const admin = adminClient();
  const { data: m } = await admin.from('room_members').select('role').eq('room_id', body.room_id).eq('user_id', auth.user.id).maybeSingle();
  if (m?.role !== 'owner') return json({ ok: false, error: 'forbidden' }, 403);

  const paths: string[] = [];
  const { data: subs } = await admin.from('task_submissions').select('id, task_id').eq('room_id', body.room_id);
  for (const s of subs ?? []) for (const kind of ['photos', 'videos']) {
    const dir = `families/${body.room_id}/tasks/${s.task_id}/submissions/${s.id}/${kind}`;
    const { data: files } = await admin.storage.from('proofs').list(dir, { limit: 100 });
    for (const f of files ?? []) paths.push(`${dir}/${f.name}`);
  }
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from('proofs').remove(paths.slice(i, i + 100));
    if (error) return json({ ok: false, error: 'storage_cleanup_failed' }, 502);   // do NOT delete rows if files remain
  }
  const { error } = await admin.from('family_rooms').delete().eq('id', body.room_id);
  if (error) return json({ ok: false, error: error.message }, 500);
  return json({ ok: true, files_removed: paths.length });
});
