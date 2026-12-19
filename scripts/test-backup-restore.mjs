// Proves the newest backup restores: starts a temporary local Postgres, restores
// into it, compares row counts with the live database, then removes it.
//   node --env-file=.env.local scripts/test-backup-restore.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

const root = join(homedir(), 'shikho-backup');
const bin = (name) => join(root, 'tools', 'pgsql', 'bin', `${name}.exe`);
const dump = join(root, 'backups', readdirSync(join(root, 'backups')).filter((f) => f.endsWith('.dump')).sort().at(-1));
const data = mkdtempSync(join(root, 'restore-test-'));
const port = '54329';
const local = { host: '127.0.0.1', port: Number(port), user: 'postgres' };

execFileSync(bin('initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C'], { stdio: 'pipe' });
execFileSync(bin('pg_ctl'), ['-D', data, '-o', `-p ${port} -h 127.0.0.1`, '-l', join(data, 'server.log'), '-w', 'start'], { stdio: 'ignore' });
let failed = false;
try {
  const setup = new pg.Client({ ...local, database: 'postgres' });
  await setup.connect();
  for (const role of ['anon', 'authenticated', 'service_role', 'authenticator', 'supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin', 'dashboard_user']) {
    await setup.query(`create role ${role}`);
  }
  await setup.query('create database restored');
  await setup.end();

  const db = new pg.Client({ ...local, database: 'restored' });
  await db.connect();
  await db.query('create schema extensions; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions; drop schema public cascade');

  const run = spawnSync(bin('pg_restore'), ['-h', '127.0.0.1', '-p', port, '-U', 'postgres', '-d', 'restored', dump], { encoding: 'utf8' });
  const errors = (run.stderr.match(/^pg_restore: error: .*$/gm) ?? []);
  console.log(`restored ${dump}: ${errors.length} error(s)`);
  errors.slice(0, 15).forEach((e) => console.log('  ' + e));

  const live = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
  await live.connect();
  const { rows: tables } = await live.query("select schemaname s, tablename t from pg_tables where schemaname in ('public','auth','storage')");
  let same = 0;
  for (const { s, t } of tables) {
    const count = `select count(*)::int n from "${s}"."${t}"`;
    const a = (await live.query(count)).rows[0].n;
    const b = await db.query(count).then((r) => r.rows[0].n, () => 'missing');
    if (a === b) same += 1;
    else console.log(`  differs: ${s}.${t} live=${a} restored=${b}`);
    if (b === 'missing' || (a > 0 && b === 0)) failed = true;
  }
  console.log(`${same}/${tables.length} tables have identical row counts`);
  await live.end();
  await db.end();
} finally {
  execFileSync(bin('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(failed ? 'RESTORE TEST FAILED' : 'RESTORE TEST PASSED');
process.exit(failed ? 1 : 0);
