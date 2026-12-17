import { useState } from 'react';

const useHover = () => useState<number | null>(null);
/** Stacked daily bars with hover tooltips (pure SVG — no chart library to ship). */
export function DailyBars({ data }: { data: { day: string; completed: number; missed: number }[] }) {
  const [h, setH] = useHover(); const max = Math.max(1, ...data.map((d) => d.completed + d.missed)); const W = 560, H = 180, bw = W / data.length;
  return (
    <div className="relative"><svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Completed and missed tasks per day, last 14 days">
      {data.map((d, i) => { const hc = (d.completed / max) * H, hm = (d.missed / max) * H; return (
        <g key={d.day} onPointerEnter={() => setH(i)} onPointerLeave={() => setH(null)} opacity={h === null || h === i ? 1 : .5}>
          <rect x={i * bw} y={0} width={bw} height={H + 20} fill="transparent" />
          <rect x={i * bw + 6} y={H - hc - hm} width={bw - 12} height={hm} rx={4} fill="rgb(var(--bad))" />
          <rect x={i * bw + 6} y={H - hc} width={bw - 12} height={hc} rx={4} fill="rgb(var(--ok))" />
          <text x={i * bw + bw / 2} y={H + 16} textAnchor="middle" fontSize="10" fill="rgb(var(--mute))">{d.day.slice(8)}</text></g>); })}
    </svg>
      {h !== null && <div className="glass pointer-events-none absolute right-2 top-0 px-3 py-1.5 text-xs">{data[h].day}: <b className="text-ok">{data[h].completed} done</b>, <b className="text-bad">{data[h].missed} missed</b></div>}
      <div className="mt-1 flex gap-4 text-xs text-mute"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-ok" />Completed</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-bad" />Missed</span></div></div>
  );
}
export function Donut({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const [h, setH] = useHover(); const total = parts.reduce((s, p) => s + p.value, 0) || 1; const R = 54, C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="flex items-center gap-5"><svg viewBox="0 0 140 140" className="h-36 w-36 -rotate-90" role="img" aria-label="Task status breakdown">
      <circle cx="70" cy="70" r={R} fill="none" stroke="rgb(var(--line) / .35)" strokeWidth="16" />
      {parts.map((p, i) => { const len = (p.value / total) * C; const el = (
        <circle key={p.label} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth={h === i ? 20 : 16} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off}
          onPointerEnter={() => setH(i)} onPointerLeave={() => setH(null)} style={{ transition: 'stroke-width .15s' }} />); off += len; return el; })}</svg>
      <ul className="space-y-1 text-sm">{parts.map((p, i) => <li key={p.label} className={h === i ? 'font-semibold' : ''}><i className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.label}: {p.value}</li>)}</ul></div>
  );
}
export function HBars({ rows }: { rows: { name: string; completed: number; missed: number; open: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.completed + r.missed + r.open));
  return <ul className="space-y-3">{rows.map((r) => (
    <li key={r.name}><div className="mb-1 flex justify-between text-sm"><span>{r.name}</span><span className="text-mute">{r.completed} done · {r.open} open · {r.missed} missed</span></div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-line/30" style={{ width: '100%' }}>
        <div style={{ width: `${(r.completed / max) * 100}%` }} className="bg-ok" /><div style={{ width: `${(r.open / max) * 100}%` }} className="bg-accent" /><div style={{ width: `${(r.missed / max) * 100}%` }} className="bg-bad" /></div></li>))}</ul>;
}
