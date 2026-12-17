// File-signature (magic byte) detection. Pure TypeScript so it is unit-tested with Vitest and reused by Edge Functions.
export type FileKind = 'jpeg' | 'webp' | 'webm' | 'mp4' | null;

const ascii = (b: Uint8Array, from: number, s: string) =>
  s.split('').every((ch, i) => b[from + i] === ch.charCodeAt(0));

export function detectKind(b: Uint8Array): FileKind {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'webp';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (b.length >= 12 && ascii(b, 4, 'ftyp')) return 'mp4';
  return null;
}

export const EXT_TO_KIND: Record<string, FileKind> = { jpg: 'jpeg', webp: 'webp', webm: 'webm', mp4: 'mp4' };
export const MIME_FOR_KIND: Record<string, string> = { jpeg: 'image/jpeg', webp: 'image/webp', webm: 'video/webm', mp4: 'video/mp4' };

export function extOf(path: string): string {
  const m = /\.([a-z0-9]+)$/.exec(path);
  return m ? m[1] : '';
}

export interface ObjectInfo { name: string; size: number; mimetype: string }
export const LIMITS = { photoMax: 5 * 1024 * 1024, videoMax: 50 * 1024 * 1024, videoMin: 20_000 };

/** Pure validation of what a submission folder contains (counts, sizes, MIME, extension). */
export function checkFolder(proof: 'PHOTO' | 'VIDEO', objs: ObjectInfo[]): string | null {
  const need = proof === 'PHOTO' ? 4 : 1;
  if (objs.length !== need) return proof === 'PHOTO' ? 'invalid_photo_count' : 'invalid_video';
  for (const o of objs) {
    const kind = EXT_TO_KIND[extOf(o.name)];
    if (!kind) return 'invalid_file_type';
    if (proof === 'PHOTO' && !(kind === 'jpeg' || kind === 'webp')) return 'invalid_file_type';
    if (proof === 'VIDEO' && !(kind === 'webm' || kind === 'mp4')) return 'invalid_file_type';
    if (o.mimetype !== MIME_FOR_KIND[kind]) return 'invalid_file_type';
    if (proof === 'PHOTO' && (o.size < 1 || o.size > LIMITS.photoMax)) return 'invalid_file_size';
    if (proof === 'VIDEO' && (o.size < LIMITS.videoMin || o.size > LIMITS.videoMax)) return 'invalid_file_size';
  }
  return null;
}
