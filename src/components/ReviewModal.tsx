import { useState } from 'react';
import { friendly } from '../lib/errors';
import { reviewSubmission } from '../services/proofs';
import { zonedToUtcIso, isoToZonedInputs } from '../lib/time';
import type { Submission, Task } from '../types';
import ProofViewer from './ProofViewer';
import { Modal, useToast } from './ui';
import { fmtDateTime } from '../lib/time';

export default function ReviewModal({ sub, task, who, tz, canExtend, onClose, onDone }: { sub: Submission | null; task: Task | null; who: string; tz: string; canExtend: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [reason, setReason] = useState(''); const [rejecting, setRejecting] = useState(false); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [ext, setExt] = useState(false); const [d, setD] = useState(''); const [t, setT] = useState('');
  const act = async (decision: 'approve' | 'reject') => {
    if (!sub) return; setBusy(true); setErr(null);
    try {
      const nd = decision === 'reject' && ext && d && t ? zonedToUtcIso(d, t, tz) : null;
      await reviewSubmission(sub.id, decision, decision === 'reject' ? reason : null, nd);
      toast(decision === 'approve' ? 'Approved — task completed.' : 'Rejected. The member was notified.', 'ok'); setReason(''); setRejecting(false); onDone();
    } catch (e) { setErr(friendly(e)); } finally { setBusy(false); }
  };
  const needsSub = sub?.status === 'SUBMITTED';
  return (
    <Modal open={!!sub} onClose={onClose} title={task ? task.title : 'Review proof'} wide>
      {sub && <div className="space-y-4">
        <p className="text-sm text-mute">Submitted by <b className="text-ink">{who}</b>{sub.submitted_at && <> · {fmtDateTime(sub.submitted_at, tz)}</>} · attempt {sub.attempt} · status <b>{sub.status}</b></p>
        <ProofViewer sub={sub} />
        {sub.rejection_reason && <p className="rounded-xl bg-bad/10 p-3 text-sm">Rejection reason: {sub.rejection_reason}</p>}
        {err && <p role="alert" className="text-sm text-bad">{err}</p>}
        {needsSub && (rejecting ? (
          <div className="space-y-3"><label className="label" htmlFor="why">Reason for rejection (required)</label>
            <textarea id="why" className="input min-h-[80px]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            {canExtend && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ext} onChange={(e) => { setExt(e.target.checked); if (e.target.checked && task) { const x = isoToZonedInputs(new Date(Date.now() + 3600e3).toISOString(), tz); setD(x.date); setT(x.time); } }} />Give a new deadline for the resubmission</label>}
            {ext && <div className="grid grid-cols-2 gap-2"><input type="date" className="input" value={d} onChange={(e) => setD(e.target.value)} /><input type="time" className="input" value={t} onChange={(e) => setT(e.target.value)} /></div>}
            <div className="flex gap-2"><button className="btn-danger" disabled={busy || !reason.trim()} onClick={() => void act('reject')}>Confirm rejection</button><button className="btn-ghost" onClick={() => setRejecting(false)}>Back</button></div></div>
        ) : <div className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={() => void act('approve')}>Approve</button><button className="btn-ghost" onClick={() => setRejecting(true)}>Reject…</button></div>)}
      </div>}
    </Modal>
  );
}
