import { MapPin, PlayCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useRoom } from '../auth/RoomProvider';
import { isActiveNow, isOpen, useChild } from '../layouts/ChildLayout';
import { NotificationList } from '../components/Notifications';
import TaskCard from '../components/TaskCard';
import { Card, ConfirmButton, Empty, ErrorBox, Field, PageTitle, Spinner, useToast } from '../components/ui';
import { useNow, useQuery } from '../hooks/useQuery';
import { friendly } from '../lib/errors';
import { countdown, fmtDateTime } from '../lib/time';
import { directory, leaveRoom, deleteAccount, updateProfile } from '../services/rooms';
import { submissionsForTask } from '../services/proofs';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import type { Task } from '../types';

function List({ title, sub, tasks, empty }: { title: string; sub?: string; tasks: Task[]; empty: string }) {
  const { tz } = useRoom(); const { loading, error, reload, start } = useChild(); const now = useNow(1000);
  return (
    <>
      <PageTitle title={title} sub={sub} />
      {loading ? <Spinner /> : error ? <ErrorBox msg={error} retry={reload} /> : !tasks.length ? <Empty title={empty} /> : (
        <div className="grid gap-3 lg:grid-cols-2">{tasks.map((t) => <ChildTask key={t.id} t={t} tz={tz} now={now} start={start} />)}</div>)}
    </>
  );
}
function ChildTask({ t, tz, now, start }: { t: Task; tz: string; now: number; start: (t: Task) => void }) {
  const on = isActiveNow(t, now); const rej = useQuery(() => (t.status === 'REJECTED' ? submissionsForTask(t.id) : Promise.resolve([])), [t.id, t.status]);
  const reason = rej.data?.find((s) => s.status === 'REJECTED')?.rejection_reason;
  const left = new Date(t.deadline_at).getTime() - now;
  return (
    <div className="space-y-2"><TaskCard task={t} tz={tz} actions={on ? <button className="btn-primary" onClick={() => start(t)}><PlayCircle className="h-4 w-4" />Start task · {countdown(left)} left</button> : undefined} />
      {reason && <p className="rounded-xl bg-bad/10 p-3 text-sm"><b>Rejected:</b> {reason}{t.attempts <= t.max_resubmissions ? ' — you can resubmit before the deadline.' : ' — no resubmissions left.'}</p>}
      {t.status === 'SUBMITTED' && <p className="rounded-xl bg-accent/10 p-3 text-sm">Submitted — waiting for a parent to approve.</p>}</div>
  );
}
export function MyTasks() { const { tasks } = useChild(); return <List title="My tasks" sub="Everything assigned to you that is still open." tasks={tasks.filter((t) => isOpen(t) || t.status === 'SUBMITTED').sort((a, b) => a.deadline_at.localeCompare(b.deadline_at))} empty="You're all caught up 🎉" />; }
export function Upcoming() { const { tasks } = useChild(); const now = useNow(5000); return <List title="Upcoming" tasks={tasks.filter((t) => isOpen(t) && new Date(t.start_at).getTime() > now).reverse()} empty="No upcoming tasks" />; }
export function Current() {
  const { tasks } = useChild(); const now = useNow(1000);
  return <List title="Current task" sub="Tasks you can do right now." tasks={tasks.filter((t) => isActiveNow(t, now))} empty="Nothing to do right now" />;
}
export function ChildFilter() {
  const { filter } = useParams(); const { tasks } = useChild(); const now = useNow(5000);
  const f = filter === 'completed' ? tasks.filter((t) => t.status === 'COMPLETED') : filter === 'missed' ? tasks.filter((t) => t.status === 'MISSED') : tasks.filter((t) => (isOpen(t) && new Date(t.start_at).getTime() <= now) || t.status === 'SUBMITTED');
  return <List title={filter === 'completed' ? 'Completed' : filter === 'missed' ? 'Missed' : 'Pending'} tasks={f} empty="Nothing here" />;
}
export function ChildHistory() { const { tasks } = useChild(); return <List title="Task history" tasks={tasks.filter((t) => !isOpen(t))} empty="No history yet" />; }
export function ChildNotifications() { return (<><PageTitle title="Notifications" /><Card><NotificationList /></Card></>); }

export function Profile() {
  const { profile, reloadProfile, signOut } = useAuth(); const { active, reload } = useRoom(); const { loc } = useChild(); const toast = useToast(); const nav = useNavigate();
  const dir = useQuery(() => directory(active!.room_id), [active!.room_id]); const [name, setName] = useState(profile?.display_name ?? '');
  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => { try { await fn(); toast(ok, 'ok'); after?.(); } catch (e) { toast(friendly(e), 'bad'); } };
  const LS: Record<string, string> = { off: 'Sharing is off.', starting: 'Starting…', live: 'Sharing while this app is open.', denied: 'Location permission was denied. Allow it in your browser settings to share.', unavailable: 'Your position is unavailable right now.', unsupported: 'This browser does not support location.', error: loc.msg ?? 'Could not start sharing.' };
  return (
    <>
      <PageTitle title="Profile" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><h2 className="mb-3 font-display text-lg font-semibold">Me</h2><Field label="Display name"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field><p className="mt-2 text-xs text-mute">{profile?.email}</p>
          <button className="btn-primary mt-3" onClick={() => void run(() => updateProfile(name), 'Saved.', () => void reloadProfile())}>Save</button></Card>
        <Card><h2 className="mb-1 flex items-center gap-2 font-display text-lg font-semibold"><MapPin className="h-5 w-5" />Location sharing</h2>
          <p className="text-sm text-mute">Your parents can see your location <b>only while this app is open and sharing is on</b>. It stops when you close or leave the app, and you can stop it any time. Location history is deleted after 7 days.</p>
          <p className={`mt-2 text-sm ${loc.state === 'denied' || loc.state === 'error' ? 'text-bad' : ''}`}>{LS[loc.state]}</p>
          {!active!.family_rooms.location_enabled ? <p className="mt-2 text-sm text-warn">The room owner turned location sharing off.</p> :
            loc.state === 'live' || loc.state === 'starting' ? <button className="btn-ghost mt-3" onClick={loc.stop}>Stop sharing</button> : <button className="btn-primary mt-3" disabled={loc.state === 'unsupported'} onClick={loc.start}>I agree — start sharing</button>}</Card>
        <Card><h2 className="mb-3 font-display text-lg font-semibold">Room info</h2><p className="text-sm"><b>{active!.family_rooms.name}</b> · timezone {active!.family_rooms.timezone}</p><p className="mt-1 text-xs text-mute">Joined {fmtDateTime(active!.joined_at, active!.family_rooms.timezone)}</p>
          <h3 className="mt-3 text-sm font-semibold">Parents</h3>{dir.loading ? <Spinner /> : <ul className="mt-1 text-sm text-mute">{dir.data?.filter((d) => d.role !== 'child').map((d) => <li key={d.user_id}>{d.display_name}{d.relationship_label ? ` · ${d.relationship_label}` : ''}</li>)}</ul>}
          <div className="mt-3"><ConfirmButton className="btn-ghost text-bad" msg="Leave this room?" onConfirm={() => void run(() => leaveRoom(active!.room_id), 'You left the room.', () => void reload().then(() => nav('/')))}>Leave room</ConfirmButton></div></Card>
        <Card><h2 className="mb-3 font-display text-lg font-semibold">Account</h2><button className="btn-ghost" onClick={() => void signOut()}>Sign out</button>
          <div className="mt-3"><ConfirmButton className="btn-ghost text-bad" msg="Delete account & your proof?" onConfirm={() => void run(() => deleteAccount(), 'Account deleted.', () => void signOut())}>Delete my account</ConfirmButton></div></Card>
      </div>
    </>
  );
}
