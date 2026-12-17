import { LogOut, Menu, Radio, X, Home } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useRoom } from '../auth/RoomProvider';
import { BellButton, NotificationsProvider, PermissionBanner } from '../components/Notifications';
import { ThemeToggle, useTheme } from '../components/theme';
import { useOnline } from '../hooks/useQuery';

export interface NavItem { to: string; label: string; icon: ReactNode; badge?: number; end?: boolean }

export default function Shell({ identity, nav, base, extra }: { identity: 'parent' | 'member'; nav: NavItem[]; base: string; extra?: ReactNode }) {
  const { setIdentity } = useTheme(); const { profile, signOut } = useAuth(); const { memberships, active, setActive } = useRoom();
  const [open, setOpen] = useState(false); const loc = useLocation(); const nav2 = useNavigate(); const online = useOnline();
  useEffect(() => { setIdentity(identity); }, [identity, setIdentity]);
  useEffect(() => setOpen(false), [loc.pathname]);

  const Links = (
    <nav aria-label="Main" className="flex flex-col gap-1">{nav.map((n) => (
      <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-accent/15 text-accent' : 'text-mute hover:bg-surface/70 hover:text-ink'}`}>
        <span className="h-4 w-4">{n.icon}</span><span className="flex-1">{n.label}</span>
        {!!n.badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{n.badge}</span>}</NavLink>))}</nav>
  );
  return (
    <NotificationsProvider>
      <div className="mx-auto flex min-h-dvh max-w-[1500px]">
        <aside className="glass sticky top-3 m-3 hidden h-[calc(100dvh-1.5rem)] w-64 shrink-0 flex-col p-4 lg:flex">
          <div className="mb-5 flex items-center gap-2 px-2 font-display text-lg font-semibold"><span className="grid h-8 w-8 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))' }}><Home className="h-4 w-4" /></span>Family Room</div>
          <div className="-mx-1 flex-1 overflow-y-auto px-1">{Links}</div>
          <p className="mt-3 truncate px-2 text-xs text-mute">{identity === 'parent' ? 'Parent console' : 'Member space'}</p>
        </aside>
        {open && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
        {open && <aside className="glass fixed inset-y-3 left-3 z-50 w-72 overflow-y-auto p-4 lg:hidden"><button aria-label="Close menu" className="mb-3 ml-auto block p-1" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>{Links}</aside>}
        <div className="min-w-0 flex-1 p-3 lg:pl-0">
          <header className="glass mb-4 flex items-center gap-2 px-3 py-2.5">
            <button aria-label="Open menu" className="btn-ghost !p-2.5 lg:hidden" onClick={() => setOpen(true)}><Menu className="h-4 w-4" /></button>
            <select aria-label="Switch room" className="input !w-auto max-w-[46vw] !py-2 font-semibold" value={active?.room_id} onChange={(e) => { setActive(e.target.value); nav2('/'); }}>
              {memberships.map((m) => <option key={m.room_id} value={m.room_id}>{m.family_rooms.name} · {m.role}</option>)}</select>
            <div className="flex-1" />
            {extra}<span className="hidden text-sm text-mute sm:inline">{profile?.display_name}</span>
            <BellButton to={`#${base}/notifications`} /><ThemeToggle />
            <button className="btn-ghost !p-2.5" aria-label="Sign out" onClick={() => void signOut()}><LogOut className="h-4 w-4" /></button>
          </header>
          {!online && <div role="alert" className="glass mb-4 flex items-center gap-2 border-warn/60 p-3 text-sm"><Radio className="h-4 w-4 text-warn" />You are offline. Changes cannot be saved until the connection returns — nothing you captured is lost while this page stays open.</div>}
          <PermissionBanner />
          <main id="main"><Outlet /></main>
        </div>
      </div>
    </NotificationsProvider>
  );
}
