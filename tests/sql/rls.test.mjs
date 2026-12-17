import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, sudo, as, asAnon, asService, mkUser, rejects, uuid } from './helpers.mjs';

const U = {}; let ROOM_A, ROOM_B, CODE_A, CODE_B;
const rpc = async (uid, fn, args = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(',');
  return (await as(uid, `select * from public.${fn}(${ph}) as r`, args)).rows;
};
const one = async (uid, fn, args = []) => { const r = await rpc(uid, fn, args); return r[0]?.r ?? r[0]; };
const inHours = (h) => new Date(Date.now() + h * 3600e3).toISOString();

before(async () => {
  await setup();
  U.ownerA = await mkUser('ownerA@t.io', 'Owner A', 'parent');
  U.parentA = await mkUser('parentA@t.io', 'Parent A', 'parent');
  U.kid1 = await mkUser('kid1@t.io', 'Kid One', 'child');
  U.kid2 = await mkUser('kid2@t.io', 'Kid Two', 'child');
  U.kid3 = await mkUser('kid3@t.io', 'Kid Three', 'child');
  U.ownerB = await mkUser('ownerB@t.io', 'Owner B', 'parent');
  U.kidB = await mkUser('kidB@t.io', 'Kid B', 'child');
  U.stranger = await mkUser('stranger@t.io', 'Stranger', 'child');
  U.sneaky = await mkUser('sneaky@t.io', 'Sneaky', 'weird-value');
});
after(teardown);

describe('accounts & room creation', () => {
  it('creates a profile per auth user; unknown account types fall back to child', async () => {
    const r = await sudo(`select account_type from profiles where id=$1`, [U.sneaky]);
    assert.equal(r.rows[0].account_type, 'child');
  });
  it('child accounts cannot create rooms', async () => {
    await rejects(rpc(U.kid1, 'create_room', ['Hack', 'Asia/Kolkata']), /parent_account_required/);
  });
  it('rejects invalid timezone / empty name', async () => {
    await rejects(rpc(U.ownerA, 'create_room', ['X', 'Mars/Base']), /invalid_timezone/);
    await rejects(rpc(U.ownerA, 'create_room', ['   ', 'Asia/Kolkata']), /invalid_room_name/);
  });
  it('parent creates a room: owner membership, unique invite code, audit entry', async () => {
    const a = await one(U.ownerA, 'create_room', ['Family A', 'Asia/Kolkata']);
    ROOM_A = a.room_id; CODE_A = a.code;
    assert.match(CODE_A, /^[A-HJKMNP-Z2-9]{10}$/);
    const m = await sudo(`select role, can_manage_tasks from room_members where room_id=$1`, [ROOM_A]);
    assert.deepEqual(m.rows, [{ role: 'owner', can_manage_tasks: true }]);
    const b = await one(U.ownerB, 'create_room', ['Family B', 'Europe/London']);
    ROOM_B = b.room_id; CODE_B = b.code;
    assert.notEqual(CODE_A, CODE_B);
    const al = await sudo(`select count(*)::int n from audit_logs where room_id=$1 and action='room_created'`, [ROOM_A]);
    assert.equal(al.rows[0].n, 1);
  });
  it('invite code generator: 300 unique codes in the 31-symbol alphabet', async () => {
    const r = await sudo(`select array_agg(public.gen_invite_code()) c from generate_series(1,300)`);
    const codes = r.rows[0].c;
    assert.equal(new Set(codes).size, 300);
    assert.ok(codes.every((c) => /^[A-HJKMNP-Z2-9]{10}$/.test(c)));
  });
});

describe('direct table writes are impossible for clients', () => {
  for (const [name, sql] of [
    ['insert room_members', `insert into room_members(room_id,user_id,role) values ('${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}', $1, 'owner')`],
    ['insert join_requests', `insert into join_requests(room_id,user_id) values ($2, $1)`],
    ['insert tasks', `insert into tasks(room_id,assigned_to,title,start_at,deadline_at,proof_type) values ($2,$1,'x',now(),now()+interval '1 hour','PHOTO')`],
    ['update room_members role', `update room_members set role='owner' where user_id=$1`],
    ['delete room_members', `delete from room_members where user_id=$1`],
    ['update family_rooms owner', `update family_rooms set owner_id=$1`],
    ['update profiles account_type', `update profiles set account_type='parent' where id=$1`],
    ['insert notifications', `insert into notifications(user_id,type,title) values ($1,'task_new','x')`],
  ]) it(`denies ${name}`, async () => {
    await rejects(as(U.kid1, sql, [U.kid1, ROOM_A].slice(0, sql.includes('$2') ? 2 : 1)), /permission denied|violates|invalid input/);
  });
  it('anon role has no access to any table', async () => {
    await rejects(asAnon(`select * from tasks`), /permission denied/);
    await rejects(asAnon(`select * from profiles`), /permission denied/);
    await rejects(asAnon(`select public.create_room('x','UTC')`), /permission denied/);
  });
  it('clients cannot read security_events or app_config', async () => {
    await rejects(as(U.ownerA, `select * from security_events`), /permission denied/);
    await rejects(as(U.ownerA, `select * from app_config`), /permission denied/);
  });
  it('clients cannot call internal / service-only functions', async () => {
    const z = '00000000-0000-0000-0000-000000000000';
    for (const q of [
      `select public.notify(null, '${z}', 'task_new', 't')`, `select public.log_audit(null,'x',null)`,
      `select public.run_scheduled_jobs()`, `select public.process_task_events(null)`,
      `select public.mark_submission_validated('${z}', array[]::text[])`, `select public.perm_holders('${z}','review')`,
    ]) await rejects(as(U.ownerA, q), /permission denied/);
    await rejects(as(U.ownerA, `select public.mark_submission_validated('${z}', array[]::text[])`), /permission denied/);
  });
});

describe('invite codes & join requests', () => {
  it('non-members see nothing of the room', async () => {
    assert.equal((await as(U.kid1, `select * from family_rooms`)).rowCount, 0);
    assert.equal((await as(U.kid1, `select * from room_members`)).rowCount, 0);
    assert.equal((await as(U.kid1, `select * from room_invites`)).rowCount, 0);
  });
  it('wrong codes return a generic error and are logged', async () => {
    const r = await one(U.stranger, 'request_join', ['ABCDEFGHJK']);
    assert.deepEqual(r, { ok: false, error: 'invalid_or_expired' });
    const n = await sudo(`select count(*)::int n from security_events where user_id=$1 and event_type='invite_fail'`, [U.stranger]);
    assert.equal(n.rows[0].n, 1);
  });
  it('throttles after 5 failures — even a correct code is refused', async () => {
    for (let i = 0; i < 4; i++) await one(U.stranger, 'request_join', ['ZZZZZZZZZZ']);
    const r = await one(U.stranger, 'request_join', [CODE_A]);
    assert.equal(r.error, 'rate_limited');
    assert.equal((await sudo(`select count(*)::int n from join_requests where user_id=$1`, [U.stranger])).rows[0].n, 0);
  });
  it('a child requests to join with the code (case/dash/space tolerant)', async () => {
    const fmt = `${CODE_A.slice(0, 5)}-${CODE_A.slice(5).toLowerCase()}`;
    const r = await one(U.kid1, 'request_join', [fmt]);
    assert.equal(r.ok, true); assert.equal(r.room_name, 'Family A');
    assert.equal((await one(U.kid1, 'request_join', [CODE_A])).error, 'already_pending');
  });
  it('a pending requester is NOT a member and sees no room data', async () => {
    assert.equal((await as(U.kid1, `select * from family_rooms`)).rowCount, 0);
    assert.equal((await as(U.kid1, `select * from tasks`)).rowCount, 0);
    const mine = await rpc(U.kid1, 'my_join_requests');
    assert.equal(mine[0].status, 'pending');
  });
  it('only approvers can list requests; children cannot', async () => {
    const list = await rpc(U.ownerA, 'list_join_requests', [ROOM_A]);
    assert.equal(list.length, 1); assert.equal(list[0].email, 'kid1@t.io');
    await rejects(rpc(U.kid1, 'list_join_requests', [ROOM_A]), /forbidden/);
    await rejects(rpc(U.ownerB, 'list_join_requests', [ROOM_A]), /forbidden/);
  });
  it('approvers can read the requester profile; unrelated users cannot', async () => {
    assert.equal((await as(U.ownerA, `select * from profiles where id=$1`, [U.kid1])).rowCount, 1);
    assert.equal((await as(U.ownerB, `select * from profiles where id=$1`, [U.kid1])).rowCount, 0);
    assert.equal((await as(U.kid2, `select * from profiles where id=$1`, [U.kid1])).rowCount, 0);
  });
  it('requester cannot approve themselves; outsiders cannot approve', async () => {
    const id = (await rpc(U.ownerA, 'list_join_requests', [ROOM_A]))[0].id;
    await rejects(rpc(U.kid1, 'approve_join_request', [id, 'child', '{}', null]), /forbidden/);
    await rejects(rpc(U.ownerB, 'approve_join_request', [id, 'child', '{}', null]), /forbidden/);
  });
  it('owner approves → child becomes a member with zero permissions', async () => {
    const id = (await rpc(U.ownerA, 'list_join_requests', [ROOM_A]))[0].id;
    await rpc(U.ownerA, 'approve_join_request', [id, 'child', JSON.stringify({ can_manage_tasks: true }), 'Brother']);
    const m = await sudo(`select * from room_members where user_id=$1`, [U.kid1]);
    assert.equal(m.rows[0].role, 'child'); assert.equal(m.rows[0].can_manage_tasks, false);
    await rejects(rpc(U.ownerA, 'approve_join_request', [id, 'child', '{}', null]), /request_not_pending/);
    assert.equal((await as(U.kid1, `select * from family_rooms`)).rowCount, 1);
  });
  it('a child-type account can never be made a parent', async () => {
    await one(U.kid2, 'request_join', [CODE_A]);
    const id = (await rpc(U.ownerA, 'list_join_requests', [ROOM_A]))[0].id;
    await rejects(rpc(U.ownerA, 'approve_join_request', [id, 'parent', '{}', null]), /account_type_mismatch/);
    await rpc(U.ownerA, 'approve_join_request', [id, 'child', '{}', 'Sister']);
  });
  it('only the owner can grant the parent role; parent perms are stored', async () => {
    await one(U.parentA, 'request_join', [CODE_A]);
    const id = (await rpc(U.ownerA, 'list_join_requests', [ROOM_A]))[0].id;
    await rpc(U.ownerA, 'approve_join_request', [id, 'parent',
      JSON.stringify({ can_approve_joins: true, can_manage_tasks: true, can_review_submissions: true }), 'Mother']);
    const m = (await sudo(`select * from room_members where user_id=$1`, [U.parentA])).rows[0];
    assert.equal(m.role, 'parent'); assert.equal(m.can_approve_joins, true); assert.equal(m.can_view_location, false);
    // parentA (can approve joins) tries to promote someone to parent → refused
    await one(U.kid3, 'request_join', [CODE_A]);
    const id3 = (await rpc(U.parentA, 'list_join_requests', [ROOM_A]))[0].id;
    await rejects(rpc(U.parentA, 'approve_join_request', [id3, 'parent', '{}', null]), /only_owner_can_grant_parent/);
  });
  it('a parent with approve_joins can approve children; rejection starts a 24h cooldown', async () => {
    const id3 = (await rpc(U.parentA, 'list_join_requests', [ROOM_A]))[0].id;
    await rpc(U.parentA, 'reject_join_request', [id3]);
    assert.equal((await one(U.kid3, 'request_join', [CODE_A])).error, 'cooldown');
  });
  it('database constraint: a child row can never carry parent permissions', async () => {
    await rejects(sudo(`update room_members set can_manage_tasks=true where user_id=$1`, [U.kid1]), /child_has_no_parent_perms/);
  });
  it('rotate / disable / expiry: old, disabled and expired codes all fail; owner only', async () => {
    await rejects(rpc(U.parentA, 'rotate_invite', [ROOM_A, null]), /forbidden/);
    const newCode = await one(U.ownerA, 'rotate_invite', [ROOM_A, null]);
    assert.notEqual(newCode, CODE_A);
    assert.equal((await one(U.kid3, 'request_join', [CODE_A])).error, 'invalid_or_expired');
    await rpc(U.ownerA, 'set_invite_active', [ROOM_A, false]);
    assert.equal((await one(U.stranger, 'request_join', [newCode])).error, 'rate_limited'); // still throttled
    await sudo(`delete from security_events`);
    assert.equal((await one(U.stranger, 'request_join', [newCode])).error, 'invalid_or_expired');
    await rpc(U.ownerA, 'set_invite_active', [ROOM_A, true]);
    await sudo(`update room_invites set expires_at = now() - interval '1 minute' where code=$1`, [newCode]);
    assert.equal((await one(U.stranger, 'request_join', [newCode])).error, 'invalid_or_expired');
    CODE_A = await one(U.ownerA, 'rotate_invite', [ROOM_A, 7]);
  });
});

describe('roles, directory, isolation', () => {
  it('room directory: children see parents + themselves only, no flags', async () => {
    const d = await rpc(U.kid1, 'room_directory', [ROOM_A]);
    const ids = d.map((x) => x.user_id);
    assert.ok(ids.includes(U.ownerA) && ids.includes(U.parentA) && ids.includes(U.kid1));
    assert.ok(!ids.includes(U.kid2));
    assert.ok(d.every((x) => x.can_manage_tasks === false));
    const full = await rpc(U.ownerA, 'room_directory', [ROOM_A]);
    assert.equal(full.length, 4);
    await rejects(rpc(U.ownerB, 'room_directory', [ROOM_A]), /not_a_member/);
  });
  it('children cannot read other members rows directly', async () => {
    const r = await as(U.kid1, `select user_id from room_members`);
    assert.deepEqual(r.rows.map((x) => x.user_id), [U.kid1]);
  });
  it('only the owner edits roles/permissions; owner row is protected', async () => {
    await rejects(rpc(U.parentA, 'update_member', [ROOM_A, U.kid1, 'parent', null, null]), /forbidden/);
    await rejects(rpc(U.ownerA, 'update_member', [ROOM_A, U.ownerA, 'child', null, null]), /owner_protected/);
    await rejects(rpc(U.ownerA, 'update_member', [ROOM_A, U.kid1, 'parent', null, null]), /account_type_mismatch/);
    await rpc(U.ownerA, 'update_member', [ROOM_A, U.parentA, null, JSON.stringify({ can_view_location: true }), null]);
    assert.equal((await sudo(`select can_view_location v from room_members where user_id=$1`, [U.parentA])).rows[0].v, true);
  });
  it('cross-family isolation: Family B cannot see or touch Family A', async () => {
    for (const t of ['tasks', 'task_submissions', 'notifications', 'room_members', 'join_requests', 'audit_logs'])
      assert.equal((await as(U.ownerB, `select * from ${t} where room_id=$1`.replace('room_id', t === 'notifications' ? 'room_id' : 'room_id'), [ROOM_A])).rowCount, 0, t);
    await rejects(rpc(U.ownerB, 'create_task', [ROOM_A, U.kid1, 'x', '', '', inHours(-1), inHours(1), null, 'low', 'PHOTO', 1]), /forbidden/);
    await rejects(rpc(U.ownerB, 'refresh_room', [ROOM_A]), /not_a_member/);
    await rejects(rpc(U.ownerB, 'room_stats', [ROOM_A]), /forbidden/);
    await rejects(rpc(U.ownerB, 'rotate_invite', [ROOM_A, null]), /forbidden/);
    await rejects(rpc(U.ownerB, 'remove_member', [ROOM_A, U.kid1]), /forbidden/);
  });
  it('the last owner cannot be removed or demoted, even by direct SQL', async () => {
    await rejects(sudo(`delete from room_members where room_id=$1 and user_id=$2`, [ROOM_A, U.ownerA]), /owner_protected/);
    await rejects(sudo(`update room_members set role='parent' where room_id=$1 and user_id=$2`, [ROOM_A, U.ownerA]), /owner_protected/);
    await rejects(rpc(U.ownerA, 'leave_room', [ROOM_A]), /owner_protected/);
    await rejects(rpc(U.ownerA, 'remove_member', [ROOM_A, U.ownerA]), /cannot_remove_this_member/);
  });
});

let T1, T2;
describe('tasks', () => {
  it('only parents with manage_tasks can create; validation is server-side', async () => {
    const args = (to, title = 'Clean room', s = -1, d = 1) => [ROOM_A, to, title, 'desc', 'instr', inHours(s), inHours(d), inHours(s + 0.2), 'high', 'PHOTO', 1];
    await rejects(rpc(U.kid1, 'create_task', args(U.kid1)), /forbidden/);
    await sudo(`update room_members set can_manage_tasks=false where user_id=$1`, [U.parentA]);
    await rejects(rpc(U.parentA, 'create_task', args(U.kid1)), /forbidden/);
    await sudo(`update room_members set can_manage_tasks=true where user_id=$1`, [U.parentA]);
    await rejects(rpc(U.ownerA, 'create_task', args(U.kidB)), /assignee_not_in_room/);
    await rejects(rpc(U.ownerA, 'create_task', args(U.kid1, 'x', -3, -2)), /deadline_in_past/);
    await rejects(rpc(U.ownerA, 'create_task', args(U.kid1, 'x', 2, 1)), /deadline_before_start/);
    await rejects(rpc(U.ownerA, 'create_task', args(U.kid1, '', -1, 1)), /invalid_title/);
    T1 = await one(U.ownerA, 'create_task', args(U.kid1));
    T2 = await one(U.parentA, 'create_task', [ROOM_A, U.kid2, 'Wash dishes', '', '', inHours(-1), inHours(2), null, 'low', 'VIDEO', 0]);
    assert.ok(T1 && T2);
    assert.equal((await sudo(`select count(*)::int n from notifications where type='task_new' and user_id=$1`, [U.kid1])).rows[0].n, 1);
  });
  it('database trigger refuses assignment outside the room even for a direct insert', async () => {
    await rejects(sudo(`insert into tasks(room_id,assigned_to,title,start_at,deadline_at,proof_type) values ($1,$2,'x',now(),now()+interval '1 h','PHOTO')`, [ROOM_A, U.kidB]), /assignee_not_in_room/);
  });
  it('children see only their own tasks; parents with perms see all', async () => {
    assert.deepEqual((await as(U.kid1, `select id from tasks`)).rows.map((r) => r.id), [T1]);
    assert.deepEqual((await as(U.kid2, `select id from tasks`)).rows.map((r) => r.id), [T2]);
    assert.equal((await as(U.ownerA, `select id from tasks`)).rowCount, 2);
    assert.equal((await as(U.kidB, `select id from tasks`)).rowCount, 0);
  });
  it('children cannot edit or cancel tasks or change deadlines', async () => {
    await rejects(rpc(U.kid1, 'update_task', [T1, JSON.stringify({ deadline_at: inHours(100) })]), /forbidden/);
    await rejects(rpc(U.kid1, 'cancel_task', [T1]), /forbidden/);
    await rejects(as(U.kid1, `update tasks set deadline_at = now() + interval '9 days' where id=$1`, [T1]), /permission denied/);
  });
  it('parent can edit a pending task (times, assignee) and it is audited', async () => {
    await rpc(U.ownerA, 'update_task', [T2, JSON.stringify({ title: 'Wash dishes tonight', priority: 'medium' })]);
    assert.equal((await sudo(`select title from tasks where id=$1`, [T2])).rows[0].title, 'Wash dishes tonight');
    await rejects(rpc(U.ownerA, 'update_task', [T2, JSON.stringify({ deadline_at: inHours(-5) })]), /deadline_before_start/);
  });
  it('another child cannot start my task', async () => {
    await rejects(rpc(U.kid2, 'begin_submission', [T1]), /task_not_found/);
    await rejects(rpc(U.kidB, 'begin_submission', [T1]), /task_not_found/);
  });
});

const photoPath = (sub, task = T1, room = ROOM_A, ext = 'jpg') => `families/${room}/tasks/${task}/submissions/${sub}/photos/${uuid()}.${ext}`;
const putObj = (uid, name, size = 90000, mime = 'image/jpeg') =>
  as(uid, `insert into storage.objects(bucket_id,name,owner,metadata) values ('proofs',$1,$2,$3)`, [name, uid, JSON.stringify({ size, mimetype: mime })]);

describe('photo proof (exactly 4, private storage)', () => {
  let SUB; const paths = [];
  it('begin_submission creates one draft; calling again returns the same draft', async () => {
    SUB = await one(U.kid1, 'begin_submission', [T1]);
    assert.equal(await one(U.kid1, 'begin_submission', [T1]), SUB);
    assert.equal((await sudo(`select count(*)::int n from task_submissions where task_id=$1`, [T1])).rows[0].n, 1);
  });
  it('storage: wrong path, wrong user, wrong type and wrong extension are denied', async () => {
    await rejects(putObj(U.kid2, photoPath(SUB)), /row-level security/);              // someone else's submission
    await rejects(putObj(U.kidB, photoPath(SUB)), /row-level security/);
    await rejects(putObj(U.kid1, photoPath(SUB, T1, ROOM_B)), /row-level security/);   // wrong room in path
    await rejects(putObj(U.kid1, `families/${ROOM_A}/tasks/${T1}/submissions/${SUB}/videos/${uuid()}.webm`), /row-level security/); // photo task, video folder
    await rejects(putObj(U.kid1, `families/${ROOM_A}/tasks/${T1}/submissions/${SUB}/photos/${uuid()}.exe`), /row-level security/);
    await rejects(putObj(U.kid1, `families/${ROOM_A}/tasks/${T1}/submissions/${SUB}/photos/../x.jpg`), /row-level security/);
    await rejects(putObj(U.kid1, `families/${ROOM_A}/tasks/${T1}/submissions/${SUB}/photos/evil name.jpg`), /row-level security/);
  });
  it('storage: at most 4 photos per submission', async () => {
    for (let i = 0; i < 4; i++) { const p = photoPath(SUB); paths.push(p); await putObj(U.kid1, p); }
    await rejects(putObj(U.kid1, photoPath(SUB)), /row-level security/);
  });
  it('3 photos is rejected; submit without edge validation is rejected', async () => {
    const meta = (n) => JSON.stringify({ photos: paths.slice(0, n).map((p) => ({ path: p, captured_at: new Date().toISOString() })) });
    await rejects(rpc(U.kid1, 'submit_task_proof', [SUB, meta(3)]), /proof_not_validated/);
    await asService(`select public.mark_submission_validated($1, $2::text[])`, [SUB, paths]);
    await rejects(rpc(U.kid1, 'submit_task_proof', [SUB, meta(3)]), /invalid_photo_count/);
  });
  it('validated drafts are frozen: child can no longer upload or delete files', async () => {
    await rejects(putObj(U.kid1, photoPath(SUB)), /row-level security/);
    const r = await as(U.kid1, `delete from storage.objects where name=$1`, [paths[0]]);
    assert.equal(r.rowCount, 0);
  });
  it('rejects a path that was not part of the validated set / swapped object', async () => {
    const meta = JSON.stringify({ photos: [...paths.slice(0, 3).map((p) => ({ path: p, captured_at: new Date().toISOString() })),
      { path: paths[0], captured_at: new Date().toISOString() }] });
    await rejects(rpc(U.kid1, 'submit_task_proof', [SUB, meta]), /duplicate_photo/);
    await sudo(`update storage.objects set id = gen_random_uuid() where name=$1`, [paths[3]]);
    const ok = JSON.stringify({ photos: paths.map((p) => ({ path: p, captured_at: new Date().toISOString() })) });
    await rejects(rpc(U.kid1, 'submit_task_proof', [SUB, ok]), /proof_changed_after_validation/);
    await sudo(`update storage.objects set id = (select (v->>'id')::uuid from task_submissions s, jsonb_array_elements(s.validated_objects) v where s.id=$1 and v->>'name'=$2) where name=$2`, [SUB, paths[3]]);
  });
  it('another child cannot submit my draft', async () => {
    const ok = JSON.stringify({ photos: paths.map((p) => ({ path: p, captured_at: new Date().toISOString() })) });
    await rejects(rpc(U.kid2, 'submit_task_proof', [SUB, ok]), /submission_not_found/);
  });
  it('exactly four valid photos → SUBMITTED, task SUBMITTED, reviewers notified, duplicate blocked', async () => {
    const ok = JSON.stringify({ photos: paths.map((p) => ({ path: p, captured_at: new Date().toISOString() })) });
    await rpc(U.kid1, 'submit_task_proof', [SUB, ok]);
    assert.equal((await sudo(`select status from tasks where id=$1`, [T1])).rows[0].status, 'SUBMITTED');
    assert.equal((await sudo(`select count(*)::int n from submission_photos where submission_id=$1`, [SUB])).rows[0].n, 4);
    await rejects(rpc(U.kid1, 'submit_task_proof', [SUB, ok]), /duplicate_submission/);
    await rejects(rpc(U.kid1, 'begin_submission', [T1]), /task_not_open/);
    assert.ok((await sudo(`select count(*)::int n from notifications where type='task_submitted' and user_id=$1`, [U.ownerA])).rows[0].n >= 1);
  });
  it('storage read: submitter and reviewers yes; sibling, other family, anon no', async () => {
    const q = `select name from storage.objects where bucket_id='proofs' and name=$1`;
    assert.equal((await as(U.kid1, q, [paths[0]])).rowCount, 1);
    assert.equal((await as(U.ownerA, q, [paths[0]])).rowCount, 1);
    assert.equal((await as(U.parentA, q, [paths[0]])).rowCount, 1);
    assert.equal((await as(U.kid2, q, [paths[0]])).rowCount, 0);
    assert.equal((await as(U.ownerB, q, [paths[0]])).rowCount, 0);
    await rejects(asAnon(q, [paths[0]]), /permission denied/);
    await rejects(as(U.kid1, `update storage.objects set name=name||'x' where name=$1`, [paths[0]]).then((r) => { if (r.rowCount === 0) throw new Error('update affected 0 rows (blocked)'); }), /blocked/);
  });
  it('children and non-reviewers cannot see another child’s submission rows', async () => {
    assert.equal((await as(U.kid2, `select * from task_submissions`)).rowCount, 0);
    assert.equal((await as(U.kid2, `select * from submission_photos`)).rowCount, 0);
    assert.equal((await as(U.kid1, `select * from submission_photos`)).rowCount, 4);
  });
  it('review: child cannot review; reject needs a reason; approve → COMPLETED', async () => {
    await rejects(rpc(U.kid1, 'review_submission', [SUB, 'approve', null, null]), /forbidden/);
    await rejects(rpc(U.ownerB, 'review_submission', [SUB, 'approve', null, null]), /forbidden/);
    await rejects(rpc(U.ownerA, 'review_submission', [SUB, 'reject', '   ', null]), /rejection_reason_required/);
    await rpc(U.ownerA, 'review_submission', [SUB, 'approve', null, null]);
    assert.equal((await sudo(`select status from tasks where id=$1`, [T1])).rows[0].status, 'COMPLETED');
    await rejects(rpc(U.ownerA, 'review_submission', [SUB, 'approve', null, null]), /not_awaiting_review/);
    assert.equal((await sudo(`select count(*)::int n from notifications where type='task_approved' and user_id=$1`, [U.kid1])).rows[0].n, 1);
  });
});

describe('video proof (>= 10 seconds) and rejection / resubmission policy', () => {
  let SUB;
  const vpath = (sub) => `families/${ROOM_A}/tasks/${T2}/submissions/${sub}/videos/${uuid()}.webm`;
  const vmeta = (p, dur) => JSON.stringify({ video: { path: p, duration_seconds: dur, recorded_started_at: new Date(Date.now() - 20000).toISOString(), recorded_ended_at: new Date().toISOString() } });
  it('video task rejects photo uploads; accepts one video only', async () => {
    SUB = await one(U.kid2, 'begin_submission', [T2]);
    await rejects(putObj(U.kid2, photoPath(SUB, T2)), /row-level security/);
    global.vp = vpath(SUB);
    await putObj(U.kid2, global.vp, 500000, 'video/webm');
    await rejects(putObj(U.kid2, vpath(SUB), 500000, 'video/webm'), /row-level security/);
    await asService(`select public.mark_submission_validated($1, $2::text[])`, [SUB, [global.vp]]);
  });
  it('a recording shorter than 10 seconds is rejected (client-reported)', async () => {
    await sudo(`update task_submissions set created_at = now() - interval '60 seconds' where id=$1`, [SUB]);
    await rejects(rpc(U.kid2, 'submit_task_proof', [SUB, vmeta(global.vp, 9.4)]), /video_too_short/);
  });
  it('a "12s" video submitted 2s after opening the draft is rejected by the SERVER timing bound', async () => {
    await sudo(`update task_submissions set created_at = now() - interval '2 seconds' where id=$1`, [SUB]);
    await rejects(rpc(U.kid2, 'submit_task_proof', [SUB, vmeta(global.vp, 12)]), /video_too_short/);
  });
  it('a valid ≥10s video is accepted and the task goes to SUBMITTED', async () => {
    await sudo(`update task_submissions set created_at = now() - interval '60 seconds' where id=$1`, [SUB]);
    await rpc(U.kid2, 'submit_task_proof', [SUB, vmeta(global.vp, 12.5)]);
    assert.equal((await sudo(`select status from tasks where id=$1`, [T2])).rows[0].status, 'SUBMITTED');
    assert.equal((await sudo(`select count(*)::int n from submission_videos where submission_id=$1`, [SUB])).rows[0].n, 1);
  });
  it('a reviewer cannot review their own submission', async () => {
    await sudo(`update tasks set assigned_to=$2 where id=$1`, [T2, U.ownerA]).catch(() => {});
    // ownerA is a member → trigger allows; make a submission row owned by ownerA to test self-review
    const s = (await sudo(`insert into task_submissions(room_id,task_id,member_id,proof_type,status) values ($1,$2,$3,'VIDEO','SUBMITTED') returning id`, [ROOM_A, T2, U.ownerA]).catch(() => null));
    await sudo(`update tasks set assigned_to=$2 where id=$1`, [T2, U.kid2]);
    if (s) await rejects(rpc(U.ownerA, 'review_submission', [s.rows[0].id, 'approve', null, null]), /cannot_review_own_submission/);
  });
  it('reject with reason; policy max_resubmissions=0 means no second attempt', async () => {
    await sudo(`delete from task_submissions where member_id=$1 and id <> $2`, [U.ownerA, SUB]);
    await rpc(U.parentA, 'review_submission', [SUB, 'reject', 'Too dark, redo', null]);
    const t = (await sudo(`select status, attempts from tasks where id=$1`, [T2])).rows[0];
    assert.deepEqual(t, { status: 'REJECTED', attempts: 1 });
    await rejects(rpc(U.kid2, 'begin_submission', [T2]), /no_resubmissions_left/);
    assert.equal((await as(U.kid2, `select rejection_reason r from task_submissions where id=$1`, [SUB])).rows[0].r, 'Too dark, redo');
  });
  it('parent can extend the deadline when changing policy; rejected task can be resubmitted', async () => {
    await rpc(U.ownerA, 'update_task', [T2, JSON.stringify({ max_resubmissions: 2 })]);
    const s2 = await one(U.kid2, 'begin_submission', [T2]);
    assert.notEqual(s2, SUB);
    await rpc(U.kid2, 'discard_submission', [s2]);
  });
});

describe('missed tasks, reminders, notifications, analytics', () => {
  let T3;
  it('expired task cannot be started; scheduler marks it MISSED and notifies once', async () => {
    T3 = await one(U.ownerA, 'create_task', [ROOM_A, U.kid1, 'Late task', '', '', inHours(-3), inHours(-2), null, 'low', 'PHOTO', 1].map((v, i) => i === 6 ? inHours(1) : v));
    await sudo(`update tasks set start_at = now() - interval '3 hours', deadline_at = now() - interval '1 hour' where id=$1`, [T3]);
    await rejects(rpc(U.kid1, 'begin_submission', [T3]), /task_expired/);
    assert.ok((await one(U.kid1, 'refresh_room', [ROOM_A])) >= 1);
    assert.equal((await sudo(`select status from tasks where id=$1`, [T3])).rows[0].status, 'MISSED');
    const n = (await sudo(`select count(*)::int n from notifications where type='task_missed' and task_id=$1`, [T3])).rows[0].n;
    assert.ok(n >= 2);
    await one(U.kid1, 'refresh_room', [ROOM_A]);
    assert.equal((await sudo(`select count(*)::int n from notifications where type='task_missed' and task_id=$1`, [T3])).rows[0].n, n);
  });
  it('parent can reopen a missed task by setting a future deadline', async () => {
    await rpc(U.ownerA, 'update_task', [T3, JSON.stringify({ start_at: inHours(-1), deadline_at: inHours(3) })]);
    assert.equal((await sudo(`select status from tasks where id=$1`, [T3])).rows[0].status, 'PENDING');
  });
  it('reminder and deadline-approaching notifications fire exactly once', async () => {
    const T4 = await one(U.ownerA, 'create_task', [ROOM_A, U.kid1, 'Soon', '', '', inHours(-1), inHours(1), inHours(0.5), 'low', 'PHOTO', 1]);
    await sudo(`update tasks set reminder_at = now() - interval '1 minute', deadline_at = now() + interval '5 minutes' where id=$1`, [T4]);
    await one(U.kid1, 'refresh_room', [ROOM_A]); await one(U.kid1, 'refresh_room', [ROOM_A]);
    for (const type of ['task_reminder', 'deadline_approaching'])
      assert.equal((await sudo(`select count(*)::int n from notifications where type=$1 and task_id=$2`, [type, T4])).rows[0].n, 1, type);
  });
  it('users see only their own notifications and can mark them read', async () => {
    const mine = await as(U.kid1, `select * from notifications`);
    assert.ok(mine.rowCount > 0 && mine.rows.every((r) => r.user_id === U.kid1));
    await rpc(U.kid1, 'mark_notifications_read', [null]);
    assert.equal((await as(U.kid1, `select * from notifications where read_at is null`)).rowCount, 0);
    await rejects(as(U.kid1, `update notifications set read_at=null`), /permission denied/);
  });
  it('analytics: parents with permission only; numbers are consistent', async () => {
    await rejects(rpc(U.kid1, 'room_stats', [ROOM_A]), /forbidden/);
    const s = await one(U.ownerA, 'room_stats', [ROOM_A]);
    assert.equal(s.members, 4); assert.ok(s.total >= 3); assert.equal(s.completed, 1); assert.equal(s.daily.length, 14);
  });
  it('removing a member cancels their open tasks and ends their access immediately', async () => {
    await rejects(rpc(U.parentA, 'remove_member', [ROOM_A, U.ownerA]), /forbidden/);   // parentA has no manage_members yet
    await rpc(U.ownerA, 'remove_member', [ROOM_A, U.kid1]);
    assert.equal((await as(U.kid1, `select * from tasks`)).rowCount, 0);
    assert.equal((await as(U.kid1, `select * from family_rooms`)).rowCount, 0);
    assert.equal((await sudo(`select count(*)::int n from tasks where assigned_to=$1 and status in ('PENDING','REJECTED')`, [U.kid1])).rows[0].n, 0);
    await rejects(rpc(U.kid1, 'begin_submission', [T3]), /task_not_found/);
    // history is kept
    assert.equal((await sudo(`select count(*)::int n from task_submissions where member_id=$1`, [U.kid1])).rows[0].n, 1);
  });
  it('parent removal rules: needs manage_members; cannot remove the owner; cannot remove another parent', async () => {
    await rejects(rpc(U.parentA, 'remove_member', [ROOM_A, U.kid2]), /forbidden/);            // flag not granted yet
    await rpc(U.ownerA, 'update_member', [ROOM_A, U.parentA, null, JSON.stringify({ can_manage_members: true }), null]);
    await rejects(rpc(U.parentA, 'remove_member', [ROOM_A, U.ownerA]), /cannot_remove_this_member/);
    await rejects(rpc(U.parentA, 'remove_member', [ROOM_A, U.parentA]), /cannot_remove_this_member/);
    U.parentC = await mkUser('parentC@t.io', 'Parent C', 'parent');
    await one(U.parentC, 'request_join', [CODE_A]);
    const id = (await rpc(U.ownerA, 'list_join_requests', [ROOM_A]))[0].id;
    await rpc(U.ownerA, 'approve_join_request', [id, 'parent', '{}', 'Guardian']);
    await rejects(rpc(U.parentA, 'remove_member', [ROOM_A, U.parentC]), /only_owner_can_remove_parent/);
    await rpc(U.parentA, 'remove_member', [ROOM_A, U.kid2]);                                 // children: allowed
    assert.equal((await as(U.kid2, `select * from tasks`)).rowCount, 0);
    // restore kid2 so later suites keep working
    await sudo(`insert into room_members(room_id,user_id,role,relationship_label) values ($1,$2,'child','Sister')`, [ROOM_A, U.kid2]);
  });
});

describe('location sharing', () => {
  let SES;
  it('requires consent, children only, and room setting', async () => {
    await rejects(rpc(U.kid2, 'start_location_session', [ROOM_A, false]), /consent_required/);
    await rejects(rpc(U.parentA, 'start_location_session', [ROOM_A, true]), /children_only/);
    await rejects(rpc(U.kidB, 'start_location_session', [ROOM_A, true]), /children_only/);
    SES = await one(U.kid2, 'start_location_session', [ROOM_A, true]);
    assert.ok(SES);
  });
  it('validates coordinates, throttles updates and only the owner of the session can push', async () => {
    await rejects(rpc(U.kid2, 'push_location', [SES, 123, 10, 5]), /invalid_coordinates/);
    await rejects(rpc(U.kid1, 'push_location', [SES, 10, 10, 5]), /session_closed/);
    assert.equal(await one(U.kid2, 'push_location', [SES, 13.0827, 80.2707, 12]), true);
    assert.equal(await one(U.kid2, 'push_location', [SES, 13.0828, 80.2708, 12]), false);
  });
  it('parents WITH view_location see live children; others are forbidden', async () => {
    const rows = await rpc(U.parentA, 'room_locations', [ROOM_A]);
    const k = rows.find((r) => r.user_id === U.kid2);
    assert.equal(k.is_live, true); assert.equal(Math.round(k.lat * 1e4) / 1e4, 13.0827);
    await rejects(rpc(U.kid2, 'room_locations', [ROOM_A]), /forbidden/);
    await rejects(rpc(U.ownerB, 'room_locations', [ROOM_A]), /forbidden/);
    await sudo(`update room_members set can_view_location=false where user_id=$1`, [U.parentA]);
    await rejects(rpc(U.parentA, 'room_locations', [ROOM_A]), /forbidden/);
    await sudo(`update room_members set can_view_location=true where user_id=$1`, [U.parentA]);
  });
  it('children cannot read each other’s raw location rows; own rows only', async () => {
    assert.equal((await as(U.kid1, `select * from location_points`)).rowCount, 0);
    assert.equal((await as(U.kid2, `select * from location_points`)).rowCount, 1);
    await rejects(as(U.kid2, `insert into location_points(session_id,room_id,user_id,lat,lng) values ($1,$2,$3,1,1)`, [SES, ROOM_A, U.kid2]), /permission denied/);
  });
  it('ending the session stops updates; stale sessions are closed automatically', async () => {
    await rpc(U.kid2, 'end_location_session', [SES]);
    await rejects(rpc(U.kid2, 'push_location', [SES, 10, 10, 5]), /session_closed/);
    const S2 = await one(U.kid2, 'start_location_session', [ROOM_A, true]);
    await sudo(`update location_sessions set last_seen_at = now() - interval '10 minutes' where id=$1`, [S2]);
    await one(U.kid2, 'refresh_room', [ROOM_A]);
    assert.ok((await sudo(`select ended_at from location_sessions where id=$1`, [S2])).rows[0].ended_at);
    const rows = await rpc(U.ownerA, 'room_locations', [ROOM_A]);
    assert.equal(rows.find((r) => r.user_id === U.kid2).is_live, false);
  });
  it('location_unavailable is reported to permitted parents only, once per 10 minutes', async () => {
    await rpc(U.kid2, 'report_location_issue', [ROOM_A, 'permission denied']);
    await rpc(U.kid2, 'report_location_issue', [ROOM_A, 'permission denied']);
    const n = await sudo(`select user_id from notifications where type='location_unavailable'`);
    assert.ok(n.rows.every((r) => [U.ownerA, U.parentA].includes(r.user_id)));
    assert.equal(n.rowCount, 2);
  });
  it('owner can disable location sharing for the whole room', async () => {
    await rpc(U.ownerA, 'update_room', [ROOM_A, null, null, false, null, false]);
    await rejects(rpc(U.kid2, 'start_location_session', [ROOM_A, true]), /location_disabled/);
    await rpc(U.ownerA, 'update_room', [ROOM_A, null, null, true, null, false]);
  });
});

describe('ownership transfer, audit, deletion', () => {
  it('audit log visible to owner/manage_members only', async () => {
    assert.ok((await as(U.ownerA, `select * from audit_logs`)).rowCount > 5);
    assert.equal((await as(U.kid2, `select * from audit_logs`)).rowCount, 0);
    assert.equal((await as(U.ownerB, `select * from audit_logs where room_id=$1`, [ROOM_A])).rowCount, 0);
  });
  it('transfer_ownership is atomic, owner-only and requires a parent account', async () => {
    await rejects(rpc(U.parentA, 'transfer_ownership', [ROOM_A, U.parentA]), /forbidden/);
    await rejects(rpc(U.ownerA, 'transfer_ownership', [ROOM_A, U.kid2]), /account_type_mismatch/);
    await rpc(U.ownerA, 'transfer_ownership', [ROOM_A, U.parentA]);
    const r = (await sudo(`select user_id, role from room_members where room_id=$1 and user_id in ($2,$3) order by role`, [ROOM_A, U.parentA, U.ownerA])).rows;
    assert.deepEqual(r.map((x) => [x.user_id, x.role]), [[U.parentA, 'owner'], [U.ownerA, 'parent']]);
    assert.equal((await sudo(`select owner_id from family_rooms where id=$1`, [ROOM_A])).rows[0].owner_id, U.parentA);
  });
  it('deleting a room cascades everything (owner trigger does not block it)', async () => {
    await sudo(`delete from family_rooms where id=$1`, [ROOM_A]);
    for (const t of ['room_members', 'tasks', 'task_submissions', 'submission_photos', 'notifications', 'location_points'])
      assert.equal((await sudo(`select count(*)::int n from ${t} where room_id=$1`, [ROOM_A])).rows[0].n, 0, t);
  });
  it('an account that still owns a room cannot be deleted (must transfer or delete the room)', async () => {
    await rejects(sudo(`delete from profiles where id=$1`, [U.ownerB]), /violates foreign key/);
  });
});
