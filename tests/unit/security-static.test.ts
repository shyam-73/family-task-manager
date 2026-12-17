import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', 'coverage'].includes(e.name)) continue;
    const p = path.join(dir, e.name); e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
const files = walk(root).filter((f) => !f.endsWith('package-lock.json') && !f.includes(`${path.sep}tests${path.sep}unit${path.sep}security-static`));
const src = files.filter((f) => f.includes(`${path.sep}src${path.sep}`));

describe('static security checks', () => {
  it('there is no gallery / file-upload path anywhere in the client', () => {
    for (const f of src) {
      const t = fs.readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/type=["']file["']/); expect(t, f).not.toMatch(/showOpenFilePicker|capture=["']|accept=["']image|\.files\b/);
    }
  });
  it('the service-role key never appears outside Edge Functions', () => {
    for (const f of files.filter((x) => !x.includes(`${path.sep}supabase${path.sep}functions${path.sep}`) && !x.endsWith('README.md'))) {
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/SERVICE_ROLE_KEY|service_role_key/);
    }
  });
  it('no real secrets / JWTs are committed', () => {
    for (const f of files.filter((x) => !/\.(woff2?|png|ico)$/.test(x))) {
      const t = fs.readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./); expect(t, f).not.toMatch(/sb_secret_[A-Za-z0-9]+/);
    }
    expect(fs.existsSync(path.join(root, '.env'))).toBe(false);
  });
  it('.env is git-ignored and .env.example holds placeholders only', () => {
    expect(fs.readFileSync(path.join(root, '.gitignore'), 'utf8')).toMatch(/^\.env$/m);
    expect(fs.readFileSync(path.join(root, '.env.example'), 'utf8')).toMatch(/YOUR-ANON-PUBLIC-KEY/);
  });
  it('no VITE_ variable exposes a secret', () => {
    for (const f of files) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/VITE_[A-Z_]*(SERVICE|SECRET|PASSWORD)/);
  });
  it('no paid / non-free services are referenced', () => {
    for (const f of src) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/firebase|mapbox|googleapis\.com\/maps|twilio|stripe|sendgrid/i);
  });
  it('proof media is only ever accessed via short-lived signed URLs from a private bucket', () => {
    for (const f of src) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/getPublicUrl/);
    expect(fs.readFileSync(path.join(root, 'supabase/migrations/20260101000003_submissions_storage.sql'), 'utf8')).toMatch(/'proofs', 'proofs', false/);
  });
  it('CSP is declared and forbids inline scripts', () => {
    const h = fs.readFileSync(path.join(root, 'index.html'), 'utf8'); expect(h).toMatch(/Content-Security-Policy/); expect(h).toMatch(/script-src 'self'/); expect(h).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
});
