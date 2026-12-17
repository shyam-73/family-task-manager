import { Check, Copy, KeyRound, LogOut, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useRoom } from '../auth/RoomProvider';
import { ThemeToggle } from '../components/theme';
import { Field, useToast } from '../components/ui';
import { friendly } from '../lib/errors';
import { formatCode, isInviteCode, normalizeCode } from '../lib/validators';
import { timezones } from '../lib/time';
import { cancelJoinRequest, createRoom, requestJoin } from '../services/rooms';

function Wrap({ children, title, sub }: { children: React.ReactNode; title: string; sub: string }) {
  const { signOut, profile } = useAuth();
  return (
    <div className="mx-auto grid min-h-dvh max-w-3xl content-center gap-4 p-4">
      <div className="flex items-center justify-between"><span className="text-sm text-mute">Signed in as {profile?.display_name} ({profile?.account_type})</span>
        <span className="flex gap-2"><ThemeToggle /><button className="btn-ghost !p-2.5" aria-label="Sign out" onClick={() => void signOut()}><LogOut className="h-4 w-4" /></button></span></div>
      <div><h1 className="font-display text-3xl font-semibold">{title}</h1><p className="mt-1 text-mute">{sub}</p></div>{children}
    </div>
  );
}

export function JoinForm({ onDone }: { onDone?: () => void }) {
  const { reload } = useRoom(); const toast = useToast(); const [code, setCode] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!isInviteCode(code)) return setErr('Invite codes have 10 letters/numbers, like K7M2P-9XQ4R.');
    setBusy(true);
    try {
      const r = await requestJoin(normalizeCode(code));
      if (!r.ok) throw new Error(r.error ?? 'invalid_or_expired');
      toast(`Request sent to “${r.room_name}”.`, 'ok'); await reload(); onDone?.();
    } catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={go} className="glass space-y-4 p-5">
      <Field label="Room invite code" hint="Ask a parent in the room for the code. They must approve your request before you can join."><input className="input font-mono text-lg uppercase tracking-widest" autoComplete="off" spellCheck={false} maxLength={12} placeholder="XXXXX-XXXXX" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}<button className="btn-primary" disabled={busy}><KeyRound className="h-4 w-4" />{busy ? 'Sending…' : 'Send join request'}</button>
    </form>
  );
}

export function CreateRoomForm() {
  const { reload, setActive } = useRoom(); const toast = useToast(); const nav = useNavigate();
  const [name, setName] = useState(''); const [tz, setTz] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [made, setMade] = useState<{ id: string; code: string } | null>(null); const [copied, setCopied] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); if (!name.trim()) return setErr('Give your room a name.'); setBusy(true);
    try { const r = await createRoom(name, tz); setMade({ id: r.room_id, code: r.code }); } catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  };
  if (made) return (
    <div className="glass space-y-4 p-6 text-center"><h2 className="font-display text-xl font-semibold">Room created 🎉</h2>
      <p className="text-sm text-mute">Share this invite code with family members. Anyone who uses it still needs your approval.</p>
      <p className="font-mono text-3xl font-bold tracking-widest text-accent">{formatCode(made.code)}</p>
      <div className="flex justify-center gap-2"><button className="btn-ghost" onClick={() => { void navigator.clipboard?.writeText(formatCode(made.code)); setCopied(true); toast('Code copied.', 'ok'); }}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}Copy</button>
        <button className="btn-primary" onClick={async () => { await reload(); setActive(made.id); nav('/'); }}>Open dashboard</button></div></div>
  );
  return (
    <form onSubmit={go} className="glass space-y-4 p-5"><Field label="Room name"><input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="The Sharma Family" /></Field>
      <Field label="Family timezone" hint="All task dates and times are shown in this timezone."><select className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{timezones().map((z) => <option key={z}>{z}</option>)}</select></Field>
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}<button className="btn-primary" disabled={busy}><Plus className="h-4 w-4" />{busy ? 'Creating…' : 'Create Family Room'}</button></form>
  );
}

export function Onboarding() {
  const { profile } = useAuth(); const { requests, reload } = useRoom(); const toast = useToast(); const [mode, setMode] = useState<'create' | 'join'>(profile?.account_type === 'parent' ? 'create' : 'join');
  const pending = requests.filter((r) => r.status === 'pending'); const rejected = requests.filter((r) => r.status === 'rejected');
  return (
    <Wrap title={profile?.account_type === 'parent' ? 'Set up your family' : 'Join your family room'} sub={profile?.account_type === 'parent' ? 'Create a Family Room, or join one with an invite code.' : 'Enter the invite code a parent shared with you.'}>
      {pending.map((r) => (
        <div key={r.id} className="glass flex flex-wrap items-center justify-between gap-3 border-accent/60 p-5"><div><h2 className="font-display text-lg font-semibold">Waiting for approval</h2>
          <p className="text-sm text-mute">Your request to join “{r.room_name}” is pending. This page updates automatically once a parent approves.</p></div>
          <button className="btn-ghost" onClick={async () => { try { await cancelJoinRequest(r.id); await reload(); } catch (e) { toast(friendly(e), 'bad'); } }}>Cancel request</button></div>))}
      {rejected.slice(0, 1).map((r) => <p key={r.id} className="glass p-4 text-sm text-bad">Your request to “{r.room_name}” was declined. You can try again after 24 hours, or ask the parent to check the code.</p>)}
      {profile?.account_type === 'parent' && <div className="grid grid-cols-2 gap-2">{(['create', 'join'] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={`glass p-3 text-sm font-semibold ${mode === m ? '!border-accent text-accent' : ''}`}>{m === 'create' ? 'Create a room' : 'Join with a code'}</button>)}</div>}
      {mode === 'create' && profile?.account_type === 'parent' ? <CreateRoomForm /> : <JoinForm />}
    </Wrap>
  );
}
