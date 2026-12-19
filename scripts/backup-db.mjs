// Copy of the database to this computer. Run by Windows Task Scheduler on Sunday
// and Thursday: each run downloads ~150 MB, and daily runs would break the
// Supabase free plan's 5 GB monthly egress.
//   node --env-file=.env.local scripts/backup-db.mjs [--force]
// Files go to %USERPROFILE%\shikho-backup\backups (never into git: they hold staff
// data and login hashes). Keeps the last 14 copies plus the first of each month.
// Does NOT include uploaded quiz PDFs (file storage) or secret keys.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = join(homedir(), 'shikho-backup');
const bin = join(root, 'tools', 'pgsql', 'bin');
const out = join(root, 'backups');
const failedNote = join(root, 'LAST-BACKUP-FAILED.txt');
mkdirSync(out, { recursive: true });

const log = (line) => {
  console.log(line);
  appendFileSync(join(root, 'backup.log'), `${new Date().toISOString()} ${line}\n`);
};

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const file = join(out, `shikho-${day}.dump`);
const partial = `${file}.partial`;

try {
  if (existsSync(file) && !process.argv.includes('--force')) {
    log(`already backed up today: ${file}`);
    process.exit(0);
  }
  const url = new URL(process.env.SUPABASE_DB_URL);
  const env = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1) || 'postgres',
    PGSSLMODE: 'require',
  };
  execFileSync(join(bin, 'pg_dump.exe'), ['-Fc', '-n', 'public', '-n', 'auth', '-n', 'storage', '-f', partial], { env, stdio: 'pipe' });
  // A file that pg_restore cannot list is not a backup.
  execFileSync(join(bin, 'pg_restore.exe'), ['-l', partial], { stdio: 'pipe' });
  renameSync(partial, file);
  rmSync(failedNote, { force: true });
  log(`ok: ${file} (${(statSync(file).size / 1048576).toFixed(1)} MB)`);

  const dumps = readdirSync(out).filter((f) => /^shikho-\d{4}-\d{2}-\d{2}\.dump$/.test(f)).sort();
  const firstOfMonth = new Set();
  const seen = new Set();
  for (const f of dumps) {
    const month = f.slice(7, 14);
    if (!seen.has(month)) {
      seen.add(month);
      firstOfMonth.add(f);
    }
  }
  for (const f of dumps.slice(0, -14)) {
    if (!firstOfMonth.has(f)) {
      rmSync(join(out, f));
      log(`removed old copy: ${f}`);
    }
  }
} catch (error) {
  rmSync(partial, { force: true });
  const message = error.stderr?.toString().trim() || error.message;
  log(`FAILED: ${message}`);
  writeFileSync(failedNote, `The database backup failed on ${day}.\n${message}\n`);
  process.exit(1);
}
