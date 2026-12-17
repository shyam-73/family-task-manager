import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import type { TaskStatus } from '../types';

export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-10 text-mute"><Loader2 className="h-5 w-5 animate-spin" /><span className="text-sm">{label}…</span></div>
);
export const ErrorBox = ({ msg, retry }: { msg: string; retry?: () => void }) => (
  <div role="alert" className="glass flex items-start gap-3 p-4 text-sm"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-bad" />
    <div className="flex-1"><p>{msg}</p>{retry && <button className="mt-2 text-accent underline" onClick={retry}>Try again</button>}</div></div>
);
export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <div className="glass p-8 text-center"><h3 className="font-display text-lg font-semibold">{title}</h3>{hint && <p className="mx-auto mt-1 max-w-md text-sm text-mute">{hint}</p>}{action && <div className="mt-4">{action}</div>}</div>
);
export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={`glass p-5 ${className}`}>{children}</section>;
export const PageTitle = ({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="font-display text-2xl font-semibold sm:text-3xl">{title}</h1>{sub && <p className="mt-1 text-sm text-mute">{sub}</p>}</div>{right}</div>
);
export const Field = ({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) => (
  <div><label className="label" htmlFor={htmlFor}>{label}</label>{children}{hint && <p className="mt-1 text-xs text-mute">{hint}</p>}</div>
);

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open, onClose]);
  return (
    <AnimatePresence>{open && (
      <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
        <motion.div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
          className={`glass max-h-[92dvh] w-full overflow-y-auto rounded-b-none p-5 sm:rounded-b-[1.25rem] ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
          initial={{ y: 40, opacity: 0, scale: .98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}>
          <div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">{title}</h2>
            <button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-mute hover:bg-surface"><X className="h-5 w-5" /></button></div>{children}
        </motion.div></motion.div>)}</AnimatePresence>
  );
}

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-warn/15 text-warn', SUBMITTED: 'bg-accent/15 text-accent', COMPLETED: 'bg-ok/15 text-ok',
  REJECTED: 'bg-bad/15 text-bad', MISSED: 'bg-bad/15 text-bad', CANCELLED: 'bg-line/30 text-mute', UPCOMING: 'bg-accent2/15 text-accent2', OVERDUE: 'bg-bad/15 text-bad', ACTIVE: 'bg-ok/15 text-ok',
};
export const Badge = ({ kind, children }: { kind: string; children?: ReactNode }) => <span className={`chip ${STATUS_STYLE[kind] ?? 'bg-line/30 text-mute'}`}>{children ?? kind.toLowerCase()}</span>;
/** Display status derived from server status + clock (the server remains the source of truth for MISSED). */
export function displayStatus(s: TaskStatus, startAt: string, deadlineAt: string, now = Date.now()): string {
  if (s === 'PENDING' || s === 'REJECTED') {
    if (now < new Date(startAt).getTime()) return 'UPCOMING';
    if (now > new Date(deadlineAt).getTime()) return 'OVERDUE';
    return s === 'REJECTED' ? 'REJECTED' : 'ACTIVE';
  }
  return s;
}

export function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const mv = useMotionValue(0); const sp = useSpring(mv, { stiffness: 90, damping: 20 }); const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { mv.set(value); }, [value, mv]);
  useEffect(() => sp.on('change', (v) => { if (ref.current) ref.current.textContent = Math.round(v) + suffix; }), [sp, suffix]);
  return <span ref={ref}>0{suffix}</span>;
}

/** Pointer-driven 3D tilt. Disabled automatically for reduced-motion users (CSS) and touch (no pointermove hover). */
export function TiltCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const r = ref.current.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    ref.current.style.transform = `rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return <div className="tilt-wrap"><div ref={ref} className={`tilt glass ${className}`} onPointerMove={move} onPointerLeave={leave}>{children}</div></div>;
}
export const Stat = ({ label, value, suffix, icon, tone = 'accent' }: { label: string; value: number; suffix?: string; icon?: ReactNode; tone?: 'accent' | 'ok' | 'warn' | 'bad' }) => (
  <TiltCard className="p-4"><div className="flex items-center justify-between text-mute"><span className="text-sm">{label}</span><span className={`text-${tone}`}>{icon}</span></div>
    <div className="mt-2 font-display text-3xl font-semibold"><AnimatedNumber value={value} suffix={suffix} /></div></TiltCard>
);

// ---- toasts ----
interface Toast { id: number; text: string; tone: 'ok' | 'bad' | 'info' }
const T = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);
export const useToast = () => useContext(T);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = (text: string, tone: Toast['tone'] = 'info') => { const id = Date.now() + Math.random(); setItems((l) => [...l, { id, text, tone }]); setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 5000); };
  return <T.Provider value={push}>{children}
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
      <AnimatePresence>{items.map((t) => (
        <motion.div key={t.id} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
          className={`glass pointer-events-auto max-w-md px-4 py-3 text-sm ${t.tone === 'bad' ? 'border-bad/60' : t.tone === 'ok' ? 'border-ok/60' : ''}`}>{t.text}</motion.div>))}</AnimatePresence></div></T.Provider>;
}
export const ConfirmButton = ({ onConfirm, children, className = 'btn-ghost', msg = 'Are you sure?' }: { onConfirm: () => void; children: ReactNode; className?: string; msg?: string }) => {
  const [ask, setAsk] = useState(false);
  return ask ? <span className="inline-flex items-center gap-2 text-sm"><span>{msg}</span><button className="btn-danger !py-1.5" onClick={() => { setAsk(false); onConfirm(); }}>Yes</button><button className="btn-ghost !py-1.5" onClick={() => setAsk(false)}>No</button></span>
    : <button className={className} onClick={() => setAsk(true)}>{children}</button>;
};
