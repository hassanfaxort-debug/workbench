import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';

const RUNTIME_DIR = path.resolve(process.env.BLINKO_RUNTIME_DIR || path.resolve(__dirname, '..'));
const DATA_ROOT = path.resolve(
  process.env.BLINKO_DATA_DIR || path.join(os.homedir(), 'Library/Application Support/BlinkoWorkbench'),
);
const PREFERRED_APP_PORT = Number(process.env.BLINKO_PORT || 11118);
const PREFERRED_PG_PORT = Number(process.env.BLINKO_PG_PORT || 54329);
const PARENT_PID = Number(process.env.BLINKO_PARENT_PID || 0);

const APP_DATA_DIR = path.join(DATA_ROOT, 'data');
const PG_DATA_DIR = path.join(DATA_ROOT, 'pgdata');
const PG_SOCK_DIR = path.join(DATA_ROOT, 'pgsock');
const LOGS_DIR = path.join(DATA_ROOT, 'logs');
const SECRETS_FILE = path.join(DATA_ROOT, 'secrets.json');

const BUN_BIN = path.join(RUNTIME_DIR, 'bin', 'bun');
const PG_DIR = path.join(RUNTIME_DIR, 'postgres');
const PG_BIN = path.join(PG_DIR, 'bin');
const PG_LIB = path.join(PG_DIR, 'lib');
const PG_SHARE = path.join(PG_DIR, 'share', 'postgresql');

let pgStarted = false;
let serverProc: ChildProcess | null = null;
let shuttingDown = false;

function log(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.appendFileSync(path.join(LOGS_DIR, 'launcher.log'), line);
  } catch {}
  process.stderr.write(line);
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

function getFreePort(preferred: number): Promise<number> {
  return new Promise(async (resolve, reject) => {
    if (preferred > 0 && (await isPortAvailable(preferred))) {
      resolve(preferred);
      return;
    }
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error('Failed to allocate port'))));
    });
  });
}

function ensureSecrets(): { nextAuthSecret: string } {
  if (fs.existsSync(SECRETS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf-8'));
      if (typeof parsed?.nextAuthSecret === 'string' && parsed.nextAuthSecret.length >= 16) {
        return { nextAuthSecret: parsed.nextAuthSecret };
      }
    } catch {}
  }
  const secret = crypto.randomBytes(32).toString('base64');
  fs.writeFileSync(SECRETS_FILE, JSON.stringify({ nextAuthSecret: secret }, null, 2), { mode: 0o600 });
  return { nextAuthSecret: secret };
}

function pgEnv(): NodeJS.ProcessEnv {
  const prevDyld = process.env.DYLD_LIBRARY_PATH;
  return {
    ...process.env,
    DYLD_LIBRARY_PATH: prevDyld ? `${PG_LIB}:${prevDyld}` : PG_LIB,
    PGSHARE: PG_SHARE,
  };
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ensurePgStarted(pgPort: number) {
  fs.mkdirSync(PG_DATA_DIR, { recursive: true });
  fs.mkdirSync(PG_SOCK_DIR, { recursive: true });

  const pgVersionFile = path.join(PG_DATA_DIR, 'PG_VERSION');
  if (!fs.existsSync(pgVersionFile)) {
    log('Initializing embedded PostgreSQL data directory...');
    execFileSync(
      path.join(PG_BIN, 'initdb'),
      ['-D', PG_DATA_DIR, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale', '-L', PG_SHARE],
      { env: pgEnv(), stdio: 'pipe' },
    );
  }

  // Clean stale lock/socket if previous instance crashed unexpectedly
  const pidFile = path.join(PG_DATA_DIR, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    try {
      const firstLine = fs.readFileSync(pidFile, 'utf-8').split('\n')[0]?.trim() || '';
      const oldPid = Number(firstLine);
      if (!isPidAlive(oldPid)) {
        log(`Removing stale postmaster.pid (dead pid ${oldPid})`);
        fs.unlinkSync(pidFile);
      }
    } catch {}
  }
  try {
    for (const f of fs.readdirSync(PG_SOCK_DIR)) {
      if (f.startsWith('.s.PGSQL.')) {
        fs.rmSync(path.join(PG_SOCK_DIR, f), { force: true });
      }
    }
  } catch {}

  // Check if pg_ctl status says already running (e.g. from same data dir)
  try {
    execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', PG_DATA_DIR, 'status'], { env: pgEnv(), stdio: 'ignore' });
    log('Embedded PostgreSQL already running; restarting to bind target port cleanly...');
    execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', PG_DATA_DIR, '-m', 'fast', '-w', 'stop'], {
      env: pgEnv(),
      stdio: 'pipe',
    });
  } catch {}

  const pgLog = path.join(LOGS_DIR, 'postgres.log');
  const opts = `-p ${pgPort} -k "${PG_SOCK_DIR}" -h 127.0.0.1`;
  log(`Starting embedded PostgreSQL on 127.0.0.1:${pgPort}...`);
  execFileSync(
    path.join(PG_BIN, 'pg_ctl'),
    ['-D', PG_DATA_DIR, '-l', pgLog, '-o', opts, '-w', '-t', '30', 'start'],
    { env: pgEnv(), stdio: 'pipe' },
  );
  pgStarted = true;
}

async function applyMigrationsAndSeed(dbUrl: string) {
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
        "id" VARCHAR(36) PRIMARY KEY NOT NULL,
        "checksum" VARCHAR(64) NOT NULL,
        "finished_at" TIMESTAMPTZ,
        "migration_name" VARCHAR(255) NOT NULL,
        "logs" TEXT,
        "rolled_back_at" TIMESTAMPTZ,
        "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "applied_steps_count" INTEGER NOT NULL DEFAULT 0
      );
    `);

    const existingRes = await client.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL');
    const applied = new Set<string>(existingRes.rows.map((r: any) => String(r.migration_name)));

    const migrationsDir = path.join(RUNTIME_DIR, 'prisma', 'migrations');
    const folders = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    let appliedNow = 0;
    for (const name of folders) {
      if (applied.has(name)) continue;
      const sqlFile = path.join(migrationsDir, name, 'migration.sql');
      if (!fs.existsSync(sqlFile)) continue;
      const sql = fs.readFileSync(sqlFile, 'utf-8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      log(`Applying migration ${name}...`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "applied_steps_count")
           VALUES ($1, $2, now(), $3, 1)`,
          [crypto.randomUUID(), checksum, name],
        );
        await client.query('COMMIT');
        appliedNow++;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${name} failed: ${(err as Error)?.message || err}`);
      }
    }
    if (appliedNow > 0) {
      log(`Applied ${appliedNow} database migration(s).`);
    }

    // Seed default fonts only if fonts table is empty (fast subsequent boots)
    const fontCountRes = await client.query('SELECT COUNT(*)::int AS cnt FROM "fonts"').catch(() => ({ rows: [{ cnt: 1 }] }));
    if ((fontCountRes.rows[0]?.cnt ?? 0) === 0) {
      log('Seeding default fonts...');
      try {
        execFileSync(
          BUN_BIN,
          [path.join(RUNTIME_DIR, 'prisma', 'seed.ts')],
          {
            cwd: APP_DATA_DIR,
            env: { ...process.env, DATABASE_URL: dbUrl, NODE_ENV: 'production' },
            stdio: 'pipe',
            timeout: 25000,
          },
        );
      } catch (err) {
        log(`Font seed warning (non-fatal): ${(err as Error)?.message}`);
      }
    }
  } finally {
    await client.end();
  }
}

async function waitForHealth(baseUrl: string, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serverProc && serverProc.exitCode !== null) {
      throw new Error(`Backend exited unexpectedly with code ${serverProc.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for Blinko backend /health');
}

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Shutting down Blinko Workbench runtime...');

  if (serverProc && serverProc.exitCode === null) {
    try {
      serverProc.kill('SIGTERM');
    } catch {}
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          if (serverProc && serverProc.exitCode === null) serverProc.kill('SIGKILL');
        } catch {}
        resolve();
      }, 4000);
      serverProc?.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  if (pgStarted) {
    try {
      log('Stopping embedded PostgreSQL...');
      execFileSync(path.join(PG_BIN, 'pg_ctl'), ['-D', PG_DATA_DIR, '-m', 'fast', '-w', '-t', '15', 'stop'], {
        env: pgEnv(),
        stdio: 'pipe',
      });
    } catch (err) {
      log(`pg_ctl stop warning: ${(err as Error)?.message}`);
    }
  }

  process.exit(code);
}

process.on('SIGTERM', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));
if (process.env.BLINKO_WATCH_STDIN === '1') {
  process.stdin.on('end', () => void shutdown(0));
  process.stdin.on('close', () => void shutdown(0));
  process.stdin.resume();
}

if (PARENT_PID > 1) {
  setInterval(() => {
    if (!isPidAlive(PARENT_PID)) {
      log(`Parent PID ${PARENT_PID} exited, terminating...`);
      void shutdown(0);
    }
  }, 400).unref();
}

async function main() {
  fs.mkdirSync(APP_DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(APP_DATA_DIR, '.blinko', 'files'), { recursive: true });
  fs.mkdirSync(path.join(APP_DATA_DIR, '.blinko', 'vector'), { recursive: true });
  fs.mkdirSync(path.join(APP_DATA_DIR, '.blinko', 'pgdump'), { recursive: true });
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  // Ensure new-user onboarding seedfiles exist relative to APP_DATA_DIR (cwd)
  const runtimeSeedFiles = path.join(RUNTIME_DIR, 'prisma', 'seedfiles');
  const dataPrismaDir = path.join(APP_DATA_DIR, 'prisma');
  const dataSeedFiles = path.join(dataPrismaDir, 'seedfiles');
  if (fs.existsSync(runtimeSeedFiles)) {
    fs.mkdirSync(dataPrismaDir, { recursive: true });
    try {
      const st = fs.lstatSync(dataSeedFiles);
      if (st.isSymbolicLink()) fs.unlinkSync(dataSeedFiles);
    } catch {}
    if (!fs.existsSync(dataSeedFiles)) {
      try {
        fs.symlinkSync(runtimeSeedFiles, dataSeedFiles, 'dir');
      } catch {
        fs.cpSync(runtimeSeedFiles, dataSeedFiles, { recursive: true });
      }
    }
  }

  const secrets = ensureSecrets();
  const pgPort = await getFreePort(PREFERRED_PG_PORT);
  const appPort = await getFreePort(PREFERRED_APP_PORT);

  ensurePgStarted(pgPort);
  const dbUrl = `postgresql://postgres@127.0.0.1:${pgPort}/postgres?schema=public`;
  await applyMigrationsAndSeed(dbUrl);

  const baseUrl = `http://127.0.0.1:${appPort}`;
  const serverLogStream = fs.createWriteStream(path.join(LOGS_DIR, 'server.log'), { flags: 'a' });
  const nodeModulesPath = path.join(RUNTIME_DIR, 'node_modules');
  const queryEngineLib = path.join(RUNTIME_DIR, 'dist', 'libquery_engine-darwin-arm64.dylib.node');

  log(`Starting Blinko server on ${baseUrl}...`);
  serverProc = spawn(BUN_BIN, [path.join(RUNTIME_DIR, 'dist', 'index.js')], {
    cwd: APP_DATA_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(appPort),
      DATABASE_URL: dbUrl,
      NEXTAUTH_URL: baseUrl,
      NEXT_PUBLIC_BASE_URL: baseUrl,
      NEXTAUTH_SECRET: secrets.nextAuthSecret,
      NODE_PATH: nodeModulesPath,
      PRISMA_QUERY_ENGINE_LIBRARY: queryEngineLib,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stdout?.pipe(serverLogStream);
  serverProc.stderr?.pipe(serverLogStream);

  await waitForHealth(baseUrl);
  log(`Blinko backend ready at ${baseUrl}`);
  process.stdout.write(`BLINKO_READY ${baseUrl}\n`);
}

main().catch((err) => {
  log(`FATAL: ${(err as Error)?.stack || err}`);
  process.stdout.write(`BLINKO_ERROR ${(err as Error)?.message || String(err)}\n`);
  void shutdown(1);
});
