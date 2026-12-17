import { BarChart3, Bell, CheckCircle2, Clock, Eye, History as HistoryIcon, LayoutDashboard, ListChecks, MapPin, PlusCircle, Settings as Cog, UserPlus, Users, XCircle, CalendarClock } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { useRoom } from './auth/RoomProvider';
import { Spinner } from './components/ui';
import { useQuery } from './hooks/useQuery';
import ChildLayout from './layouts/ChildLayout';
import Shell from './layouts/Shell';
import { configured } from './lib/supabase';
import { listJoinRequests } from './services/rooms';
import { ConfigMissing, Forgot, ResetPassword, SignIn, SignUp } from './pages/AuthPages';
import { ChildFilter, ChildHistory, ChildNotifications, Current, MyTasks, Profile, Upcoming } from './pages/ChildPages';
import { Onboarding } from './pages/Onboarding';
import { Analytics, CreateTask, History, JoinRequests, Members, Overview, SubmittedProof, TaskList } from './pages/ParentPages';
import { LocationPage, NotificationsPage, Settings } from './pages/ParentPages2';

function ParentLayout() {
  const { active, can } = useRoom();
  const reqs = useQuery(() => listJoinRequests(active!.room_id), [active!.room_id], { poll: 20000, enabled: can('approve_joins') });
  const I = (c: React.ReactNode) => c;
  const nav = [
    { to: '/p', label: 'Overview', icon: I(<LayoutDashboard className="h-4 w-4" />), end: true },
    { to: '/p/members', label: 'Family members', icon: I(<Users className="h-4 w-4" />) },
    ...(can('approve_joins') ? [{ to: '/p/requests', label: 'Join requests', icon: I(<UserPlus className="h-4 w-4" />), badge: reqs.data?.length || undefined }] : []),
    ...(can('manage_tasks') ? [{ to: '/p/create-task', label: 'Create & assign task', icon: I(<PlusCircle className="h-4 w-4" />) }] : []),
    { to: '/p/tasks/scheduled', label: 'Scheduled tasks', icon: I(<CalendarClock className="h-4 w-4" />) },
    { to: '/p/tasks/completed', label: 'Completed tasks', icon: I(<CheckCircle2 className="h-4 w-4" />) },
    { to: '/p/tasks/pending', label: 'Pending tasks', icon: I(<Clock className="h-4 w-4" />) },
    { to: '/p/tasks/missed', label: 'Missed tasks', icon: I(<XCircle className="h-4 w-4" />) },
    { to: '/p/review', label: 'Submitted proof', icon: I(<Eye className="h-4 w-4" />) },
    { to: '/p/location', label: 'Location', icon: I(<MapPin className="h-4 w-4" />) },
    { to: '/p/notifications', label: 'Notifications', icon: I(<Bell className="h-4 w-4" />) },
    { to: '/p/history', label: 'Task history', icon: I(<HistoryIcon className="h-4 w-4" />) },
    { to: '/p/analytics', label: 'Analytics', icon: I(<BarChart3 className="h-4 w-4" />) },
    { to: '/p/settings', label: 'Settings', icon: I(<Cog className="h-4 w-4" />) },
  ];
  void ListChecks;
  return <Shell identity="parent" nav={nav} base="/p" />;
}

function Home() {
  const { loading: al, session } = useAuth(); const { loading, active } = useRoom();
  if (al || (session && loading)) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  if (!session) return <Navigate to="/signin" replace />;
  if (!active) return <Navigate to="/onboarding" replace />;
  return <Navigate to={active.role === 'child' ? '/c' : '/p'} replace />;
}
function Guard({ role, children }: { role: 'parent' | 'child'; children: React.ReactNode }) {
  const { loading: al, session } = useAuth(); const { loading, active } = useRoom();
  if (al || (session && loading)) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  if (!session) return <Navigate to="/signin" replace />;
  if (!active) return <Navigate to="/onboarding" replace />;
  if ((active.role === 'child') !== (role === 'child')) return <Navigate to="/" replace />;   // UI convenience only — RLS is the real gate
  return <>{children}</>;
}
function Authed({ children }: { children: React.ReactNode }) {
  const { loading, session } = useAuth(); if (loading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  return session ? <>{children}</> : <Navigate to="/signin" replace />;
}
function OnboardGate() { const { active } = useRoom(); return active ? <Navigate to="/" replace /> : <Onboarding />; }

export default function App() {
  const { recovery } = useAuth();
  if (!configured) return <ConfigMissing />;
  if (recovery) return <ResetPassword />;
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/signin" element={<SignIn />} /><Route path="/signup" element={<SignUp />} /><Route path="/forgot" element={<Forgot />} />
      <Route path="/onboarding" element={<Authed><OnboardGate /></Authed>} />
      <Route path="/p" element={<Guard role="parent"><ParentLayout /></Guard>}>
        <Route index element={<Overview />} /><Route path="members" element={<Members />} /><Route path="requests" element={<JoinRequests />} />
        <Route path="create-task" element={<CreateTask />} /><Route path="tasks/:filter" element={<TaskList />} /><Route path="review" element={<SubmittedProof />} />
        <Route path="location" element={<LocationPage />} /><Route path="notifications" element={<NotificationsPage />} />
        <Route path="history" element={<History />} /><Route path="analytics" element={<Analytics />} /><Route path="settings" element={<Settings />} />
      </Route>
      <Route path="/c" element={<Guard role="child"><ChildLayout /></Guard>}>
        <Route index element={<MyTasks />} /><Route path="upcoming" element={<Upcoming />} /><Route path="current" element={<Current />} />
        <Route path="tasks/:filter" element={<ChildFilter />} /><Route path="history" element={<ChildHistory />} />
        <Route path="notifications" element={<ChildNotifications />} /><Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
