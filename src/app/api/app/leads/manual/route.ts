import { NotFoundError } from '@/lib/errors';
import { firstLeadBody } from '@/lib/schemas/registration';
import { ingestBatch } from '@/server/services/leads/ingest';
import { withRoute } from '../../../_lib/with-route';

export const POST = withRoute({
  auth: 'session', roles: ['USER'], capability: 'leads.write', body: firstLeadBody, maxBodyBytes: 4096,
  rateLimit: [{ policy: 'leadImport', key: ({ ctx }) => 'manual:' + ctx.actor?.userId }],
}, async ({ ctx, runtime, body }) => {
  // A stale tab must never write to a different active workspace.
  if (!ctx.workspaceId || !(await ctx.db.workspace.findFirst({ where: { id: ctx.workspaceId, slug: body.workspaceSlug }, select: { id: true } }))) {
    throw new NotFoundError();
  }
  const key = 'manual-' + body.requestKey;
  const batch = await ingestBatch(ctx, {
    source: 'MANUAL', externalBatchId: key, simulated: ctx.mode === 'demo',
    records: [{ externalId: key, fields: { name: body.name, email: body.email || null, phone: body.phone || null } }],
  }, { contactKeyPepper: runtime.config.secrets.suppressionPepper! });
  return { counts: batch.counts };
});
