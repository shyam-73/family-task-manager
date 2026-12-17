import { supabase } from '../lib/supabase';
import type { Priority, ProofType, RoomStats, Task } from '../types';
import { must, rpc } from './api';

export const listTasks = (room: string) =>
  must<Task[]>(supabase.from('tasks').select('*').eq('room_id', room).order('start_at', { ascending: false }).limit(500));
export interface NewTask {
  room: string; assignedTo: string; title: string; description: string; instructions: string; startAt: string; deadlineAt: string;
  reminderAt: string | null; priority: Priority; proofType: ProofType; maxResubmissions: number;
}
export const createTask = (t: NewTask) => rpc<string>('create_task', {
  p_room: t.room, p_assigned_to: t.assignedTo, p_title: t.title, p_description: t.description, p_instructions: t.instructions,
  p_start_at: t.startAt, p_deadline_at: t.deadlineAt, p_reminder_at: t.reminderAt, p_priority: t.priority,
  p_proof_type: t.proofType, p_max_resubmissions: t.maxResubmissions });
export const updateTask = (id: string, patch: Record<string, unknown>) => rpc('update_task', { p_task: id, p_patch: patch });
export const cancelTask = (id: string) => rpc('cancel_task', { p_task: id });
/** Asks the server to evaluate missed tasks / reminders (idempotent, server-time based). */
export const refreshRoom = (room: string) => rpc<number>('refresh_room', { p_room: room });
export const roomStats = (room: string) => rpc<RoomStats>('room_stats', { p_room: room });
