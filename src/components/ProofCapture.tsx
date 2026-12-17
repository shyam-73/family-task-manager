import { AnimatePresence, motion } from 'framer-motion';
import { Camera, CheckCircle2, Circle, RefreshCw, Square, Upload, Video as VideoIcon, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CAMERA_MESSAGES, useCamera } from '../hooks/useCamera';
import { friendly } from '../lib/errors';
import { captureFrame, pickVideoMime, baseMime } from '../lib/media';
import { MAX_VIDEO_SECONDS, MIN_VIDEO_SECONDS, REQUIRED_PHOTOS, validatePhotoSet, validateVideo } from '../lib/validators';
import { beginSubmission, clearDraftFiles, discardSubmission, submitPhotos, submitVideo, uploadProofFile, validateProof } from '../services/proofs';
import type { Task } from '../types';
import { ErrorBox } from './ui';
import { useOnline } from '../hooks/useQuery';

interface Shot { id: string; blob: Blob; url: string; capturedAt: string }
type Phase = 'choose' | 'capture' | 'done';

export default function ProofCapture({ task, onClose, onSubmitted }: { task: Task; onClose: () => void; onSubmitted: () => void }) {
  const [phase, setPhase] = useState<Phase>('choose'); const [sub, setSub] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [progress, setProgress] = useState(0); const [uploading, setUploading] = useState(false);
  const online = useOnline(); const required = task.proof_type;
  const ctx = useCallback((s: string) => ({ room: task.room_id, task: task.id, sub: s }), [task.room_id, task.id]);

  const startCapture = async () => {
    setErr(null);
    try { const id = await beginSubmission(task.id); await clearDraftFiles(ctx(id)).catch(() => undefined); setSub(id); setPhase('capture'); }
    catch (e) { setErr(friendly(e)); }
  };
  const abort = async () => { if (sub && phase !== 'done') await discardSubmission(sub).catch(() => undefined); onClose(); };

  const finish = async (upload: () => Promise<void>) => {
    setUploading(true); setErr(null); setProgress(0);   // capture steps stay mounted (hidden) so nothing captured is lost on failure
    try { await upload(); setPhase('done'); onSubmitted(); } catch (e) { setErr(friendly(e)); } finally { setUploading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-start justify-between gap-3"><div><h2 className="font-display text-xl font-semibold">{task.title}</h2>
          {task.instructions && <p className="text-sm text-mute">{task.instructions}</p>}</div>
          {!uploading && <button aria-label="Close" className="btn-ghost !p-2" onClick={() => void abort()}><X className="h-5 w-5" /></button>}</div>
        {!online && <ErrorBox msg="You are offline. Your captures stay on this screen — reconnect, then submit." />}
        {err && <ErrorBox msg={err} />}

        {phase === 'choose' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {([['PHOTO', 'Photo capture', `Take exactly ${REQUIRED_PHOTOS} live photos`, <Camera key="c" className="h-6 w-6" />], ['VIDEO', 'Video recording', `Record at least ${MIN_VIDEO_SECONDS} seconds live`, <VideoIcon key="v" className="h-6 w-6" />]] as const).map(([k, t, d, i]) => {
              const on = k === required; return (
                <button key={k} disabled={!on} onClick={() => void startCapture()} className={`glass flex flex-col items-start gap-2 p-5 text-left ${on ? 'hover:-translate-y-0.5 !border-accent' : 'opacity-50'}`}>
                  <span className="text-accent">{i}</span><span className="font-display text-lg font-semibold">{t}</span><span className="text-sm text-mute">{d}</span>
                  <span className="chip bg-line/30 text-mute">{on ? 'Required for this task' : 'Not required for this task'}</span></button>); })}
            <p className="text-xs text-mute sm:col-span-2">Only the live camera can be used. Photos or videos from your gallery are not accepted.</p></div>)}

        {phase === 'capture' && sub && <div className={uploading ? 'hidden' : 'contents'}>{required === 'PHOTO'
          ? <PhotoStep onSubmit={(shots) => finish(async () => {
              const bad = validatePhotoSet(shots.map((s) => ({ blob: s.blob, capturedAt: s.capturedAt }))); if (bad) throw new Error(bad);
              const files = []; for (const [i, s] of shots.entries()) { const path = await uploadProofFile(ctx(sub), 'photos', s.blob, s.id); files.push({ path, capturedAt: s.capturedAt, size: s.blob.size }); setProgress((i + 1) / (shots.length + 2)); }
              await validateProof(sub); setProgress(0.9); await submitPhotos(sub, files); })} />
          : <VideoStep onSubmit={(v) => finish(async () => {
              const bad = validateVideo(v.duration, v.blob.size, v.blob.type); if (bad) throw new Error(bad);
              const path = await uploadProofFile(ctx(sub), 'videos', v.blob, v.id); setProgress(0.6); await validateProof(sub); setProgress(0.9);
              await submitVideo(sub, { path, duration: v.duration, startedAt: v.startedAt, endedAt: v.endedAt }); })} />}</div>}

        {uploading && (
          <div className="glass p-8 text-center" role="status"><Upload className="mx-auto h-8 w-8 animate-pulse text-accent" /><p className="mt-3 font-semibold">Uploading securely…</p>
            <div className="mx-auto mt-3 h-2 max-w-xs overflow-hidden rounded-full bg-line/30"><motion.div className="h-full bg-accent" animate={{ width: `${Math.max(8, progress * 100)}%` }} /></div>
            <p className="mt-2 text-xs text-mute">Please keep this page open.</p></div>)}

        {phase === 'done' && (
          <div className="glass p-8 text-center"><CheckCircle2 className="mx-auto h-10 w-10 text-ok" /><h3 className="mt-3 font-display text-xl font-semibold">Submitted!</h3>
            <p className="mt-1 text-sm text-mute">Your parent will review it. Status: submitted — not complete until approved.</p><button className="btn-primary mt-5" onClick={onClose}>Back to my tasks</button></div>)}
      </div>
    </div>
  );
}

function CameraBox({ cam, children }: { cam: ReturnType<typeof useCamera>; children?: React.ReactNode }) {
  return (
    <div className="glass relative overflow-hidden !rounded-2xl">
      <video ref={cam.videoRef} playsInline muted className="aspect-video w-full bg-black object-cover" aria-label="Live camera preview" />
      {!cam.ready && !cam.error && <div className="absolute inset-0 grid place-items-center bg-black/60 text-sm text-white">Starting camera…</div>}
      {cam.error && <div className="absolute inset-0 grid place-items-center bg-black/80 p-4 text-center text-sm text-white"><div><p>{CAMERA_MESSAGES[cam.error]}</p><button className="btn-primary mt-3" onClick={() => void cam.start()}><RefreshCw className="h-4 w-4" />Try again</button></div></div>}
      {children}
    </div>
  );
}

function PhotoStep({ onSubmit }: { onSubmit: (s: Shot[]) => void }) {
  const cam = useCamera(false); const [shots, setShots] = useState<Shot[]>([]); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void cam.start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const snap = async () => {
    if (!cam.videoRef.current || shots.length >= REQUIRED_PHOTOS) return; setBusy(true); setMsg(null);
    try { const blob = await captureFrame(cam.videoRef.current); setShots((p) => [...p, { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), capturedAt: new Date().toISOString() }]); }
    catch (e) { setMsg(friendly(e)); } finally { setBusy(false); }
  };
  const retake = (id: string) => setShots((p) => { const s = p.find((x) => x.id === id); if (s) URL.revokeObjectURL(s.url); return p.filter((x) => x.id !== id); });
  const full = shots.length === REQUIRED_PHOTOS;
  return (
    <>
      <CameraBox cam={cam} />
      <div className="flex items-center gap-3"><button className="btn-primary flex-1" disabled={!cam.ready || busy || full} onClick={() => void snap()}><Camera className="h-4 w-4" />{full ? 'All 4 photos captured' : `Capture photo ${shots.length + 1} of ${REQUIRED_PHOTOS}`}</button></div>
      {msg && <p className="text-sm text-bad">{msg}</p>}
      <div className="grid grid-cols-4 gap-2" aria-label="Captured photos">
        {Array.from({ length: REQUIRED_PHOTOS }, (_, i) => shots[i] ? (
          <div key={shots[i].id} className="glass relative overflow-hidden !rounded-xl"><img src={shots[i].url} alt={`Photo ${i + 1}`} className="aspect-square w-full object-cover" />
            <button className="absolute inset-x-1 bottom-1 rounded-lg bg-black/70 py-1 text-xs text-white" onClick={() => retake(shots[i].id)}>Retake</button></div>
        ) : <div key={i} className="glass grid aspect-square place-items-center !rounded-xl text-mute"><Circle className="h-5 w-5" /></div>)}</div>
      <button className="btn-primary" disabled={!full} onClick={() => onSubmit(shots)}>Submit {shots.length}/{REQUIRED_PHOTOS} photos</button>
      {!full && <p className="text-xs text-mute">Submit unlocks after exactly {REQUIRED_PHOTOS} photos.</p>}
    </>
  );
}

interface Clip { id: string; blob: Blob; url: string; duration: number; startedAt: string; endedAt: string }
function VideoStep({ onSubmit }: { onSubmit: (c: Clip) => void }) {
  const cam = useCamera(true); const [rec, setRec] = useState(false); const [elapsed, setElapsed] = useState(0); const [clip, setClip] = useState<Clip | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const mr = useRef<MediaRecorder | null>(null); const chunks = useRef<Blob[]>([]); const t0 = useRef(0); const startedAt = useRef('');
  const mime = pickVideoMime();
  useEffect(() => { void cam.start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!rec) return; const t = setInterval(() => setElapsed((performance.now() - t0.current) / 1000), 100); return () => clearInterval(t); }, [rec]);
  useEffect(() => { if (rec && elapsed >= MAX_VIDEO_SECONDS) stop(); }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const start = () => {
    const s = cam.streamRef.current; if (!s || !mime) return; setMsg(null); chunks.current = [];
    const r = new MediaRecorder(s, { mimeType: mime, videoBitsPerSecond: 1_200_000 }); mr.current = r;
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.onerror = () => { setRec(false); setMsg('Recording failed. Please try again.'); };
    r.onstop = () => {
      const dur = (performance.now() - t0.current) / 1000; const blob = new Blob(chunks.current, { type: baseMime(mime) });
      setRec(false);
      if (dur < MIN_VIDEO_SECONDS) { setMsg(`That clip was only ${dur.toFixed(1)}s. A minimum of ${MIN_VIDEO_SECONDS}s is required — record again.`); return; }
      setClip({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), duration: Math.floor(dur * 10) / 10, startedAt: startedAt.current, endedAt: new Date().toISOString() });
    };
    startedAt.current = new Date().toISOString(); t0.current = performance.now(); setElapsed(0); r.start(1000); setRec(true);
  };
  const stop = () => { if (mr.current?.state === 'recording') mr.current.stop(); };
  const canStop = elapsed >= MIN_VIDEO_SECONDS;

  if (!mime) return <ErrorBox msg="This browser cannot record video (MediaRecorder is unavailable). Use a recent Chrome, Edge, Firefox or Android browser." />;
  return (
    <>
      {!clip ? (
        <>
          <CameraBox cam={cam}>{rec && <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-sm text-white" role="status"><span className="rec-dot h-2.5 w-2.5 rounded-full bg-bad" />REC {elapsed.toFixed(1)}s</div>}</CameraBox>
          {rec && <div className="h-2 overflow-hidden rounded-full bg-line/30"><div className={`h-full ${canStop ? 'bg-ok' : 'bg-accent'}`} style={{ width: `${Math.min(100, (elapsed / MIN_VIDEO_SECONDS) * 100)}%` }} /></div>}
          {!rec ? <button className="btn-primary" disabled={!cam.ready} onClick={start}><VideoIcon className="h-4 w-4" />Start recording</button>
            : <button className="btn-danger" disabled={!canStop} onClick={stop}><Square className="h-4 w-4" />{canStop ? 'Stop recording' : `Keep recording… ${Math.ceil(MIN_VIDEO_SECONDS - elapsed)}s to unlock stop`}</button>}
          <p className="text-xs text-mute">Minimum {MIN_VIDEO_SECONDS} seconds (stops automatically at {MAX_VIDEO_SECONDS}s).</p>
        </>
      ) : (
        <AnimatePresence><motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3">
          <video src={clip.url} controls playsInline className="aspect-video w-full rounded-2xl bg-black" aria-label="Recorded video preview" />
          <p className="text-sm text-mute">Recorded {clip.duration.toFixed(1)} s · {(clip.blob.size / 1e6).toFixed(1)} MB</p>
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => onSubmit(clip)}>Submit video</button>
            <button className="btn-ghost" onClick={() => { setClip(null); void cam.start(); }}>Record again</button></div></motion.div></AnimatePresence>)}
      {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
    </>
  );
}
