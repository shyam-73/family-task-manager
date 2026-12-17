import { Bell, CalendarClock, CheckCircle2, ClipboardList, History as HistoryIcon, Hourglass, MapPin, PlayCircle, User, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRoom } from '../auth/RoomProvider';
import ProofCapture from '../components/ProofCapture';
import { useNotifications } from '../components/Notifications';
import { audioReady, startAlarm, stopAlarm, unlockAudio } from '../lib/alarm';
import { showBrowserNotification } from '../lib/browserNotify';
import { countdown, fmtTime } from '../lib/time';
import { useLocationSharing } from '../hooks/useLocationSharing';
import { useNow, useQuery } from '../hooks/useQuery';
import { listTasks } from '../services/tasks';
import type { Task } from '../types';
import Shell from './Shell';
import { Modal } from '../components/ui';

interface ChildCtx { tasks: Task[]; loading: boolean; error: string | null; reload: () => void; start: (t: Task) => void; loc: ReturnType<typeof useLocationSharing> }
const C = createContext<ChildCtx>(null as unknown as ChildCtx);
export const useChild = () => useContext(C);
export const isOpen = (t: Task) => t.status === 'PENDING' || t.status === 'REJECTED';
export const isActiveNow = (t: Task, now: number) => isOpen(t) && new Date(t.start_at).getTime() <= now && now <= new Date(t.deadline_at).getTime();

function ChildInner() {
  const { active, tz } = useRoom(); const { items } = useNotifications(); const room = active!.room_id;
  const q = useQuery(() => listTasks(room), [room], { poll: 20000 });
  const loc = useLocationSharing(room, active!.family_rooms.location_enabled);
  const [running, setRunning] = useState<Task | null>(null); const [dismissed, setDismissed] = useState<Set<string>>(new Set()); const [sound, setSound] = useState(audioReady());
  const now = useNow(1000); const tasks = q.data ?? []; const notified = useRef<Set<string>>(new Set());
  const reload = useCallback(() => void q.reload(true), [q]);
  useEffect(() => { void q.reload(true); }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps  (new notification ⇒ refresh tasks)

  const alarm = useMemo(() => (running ? null : tasks.filter((t) => isActiveNow(t, now) && !dismissed.has(t.id)).sort((a, b) => a.start_at.localeCompare(b.start_at))[0] ?? null), [tasks, now, dismissed, running]);
  useEffect(() => {
    if (!alarm) { stopAlarm(); return; }
    if (!notified.current.has(alarm.id)) { notified.current.add(alarm.id); showBrowserNotification(`Time to start: ${alarm.title}`, `Deadline ${fmtTime(alarm.deadline_at, tz)}`, alarm.id); }
    setSound(startAlarm()); return () => stopAlarm();
  }, [alarm?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const nav = useMemo(() => [
    { to: '/c', label: 'My tasks', icon: <ClipboardList className="h-4 w-4" />, end: true }, { to: '/c/upcoming', label: 'Upcoming', icon: <CalendarClock className="h-4 w-4" /> },
    { to: '/c/current', label: 'Current task', icon: <PlayCircle className="h-4 w-4" />, badge: tasks.filter((t) => isActiveNow(t, now)).length || undefined },
    { to: '/c/tasks/completed', label: 'Completed', icon: <CheckCircle2 className="h-4 w-4" /> }, { to: '/c/tasks/pending', label: 'Pending', icon: <Hourglass className="h-4 w-4" /> },
    { to: '/c/tasks/missed', label: 'Missed', icon: <XCircle className="h-4 w-4" /> }, { to: '/c/history', label: 'Task history', icon: <HistoryIcon className="h-4 w-4" /> },
    { to: '/c/notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> }, { to: '/c/profile', label: 'Profile', icon: <User className="h-4 w-4" /> },
  ], [tasks, now]);

  const indicator = (loc.state === 'live' || loc.state === 'starting') && (
    <button onClick={loc.stop} className="chip animate-pulse bg-ok/20 text-ok" title="Tap to stop sharing" aria-label="Location sharing is on. Tap to stop."><MapPin className="h-3.5 w-3.5" />Sharing location · stop</button>);
  return (
    <C.Provider value={{ tasks, loading: q.loading, error: q.error, reload, start: setRunning, loc }}>
      <Shell identity="member" nav={nav} base="/c" extra={indicator} />
      <Modal open={!!alarm} onClose={() => alarm && setDismissed((s) => new Set(s).add(alarm.id))} title="⏰ Time to start your task">
        {alarm && <div className="space-y-4 text-center"><div className="alarm-ring mx-auto grid h-20 w-20 place-items-center rounded-full bg-accent/20 text-3xl">⏰</div>
          <h3 className="font-display text-2xl font-semibold">{alarm.title}</h3>{alarm.description && <p className="text-sm text-mute">{alarm.description}</p>}
          {alarm.instructions && <p className="rounded-xl bg-surface/60 p-3 text-sm">{alarm.instructions}</p>}
          <p className="text-sm text-mute">Deadline {fmtTime(alarm.deadline_at, tz)} · <b className="text-accent">{countdown(new Date(alarm.deadline_at).getTime() - now)}</b> left · needs {alarm.proof_type === 'PHOTO' ? '4 live photos' : 'a video of 10s+'}</p>
          {!sound && <button className="btn-ghost" onClick={() => { unlockAudio(); setSound(startAlarm()); }}>🔔 Enable alarm sound</button>}
          <div className="flex flex-col gap-2 sm:flex-row"><button className="btn-primary flex-1 !py-3 text-base" onClick={() => { stopAlarm(); setRunning(alarm); }}>START TASK</button>
            <button className="btn-ghost" onClick={() => { stopAlarm(); setDismissed((s) => new Set(s).add(alarm.id)); }}>Snooze alarm</button></div></div>}
      </Modal>
      {running && <ProofCapture task={running} onClose={() => { setRunning(null); reload(); }} onSubmitted={reload} />}
    </C.Provider>
  );
}
export default ChildInner;
