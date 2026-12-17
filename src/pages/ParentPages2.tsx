import { Copy, MapPin, ShieldAlert } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useRoom } from '../auth/RoomProvider';
import { NotificationList } from '../components/Notifications';
import { Card, ConfirmButton, Empty, ErrorBox, Field, PageTitle, Spinner, useToast } from '../components/ui';
import { useQuery } from '../hooks/useQuery';
import { friendly } from '../lib/errors';
import { ago, fmtDateTime, timezones } from '../lib/time';
import { formatCode } from '../lib/validators';
import * as R from '../services/rooms';
import { roomLocations, trail } from '../services/location';

const MapView = lazy(() => import('../components/MapView'));

export function LocationPage() {
  const { active, can } = useRoom(); const room = active!.room_id; const [sel, setSel] = useState<string | null>(null);
  const q = useQuery(() => roomLocations(room), [room], { poll: 10000, enabled: can('view_location') });
  const tr = useQuery(() => (sel ? trail(room, sel, 120) : Promise.resolve([])), [room, sel], { enabled: can('view_location') });
  if (!can('view_location')) return <Empty title="No location permission" hint="The room owner can grant “View child location” in Members." />;
  const rows = q.data ?? []; const line = (tr.data ?? []).map((p) => [p.lat, p.lng] as [number, number]).reverse();
  return (
    <>
      <PageTitle title="Location" sub="Shown only while a child has the app open and has switched sharing on. There is no background tracking." />
      {!active!.family_rooms.location_enabled && <p className="glass mb-4 p-3 text-sm text-warn">Location sharing is switched off for this room (Settings → Room).</p>}
      {q.error && <ErrorBox msg={q.error} />}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Suspense fallback={<Spinner label="Loading map" />}><MapView rows={rows} selected={sel} trail={line} /></Suspense>
        <div className="space-y-2">{q.loading ? <Spinner /> : !rows.length ? <Empty title="No children yet" /> : rows.map((r) => (
          <button key={r.user_id} onClick={() => setSel(sel === r.user_id ? null : r.user_id)} className={`glass w-full p-3 text-left ${sel === r.user_id ? '!border-accent' : ''}`}>
            <div className="flex items-center justify-between"><b>{r.display_name}</b><span className={`chip ${r.is_live ? 'bg-ok/15 text-ok' : 'bg-line/30 text-mute'}`}>{r.is_live ? '● live' : 'offline'}</span></div>
            <p className="mt-1 flex items-center gap-1 text-xs text-mute"><MapPin className="h-3 w-3" />{r.lat == null ? 'Not shared yet — the child has not enabled sharing.' : `Last updated ${ago(r.recorded_at)}${r.accuracy_m ? ` · ±${Math.round(r.accuracy_m)} m` : ''}`}</p></button>))}
          <p className="text-xs text-mute">Location history is kept for 7 days and then deleted automatically.</p></div>
      </div>
    </>
  );
}

export function NotificationsPage() {
  return (<><PageTitle title="Notifications" /><Card><NotificationList /></Card></>);
}

export function Settings() {
  const { active, reload } = useRoom(); const { profile, session, reloadProfile, signOut } = useAuth(); const toast = useToast(); const nav = useNavigate();
  const room = active!.room_id; const owner = active!.role === 'owner'; const r = active!.family_rooms;
  const canInvite = owner || active!.can_approve_joins; const canAudit = owner || active!.can_manage_members;
  const invite = useQuery(() => R.currentInvite(room), [room], { enabled: canInvite }); const audit = useQuery(() => R.auditLogs(room), [room], { enabled: canAudit });
  const dir = useQuery(() => R.directory(room), [room]);
  const [name, setName] = useState(r.name); const [tz, setTz] = useState(r.timezone); const [ret, setRet] = useState(r.proof_retention_days ? String(r.proof_retention_days) : ''); const [days, setDays] = useState('');
  const [me, setMe] = useState(profile?.display_name ?? '');
  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => { try { await fn(); toast(ok, 'ok'); after?.(); } catch (e) { toast(friendly(e), 'bad'); } };
  const nm = (id: string | null) => dir.data?.find((d) => d.user_id === id)?.display_name ?? (id === session?.user.id ? 'You' : 'Former member');
  const inv = invite.data;
  return (
    <>
      <PageTitle title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        {canInvite && <Card><h2 className="mb-3 font-display text-lg font-semibold">Invite code</h2>{invite.loading ? <Spinner /> : inv && <>
          <p className={`font-mono text-3xl font-bold tracking-widest ${inv.is_active ? 'text-accent' : 'text-mute line-through'}`}>{formatCode(inv.code)}</p>
          <p className="mt-1 text-xs text-mute">{!inv.is_active ? 'Disabled — nobody can use it.' : inv.expires_at ? `Expires ${fmtDateTime(inv.expires_at, r.timezone)}` : 'Does not expire.'} Joining always needs parent approval.</p>
          <div className="mt-3 flex flex-wrap gap-2"><button className="btn-ghost" onClick={() => { void navigator.clipboard?.writeText(formatCode(inv.code)); toast('Copied.', 'ok'); }}><Copy className="h-4 w-4" />Copy</button>
            {owner && <><ConfirmButton msg="Old code stops working. Continue?" onConfirm={() => void run(() => R.rotateInvite(room, days ? Number(days) : null), 'New code generated.', () => void invite.reload())}>Regenerate</ConfirmButton>
              <button className="btn-ghost" onClick={() => void run(() => R.setInviteActive(room, !inv.is_active), inv.is_active ? 'Code disabled.' : 'Code enabled.', () => void invite.reload())}>{inv.is_active ? 'Disable' : 'Enable'}</button></>}</div>
          {owner && <Field label="New code expires after (days, optional)"><input className="input mt-2 !w-40" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} /></Field>}</>}</Card>}
        {owner && <Card><h2 className="mb-3 font-display text-lg font-semibold">Room</h2><div className="space-y-3">
          <Field label="Name"><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Timezone"><select className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{timezones().map((z) => <option key={z}>{z}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.location_enabled} onChange={(e) => void run(() => R.updateRoom(room, { location_enabled: e.target.checked }), 'Saved.', () => void reload())} />Allow children to share location (always opt-in per child)</label>
          <Field label="Delete reviewed proof after (days)" hint="Empty = keep forever. Proof is never deleted automatically unless you set this and enable the optional purge job."><input className="input !w-40" type="number" min={7} max={3650} value={ret} onChange={(e) => setRet(e.target.value)} /></Field>
          <button className="btn-primary" onClick={() => void run(() => R.updateRoom(room, { name, timezone: tz, retention_days: ret ? Number(ret) : null, clearRetention: !ret }), 'Room saved.', () => void reload())}>Save room</button></div></Card>}
        <Card><h2 className="mb-3 font-display text-lg font-semibold">My profile</h2><Field label="Display name"><input className="input" value={me} maxLength={60} onChange={(e) => setMe(e.target.value)} /></Field>
          <p className="mt-2 text-xs text-mute">{profile?.email}</p><button className="btn-primary mt-3" onClick={() => void run(() => R.updateProfile(me), 'Saved.', () => void reloadProfile())}>Save</button></Card>
        <Card><h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold"><ShieldAlert className="h-5 w-5 text-bad" />Danger zone</h2><div className="space-y-3 text-sm">
          {owner ? <div><p className="text-mute">Deleting the room removes all tasks, proof files and location history permanently.</p>
            <ConfirmButton className="btn-danger mt-2" msg="Delete room and all data?" onConfirm={() => void run(() => R.deleteRoom(room), 'Room deleted.', () => { void reload().then(() => nav('/')); })}>Delete room</ConfirmButton></div>
            : <ConfirmButton className="btn-ghost text-bad" msg="Leave this room?" onConfirm={() => void run(() => R.leaveRoom(room), 'You left the room.', () => { void reload().then(() => nav('/')); })}>Leave room</ConfirmButton>}
          <div><p className="text-mute">Delete your account and the proof you submitted. Rooms you own must be transferred or deleted first.</p>
            <ConfirmButton className="btn-ghost mt-2 text-bad" msg="Delete my account permanently?" onConfirm={() => void run(() => R.deleteAccount(), 'Account deleted.', () => void signOut())}>Delete my account</ConfirmButton></div></div></Card>
        {canAudit && <Card className="lg:col-span-2"><h2 className="mb-3 font-display text-lg font-semibold">Audit log</h2>{audit.loading ? <Spinner /> : audit.error ? <ErrorBox msg={audit.error} /> : (
          <div className="max-h-80 overflow-y-auto"><table className="w-full text-left text-sm"><tbody>{audit.data!.map((a) => <tr key={a.id} className="border-t border-line/30"><td className="whitespace-nowrap p-2 text-xs text-mute">{fmtDateTime(a.created_at, r.timezone)}</td><td className="p-2"><b>{nm(a.actor_id)}</b> · {a.action.replace(/_/g, ' ')}{a.target_user ? ` · ${nm(a.target_user)}` : ''}</td></tr>)}</tbody></table></div>)}</Card>}
      </div>
    </>
  );
}
