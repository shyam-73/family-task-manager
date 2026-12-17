import { MAX_VIDEO_SECONDS } from './validators';

/** Draw the current live-camera frame to a canvas and compress it (keeps storage use small on the free tier). */
export function captureFrame(video: HTMLVideoElement, maxWidth = 1280, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return reject(new Error('The camera is not ready yet.'));
    const scale = Math.min(1, maxWidth / w);
    const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not capture the photo.'))), 'image/jpeg', quality);
  });
}
export function pickVideoMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'])
    if (MediaRecorder.isTypeSupported(m)) return m;
  return null;
}
/** Storage/CHECK constraints use the bare MIME type, so strip codec parameters. */
export const baseMime = (m: string) => m.split(';')[0];
export const extForMime = (m: string) => ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/webm': 'webm', 'video/mp4': 'mp4' }[baseMime(m)] ?? 'bin');
export { MAX_VIDEO_SECONDS };

export type CameraError = 'denied' | 'unavailable' | 'insecure' | 'unsupported';
export function cameraErrorOf(e: unknown): CameraError {
  const n = (e as { name?: string })?.name ?? '';
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'denied';
  return 'unavailable';
}
export async function openCamera(audio: boolean): Promise<MediaStream> {
  if (!window.isSecureContext) throw Object.assign(new Error('insecure'), { name: 'InsecureContext' });
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'NotSupported' });
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio });
}
export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
