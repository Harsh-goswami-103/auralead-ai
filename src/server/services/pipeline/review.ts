import type { AppCtx } from '@/server/auth/context';
import { requireCapability, requireWorkspace } from '@/server/auth/guards';

/** A stage run is the durable review item. This also surfaces leads stranded before the upgrade. */
export async function listDraftExceptions(ctx: AppCtx) {
  requireCapability(ctx, 'leads.read');
  const workspaceId = requireWorkspace(ctx);
  const where = {
    workspaceId, stage: 'APPROVAL' as const, status: 'SKIPPED' as const,
    reasonCode: { in: ['NO_SENDABLE_DRAFT', 'NO_DRAFT'] },
    execution: { lead: { salesStage: 'NEW' as const, mergedIntoLeadId: null } },
  };
  const [total, rows] = await Promise.all([
    ctx.db.pipelineStageRun.count({ where }),
    ctx.db.pipelineStageRun.findMany({
      where, orderBy: [{ finishedAt: 'asc' }, { id: 'asc' }], take: 20,
      select: { reasonCode: true, execution: { select: { lead: { select: { id: true, displayName: true } } } } },
    }),
  ]);
  return { total, items: rows.map(({ execution, reasonCode }) => ({ ...execution.lead, reasonCode })) };
}
