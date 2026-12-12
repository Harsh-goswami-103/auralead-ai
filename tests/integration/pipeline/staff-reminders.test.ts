import { it, expect } from 'vitest';
import { actOnReview, listReviewWork } from '@/server/services/leads/review-work';
import { createPipelineHarness, firstTouchTemplate, ingestSheetsLead, setAutoSend, WS_A } from './support';
import { savePipelineConfig } from '@/server/services/pipeline/config';
import { PIPELINE_V1 } from '../../../prisma/seed/fixtures/configs';

it('creates one staff reminder at 24 hours and rechecks the conversation, sales state and suppression before showing or closing it', async () => {
  const h = await createPipelineHarness('staff-reminder');
  try {
    await firstTouchTemplate(h.db, WS_A);
    await setAutoSend(h.db, WS_A, true);
    const owner = await h.owner();
    await savePipelineConfig(owner, { graph: PIPELINE_V1, approvalMode: 'POLICY_AUTO', expectedVersion: 1 });
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      const { leadId } = await ingestSheetsLead(h, 'review-' + i, '+91 98555 3122' + i);
      await h.drain();
      ids.push(leadId);
    }
    const list = async () => (await listReviewWork(owner)).filter((item) => item.kind === 'reminder');
    expect(h.outbox('whatsapp')).toHaveLength(7);
    expect(await h.db.message.count({ where: { workspaceId: WS_A, staffReviewDueAt: { not: null } } })).toBe(7);
    h.clock.advance(86_399_999);
    expect(await list()).toHaveLength(0);
    h.clock.advance(1);
    const all = await list();
    expect(all).toHaveLength(7);
    const action = (index: number) => ({ kind: 'reminder', action: 'REVIEWED', version: 0, id: all.find((r) => r.leads[0]?.id === ids[index])!.id }) as const;
    await h.db.conversation.updateMany({ where: { leadId: ids[0]! }, data: { humanTakeover: true } });
    await h.db.conversation.updateMany({ where: { leadId: ids[1]! }, data: { lastInboundProviderAt: h.clock.now(), unansweredOutboundCount: 0 } });
    await h.db.lead.update({ where: { id: ids[2]! }, data: { handedOverAt: h.clock.now() } });
    await h.db.lead.update({ where: { id: ids[3]! }, data: { salesStage: 'LOST' } });
    await h.db.lead.update({ where: { id: ids[4]! }, data: { salesStage: 'CONVERTED' } });
    const thread = await h.db.conversation.findFirstOrThrow({ where: { leadId: ids[5]!, channel: 'WHATSAPP' } });
    await h.db.suppression.create({ data: { workspaceId: WS_A, channel: 'WHATSAPP', contactKey: thread.contactKey, reason: 'STOP_KEYWORD', createdAt: h.clock.now() } });
    expect((await list()).map((r) => r.id)).toEqual([action(6).id]);
    await expect(actOnReview(owner, action(5))).rejects.toMatchObject({ status: 404 });
    expect(await actOnReview(owner, action(6))).toMatchObject({ changed: true });
    await expect(actOnReview(owner, action(6))).rejects.toMatchObject({ status: 404 });
    expect(await list()).toHaveLength(0);
    expect(await h.db.auditEvent.count({ where: { workspaceId: WS_A, action: 'lead.follow_up.reviewed' } })).toBe(1);
    await h.drain();
    expect(h.outbox('whatsapp')).toHaveLength(7);
  } finally {
    await h.destroy();
  }
});
