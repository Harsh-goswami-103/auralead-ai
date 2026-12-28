import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import type { Prisma } from '@/generated/prisma/client';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { parseRupeesToPaise } from '@/lib/money';
import { registrationBody, type Registration } from '@/lib/schemas/registration';
import { baseClientOf, type AppCtx } from '@/server/auth/context';
import { requireRole } from '@/server/auth/guards';
import { dbMode } from '@/server/auth/session';
import { withTx } from '@/server/db/tx';
import { recordAudit } from '@/server/services/audit/record';
import { createWorkspaceInTx } from './workspaces';

export async function submitRegistration(ctx: AppCtx, details: Registration) {
  const mode = dbMode(ctx.mode);
  const email = details.owner.email;
  const businessKey = [details.business.name, details.business.location].map(s => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')).join('\n');
  // Serialize the duplicate check and insert. Give repeat submissions the same private response.
  await withTx(baseClientOf(ctx), async tx => {
    const existing = await tx.businessRegistration.findFirst({
      where: { mode, email, businessKey, status: { in: ['PENDING', 'APPROVED'] } }, select: { id: true },
    });
    if (existing) return;
    const request = await tx.businessRegistration.create({ data: { mode, email, businessKey, details, createdAt: ctx.clock.now() } });
    await recordAudit(tx, ctx, { action: 'registration.submit', targetType: 'BusinessRegistration', targetId: request.id });
  });
}

export async function registrationQueue(ctx: AppCtx) {
  requireRole(ctx, 'SUPER_ADMIN');
  const where = { mode: dbMode(ctx.mode), status: 'PENDING' };
  const requests = baseClientOf(ctx).businessRegistration;
  const [count, pending, recent] = await Promise.all([
    requests.count({ where }),
    requests.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 20, select: { id: true, details: true, createdAt: true } }),
    requests.findMany({
      where: { mode: where.mode, status: { in: ['APPROVED', 'REJECTED'] } },
      orderBy: { reviewedAt: 'desc' }, take: 6,
      select: { id: true, details: true, status: true, workspaceId: true, inviteStatus: true },
    }),
  ]);
  return {
    count,
    pending: pending.map(row => ({ id: row.id, details: registrationBody.parse(row.details), date: row.createdAt.toISOString() })),
    recent: recent.map(({ details, ...row }) => ({ ...row, name: registrationBody.parse(details).business.name })),
  };
}

async function configureWorkspace(tx: Prisma.TransactionClient, workspaceId: string, adminId: string, details: Registration, now: Date) {
  if (details.items.length) {
    const version = await tx.pricingVersion.create({ data: { workspaceId, version: 1, active: true, createdBy: adminId, createdAt: now, note: 'Opening catalogue' } });
    for (const [i, item] of details.items.entries()) {
      const service = await tx.service.create({
        data: { workspaceId, code: (item.type === 'Product' ? 'P-' : 'S-') + (i + 1), name: item.name,
          description: item.description, unitLabel: item.type === 'Product' ? 'item' : 'service' },
      });
      await tx.priceEntry.create({ data: { workspaceId, pricingVersionId: version.id, serviceId: service.id, unitPricePaise: parseRupeesToPaise(item.price) } });
    }
  }
  // Only public sender settings are staged. No secrets, routing claims or automatic sending.
  const { email, whatsapp } = details.channels;
  if (email) await tx.integration.create({ data: {
    workspaceId, kind: 'EMAIL_RESEND', config: { fromAddress: email.sender, fromDomain: email.sender.split('@')[1]! },
  } });
  if (whatsapp) await tx.integration.create({ data: {
    workspaceId, kind: 'WHATSAPP_CLOUD', config: {
      displayPhoneNumber: parsePhoneNumberFromString(whatsapp.number, 'IN')!.number,
      ...(whatsapp.phoneNumberId && { phoneNumberId: whatsapp.phoneNumberId }),
      ...(whatsapp.wabaId && { wabaId: whatsapp.wabaId }),
    },
  } });
}

export async function decideRegistration(ctx: AppCtx, id: string, decision: 'approve' | 'reject') {
  const { userId } = requireRole(ctx, 'SUPER_ADMIN');
  const mode = dbMode(ctx.mode);
  const now = ctx.clock.now();
  return withTx(baseClientOf(ctx), async tx => {
    const request = await tx.businessRegistration.findFirst({ where: { id, mode } });
    if (!request) throw new NotFoundError();
    if (request.status !== 'PENDING') throw new ConflictError({ code: 'ALREADY_REVIEWED', userMessage: 'This request has already been reviewed. Refresh to see the decision.' });
    const data = registrationBody.parse(request.details);
    let approved = null;
    if (decision === 'approve') {
      const base = data.business.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30).replace(/^-|-$/g, '') || 'business';
      const created = await createWorkspaceInTx(tx, ctx, {
        name: data.business.name, slug: base + '-' + request.id.slice(-12), planLabel: 'Standard',
        ownerEmail: request.email, reason: 'Approved business registration',
      }, true);
      if (created.owner.kind !== 'invite') throw new Error('Owner acceptance is required');
      await configureWorkspace(tx, created.workspace.id, userId, data, now);
      approved = { workspace: created.workspace, invite: created.owner };
    }
    const workspaceId = approved?.workspace.id ?? null;
    const result = await tx.businessRegistration.updateMany({
      where: { id, mode, status: 'PENDING' },
      data: { reviewedBy: userId, reviewedAt: now, workspaceId, status: approved ? 'APPROVED' : 'REJECTED', inviteStatus: approved ? 'ISSUED' : null },
    });
    if (result.count !== 1) throw new ConflictError({ code: 'ALREADY_REVIEWED', userMessage: 'This request has already been reviewed.' });
    await recordAudit(tx, ctx, {
      action: 'registration.' + decision, targetType: 'BusinessRegistration', targetId: id, workspaceId, crossWorkspace: true,
      summary: { itemCount: data.items.length, sourceCount: data.sources.length },
    });
    return approved;
  });
}
