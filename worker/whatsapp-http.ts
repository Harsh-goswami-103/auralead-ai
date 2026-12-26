/** Dedicated webhook deployment. The dashboard, demo controls and send APIs are not exposed. */
import { createServer } from 'node:http';

import { Readable } from 'node:stream';
import { GET, POST } from '@/app/api/webhooks/whatsapp/route';
import { getRuntime } from '@/server/boot';
import { buildJobRegistry } from '@/server/jobs/registry';
import { defaultWorkspaceSettings } from '@/server/services/admin/workspace-defaults';
import { startWorkerProcess } from './boot';

const { config, prisma } = getRuntime();
if (config.mode !== 'live' || !config.meta.verifyToken) throw new Error('LIVE mode and a verification token are required');
const phoneNumberId = process.env.WA_TEST_PHONE_ID;
const wabaId = process.env.WA_TEST_ACCOUNT_ID;
if (!config.outboundPaused) throw new Error('The standalone receiver requires OUTBOUND_PAUSED=1');
if (phoneNumberId || wabaId) {
  if (!phoneNumberId || !wabaId || !/^\d{6,24}$/.test(phoneNumberId) || !/^\d{6,24}$/.test(wabaId)) throw new Error('Invalid test account configuration');
  // Never overwrite an existing account or mark credentials verified on the basis of IDs alone.
  await prisma.$transaction(async tx => {
    const slug = 'whatsapp-test';
    const current = await tx.workspace.findUnique({ where: { slug }, include: { integrations: true } });
    if (current) {
      const match = current.integrations.find(i => i.kind === 'WHATSAPP_CLOUD' && i.routingKey === phoneNumberId);
      if (current.mode !== 'LIVE' || !match || (match.config as { wabaId?: string })?.wabaId !== wabaId) throw new Error('Test workspace mismatch');
      return;
    }
    if (await tx.workspace.count()) throw new Error('Use a dedicated empty database for the test receiver');
    const name = 'WhatsApp test';
    await tx.workspace.create({ data: {
      slug, name, mode: 'LIVE', planLabel: 'Test', automationPaused: true,
      settings: { create: defaultWorkspaceSettings({ name }) },
      integrations: { create: { kind: 'WHATSAPP_CLOUD', status: 'CONFIGURED_UNVERIFIED', routingKey: phoneNumberId, config: { phoneNumberId, wabaId } } },
    } });
  });
}
const worker = await startWorkerProcess({ registry: buildJobRegistry() });
const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const target = req.url ?? '';
    const path = target.split('?')[0] ?? '';
    if (path === '/api/health' && req.method === 'GET') {
      await prisma.$queryRaw`SELECT 1`;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', mode: config.mode }));
      return;
    }
    if (path !== '/api/webhooks/whatsapp') return void res.writeHead(404).end();
    const handler = req.method === 'POST' ? POST : req.method === 'GET' ? GET : null;
    if (!handler) return void res.writeHead(405, { Allow: 'GET, POST' }).end();
    if (req.method === 'POST' && !config.meta.appSecret) return void res.writeHead(503, { 'Retry-After': '60' }).end();
    const headers = new Headers();
    for (const name of ['content-length', 'content-type', 'x-hub-signature-256']) {
      const value = req.headers[name];
      if (typeof value === 'string') headers.set(name, value);
    }
    const init: RequestInit & { duplex: 'half' } = { method: req.method, headers, duplex: 'half' };
    if (req.method === 'POST') init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
    const response = await handler(new Request(config.appOrigin + target, init), { params: Promise.resolve({}) });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!res.headersSent) res.writeHead(503);
    res.end();
  }
});
server.listen(Number(process.env.PORT ?? 8080), process.env.WA_BIND_ADDRESS ?? '0.0.0.0');
try {
  await worker.done;
} finally {
  server.close();
  await prisma.$disconnect();
}
