// Edge Function: account deletion (privacy). Refuses while the user still owns a room.
import { adminClient, authenticate, cors, json } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const auth = await authenticate(req);
  if (!auth) return json({ ok: false, error: 'not_authenticated' }, 401);
  const body = await req.json().catch(() => null);
  if (body?.confirm !== true) return json({ ok: false, error: 'invalid_request' }, 400);

  const admin = adminClient();
  const uid = auth.user.id;
  const { data: owned } = await admin.from('family_rooms').select('id').eq('owner_id', uid).limit(1);
  if (owned?.length) return json({ ok: false, error: 'owns_rooms' }, 409);   // transfer ownership or delete the room first

  const paths: string[] = [];
  const { data: subs } = await admin.from('task_submissions').select('id, task_id, room_id').eq('member_id', uid);
  for (const s of subs ?? []) for (const kind of ['photos', 'videos']) {
    const dir = `families/${s.room_id}/tasks/${s.task_id}/submissions/${s.id}/${kind}`;
    const { data: files } = await admin.storage.from('proofs').list(dir, { limit: 100 });
    for (const f of files ?? []) paths.push(`${dir}/${f.name}`);
  }
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from('proofs').remove(paths.slice(i, i + 100));
    if (error) return json({ ok: false, error: 'storage_cleanup_failed' }, 502);
  }
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return json({ ok: false, error: error.message }, 500);
  return json({ ok: true });
});
