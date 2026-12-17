import { CheckCircle2, Clock, Eye, Hourglass, ListChecks, Users, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useRoom } from '../auth/RoomProvider';
import { Donut, DailyBars, HBars } from '../components/Charts';
import ReviewModal from '../components/ReviewModal';
import TaskCard from '../components/TaskCard';
import TaskForm from '../components/TaskForm';
import { Card, ConfirmButton, Empty, ErrorBox, Field, Modal, PageTitle, Spinner, Stat, useToast } from '../components/ui';
import { useQuery } from '../hooks/useQuery';
import { friendly } from '../lib/errors';
import { fmtDateTime } from '../lib/time';
import * as R from '../services/rooms';
import { listSubmissions } from '../services/proofs';
import { cancelTask, listTasks, roomStats } from '../services/tasks';
import type { DirectoryEntry, Submission, Task } from '../types';

const nameOf = (dir: DirectoryEntry[] | null, id: string | null) => dir?.find((d) => d.user_id === id)?.display_name ?? 'Former member';
const useTasks = (room: string, enabled: boolean) => useQuery(() => listTasks(room), [room], { poll: 20000, enabled });
const useDir = (room: string) => useQuery(() => R.directory(room), [room]);

export function Overview() {
  const { active, can } = useRoom(); const room = active!.room_id; const ok = can('manage_tasks') || can('review');
  const stats = useQuery(() => roomStats(room), [room], { poll: 20000, enabled: ok }); const reqs = useQuery(() => R.listJoinRequests(room), [room], { poll: 15000, enabled: can('approve_joins') });
  const s = stats.data;
  return (
    <>
      <PageTitle title="Overview" sub={`${active!.family_rooms.name} · all times in ${active!.family_rooms.timezone}`} />
      {!!reqs.data?.length && <Link to="/p/requests" className="glass mb-4 flex items-center justify-between border-accent/60 p-4 text-sm"><span><b>{reqs.data.length}</b> join request{reqs.data.length > 1 ? 's' : ''} waiting for your approval</span><span className="text-accent">Review →</span></Link>}
      {!ok ? <Empty title="No task permissions" hint="The room owner has not granted you task or review permissions yet." />
        : stats.loading ? <Spinner /> : stats.error ? <ErrorBox msg={stats.error} retry={() => void stats.reload()} /> : s && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Family members" value={s.members} icon={<Users className="h-5 w-5" />} /><Stat label="Total tasks" value={s.total} icon={<ListChecks className="h-5 w-5" />} />
              <Stat label="Completed" value={s.completed} tone="ok" icon={<CheckCircle2 className="h-5 w-5" />} /><Stat label="Pending" value={s.pending} tone="warn" icon={<Clock className="h-5 w-5" />} />
              <Stat label="Missed" value={s.missed} tone="bad" icon={<XCircle className="h-5 w-5" />} /><Stat label="Awaiting approval" value={s.submitted} icon={<Hourglass className="h-5 w-5" />} />
              <Stat label="Submitted proof" value={s.submitted + s.completed} icon={<Eye className="h-5 w-5" />} /><Stat label="Completion rate" value={s.completion_pct} suffix="%" tone="ok" icon={<CheckCircle2 className="h-5 w-5" />} />
            </div>
            <Card><h2 className="mb-3 font-display text-lg font-semibold">Last 14 days</h2><DailyBars data={s.daily} /></Card>
          </div>)}
    </>
  );
}

export function Members() {
  const { active, can } = useRoom(); const { session } = useAuth(); const toast = useToast(); const room = active!.room_id; const dir = useDir(room); const isOwner = active!.role === 'owner';
  const [edit, setEdit] = useState<DirectoryEntry | null>(null); const [perms, setPerms] = useState<Record<string, boolean>>({});
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok, 'ok'); void dir.reload(); } catch (e) { toast(friendly(e), 'bad'); } };
  const PK: [string, string][] = [['can_manage_members', 'Manage & remove members'], ['can_approve_joins', 'Approve join requests'], ['can_manage_tasks', 'Create & edit tasks'], ['can_review_submissions', 'Review proof'], ['can_view_location', 'View child location']];
  return (
    <>
      <PageTitle title="Family members" sub="Roles and permissions are enforced by the database, not just this screen." />
      {dir.loading ? <Spinner /> : dir.error ? <ErrorBox msg={dir.error} retry={() => void dir.reload()} /> : (
        <div className="grid gap-3 md:grid-cols-2">{dir.data!.map((m) => (
          <Card key={m.user_id}><div className="flex items-start justify-between gap-2"><div><h3 className="font-display font-semibold">{m.display_name}{m.user_id === session?.user.id && <span className="ml-2 text-xs text-mute">(you)</span>}</h3>
            <p className="text-xs text-mute">{m.role}{m.relationship_label ? ` · ${m.relationship_label}` : ''} · joined {fmtDateTime(m.joined_at, active!.family_rooms.timezone)}</p></div>
            <span className={`chip ${m.role === 'owner' ? 'bg-accent/15 text-accent' : m.role === 'parent' ? 'bg-accent2/15 text-accent2' : 'bg-line/30 text-mute'}`}>{m.role}</span></div>
            {m.role === 'parent' && <p className="mt-2 text-xs text-mute">{PK.filter(([k]) => m[k as keyof DirectoryEntry]).map(([, l]) => l).join(' · ') || 'No permissions granted'}</p>}
            {m.role !== 'owner' && (isOwner || (can('manage_members') && m.role === 'child')) && <div className="mt-3 flex flex-wrap gap-2">
              {isOwner && <button className="btn-ghost !py-1.5" onClick={() => { setEdit(m); setPerms(Object.fromEntries(PK.map(([k]) => [k, !!m[k as keyof DirectoryEntry]]))); }}>Role & permissions</button>}
              {isOwner && m.role === 'parent' && <ConfirmButton className="btn-ghost !py-1.5" msg="Make owner?" onConfirm={() => void run(() => R.transferOwnership(room, m.user_id), 'Ownership transferred.')}>Transfer ownership</ConfirmButton>}
              <ConfirmButton className="btn-ghost !py-1.5 text-bad" msg="Remove?" onConfirm={() => void run(() => R.removeMember(room, m.user_id), 'Member removed.')}>Remove</ConfirmButton></div>}</Card>))}</div>)}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Role for ${edit?.display_name ?? ''}`}>
        {edit && <div className="space-y-4">
          <Field label="Role"><select className="input" defaultValue={edit.role} id="role-sel"><option value="child">Child — own tasks only</option><option value="parent">Parent — management permissions</option></select></Field>
          <Field label="Relationship label"><select className="input" id="label-sel" defaultValue={edit.relationship_label ?? ''}><option value="">—</option>{['Father', 'Mother', 'Brother', 'Sister', 'Guardian', 'Other'].map((l) => <option key={l}>{l}</option>)}</select></Field>
          <fieldset className="space-y-2"><legend className="label">Parent permissions (ignored for children)</legend>{PK.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!perms[k]} onChange={(e) => setPerms({ ...perms, [k]: e.target.checked })} />{l}</label>)}</fieldset>
          <button className="btn-primary" onClick={() => { const role = (document.getElementById('role-sel') as HTMLSelectElement).value as 'child' | 'parent'; const label = (document.getElementById('label-sel') as HTMLSelectElement).value || null;
            void run(() => R.updateMember(room, edit.user_id, role, perms, label), 'Updated.').then(() => setEdit(null)); }}>Save</button></div>}
      </Modal>
    </>
  );
}

export function JoinRequests() {
  const { active } = useRoom(); const toast = useToast(); const room = active!.room_id; const isOwner = active!.role === 'owner';
  const q = useQuery(() => R.listJoinRequests(room), [room], { poll: 10000 }); const [role, setRole] = useState<Record<string, 'child' | 'parent'>>({}); const [label, setLabel] = useState<Record<string, string>>({});
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok, 'ok'); void q.reload(); } catch (e) { toast(friendly(e), 'bad'); } };
  return (
    <>
      <PageTitle title="Join requests" sub="People who entered your invite code. Nobody joins until you approve." />
      {q.loading ? <Spinner /> : q.error ? <ErrorBox msg={q.error} /> : !q.data?.length ? <Empty title="No pending requests" hint="Share the invite code from Settings → Invite code." /> : (
        <div className="space-y-3">{q.data.map((r) => (
          <Card key={r.id} className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h3 className="font-display font-semibold">{r.display_name}</h3><p className="text-sm text-mute">{r.email} · registered as {r.account_type} · {fmtDateTime(r.created_at, active!.family_rooms.timezone)}</p></div>
            <select aria-label="Relationship" className="input !w-auto" value={label[r.id] ?? ''} onChange={(e) => setLabel({ ...label, [r.id]: e.target.value })}><option value="">Relationship…</option>{['Father', 'Mother', 'Brother', 'Sister', 'Guardian', 'Other'].map((l) => <option key={l}>{l}</option>)}</select>
            {isOwner && r.account_type === 'parent' && <select aria-label="Role" className="input !w-auto" value={role[r.id] ?? 'child'} onChange={(e) => setRole({ ...role, [r.id]: e.target.value as 'child' | 'parent' })}><option value="child">Join as child</option><option value="parent">Join as parent</option></select>}
            <button className="btn-primary !py-2" onClick={() => void act(() => R.approveJoin(r.id, role[r.id] ?? 'child', role[r.id] === 'parent' ? { can_manage_members: false, can_approve_joins: true, can_manage_tasks: true, can_review_submissions: true, can_view_location: true } : {}, label[r.id] || null), 'Approved.')}>Approve</button>
            <button className="btn-ghost !py-2" onClick={() => void act(() => R.rejectJoin(r.id), 'Rejected.')}>Reject</button></Card>))}</div>)}
    </>
  );
}

export function CreateTask() {
  const { active, tz } = useRoom(); const dir = useDir(active!.room_id); const [done, setDone] = useState(0);
  return (
    <>
      <PageTitle title="Create & assign a task" sub="Pick a member, set the schedule and the proof required." />
      <Card>{dir.loading ? <Spinner /> : dir.error ? <ErrorBox msg={dir.error} /> : !dir.data!.some((m) => m.role === 'child') ? <Empty title="No children in this room yet" hint="Share your invite code, then approve their request." action={<Link className="btn-primary" to="/p/requests">Join requests</Link>} /> :
        <TaskForm key={done} roomId={active!.room_id} tz={tz} members={dir.data!} onDone={() => setDone((n) => n + 1)} />}</Card>
    </>
  );
}

const FILTERS: Record<string, { title: string; test: (t: Task, now: number) => boolean }> = {
  scheduled: { title: 'Scheduled tasks', test: (t, n) => (t.status === 'PENDING' || t.status === 'REJECTED') && new Date(t.start_at).getTime() > n },
  pending: { title: 'Pending tasks', test: (t, n) => (t.status === 'PENDING' || t.status === 'REJECTED') && new Date(t.start_at).getTime() <= n },
  completed: { title: 'Completed tasks', test: (t) => t.status === 'COMPLETED' },
  missed: { title: 'Missed tasks', test: (t) => t.status === 'MISSED' },
  all: { title: 'All tasks', test: () => true },
};
export function TaskList() {
  const { filter = 'all' } = useParams(); const { active, tz, can } = useRoom(); const room = active!.room_id; const toast = useToast();
  const tasks = useTasks(room, true); const dir = useDir(room); const [edit, setEdit] = useState<Task | null>(null); const F = FILTERS[filter] ?? FILTERS.all;
  const list = useMemo(() => (tasks.data ?? []).filter((t) => F.test(t, Date.now())), [tasks.data, F]);
  return (
    <>
      <PageTitle title={F.title} right={can('manage_tasks') && <Link className="btn-primary" to="/p/create-task">New task</Link>} />
      {tasks.loading || dir.loading ? <Spinner /> : tasks.error ? <ErrorBox msg={tasks.error} retry={() => void tasks.reload()} /> : !list.length ? <Empty title="Nothing here" hint="Tasks matching this view will appear automatically." /> : (
        <div className="grid gap-3 lg:grid-cols-2">{list.map((t) => (
          <TaskCard key={t.id} task={t} tz={tz} who={nameOf(dir.data, t.assigned_to)} actions={can('manage_tasks') && ['PENDING', 'REJECTED', 'MISSED'].includes(t.status) ? <>
            <button className="btn-ghost !py-1.5" onClick={() => setEdit(t)}>{t.status === 'MISSED' ? 'Reopen / reassign' : 'Edit / reassign'}</button>
            <ConfirmButton className="btn-ghost !py-1.5 text-bad" msg="Cancel task?" onConfirm={async () => { try { await cancelTask(t.id); toast('Task cancelled.', 'ok'); void tasks.reload(); } catch (e) { toast(friendly(e), 'bad'); } }}>Cancel</ConfirmButton></> : undefined} />))}</div>)}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit task" wide>{edit && dir.data && <TaskForm roomId={room} tz={tz} members={dir.data} task={edit} onCancel={() => setEdit(null)} onDone={() => { setEdit(null); void tasks.reload(); }} />}</Modal>
    </>
  );
}

export function SubmittedProof() {
  const { active, tz, can } = useRoom(); const room = active!.room_id; const subs = useQuery(() => listSubmissions(room), [room], { poll: 15000 }); const tasks = useTasks(room, true); const dir = useDir(room);
  const [open, setOpen] = useState<Submission | null>(null); const [tab, setTab] = useState<'SUBMITTED' | 'ALL'>('SUBMITTED');
  const shown = (subs.data ?? []).filter((s) => ['SUBMITTED', 'APPROVED', 'REJECTED'].includes(s.status) && (tab === 'ALL' || s.status === 'SUBMITTED'));
  return (
    <>
      <PageTitle title="Submitted proof" sub="Proof is only a request for approval — tasks complete when you approve." right={<div className="flex gap-2">{(['SUBMITTED', 'ALL'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`btn-ghost !py-1.5 ${tab === t ? '!border-accent text-accent' : ''}`}>{t === 'ALL' ? 'All reviewed' : 'Awaiting review'}</button>)}</div>} />
      {!can('review') ? <Empty title="No review permission" /> : subs.loading ? <Spinner /> : subs.error ? <ErrorBox msg={subs.error} /> : !shown.length ? <Empty title="Nothing to review" /> : (
        <div className="grid gap-3 lg:grid-cols-2">{shown.map((s) => { const t = tasks.data?.find((x) => x.id === s.task_id) ?? null; return (
          <Card key={s.id} className="flex items-center justify-between gap-3"><div className="min-w-0"><h3 className="truncate font-display font-semibold">{t?.title ?? 'Task'}</h3><p className="text-xs text-mute">{nameOf(dir.data, s.member_id)} · {s.proof_type === 'PHOTO' ? '4 photos' : 'video'} · {s.submitted_at ? fmtDateTime(s.submitted_at, tz) : ''} · {s.status}</p></div>
            <button className="btn-primary !py-2" onClick={() => setOpen(s)}>{s.status === 'SUBMITTED' ? 'Review' : 'View'}</button></Card>); })}</div>)}
      <ReviewModal sub={open} task={tasks.data?.find((x) => x.id === open?.task_id) ?? null} who={nameOf(dir.data, open?.member_id ?? null)} tz={tz} canExtend={can('manage_tasks')} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void subs.reload(); void tasks.reload(); }} />
    </>
  );
}

export function History() {
  const { active, tz } = useRoom(); const tasks = useTasks(active!.room_id, true); const dir = useDir(active!.room_id); const [q, setQ] = useState('');
  const list = (tasks.data ?? []).filter((t) => ['COMPLETED', 'MISSED', 'CANCELLED', 'REJECTED', 'SUBMITTED'].includes(t.status) && (t.title + nameOf(dir.data, t.assigned_to)).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageTitle title="Task history" right={<input className="input !w-56" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search history" />} />
      {tasks.loading ? <Spinner /> : tasks.error ? <ErrorBox msg={tasks.error} /> : !list.length ? <Empty title="No history yet" /> : (
        <div className="overflow-x-auto"><table className="glass w-full min-w-[640px] text-left text-sm"><thead className="text-xs uppercase text-mute"><tr><th className="p-3">Task</th><th className="p-3">Member</th><th className="p-3">Deadline</th><th className="p-3">Attempts</th><th className="p-3">Status</th></tr></thead>
          <tbody>{list.map((t) => <tr key={t.id} className="border-t border-line/30"><td className="p-3 font-medium">{t.title}</td><td className="p-3">{nameOf(dir.data, t.assigned_to)}</td><td className="p-3">{fmtDateTime(t.deadline_at, tz)}</td><td className="p-3">{t.attempts}</td><td className="p-3">{t.status}</td></tr>)}</tbody></table></div>)}
    </>
  );
}

export function Analytics() {
  const { active, can } = useRoom(); const s = useQuery(() => roomStats(active!.room_id), [active!.room_id], { enabled: can('manage_tasks') || can('review') });
  if (!(can('manage_tasks') || can('review'))) return <Empty title="No permission" />;
  if (s.loading) return <Spinner />; if (s.error || !s.data) return <ErrorBox msg={s.error ?? 'No data'} />;
  const d = s.data;
  return (
    <>
      <PageTitle title="Analytics" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><h2 className="mb-3 font-display text-lg font-semibold">Status breakdown</h2><Donut parts={[{ label: 'Completed', value: d.completed, color: 'rgb(var(--ok))' }, { label: 'Pending', value: d.pending, color: 'rgb(var(--warn))' }, { label: 'Awaiting approval', value: d.submitted, color: 'rgb(var(--accent))' }, { label: 'Missed', value: d.missed, color: 'rgb(var(--bad))' }]} /></Card>
        <Card><h2 className="mb-3 font-display text-lg font-semibold">Completion rate</h2><p className="font-display text-5xl font-semibold text-ok">{d.completion_pct}%</p><p className="text-sm text-mute">of finished tasks were completed (approved) rather than missed.</p></Card>
        <Card className="lg:col-span-2"><h2 className="mb-3 font-display text-lg font-semibold">Per member</h2>{d.by_member.length ? <HBars rows={d.by_member} /> : <p className="text-sm text-mute">No data yet.</p>}</Card>
        <Card className="lg:col-span-2"><h2 className="mb-3 font-display text-lg font-semibold">Activity, last 14 days</h2><DailyBars data={d.daily} /></Card>
      </div>
    </>
  );
}

