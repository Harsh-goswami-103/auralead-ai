import type { ScopedTx } from '@/server/db/scoped';

export const FIRST_REVIEW_DELAY = 24 * 60 * 60 * 1000;

/**
 * One reminder per successful first touch. The message ID is the stable work key.
 * Resolve the queue on read, including when the browser submits an old decision.
 * No timer or job can send a message from this queue.
 */
export async function dueStaffReviews(db: Pick<ScopedTx, 'message' | 'suppression'>, workspaceId: string, now: Date, id?: string) {
  const items: Array<{ id: string; leadId: string; due: Date }> = [];
  let after: string | undefined;
  while (items.length < 20) {
    const rows = await db.message.findMany({
      where: {
        workspaceId,
        ...(id ? { id } : {}),
        direction: 'OUT',
        channel: 'WHATSAPP',
        staffReviewDueAt: { lte: now },
        status: { in: ['SENT', 'DELIVERED', 'READ'] },
        conversation: { closedAt: null, humanTakeover: false, unansweredOutboundCount: 1, lead: { salesStage: 'CONTACTED', mergedIntoLeadId: null, handedOverAt: null } },
      },
      select: {
        id: true,
        staffReviewDueAt: true,
        staffReviewMode: true,
        staffReviewStage: true,
        conversation: { select: { modeVersion: true, contactKey: true, leadId: true, lastInboundProviderAt: true, lead: { select: { stageVersion: true } } } },
      },
      orderBy: [{ staffReviewDueAt: 'asc' }, { id: 'asc' }],
      take: 50,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    if (!rows.length) break;
    const stops = await db.suppression.findMany({
      where: { workspaceId, channel: 'WHATSAPP', contactKey: { in: rows.map((r) => r.conversation.contactKey) } },
      select: { contactKey: true, clearedAt: true },
    });
    for (const row of rows) {
      const c = row.conversation;
      if (!row.staffReviewDueAt || c.modeVersion !== row.staffReviewMode || c.lead.stageVersion !== row.staffReviewStage) continue;
      const sentAt = row.staffReviewDueAt.getTime() - FIRST_REVIEW_DELAY;
      if (c.lastInboundProviderAt && c.lastInboundProviderAt.getTime() >= sentAt) continue;
      if (stops.some((s) => s.contactKey === c.contactKey && (!s.clearedAt || s.clearedAt.getTime() >= sentAt))) continue;
      items.push({ id: row.id, leadId: c.leadId, due: row.staffReviewDueAt });
      if (items.length === 20) break;
    }
    if (rows.length < 50) break;
    after = rows.at(-1)?.id;
  }
  return items;
}
