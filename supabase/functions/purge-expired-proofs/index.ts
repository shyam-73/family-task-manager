// Optional retention job. Proof is NEVER deleted automatically unless the room owner set proof_retention_days.
// Call on a schedule (see README: pg_cron + pg_net) with header x-cron-secret = CRON_SECRET.
import { adminClient, cors, json } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ ok: false, error: 'forbidden' }, 403);
  const admin = adminClient();
  const { data: rooms } = await admin.from('family_rooms').select('id, proof_retention_days').not('proof_retention_days', 'is', null);
  let purged = 0;
  for (const r of rooms ?? []) {
    const cutoff = new Date(Date.now() - r.proof_retention_days * 86400_000).toISOString();
    const { data: subs } = await admin.from('task_submissions').select('id, task_id').eq('room_id', r.id)
      .in('status', ['APPROVED', 'REJECTED']).is('purged_at', null).lt('reviewed_at', cutoff).limit(50);
    for (const s of subs ?? []) {
      const paths: string[] = [];
      for (const kind of ['photos', 'videos']) {
        const dir = `families/${r.id}/tasks/${s.task_id}/submissions/${s.id}/${kind}`;
        const { data: files } = await admin.storage.from('proofs').list(dir, { limit: 100 });
        for (const f of files ?? []) paths.push(`${dir}/${f.name}`);
      }
      if (paths.length && (await admin.storage.from('proofs').remove(paths)).error) continue;
      await admin.from('submission_photos').delete().eq('submission_id', s.id);
      await admin.from('submission_videos').delete().eq('submission_id', s.id);
      await admin.from('task_submissions').update({ purged_at: new Date().toISOString() }).eq('id', s.id);
      purged++;
    }
  }
  return json({ ok: true, purged });
});
