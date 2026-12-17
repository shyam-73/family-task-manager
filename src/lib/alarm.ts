/** Alarm sound generated with WebAudio (no audio files, no external requests). Browsers only allow sound after a user gesture. */
let ctx: AudioContext | null = null; let timer: number | null = null;
export function unlockAudio() {
  try { ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(); void ctx.resume(); } catch { /* unsupported */ }
}
export const audioReady = () => ctx?.state === 'running';
function beep(freq: number, t0: number, dur: number) {
  if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
export function startAlarm(): boolean {
  if (!ctx || ctx.state !== 'running') return false;
  stopAlarm();
  const ring = () => { const t = ctx!.currentTime; beep(880, t, 0.18); beep(1175, t + 0.24, 0.18); beep(880, t + 0.48, 0.18); beep(1175, t + 0.72, 0.18); };
  ring(); timer = window.setInterval(ring, 1800); return true;
}
export function stopAlarm() { if (timer) { clearInterval(timer); timer = null; } }
