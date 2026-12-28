/**
 * Single-replica, DEMO-only host. Each browser gets a private copy of the original
 * fixtures, including its own jobs, storage, journal, admin settings and sessions.
 * The cookie is only a lookup key, never a filesystem path or a sign-in credential.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import next from 'next';
import { seedAnchor, seedDemo } from '../prisma/seed/seed';
import { systemClock } from '../src/lib/clock';
import { GUEST_CONTEXT } from '../src/lib/guest-context';
import { createLogger } from '../src/lib/logger';
import { bootFromEnv, type Runtime } from '../src/server/boot';
import { createPrismaClient } from '../src/server/db/client';
import { buildJobRegistry } from '../src/server/jobs/registry';
import { createRateLimiters } from '../src/server/security/rate-limit';
import { guestSection } from '../src/server/services/demo/sections';
import { createWorker } from '../worker/worker';

const { config: base } = bootFromEnv(process.env);
const root = base.paths.dataDir;
if (base.mode !== 'demo' || base.testControl.enabled || process.env.AURALEAD_GUEST_SERVER !== '1' ||
    base.paths.dbFile !== join(root, 'empty.db')) throw new Error('Dedicated demo service required');

const home = new URL(process.env.AURALEAD_GUEST_HOME!);
const scope = new AsyncLocalStorage<Runtime>();
Object.assign(globalThis, { [GUEST_CONTEXT]: scope });
const port = Number(process.env.PORT || 8080);
const app = next({ dev: false, port, hostname: '0.0.0.0' });
const handle = app.getRequestHandler();
const cookie = '__Host-aura-guest';
const logger = createLogger({ level: 'warn', base: { service: 'demo' } });
const sessions = new Map<string, { data: Promise<Guest>; touched: number; pending: number }>();
// Wait for a cookie round-trip before allocating a database or starting a worker.
const openings = new Map<string, number>();
const idleMs = 30 * 60_000;
const maxSessions = 24;
const template = join(root, 'sample.db');

// Refresh dates hourly so the Finder's 24-hour results and active WhatsApp
// conversations still work for new visitors days after a deployment.
async function refreshSample() {
  const temp = join(root, 'building.db');
  await copyFile(base.paths.dbFile, temp);
  const db = createPrismaClient({ url: 'file:' + temp });
  try {
    const now = seedAnchor(base, systemClock);
    await seedDemo(db, { config: base, now });
  } finally {
    await db.$disconnect();
  }
  await rename(temp, template);
}

type Guest = Awaited<ReturnType<typeof openGuest>>;
async function openGuest() {
  const directory = await mkdtemp(join(root, 'session-'));
  try {
    const { config, warnings } = bootFromEnv({ ...process.env, AURALEAD_DATA_DIR: directory, DATABASE_URL: '' });
    await mkdir(config.paths.modeDir);
    await copyFile(template, config.paths.dbFile);
    const prisma = createPrismaClient({ url: config.paths.databaseUrl });
    const runtime: Runtime = { config, warnings, prisma, logger, baseClock: systemClock, limiters: createRateLimiters(systemClock) };
    const worker = createWorker({
      db: prisma, clock: systemClock, registry: buildJobRegistry(), logger, mode: 'demo', version: 'demo',
    });
    const done = scope.run(runtime, () => worker.run());
    void done.catch(() => logger.error('Guest worker stopped unexpectedly'));
    return {
      runtime,
      async close() {
        await worker.stop();
        await done;
        await prisma.$disconnect();
        await rm(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

function expire() {
  for (const [key, deadline] of openings) if (Date.now() > deadline) openings.delete(key);
  for (const [id, session] of sessions) {
    if (!session.pending && Date.now() - session.touched > idleMs) {
      sessions.delete(id);
      void session.data.then(guest => guest.close()).catch(() => logger.warn('Guest cleanup failed'));
    }
  }
}

function redirect(res: ServerResponse, location: string) {
  res.writeHead(303, { location, 'cache-control': 'private, no-store' });
  res.end();
}

async function serve(req: IncomingMessage, res: ServerResponse) {
  const { pathname, searchParams } = new URL(req.url || '/', base.appOrigin);
  if (pathname === '/' || pathname === '/guest' || pathname === '/login') return redirect(res, home.href);
  if (pathname.startsWith('/_next/static/') || pathname === '/favicon.ico' || pathname === '/icon.svg') {
    return handle(req, res);
  }
  if (pathname === '/api/health' && req.method === 'GET') {
    const check = createPrismaClient({ url: 'file:' + template });
    try {
      await check.$queryRaw`SELECT 1`;
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', mode: 'demo' }));
    } finally {
      await check.$disconnect();
    }
    return;
  }
  const id = req.headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith(cookie + '='))?.slice(cookie.length + 1);
  let session = id ? sessions.get(id) : undefined;
  if (!session) {
    if (pathname !== '/api/demo/enter' || req.method !== 'GET') {
      if (!pathname.startsWith('/api/') && req.method === 'GET') return redirect(res, home.href);
      return res.writeHead(401, { 'content-type': 'application/json' }).end('{"message":"Open the guest dashboard to start a new demo."}');
    }
    const section = guestSection(searchParams.get('section'));
    if (!section) return res.writeHead(404).end();
    expire();
    if (sessions.size >= maxSessions) return res.writeHead(503, { 'retry-after': '60' }).end('All demo workspaces are busy. Please try again shortly.');
    if (!id || !openings.delete(id)) {
      if (searchParams.has('opening')) return res.writeHead(400).end('Allow cookies to open your private demo.');
      if (openings.size >= 512) return res.writeHead(429, { 'retry-after': '30' }).end('Please try again shortly.');
      const key = randomBytes(32).toString('base64url');
      openings.set(key, Date.now() + 30_000);
      res.setHeader('set-cookie', cookie + '=' + key + '; Secure; HttpOnly; Path=/; SameSite=Lax');
      return redirect(res, '/api/demo/enter?opening=1&section=' + section.key);
    }
    const data = openGuest();
    session = { data, touched: Date.now(), pending: 0 };
    sessions.set(id, session);
    void data.catch(() => sessions.delete(id));
  }
  session.pending++;
  try {
    const guest = await session.data;
    await scope.run(guest.runtime, () => handle(req, res));
  } finally {
    session.touched = Date.now();
    session.pending--;
  }
}

await refreshSample();
await app.prepare();
setInterval(expire, 60_000).unref();
setInterval(() => void refreshSample().catch(() => logger.warn('Sample refresh failed')), 60 * 60_000).unref();
createServer((req, res) => {
  void serve(req, res).catch(() => {
    logger.error('Could not serve demo request');
    if (!res.headersSent) res.writeHead(503);
    res.end('The sample workspace could not be opened. Please try again.');
  });
}).listen(port, '0.0.0.0', () => console.log('Isolated demo ready on port ' + port));
