import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ADMIN_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres@localhost:54329/postgres';
const DB = 'frtest_' + Date.now();

let admin; export let db;
export async function setup() {
  admin = new pg.Client({ connectionString: ADMIN_URL }); await admin.connect();
  await admin.query(`create database ${DB}`);
  const u = new URL(ADMIN_URL); u.pathname = '/' + DB;
  db = new pg.Client({ connectionString: u.toString() }); await db.connect();
  await db.query(fs.readFileSync(path.join(here, '00_supabase_stub.sql'), 'utf8'));
  const dir = path.join(here, '../../supabase/migrations');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort())
    await db.query(fs.readFileSync(path.join(dir, f), 'utf8'));
}
export async function teardown() {
  await db.end(); await admin.query(`drop database ${DB} with (force)`); await admin.end();
}
/** superuser query (bypasses RLS) */
export const sudo = (sql, params) => db.query(sql, params);

async function run(role, claims, sql, params) {
  await db.query('begin');
  try {
    await db.query(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : '']);
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  } catch (e) { await db.query('rollback'); throw e; }
}
/** run a statement as an authenticated end user (RLS + grants enforced) */
export const as = (uid, sql, params) => run('authenticated', { sub: uid, role: 'authenticated' }, sql, params);
export const asAnon = (sql, params) => run('anon', null, sql, params);
export const asService = (sql, params) => run('service_role', { role: 'service_role' }, sql, params);

export async function mkUser(email, name, type) {
  const r = await db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify({ display_name: name, account_type: type })]);
  return r.rows[0].id;
}
export async function rejects(p, re) {
  try { await p; } catch (e) {
    if (re && !re.test(e.message)) throw new Error(`Expected error ${re}, got: ${e.message}`);
    return e;
  }
  throw new Error(`Expected rejection ${re ?? ''} but the call succeeded`);
}
export const uuid = () => crypto.randomUUID();
