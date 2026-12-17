import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from './AuthProvider';
import { myJoinRequests, myMemberships } from '../services/rooms';
import { refreshRoom } from '../services/tasks';
import type { Membership, MyJoinRequest, PermKey } from '../types';

interface Ctx {
  loading: boolean; memberships: Membership[]; active: Membership | null; requests: MyJoinRequest[];
  setActive: (roomId: string) => void; reload: () => Promise<void>; can: (p: PermKey) => boolean; isChild: boolean; tz: string;
}
const C = createContext<Ctx>(null as unknown as Ctx);
export const useRoom = () => useContext(C);
const KEY = 'fr.activeRoom';   // UI convenience only (which room tab was last open) — not a security control

export function RoomProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [memberships, setM] = useState<Membership[]>([]); const [requests, setR] = useState<MyJoinRequest[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => { try { return localStorage.getItem(KEY); } catch { return null; } });
  const [loading, setLoading] = useState(true);
  const uid = session?.user.id;

  const reload = useCallback(async () => {
    if (!uid) { setM([]); setR([]); setLoading(false); return; }
    try { const [m, r] = await Promise.all([myMemberships(uid), myJoinRequests()]); setM(m); setR(r); } finally { setLoading(false); }
  }, [uid]);
  useEffect(() => { setLoading(true); void reload(); }, [reload]);
  // While waiting for approval, poll so the child lands in the dashboard as soon as the parent approves.
  useEffect(() => {
    if (!requests.some((r) => r.status === 'pending')) return;
    const t = setInterval(() => void reload(), 8000); return () => clearInterval(t);
  }, [requests, reload]);

  const active = memberships.find((m) => m.room_id === activeId) ?? memberships[0] ?? null;
  // Evaluate missed tasks/reminders on the server while the app is open (server-time based, idempotent).
  useEffect(() => {
    if (!active) return; const run = () => void refreshRoom(active.room_id).catch(() => undefined);
    run(); const t = setInterval(run, 30000); return () => clearInterval(t);
  }, [active?.room_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<Ctx>(() => ({
    loading, memberships, active, requests, reload,
    setActive: (id) => { setActiveId(id); try { localStorage.setItem(KEY, id); } catch { /* storage blocked */ } },
    can: (p) => !!active && (active.role === 'owner' || (p === 'manage_members' ? active.can_manage_members : p === 'approve_joins' ? active.can_approve_joins
      : p === 'manage_tasks' ? active.can_manage_tasks : p === 'review' ? active.can_review_submissions : active.can_view_location)),
    isChild: active?.role === 'child', tz: active?.family_rooms.timezone ?? 'Asia/Kolkata',
  }), [loading, memberships, active, requests, reload]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
