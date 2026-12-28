/** Local supervisor probe. Only counts and time intervals may leave the host. */
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { PrismaClient } from '../src/generated/prisma/client';
import { systemClock, type Clock } from '../src/lib/clock';
import { getConfig } from '../src/lib/config';
import { ensureEnvLoaded } from '../src/lib/env-load';
import { createPrismaClient } from '../src/server/db/client';
import { WORKER_STALE_AFTER_MS } from '../src/server/services/shell/panel-home';

export async function inspectAutomation(db: PrismaClient, clock: Clock, mode: 'demo' | 'live') {
  const now = clock.now();
  const [beat, oldest, ambiguous, failedStages] = await Promise.all([
    db.workerHeartbeat.findFirst({ where: { mode: mode === 'live' ? 'LIVE' : 'DEMO' }, select: { lastBeatAt: true }, orderBy: { lastBeatAt: 'desc' } }),
    db.job.findFirst({ where: { status: 'QUEUED', runAt: { lte: now } }, select: { runAt: true }, orderBy: { runAt: 'asc' } }),
    db.dispatchAttempt.count({ where: { state: 'AMBIGUOUS' } }),
    db.pipelineStageRun.count({ where: { status: 'FAILED', reasonCode: { in: ['STAGE_ERROR', 'RETRIES_EXHAUSTED'] } } }),
  ]);
  const heartbeatAgeMs = beat ? now.getTime() - beat.lastBeatAt.getTime() : null;
  const oldestDueMs = oldest ? now.getTime() - oldest.runAt.getTime() : 0;
  const alerts: string[] = [];
  if (heartbeatAgeMs === null || heartbeatAgeMs > WORKER_STALE_AFTER_MS || heartbeatAgeMs < -WORKER_STALE_AFTER_MS) alerts.push('WORKER_HEARTBEAT');
  if (oldestDueMs >= 300_000) alerts.push('QUEUE_BACKLOG');
  if (ambiguous > 0) alerts.push('DELIVERY_UNKNOWN');
  if (failedStages > 0) alerts.push('PIPELINE_FAILURE');
  return { ok: alerts.length === 0, mode, alerts, heartbeatAgeMs, oldestDueMs, ambiguous, failedStages };
}

async function main() {
  ensureEnvLoaded();
  const config = getConfig();
  if (!existsSync(config.paths.dbFile)) throw new Error('Missing database');
  const db = createPrismaClient({ url: config.paths.databaseUrl });
  try {
    const result = await inspectAutomation(db, systemClock, config.mode);
    const activeAdmins = await db.user.count({ where: { globalRole: 'SUPER_ADMIN', status: 'ACTIVE', isDemo: config.mode === 'demo' } });
    console.log(JSON.stringify({ ...result, activeAdmins }));
    return result.ok ? 0 : 1;
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main().catch(() => {
    console.error(JSON.stringify({ ok: false, alerts: ['PROBE_FAILED'] }));
    return 2;
  });
}
