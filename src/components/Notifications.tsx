import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { listNotifications, markRead as markReadSvc } from '../services/notifications';
import type { AppNotification } from '../types';
import { notifyState, requestNotifyPermission, showBrowserNotification, type NotifyState } from '../lib/browserNotify';
import { useToast } from './ui';
import { ago } from '../lib/time';

interface Ctx { items: AppNotification[]; unread: number; markAll: () => Promise<void>; markOne: (id: string) => Promise<void>; reload: () => Promise<void>; perm: NotifyState; askPerm: () => Promise<void> }
const C = createContext<Ctx>(null as unknown as Ctx);
export const useNotifications = () => useContext(C);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth(); const toast = useToast();
  const [items, setItems] = useState<AppNotification[]>([]); const [perm, setPerm] = useState<NotifyState>(notifyState());
  const seen = useRef<Set<string> | null>(null); const uid = session?.user.id;

  const reload = useCallback(async () => {
    if (!uid) return;
    try {
      const list = await listNotifications(); setItems(list);
      if (seen.current === null) seen.current = new Set(list.map((n) => n.id));   // first load: don't re-announce history
      else for (const n of list) if (!seen.current.has(n.id)) { seen.current.add(n.id); toast(n.title); showBrowserNotification(n.title, n.body, n.id); }
    } catch { /* offline: keep the last list */ }
  }, [uid, toast]);

  useEffect(() => {
    if (!uid) { setItems([]); seen.current = null; return; }
    void reload(); const poll = setInterval(() => void reload(), 30000);
    const ch = supabase.channel(`notif-${uid}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, () => void reload()).subscribe();
    return () => { clearInterval(poll); void supabase.removeChannel(ch); };
  }, [uid, reload]);

  const value: Ctx = {
    items, unread: items.filter((i) => !i.read_at).length, reload, perm,
    markAll: async () => { await markReadSvc(null); await reload(); },
    markOne: async (id) => { await markReadSvc([id]); await reload(); },
    askPerm: async () => setPerm(await requestNotifyPermission()),
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}

export function PermissionBanner() {
  const { perm, askPerm } = useNotifications();
  if (perm === 'granted') return null;
  return (
    <div className="glass mb-4 flex flex-wrap items-center gap-3 p-3 text-sm">
      <BellOff className="h-4 w-4 text-warn" />
      <span className="flex-1">{perm === 'unsupported' ? 'This browser does not support system notifications. You will still see in-app alerts while the app is open.'
        : perm === 'denied' ? 'Browser notifications are blocked. Enable them in your browser’s site settings to get alerts. In-app alerts still work.'
        : 'Turn on browser notifications for reminders. They only arrive while this app is open in a tab.'}</span>
      {perm === 'default' && <button className="btn-primary !py-1.5" onClick={() => void askPerm()}>Enable</button>}
    </div>
  );
}

export function NotificationList({ limit }: { limit?: number }) {
  const { items, markOne, markAll } = useNotifications(); const shown = limit ? items.slice(0, limit) : items;
  return (
    <div>
      <div className="mb-2 flex justify-end"><button className="btn-ghost !py-1.5 text-xs" onClick={() => void markAll()}><CheckCheck className="h-4 w-4" />Mark all read</button></div>
      {shown.length === 0 ? <p className="py-6 text-center text-sm text-mute">No notifications yet.</p> : (
        <ul className="divide-y divide-line/30">{shown.map((n) => (
          <li key={n.id} className="flex items-start gap-3 py-3"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-accent'}`} />
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{n.title}</p>{n.body && <p className="text-sm text-mute">{n.body}</p>}<p className="mt-0.5 text-xs text-mute">{ago(n.created_at)}</p></div>
            {!n.read_at && <button className="text-xs text-accent underline" onClick={() => void markOne(n.id)}>Mark read</button>}</li>))}</ul>)}
    </div>
  );
}
export function BellButton({ to }: { to: string }) {
  const { unread } = useNotifications();
  return <a href={to} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="btn-ghost relative !p-2.5"><Bell className="h-4 w-4" />
    {unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}</a>;
}
