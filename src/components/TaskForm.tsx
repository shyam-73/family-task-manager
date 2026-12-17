import { useMemo, useState } from 'react';
import { friendly } from '../lib/errors';
import { isoToZonedInputs, zonedToUtcIso } from '../lib/time';
import type { DirectoryEntry, Priority, ProofType, Task } from '../types';
import { Field, useToast } from './ui';
import { createTask, updateTask } from '../services/tasks';

const today = (tz: string) => isoToZonedInputs(new Date().toISOString(), tz);
export default function TaskForm({ roomId, tz, members, task, onDone, onCancel }: { roomId: string; tz: string; members: DirectoryEntry[]; task?: Task; onDone: () => void; onCancel?: () => void }) {
  const toast = useToast(); const t0 = today(tz);
  const init = task ? { s: isoToZonedInputs(task.start_at, tz), d: isoToZonedInputs(task.deadline_at, tz), r: task.reminder_at ? isoToZonedInputs(task.reminder_at, tz) : null } : null;
  const [f, setF] = useState({
    title: task?.title ?? '', description: task?.description ?? '', instructions: task?.instructions ?? '', assignedTo: task?.assigned_to ?? '',
    date: init?.s.date ?? t0.date, start: init?.s.time ?? t0.time, deadlineDate: init?.d.date ?? t0.date, deadline: init?.d.time ?? '',
    reminder: init?.r?.time ?? '', priority: (task?.priority ?? 'medium') as Priority, proof: (task?.proof_type ?? 'PHOTO') as ProofType, retries: String(task?.max_resubmissions ?? 1),
  });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const assignable = useMemo(() => members.filter((m) => m.role === 'child'), [members]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!f.assignedTo) return setErr('Choose who this task is for.');
    if (!f.deadline) return setErr('Set a deadline time.');
    const startAt = zonedToUtcIso(f.date, f.start, tz); const deadlineAt = zonedToUtcIso(f.deadlineDate, f.deadline, tz);
    const reminderAt = f.reminder ? zonedToUtcIso(f.date, f.reminder, tz) : null;
    if (new Date(deadlineAt) <= new Date(startAt)) return setErr('The deadline must be after the start time.');
    if (reminderAt && new Date(reminderAt) >= new Date(deadlineAt)) return setErr('The reminder must be before the deadline.');
    setBusy(true);
    try {
      if (task) await updateTask(task.id, { title: f.title, description: f.description, instructions: f.instructions, assigned_to: f.assignedTo, start_at: startAt, deadline_at: deadlineAt, reminder_at: reminderAt, priority: f.priority, proof_type: f.proof, max_resubmissions: Number(f.retries) });
      else await createTask({ room: roomId, assignedTo: f.assignedTo, title: f.title, description: f.description, instructions: f.instructions, startAt, deadlineAt, reminderAt, priority: f.priority, proofType: f.proof, maxResubmissions: Number(f.retries) });
      toast(task ? 'Task updated.' : 'Task created and assigned.', 'ok'); onDone();
    } catch (e2) { setErr(friendly(e2)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Task name" htmlFor="t-title"><input id="t-title" className="input" required maxLength={120} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Clean your room" /></Field></div>
      <div className="sm:col-span-2"><Field label="Description"><textarea className="input min-h-[70px]" maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
      <Field label="Assign to"><select className="input" required value={f.assignedTo} onChange={(e) => set('assignedTo', e.target.value)}><option value="">Select a member…</option>
        {assignable.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}{m.relationship_label ? ` (${m.relationship_label})` : ''}</option>)}</select></Field>
      <Field label="Priority"><select className="input" value={f.priority} onChange={(e) => set('priority', e.target.value)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
      <Field label={`Task date (${tz})`}><input type="date" required className="input" value={f.date} onChange={(e) => { set('date', e.target.value); if (!task) set('deadlineDate', e.target.value); }} /></Field>
      <Field label="Start time"><input type="time" required className="input" value={f.start} onChange={(e) => set('start', e.target.value)} /></Field>
      <Field label="Deadline date"><input type="date" required className="input" value={f.deadlineDate} onChange={(e) => set('deadlineDate', e.target.value)} /></Field>
      <Field label="Deadline time"><input type="time" required className="input" value={f.deadline} onChange={(e) => set('deadline', e.target.value)} /></Field>
      <Field label="Reminder time (optional)" hint="Same day as the task date."><input type="time" className="input" value={f.reminder} onChange={(e) => set('reminder', e.target.value)} /></Field>
      <Field label="Resubmissions allowed after a rejection"><select className="input" value={f.retries} onChange={(e) => set('retries', e.target.value)}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}</select></Field>
      <div className="sm:col-span-2"><span className="label">Proof required</span>
        <div className="grid grid-cols-2 gap-3">{(['PHOTO', 'VIDEO'] as const).map((p) => (
          <label key={p} className={`glass cursor-pointer p-3 text-sm ${f.proof === p ? '!border-accent' : ''}`}><input type="radio" name="proof" className="mr-2" checked={f.proof === p} onChange={() => set('proof', p)} />
            {p === 'PHOTO' ? 'Exactly 4 live photos' : 'Live video, minimum 10 seconds'}</label>))}</div></div>
      <div className="sm:col-span-2"><Field label="Additional instructions"><textarea className="input min-h-[60px]" maxLength={2000} value={f.instructions} onChange={(e) => set('instructions', e.target.value)} placeholder="Show the bed, floor, desk and wardrobe." /></Field></div>
      {err && <p role="alert" className="text-sm text-bad sm:col-span-2">{err}</p>}
      <div className="flex gap-2 sm:col-span-2"><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : task ? 'Save changes' : 'Create & assign task'}</button>{onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
