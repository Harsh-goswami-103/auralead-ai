import { listDraftExceptions } from '@/server/services/pipeline/review';
import { moveLeadStage } from '@/server/services/leads/stage';
import { it, expect } from 'vitest';
import { createPipelineHarness, firstTouchTemplate, ingestSheetsLead, setAutoSend, stageRuns, WS_A, DEPS } from './support';
import { adminCtx } from '../admin/support';
import { retryJob } from '@/server/services/jobs-admin/inspector';
import { savePipelineConfig } from '@/server/services/pipeline/config';
import { PIPELINE_V1 } from '../../../prisma/seed/fixtures/configs';
import { createWorker } from '../../../worker/worker';
import { createLogger } from '@/lib/logger';
import { buildJobRegistry } from '@/server/jobs/registry';
import { createPipelineAdvanceJob } from '@/server/jobs/handlers/pipeline-advance';
import { StageRegistry } from '@/server/services/pipeline/stages';
import { ingestionStage } from '@/server/services/pipeline/stages/ingestion';
import { createDraftStage } from '@/server/services/pipeline/stages/draft';
import { createApprovalStage } from '@/server/services/pipeline/stages/approval';
import { createDeliveryStage } from '@/server/services/pipeline/stages/delivery';
import { KEY_RING } from '../ai/support';

it('Explicit admin retry reopens a failed SCORE stage and advances it once', async () => {
  const h = await createPipelineHarness('retry-audit');
  try {
    const { execution } = await ingestSheetsLead(h, 'retry-audit', '+91 98555 31211');
    let calls = 0;
    const stages = new StageRegistry().register(ingestionStage).register({
      stage: 'SCORE',
      async run() {
        if (++calls === 1) throw new Error('one-time failure');
        return { status: 'DONE' };
      },
    });
    const w = createWorker({
      db: h.db,
      clock: h.clock,
      logger: createLogger({ level: 'silent' }),
      mode: 'demo',
      version: 'audit',
      registry: buildJobRegistry([createPipelineAdvanceJob({ stages, mode: () => 'demo' })]),
    });
    await h.drain(w);
    const row = await h.db.pipelineStageRun.findUniqueOrThrow({ where: { executionId_stage: { executionId: execution.id, stage: 'SCORE' } } });
    expect(row.status).toBe('FAILED');
    const id = row.jobId!;
    const action = await retryJob(await adminCtx(h), { jobId: id, reason: 'Retry after resolving the problem' });
    expect(action.mode).toBe('requeued');
    await h.drain(w);
    expect((await h.db.job.findUniqueOrThrow({ where: { id } })).status).toBe('SUCCEEDED');
    expect(calls).toBe(2);
    const runs = await stageRuns(h.db, execution.id);
    expect(runs.SCORE?.status).toBe('DONE');
    expect(runs.DRAFT?.reasonCode).toBe('STAGE_HANDLER_MISSING');
  } finally {
    await h.destroy();
  }
});

it('A missing AI provider produces an actionable exception without an empty approval', async () => {
  const h = await createPipelineHarness('review-audit');
  try {
    const { execution } = await ingestSheetsLead(h, 'review-audit', '+91 98555 31212');
    const owner = await h.owner();
    await h.db.workspace.update({ where: { id: WS_A }, data: { mode: 'LIVE' } });
    await h.db.integration.deleteMany({ where: { workspaceId: WS_A, kind: { in: ['AI_ANTHROPIC', 'AI_OPENAI'] } } });
    const approvals = () => h.db.approval.count({ where: { workspaceId: WS_A, status: 'PENDING' } });
    const before = await approvals();
    const stages = new StageRegistry()
      .register(ingestionStage)
      .register({
        stage: 'SCORE',
        async run() {
          return { status: 'DONE' };
        },
      })
      .register(createDraftStage(() => ({ keyRing: KEY_RING })))
      .register(createApprovalStage(() => DEPS))
      .register(createDeliveryStage(() => DEPS));
    const w = createWorker({
      db: h.db,
      clock: h.clock,
      logger: createLogger({ level: 'silent' }),
      mode: 'live',
      version: 'audit',
      registry: buildJobRegistry([createPipelineAdvanceJob({ stages, mode: () => 'live' })]),
    });
    await h.drain(w);
    const draft = await h.db.aiDraft.findFirstOrThrow({ where: { executionId: execution.id } });
    expect(draft).toMatchObject({ status: 'NEEDS_REVIEW', errorCode: 'AI_NOT_CONFIGURED' });
    const runs = await stageRuns(h.db, execution.id);
    expect(runs.APPROVAL?.reasonCode).toBe('NO_SENDABLE_DRAFT');
    expect(runs.DELIVERY?.reasonCode).toBe('NOTHING_APPROVED');
    expect(await approvals()).toBe(before);
    const open = await listDraftExceptions(owner);
    expect(open.items).toContainEqual(expect.objectContaining({ id: execution.leadId, reasonCode: 'NO_SENDABLE_DRAFT' }));
    const current = await h.db.lead.findUniqueOrThrow({ where: { id: execution.leadId } });
    await moveLeadStage(owner, { leadId: current.id, toStage: 'CONTACTED', expectedStageVersion: current.stageVersion });
    expect((await listDraftExceptions(owner)).total).toBe(open.total - 1);
  } finally {
    await h.destroy();
  }
});

it('A daily limit of one spreads three first touches over three days', async () => {
  const h = await createPipelineHarness('cap-audit');
  try {
    await firstTouchTemplate(h.db, WS_A);
    await setAutoSend(h.db, WS_A, true);
    await h.db.workspaceSettings.update({ where: { workspaceId: WS_A }, data: { internalWaDailyCap: 1 } });
    await savePipelineConfig(await h.owner(), { graph: PIPELINE_V1, approvalMode: 'POLICY_AUTO', expectedVersion: 1 });
    for (const [tag, phone] of [
      ['first', '+91 98555 31216'],
      ['second', '+91 98555 31213'],
      ['third', '+91 98555 31214'],
    ] as const) {
      const { execution } = await ingestSheetsLead(h, tag, phone);
      await h.drain();
      expect((await stageRuns(h.db, execution.id)).DELIVERY?.status).toBe('DONE');
    }
    expect((await h.outbox('whatsapp')).length).toBe(1);
    expect(await h.db.dispatchAttempt.count({ where: { workspaceId: WS_A, state: 'QUEUED' } })).toBe(2);
    h.clock.advance(86400001);
    await h.drain();
    expect(h.outbox('whatsapp')).toHaveLength(2);
    h.clock.advance(86400001);
    await h.drain();
    expect(h.outbox('whatsapp')).toHaveLength(3);
  } finally {
    await h.destroy();
  }
});

it('A delivery pipeline cannot be saved without a draft', async () => {
  const h = await createPipelineHarness('graph-audit');
  try {
    const stages = ['INGESTION', 'APPROVAL', 'DELIVERY'].map((kind) => ({ id: kind, kind, label: kind }));
    const edges = stages.slice(1).map((s, i) => ({ from: stages[i]!.id, to: s.id }));
    await expect(
      savePipelineConfig(await h.owner(), { graph: { stages, edges }, approvalMode: 'HUMAN', expectedVersion: 1 }),
    ).rejects.toMatchObject({
      code: 'PIPELINE_INVALID',
      safeDetails: { issues: expect.arrayContaining([expect.objectContaining({ code: 'DRAFT_REQUIRED' })]) },
    });
    expect(await h.db.pipelineConfigVersion.count({ where: { workspaceId: WS_A, active: true, version: 1 } })).toBe(1);
  } finally {
    await h.destroy();
  }
});

it('Closing a lead cancels its queued first contact', async () => {
  const h = await createPipelineHarness('lost-audit');
  try {
    await firstTouchTemplate(h.db, WS_A);
    await setAutoSend(h.db, WS_A, true);
    const owner = await h.owner();
    await savePipelineConfig(owner, { graph: PIPELINE_V1, approvalMode: 'POLICY_AUTO', expectedVersion: 1 });
    const { leadId, execution } = await ingestSheetsLead(h, 'lost', '+91 98555 31217');
    const worker = h.worker();
    for (let i = 0; i < 12; i++) {
      if ((await stageRuns(h.db, execution.id)).DELIVERY?.status === 'DONE') break;
      await worker.tick();
    }
    expect((await stageRuns(h.db, execution.id)).DELIVERY?.status).toBe('DONE');
    expect(h.outbox('whatsapp')).toHaveLength(0);
    const lead = await h.db.lead.findUniqueOrThrow({ where: { id: leadId } });
    await moveLeadStage(owner, { leadId, toStage: 'LOST', expectedStageVersion: lead.stageVersion, reason: 'Business chose another vendor' });
    await h.drain();
    expect(h.outbox('whatsapp')).toHaveLength(0);
    expect(await h.db.dispatchAttempt.count({ where: { workspaceId: WS_A, state: 'CANCELLED', reasonCode: 'SALES_CLOSED' } })).toBe(1);
    expect((await h.db.lead.findUniqueOrThrow({ where: { id: leadId } })).salesStage).toBe('LOST');
  } finally {
    await h.destroy();
  }
});
