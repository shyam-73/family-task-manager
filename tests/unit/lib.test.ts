import { describe, expect, it } from 'vitest';
import { isoToZonedInputs, zonedToUtcIso, countdown } from '../../src/lib/time';
import { formatCode, isInviteCode, MIN_VIDEO_SECONDS, normalizeCode, passwordProblem, validatePhotoSet, validateVideo, isValidEmail } from '../../src/lib/validators';
import { checkFolder, detectKind, extOf } from '../../supabase/functions/_shared/magic';
import { friendly } from '../../src/lib/errors';

const blob = (n: number, type = 'image/jpeg') => new Blob([new Uint8Array(n)], { type });
const shots = (n: number) => Array.from({ length: n }, () => ({ blob: blob(1000), capturedAt: new Date().toISOString() }));

describe('timezone handling (family timezone is authoritative)', () => {
  it('converts 5:00 PM IST to 11:30 UTC', () => expect(zonedToUtcIso('2026-03-01', '17:00', 'Asia/Kolkata')).toBe('2026-03-01T11:30:00.000Z'));
  it('handles DST: New York summer vs winter', () => {
    expect(zonedToUtcIso('2026-07-01', '17:00', 'America/New_York')).toBe('2026-07-01T21:00:00.000Z');
    expect(zonedToUtcIso('2026-12-01', '17:00', 'America/New_York')).toBe('2026-12-01T22:00:00.000Z');
  });
  it('round-trips through the zone', () => {
    const iso = zonedToUtcIso('2026-05-09', '05:10', 'Australia/Sydney');
    expect(isoToZonedInputs(iso, 'Australia/Sydney')).toEqual({ date: '2026-05-09', time: '05:10' });
  });
  it('countdown formatting', () => { expect(countdown(65_000)).toBe('1:05'); expect(countdown(3_720_000)).toBe('1h 02m'); expect(countdown(-5)).toBe('0:00'); });
});

describe('photo proof: exactly four live captures', () => {
  it('rejects 0..3 and 5 photos', () => { for (const n of [0, 1, 2, 3, 5]) expect(validatePhotoSet(shots(n))).toMatch(/Exactly 4/); });
  it('accepts exactly 4', () => expect(validatePhotoSet(shots(4))).toBeNull());
  it('rejects empty, oversized or non-image captures', () => {
    expect(validatePhotoSet([...shots(3), { blob: blob(0), capturedAt: '' }])).toMatch(/empty/);
    expect(validatePhotoSet([...shots(3), { blob: blob(6 * 1024 * 1024), capturedAt: '' }])).toMatch(/too large/);
    expect(validatePhotoSet([...shots(3), { blob: blob(10, 'application/pdf'), capturedAt: '' }])).toMatch(/JPEG/);
  });
});
describe('video proof: minimum ten seconds', () => {
  it('rejects 9.9s, accepts 10s', () => { expect(validateVideo(9.9, 100000, 'video/webm')).toMatch(/at least 10/); expect(validateVideo(MIN_VIDEO_SECONDS, 100000, 'video/webm')).toBeNull(); });
  it('rejects empty, huge and wrong-format files', () => {
    expect(validateVideo(12, 100, 'video/webm')).toMatch(/empty/); expect(validateVideo(12, 60e6, 'video/webm')).toMatch(/too large/); expect(validateVideo(12, 100000, 'image/png')).toMatch(/Unsupported/);
  });
});
describe('invite codes & credentials', () => {
  it('normalises dashes/case and validates the 31-symbol alphabet', () => {
    expect(normalizeCode('k7m2p-9xq4r')).toBe('K7M2P9XQ4R'); expect(isInviteCode('k7m2p-9xq4r')).toBe(true);
    expect(isInviteCode('K7M2P-9XQ4I')).toBe(false); expect(isInviteCode('SHORT')).toBe(false); expect(formatCode('K7M2P9XQ4R')).toBe('K7M2P-9XQ4R');
  });
  it('password policy and email', () => { expect(passwordProblem('short1A')).toBeTruthy(); expect(passwordProblem('alllowercase123')).toBeTruthy(); expect(passwordProblem('GoodPassw0rd!')).toBeNull(); expect(isValidEmail('a@b.co')).toBe(true); expect(isValidEmail('nope')).toBe(false); });
});
describe('server-side file inspection (shared with the validate-proof Edge Function)', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
  const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  it('detects real signatures', () => { expect(detectKind(jpeg)).toBe('jpeg'); expect(detectKind(webp)).toBe('webp'); expect(detectKind(webm)).toBe('webm'); expect(detectKind(mp4)).toBe('mp4'); });
  it('rejects disguised files (exe / html / text named .jpg)', () => {
    expect(detectKind(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]))).toBeNull(); expect(detectKind(new TextEncoder().encode('<html><script>'))).toBeNull(); expect(detectKind(new Uint8Array([]))).toBeNull();
  });
  const o = (n: string, size = 1000, mimetype = 'image/jpeg') => ({ name: n, size, mimetype });
  it('folder rules: exactly 4 photos / exactly 1 video', () => {
    const four = ['a', 'b', 'c', 'd'].map((x) => o(`${x}.jpg`));
    expect(checkFolder('PHOTO', four)).toBeNull(); expect(checkFolder('PHOTO', four.slice(0, 3))).toBe('invalid_photo_count'); expect(checkFolder('PHOTO', [...four, o('e.jpg')])).toBe('invalid_photo_count');
    expect(checkFolder('VIDEO', [o('v.webm', 500000, 'video/webm')])).toBeNull(); expect(checkFolder('VIDEO', [o('v.webm', 500, 'video/webm')])).toBe('invalid_file_size');
    expect(checkFolder('PHOTO', [...four.slice(0, 3), o('x.exe')])).toBe('invalid_file_type'); expect(checkFolder('VIDEO', [o('v.webm', 500000, 'image/jpeg')])).toBe('invalid_file_type');
    expect(extOf('a/b/c.webm')).toBe('webm');
  });
});
describe('friendly errors', () => {
  it('maps server codes to readable messages', () => {
    expect(friendly(new Error('video_too_short'))).toMatch(/10 seconds/); expect(friendly(new Error('forbidden'))).toMatch(/permission/);
    expect(friendly(new TypeError('Failed to fetch'))).toMatch(/offline/); expect(friendly({ message: 'storage_quota_exceeded' })).toMatch(/Storage is full/);
  });
});
