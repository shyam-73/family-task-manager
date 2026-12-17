import { Home, ShieldCheck } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { ThemeToggle } from '../components/theme';
import { Field } from '../components/ui';
import { friendly } from '../lib/errors';
import { isValidEmail, passwordProblem } from '../lib/validators';
import type { AccountType } from '../types';

const Hero = lazy(() => import('../components/HeroScene'));
function Frame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden p-4">
      <Suspense fallback={null}><Hero /></Suspense>
      <div className="absolute right-4 top-4 z-10"><ThemeToggle /></div>
      <div className="glass relative z-10 w-full max-w-md p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-2 font-display text-lg font-semibold"><span className="grid h-9 w-9 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))' }}><Home className="h-4 w-4" /></span>Family Room</div>
        <h1 className="font-display text-2xl font-semibold">{title}</h1><p className="mb-5 mt-1 text-sm text-mute">{sub}</p>{children}
        {foot && <div className="mt-5 text-center text-sm text-mute">{foot}</div>}
        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-mute"><ShieldCheck className="h-3.5 w-3.5" />Individual accounts · private storage · approval-based rooms</p>
      </div>
    </div>
  );
}

export function SignIn() {
  const { signIn } = useAuth(); const nav = useNavigate(); const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [fails, setFails] = useState(0);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); if (!isValidEmail(email)) return setErr('Enter a valid email address.');
    setBusy(true);
    try { await signIn(email, pw); nav('/'); } catch (x) { setFails((n) => n + 1); setErr(friendly(x)); } finally { setBusy(false); }
  };
  return (
    <Frame title="Welcome back" sub="Sign in with your own account." foot={<><Link className="text-accent underline" to="/signup">Create an account</Link> · <Link className="text-accent underline" to="/forgot">Forgot password?</Link></>}>
      <form onSubmit={go} className="space-y-4" noValidate>
        <Field label="Email" htmlFor="e"><input id="e" type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label="Password" htmlFor="p"><input id="p" type="password" autoComplete="current-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} required /></Field>
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        {fails >= 3 && <p className="text-xs text-mute">Several failed attempts. Sign-in is rate-limited by the server; if you forgot your password, use “Forgot password”.</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Frame>
  );
}

export function SignUp() {
  const { signUp } = useAuth(); const [f, setF] = useState({ name: '', email: '', pw: '', type: 'parent' as AccountType });
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false); const nav = useNavigate();
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!f.name.trim()) return setErr('Enter your name.'); if (!isValidEmail(f.email)) return setErr('Enter a valid email address.');
    const pe = passwordProblem(f.pw); if (pe) return setErr(pe);
    setBusy(true);
    try { const r = await signUp(f.email, f.pw, f.name, f.type); if (r.needsVerification) setSent(true); else nav('/'); } catch (x) { setErr(friendly(x)); } finally { setBusy(false); }
  };
  if (sent) return <Frame title="Check your email" sub={`We sent a verification link to ${f.email}. Open it, then sign in.`} foot={<Link className="text-accent underline" to="/signin">Go to sign in</Link>}><p className="text-sm text-mute">Free email delivery is rate-limited, so the message can take a few minutes. Check spam too.</p></Frame>;
  return (
    <Frame title="Create your account" sub="Everyone gets their own login — no shared passwords." foot={<>Already registered? <Link className="text-accent underline" to="/signin">Sign in</Link></>}>
      <form onSubmit={go} className="space-y-4" noValidate>
        <Field label="Your name"><input className="input" autoComplete="name" maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Password" hint="At least 10 characters with upper-case, lower-case and a number."><input className="input" type="password" autoComplete="new-password" value={f.pw} onChange={(e) => setF({ ...f, pw: e.target.value })} /></Field>
        <div><span className="label">I am a…</span><div className="grid grid-cols-2 gap-2">{(['parent', 'child'] as const).map((t) => (
          <label key={t} className={`glass cursor-pointer p-3 text-center text-sm font-semibold capitalize ${f.type === t ? '!border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name="t" checked={f.type === t} onChange={() => setF({ ...f, type: t })} />{t}</label>))}</div>
          <p className="mt-1 text-xs text-mute">Parents can create a Family Room. Children join with an invite code and wait for approval. This choice grants no access by itself.</p></div>
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
    </Frame>
  );
}

export function Forgot() {
  const { resetPassword } = useAuth(); const [email, setEmail] = useState(''); const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => { e.preventDefault(); setErr(null); if (!isValidEmail(email)) return setErr('Enter a valid email address.'); try { await resetPassword(email); setDone(true); } catch (x) { setErr(friendly(x)); } };
  return (
    <Frame title="Reset password" sub="We will email you a secure reset link." foot={<Link className="text-accent underline" to="/signin">Back to sign in</Link>}>
      {done ? <p className="text-sm">If an account exists for {email}, a reset link is on its way.</p> : (
        <form onSubmit={go} className="space-y-4" noValidate><Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {err && <p role="alert" className="text-sm text-bad">{err}</p>}<button className="btn-primary w-full">Send reset link</button></form>)}
    </Frame>
  );
}

export function ResetPassword() {
  const { updatePassword } = useAuth(); const nav = useNavigate(); const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => { e.preventDefault(); const pe = passwordProblem(pw); if (pe) return setErr(pe); try { await updatePassword(pw); nav('/'); } catch (x) { setErr(friendly(x)); } };
  return (
    <Frame title="Choose a new password" sub="You opened a secure recovery link.">
      <form onSubmit={go} className="space-y-4"><Field label="New password"><input className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}<button className="btn-primary w-full">Update password</button></form>
    </Frame>
  );
}
export function ConfigMissing() {
  return (
    <Frame title="Setup needed" sub="This build has no Supabase connection configured.">
      <ol className="list-decimal space-y-2 pl-5 text-sm"><li>Create a free Supabase project.</li><li>Copy <code>.env.example</code> to <code>.env</code> and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.</li><li>Run the SQL files in <code>supabase/migrations</code> (see README).</li><li>Restart <code>npm run dev</code>.</li></ol>
    </Frame>
  );
}
