import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as submit } from '@/app/api/registrations/route';
import { POST as decide } from '@/app/api/admin/registrations/route';
import { POST as accept } from '@/app/api/app/auth/invite/accept/route';
import { registrationQueue } from '@/server/services/admin/registrations';
import { deliverInvitation } from '@/server/services/admin/owner-invitation';
import { createResendTransport } from '@/server/adapters/email/resend';
import { createLiveAdminHarness, liveCtx, liveSession, refillLimits, type LiveAdminHarness } from './live-support';
import { callRoute, type AdminAuth } from './support';

vi.mock('@/server/adapters/email/resend', () => ({ createResendTransport: vi.fn() }));

let h: LiveAdminHarness;
let admin: AdminAuth;
beforeAll(async () => { h = await createLiveAdminHarness('registrations'); }, 90_000);
afterAll(async () => { await h.destroy(); });
beforeEach(async () => {
  refillLimits(h);
  admin = await liveSession(h, h.ids.adminId);
  vi.stubEnv('OWNER_INVITE_FROM', '');
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

function sample(email: string) {
  return {
    business: { name: 'Finch Studio', industry: 'Design', location: 'Pune', website: '', description: 'Brand design' },
    owner: { name: 'Kiran', email, phone: '+12025550123' },
    items: [{ type: 'Service', name: 'Lettering', description: 'Initials', price: '270.05' }],
    sources: ['manual', 'maps'], channels: { email: { sender: 'art@finch.example' }, whatsapp: { number: '+12025550124', phoneNumberId: '', wabaId: '' } },
  };
}
const request = (email: string) => callRoute(submit, '/api/registrations', null, { body: sample(email) });
const review = (id: string, decision = 'approve', auth: AdminAuth | null = admin) =>
  callRoute(decide, '/api/admin/registrations', auth, { body: { id, decision } });

describe('Business onboarding', () => {
  it('accepts once, gives no discovery signal, scopes data, and makes approval atomic', async () => {
    const email = 'one@studio.example';
    const results = await Promise.all([request(email), request(email)]);
    expect(results).toEqual(Array(2).fill({ status: 200, body: { received: true } }));
    const queue = await registrationQueue(await liveCtx(h, h.ids.adminId));
    expect(queue.count).toBe(1);
    const id = queue.pending[0]!.id;
    const other = await liveSession(h, h.ids.ownerId);
    expect((await review(id, 'reject', null)).status).toBe(401);
    expect((await review(id, 'approve', other)).status).toBe(404);
    const stale = await liveSession(h, h.ids.adminId, { createdAt: new Date(h.clock.now().getTime() - 3600000) });
    expect((await review(id, 'approve', stale)).status).toBe(401);
    const approvals = await Promise.all([review(id), review(id)]);
    expect(approvals.map(a => a.status).sort()).toEqual([200, 409]);
    const fallback = approvals.find(a => a.status === 200)!.body.fallback as { link: string };
    const token = fallback.link.split('/').pop()!;
    const record = await h.db.businessRegistration.findUniqueOrThrow({ where: { id } });
    const workspaceId = record.workspaceId!;
    expect(record).toMatchObject({ mode: 'LIVE', status: 'APPROVED', inviteStatus: 'MANUAL', reviewedBy: h.ids.adminId });
    expect(await h.db.invite.count({ where: { email, workspaceId, membershipRole: 'OWNER' } })).toBe(1);
    expect((await h.db.priceEntry.findFirstOrThrow({ where: { workspaceId } })).unitPricePaise).toBe(27005n);
    expect(await h.db.integration.count({ where: { workspaceId, status: 'NOT_CONFIGURED', routingKey: null } })).toBe(2);
    expect(await h.db.membership.count({ where: { workspaceId } })).toBe(0);
    const ctx = await liveCtx(h, h.ids.ownerId);
    expect(await ctx.db.businessRegistration.count()).toBe(0);
    expect(await ctx.db.service.count({ where: { name: 'Lettering' } })).toBe(0);
    await expect(registrationQueue(ctx)).rejects.toThrow();
    const join = () => callRoute(accept, '/api/app/auth/invite/accept', null, { body: { token, name: 'Kiran', password: 'secure phrase for test only' } });
    expect((await join()).status).toBe(200);
    expect((await join()).status).toBe(404);
    expect(await h.db.membership.count({ where: { workspaceId, role: 'OWNER' } })).toBe(1);
    expect(JSON.stringify(await h.db.auditEvent.findMany({ where: { workspaceId } }))).not.toContain(token);
    expect((await request(email)).body).toEqual({ received: true });
    expect(await h.db.businessRegistration.count({ where: { email } })).toBe(1);
  });
  it('rejects a request without creating a workspace or invite', async () => {
    const email = 'declined@studio.example';
    await request(email);
    const row = await h.db.businessRegistration.findFirstOrThrow({ where: { email } });
    expect((await review(row.id, 'reject')).body).toEqual({ status: 'REJECTED' });
    expect((await review(row.id)).status).toBe(409);
    expect((await h.db.businessRegistration.findUniqueOrThrow({ where: { id: row.id } })).workspaceId).toBeNull();
    expect(await h.db.invite.count({ where: { email } })).toBe(0);
  });
  it('validates fields, rejects privilege or secret injection and limits public submissions', async () => {
    const data = sample('invalid@studio.example');
    for (const body of [{ ...data, role: 'SUPER_ADMIN' }, { ...data, channels: { ...data.channels, apiKey: 'forbidden' } },
      { ...data, items: [{ ...data.items[0], price: '-50' }] }, { ...data, sources: [] },
      { ...data, business: { ...data.business, website: 'javascript:alert(1)' } },
      { ...data, owner: { ...data.owner, phone: '12' } }, {}, {}]) {
      expect((await callRoute(submit, '/api/registrations', null, { body })).status).toBe(400);
    }
    expect((await request(data.owner.email)).status).toBe(429);
    expect(await h.db.businessRegistration.count({ where: { email: data.owner.email } })).toBe(0);
  });
  it('protects existing staff accounts and keeps the request pending on failure', async () => {
    const { email } = await h.db.user.findUniqueOrThrow({ where: { id: h.ids.adminId } });
    await request(email);
    const row = await h.db.businessRegistration.findFirstOrThrow({ where: { email } });
    expect((await review(row.id)).status).toBe(409);
    expect((await h.db.businessRegistration.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('PENDING');
  });
  it('sends an invitation once through the approved transport and never emails from demo', async () => {
    const email = 'approved@studio.example';
    const send = vi.fn().mockResolvedValue({ status: 'sent', providerMessageId: 'test-provider', simulated: false });
    vi.mocked(createResendTransport).mockReturnValue({ label: 'resend', simulated: false, send });
    const runtime = h.runtime;
    const old = runtime.config.localTest.resend;
    runtime.config.localTest.resend = { apiKey: 'fixture', fromAddress: 'onboarding@resend.dev' };
    const example = { email, workspaceId: 'example', inviteId: 'example', link: 'https://example.com/invite/fixture' };
    try {
      expect(await deliverInvitation(runtime, example)).toBe('MANUAL');
      vi.stubEnv('OWNER_INVITE_FROM', 'invites@auralead.example');
      expect(await deliverInvitation({ ...runtime, config: { ...runtime.config, mode: 'demo' } }, example)).toBe('DEMO');
      expect(send).not.toHaveBeenCalled();
      await request(email);
      const row = await h.db.businessRegistration.findFirstOrThrow({ where: { email } });
      expect((await review(row.id)).body).toEqual({ status: 'ACCEPTED' });
      expect((await review(row.id)).status).toBe(409);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: email, text: expect.stringMatching(/\/invite\/[A-Za-z0-9_-]{43}/) }));
    } finally {
      runtime.config.localTest.resend = old;
    }
  });
});
