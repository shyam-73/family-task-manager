import { Camera, Clock, Flag, Video } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import type { Task } from '../types';
import { fmtDateTime } from '../lib/time';
import { Badge, displayStatus } from './ui';
import { useNow } from '../hooks/useQuery';

const PRIO: Record<string, string> = { high: 'text-bad', medium: 'text-warn', low: 'text-ok' };
export default function TaskCard({ task, tz, who, actions, onClick }: { task: Task; tz: string; who?: string; actions?: ReactNode; onClick?: () => void }) {
  const now = useNow(15000); const st = displayStatus(task.status, task.start_at, task.deadline_at, now);
  return (
    <motion.article layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`glass p-4 ${onClick ? 'cursor-pointer transition hover:-translate-y-0.5' : ''}`} onClick={onClick}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h3 className="font-display text-base font-semibold">{task.title}</h3>{who && <p className="text-xs text-mute">Assigned to {who}</p>}</div>
        <Badge kind={st} />
      </div>
      {task.description && <p className="mt-2 line-clamp-2 text-sm text-mute">{task.description}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mute">
        <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{fmtDateTime(task.start_at, tz)} → {fmtDateTime(task.deadline_at, tz)}</span>
        <span className={`inline-flex items-center gap-1 ${PRIO[task.priority]}`}><Flag className="h-3.5 w-3.5" />{task.priority}</span>
        <span className="inline-flex items-center gap-1">{task.proof_type === 'PHOTO' ? <Camera className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}{task.proof_type === 'PHOTO' ? '4 photos' : 'video ≥10s'}</span>
      </div>
      {actions && <div className="mt-3 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>{actions}</div>}
    </motion.article>
  );
}
