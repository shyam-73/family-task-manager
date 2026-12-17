export const REQUIRED_PHOTOS = 4;
export const MIN_VIDEO_SECONDS = 10;
export const MAX_VIDEO_SECONDS = 120;       // recorder stops itself: keeps files small on the free storage tier
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export interface CapturedPhoto { blob: Blob; capturedAt: string }
export function validatePhotoSet(p: CapturedPhoto[]): string | null {
  if (p.length !== REQUIRED_PHOTOS) return `Exactly ${REQUIRED_PHOTOS} photos are required (you have ${p.length}).`;
  if (p.some((x) => !x.blob || x.blob.size === 0)) return 'One of the photos is empty. Retake it.';
  if (p.some((x) => x.blob.size > MAX_PHOTO_BYTES)) return 'A photo is too large. Retake it.';
  if (p.some((x) => x.blob.type !== 'image/jpeg' && x.blob.type !== 'image/webp')) return 'Photos must be JPEG or WebP captures.';
  return null;
}
export function validateVideo(durationSeconds: number, size: number, mime: string): string | null {
  if (!(durationSeconds >= MIN_VIDEO_SECONDS)) return `The video must be at least ${MIN_VIDEO_SECONDS} seconds long.`;
  if (size < 20_000) return 'The recording looks empty. Please record again.';
  if (size > MAX_VIDEO_BYTES) return 'The video is too large. Record a shorter clip.';
  if (!/^video\/(webm|mp4)/.test(mime)) return 'Unsupported video format.';
  return null;
}
export const isValidEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) return 'Mix upper-case, lower-case and a number.';
  return null;
}
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isInviteCode = (s: string) => /^[A-HJKMNP-Z2-9]{10}$/.test(normalizeCode(s));
export const formatCode = (c: string) => `${c.slice(0, 5)}-${c.slice(5)}`;
