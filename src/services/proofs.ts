import { supabase } from '../lib/supabase';
import { baseMime, extForMime } from '../lib/media';
import type { Photo, Submission, VideoRow } from '../types';
import { callFunction, must, rpc } from './api';

const BUCKET = 'proofs';
export const beginSubmission = (taskId: string) => rpc<string>('begin_submission', { p_task: taskId });
export const discardSubmission = (id: string) => rpc('discard_submission', { p_submission: id });

export interface UploadedFile { path: string; capturedAt: string; size: number }
const folder = (room: string, task: string, sub: string, kind: 'photos' | 'videos') => `families/${room}/tasks/${task}/submissions/${sub}/${kind}`;

/** Upload one blob to the PRIVATE bucket. File names are random UUIDs (never user-controlled). */
export async function uploadProofFile(ctx: { room: string; task: string; sub: string }, kind: 'photos' | 'videos', blob: Blob, fileId: string): Promise<string> {
  const path = `${folder(ctx.room, ctx.task, ctx.sub, kind)}/${fileId}.${extForMime(blob.type)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: baseMime(blob.type), upsert: false, cacheControl: '0' });
  // A retry after a partial failure re-uses the same file id; "already exists" therefore means the file is already stored.
  if (error && !/already exists|Duplicate/i.test(error.message)) throw new Error(error.message);
  return path;
}
/** Remove any leftover files of a still-open draft (allowed by the storage policy for DRAFT submissions only). */
export async function clearDraftFiles(ctx: { room: string; task: string; sub: string }) {
  for (const kind of ['photos', 'videos'] as const) {
    const dir = folder(ctx.room, ctx.task, ctx.sub, kind);
    const { data } = await supabase.storage.from(BUCKET).list(dir);
    if (data?.length) await supabase.storage.from(BUCKET).remove(data.map((f) => `${dir}/${f.name}`));
  }
}
export const validateProof = (submissionId: string) => callFunction('validate-proof', { submission_id: submissionId });
export const submitPhotos = (sub: string, files: UploadedFile[]) =>
  rpc('submit_task_proof', { p_submission: sub, p_meta: { photos: files.map((f) => ({ path: f.path, captured_at: f.capturedAt, size_bytes: f.size })) } });
export const submitVideo = (sub: string, v: { path: string; duration: number; startedAt: string; endedAt: string }) =>
  rpc('submit_task_proof', { p_submission: sub, p_meta: { video: { path: v.path, duration_seconds: v.duration, recorded_started_at: v.startedAt, recorded_ended_at: v.endedAt } } });
export const reviewSubmission = (sub: string, decision: 'approve' | 'reject', reason: string | null, newDeadline: string | null) =>
  rpc('review_submission', { p_submission: sub, p_decision: decision, p_reason: reason, p_new_deadline: newDeadline });

export const listSubmissions = (room: string, status?: string) => {
  let q = supabase.from('task_submissions').select('*').eq('room_id', room).order('created_at', { ascending: false }).limit(300);
  if (status) q = q.eq('status', status);
  return must<Submission[]>(q);
};
export const submissionsForTask = (task: string) =>
  must<Submission[]>(supabase.from('task_submissions').select('*').eq('task_id', task).order('created_at', { ascending: false }));
export const photosOf = (sub: string) => must<Photo[]>(supabase.from('submission_photos').select('id, submission_id, storage_path, captured_at, size_bytes').eq('submission_id', sub).order('captured_at'));
export const videoOf = async (sub: string) => (await must<VideoRow[]>(supabase.from('submission_videos').select('id, submission_id, storage_path, duration_seconds, size_bytes').eq('submission_id', sub)))[0] ?? null;
/** Short-lived (60 s) signed URL — media is never publicly addressable. */
export async function signedUrl(path: string, seconds = 60): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file.');
  return data.signedUrl;
}
