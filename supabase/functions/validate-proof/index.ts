// Edge Function: server-side inspection of an uploaded proof set BEFORE the database accepts it.
// Checks object count, size, MIME type and real file signature (magic bytes), then stamps the draft as VALIDATED.
// submit_task_proof() refuses any submission that has not been stamped (require_edge_validation = true).
import { adminClient, authenticate, cors, isUuid, json } from '../_shared/http.ts';
import { checkFolder, detectKind, EXT_TO_KIND, extOf, ObjectInfo } from '../_shared/magic.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
  const auth = await authenticate(req);
  if (!auth) return json({ ok: false, error: 'not_authenticated' }, 401);
  const body = await req.json().catch(() => null);
  if (!body || !isUuid(body.submission_id)) return json({ ok: false, error: 'invalid_request' }, 400);

  // Row visibility is enforced by RLS: only the member who owns this DRAFT can see it.
  const { data: sub } = await auth.userClient.from('task_submissions')
    .select('id, room_id, task_id, member_id, proof_type, status').eq('id', body.submission_id).maybeSingle();
  if (!sub || sub.member_id !== auth.user.id || sub.status !== 'DRAFT') return json({ ok: false, error: 'submission_not_found' }, 404);

  const admin = adminClient();
  const folder = sub.proof_type === 'PHOTO' ? 'photos' : 'videos';
  const dir = `families/${sub.room_id}/tasks/${sub.task_id}/submissions/${sub.id}/${folder}`;
  const { data: files, error } = await admin.storage.from('proofs').list(dir, { limit: 20 });
  if (error) return json({ ok: false, error: 'storage_error' }, 502);

  const objs: ObjectInfo[] = (files ?? []).map((f) => ({
    name: `${dir}/${f.name}`, size: Number(f.metadata?.size ?? 0), mimetype: String(f.metadata?.mimetype ?? ''),
  }));
  const problem = checkFolder(sub.proof_type, objs);
  if (problem) return json({ ok: false, error: problem }, 422);

  for (const o of objs) {
    const { data: signed } = await admin.storage.from('proofs').createSignedUrl(o.name, 60);
    if (!signed?.signedUrl) return json({ ok: false, error: 'storage_error' }, 502);
    const res = await fetch(signed.signedUrl, { headers: { Range: 'bytes=0-15' } });
    const head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
    if (detectKind(head) !== EXT_TO_KIND[extOf(o.name)]) return json({ ok: false, error: 'file_signature_mismatch' }, 422);
  }
  const { error: rpcErr } = await admin.rpc('mark_submission_validated', { p_submission: sub.id, p_paths: objs.map((o) => o.name) });
  if (rpcErr) return json({ ok: false, error: rpcErr.message }, 409);
  return json({ ok: true, files: objs.length });
});
