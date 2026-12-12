import { ConflictError, NotFoundError } from '@/lib/errors';
import type { ReviewAction } from '@/lib/schemas/review-work';
import type { AppCtx } from '@/server/auth/context';
import { hasCapability, requireCapability, requireWorkspace } from '@/server/auth/guards';
import { withTx } from '@/server/db/tx';
import { recordAudit } from '@/server/services/audit/record';
import { dueStaffReviews } from './reminders';
import { HandedOverError } from './handoff-guard';

function candidates(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

const fields = { id: true, assignedTo: true, workVersion: true } as const;

export async function listReviewWork(ctx: AppCtx) {
  requireCapability(ctx, 'leads.read');
  const workspaceId = requireWorkspace(ctx);
  const where = { workspaceId, status: 'OPEN' as const };
  const [reminders, calls, reviews] = await Promise.all([
    dueStaffReviews(ctx.db, workspaceId, ctx.clock.now()),
    ctx.db.callRequest.findMany({ where, select: { ...fields, requestedAt: true, leadId: true }, orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }], take: 20 }),
    ctx.db.mergeReview.findMany({
      where,
      select: { ...fields, createdAt: true, candidateLeadIds: true, sourceRecord: { select: { source: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 20,
    }),
  ]);
  if (!calls.length && !reviews.length && !reminders.length) return [];
  const ids = [...reminders.map((r) => r.leadId), ...calls.map((c) => c.leadId), ...reviews.flatMap((r) => candidates(r.candidateLeadIds))];
  const leads = await ctx.db.lead.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, displayName: true, handedOverAt: true } });
  const byId = new Map(leads.map((l) => [l.id, l]));
  function item(row: { id: string; assignedTo: string | null; workVersion: number }, kind: ReviewAction['kind'], date: Date, links: string[], source: string | null) {
    const linked = links.flatMap((id) => byId.get(id) ?? []);
    const handedOver = ctx.actor?.role === 'EMPLOYEE' && linked.some((l) => l.handedOverAt);
    return {
      id: row.id,
      kind,
      source,
      version: row.workVersion,
      when: date.toISOString(),
      claimed: !!row.assignedTo,
      mine: row.assignedTo === ctx.actor?.userId,
      writable: hasCapability(ctx, 'leads.write') && !handedOver,
      leads: linked.map(({ id, displayName }) => ({ id, displayName })),
    };
  }
  return [
    ...reminders.map((r) => item({ id: r.id, assignedTo: null, workVersion: 0 }, 'reminder', r.due, [r.leadId], null)),
    ...calls.map((c) => item(c, 'callback', c.requestedAt, [c.leadId], null)),
    ...reviews.map((r) => item(r, 'duplicate', r.createdAt, candidates(r.candidateLeadIds), r.sourceRecord.source)),
  ];
}

// Only a person can close an item. A duplicate disposition never merges contacts,
// changes their consent or starts another pipeline.
export async function actOnReview(ctx: AppCtx, input: ReviewAction) {
  requireCapability(ctx, 'leads.write');
  const workspaceId = requireWorkspace(ctx);
  const actor = ctx.actor?.userId;
  if (!actor) throw new NotFoundError();
  const stale = () => new ConflictError({ message: 'Review changed', userMessage: 'This item changed. Refresh to see the latest status.' });
  return withTx(ctx.db, async (tx) => {
    const where = { workspaceId, id: input.id };
    if (input.kind === 'reminder') {
      const [active] = await dueStaffReviews(tx, workspaceId, ctx.clock.now(), input.id);
      if (!active) throw new NotFoundError();
      const result = await tx.message.updateMany({ where: { ...where, staffReviewDueAt: active.due }, data: { staffReviewDueAt: null } });
      if (result.count !== 1) throw stale();
      await recordAudit(tx, ctx, { action: 'lead.follow_up.reviewed', targetType: 'Message', targetId: input.id, summary: { leadId: active.leadId } });
      return { changed: true, version: 1 };
    }
    const row =
      input.kind === 'callback'
        ? await tx.callRequest.findFirst({ where, select: { ...fields, status: true, leadId: true } })
        : await tx.mergeReview.findFirst({ where, select: { ...fields, status: true, candidateLeadIds: true } });
    if (!row) throw new NotFoundError();
    if (row.status !== 'OPEN' || row.workVersion !== input.version) throw stale();
    const ids = 'leadId' in row ? [row.leadId] : candidates(row.candidateLeadIds);
    if (ctx.actor?.role === 'EMPLOYEE' && (await tx.lead.findFirst({ where: { workspaceId, id: { in: ids }, handedOverAt: { not: null } }, select: { id: true } })))
      throw new HandedOverError();
    const claim = input.action === 'CLAIM';
    const release = input.action === 'RELEASE';
    if ((release && row.assignedTo !== actor) || (claim && row.assignedTo === actor) || (!claim && row.assignedTo && row.assignedTo !== actor)) throw stale();
    const check = { ...where, status: 'OPEN' as const, workVersion: input.version };
    const changed = { workVersion: { increment: 1 }, assignedTo: release ? null : actor };
    const now = ctx.clock.now();
    const result =
      input.kind === 'callback'
        ? await tx.callRequest.updateMany({
            where: check,
            data: input.action === 'CLAIM' || input.action === 'RELEASE' ? changed : { ...changed, status: input.action, handledBy: actor, handledAt: now },
          })
        : await tx.mergeReview.updateMany({
            where: check,
            data:
              input.action === 'CLAIM' || input.action === 'RELEASE'
                ? changed
                : { ...changed, status: input.action, resolvedBy: actor, resolvedAt: now, resolution: { decision: input.action } },
          });
    if (result.count !== 1) throw stale();
    await recordAudit(tx, ctx, {
      action: input.kind === 'callback' ? 'call_request.update' : 'lead.merge_review.update',
      targetType: input.kind === 'callback' ? 'CallRequest' : 'MergeReview',
      targetId: input.id,
      summary: { decision: input.action, version: input.version + 1, takeover: claim && !!row.assignedTo },
    });
    return { changed: true, version: input.version + 1 };
  });
}

// A transport replay reuses the original source record. Only a distinct source record
// that matched the stored contact belongs here. An import is not evidence of consent.
export async function recentContactMatches(ctx: AppCtx) {
  requireCapability(ctx, 'leads.read');
  const workspaceId = requireWorkspace(ctx);
  return ctx.db.leadSourceRecord.findMany({
    where: { workspaceId, status: 'DUPLICATE', reasonCode: 'CONTACT_MATCH', leadId: { not: null }, receivedAt: { gte: new Date(ctx.clock.now().getTime() - 7 * 86400000) } },
    select: { id: true, source: true, receivedAt: true, lead: { select: { id: true, displayName: true } } },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    take: 10,
  });
}
