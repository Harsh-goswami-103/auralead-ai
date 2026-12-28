import { writeFile } from 'node:fs/promises';
import { createCloudApiClient, GRAPH_ID_RE } from '@/server/adapters/whatsapp/cloud-api';
import { fetchWabaTemplates } from '@/server/services/integrations/template-sync';
import { readOutboundPause } from '@/server/services/admin/outbound-pause';
import { promoRecord } from '@/server/services/demo/promo-receipt';
import { z } from 'zod';
import { withRoute, jsonResponse } from '../../_lib/with-route';
import { dispatchPromo, getLocalPromoStatus } from '@/server/services/demo/promo-send';

const bodySchema = z.object({ channel: z.enum(['email', 'whatsapp']), draft: z.string().trim().min(1).max(2500).optional() }).strict();
export const POST = withRoute({
  auth: 'session', roles: ['SUPER_ADMIN'], body: bodySchema,
}, async ({ runtime, ctx, body }) => {
  const { config } = runtime;
  if (config.mode !== 'live') return jsonResponse({ message: 'Live administrator required.' }, 403);
  const pause = await readOutboundPause(runtime.prisma, { envPaused: config.outboundPaused, lockFile: config.paths.outboundLockFile });
  if (pause.paused) return jsonResponse({ message: 'Outbound delivery is paused.' }, 409);
  const status = getLocalPromoStatus(config);
  if (!status[body.channel].ready || (body.channel === 'whatsapp' && !status.whatsapp.templateName)) {
    return jsonResponse({ message: 'Configure the recipient, sender and approved marketing template before sending.' }, 422);
  }
  if (body.channel === 'whatsapp') {
    if (body.draft && body.draft !== status.promo.whatsappText) return jsonResponse({ message: 'Use the approved WhatsApp text to send this test.' }, 422);
    const wa = config.localTest.whatsapp;
    const wabaId = process.env.LOCAL_TEST_WA_BUSINESS_ACCOUNT_ID;
    if (!wabaId || !GRAPH_ID_RE.test(wabaId)) return jsonResponse({ message: 'Configure the WhatsApp Business Account ID.' }, 422);
    const templates = await fetchWabaTemplates(createCloudApiClient({
      mode: 'live', graphVersion: wa.graphVersion!, phoneNumberId: wa.phoneNumberId!,
      wabaId, accessToken: wa.accessToken!, clock: ctx.clock,
    }));
    if (!templates.ok) return jsonResponse({ message: 'Meta template verification failed.' }, 502);
    const approved = templates.templates.some(template =>
      template.name === wa.templateName && template.language === wa.templateLanguage &&
      template.category === 'MARKETING' && template.status === 'APPROVED' &&
      Array.isArray(template.components) &&
      template.components.length === 1 && template.components.some(component =>
        typeof component === 'object' && component !== null && 'type' in component && component.type === 'BODY' &&
        'text' in component && component.text === status.promo.whatsappText));
    if (!approved) return jsonResponse({ message: 'Meta must approve a body-only marketing template matching the WhatsApp preview.' }, 422);
  }
  // Reserve before calling the provider. An ambiguous network outcome must never trigger a retry.
  const reservation = promoRecord(config.paths.modeDir, body.channel);
  try {
    await writeFile(reservation, JSON.stringify({ reservedAt: ctx.clock.now() }), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return jsonResponse({ message: 'This channel already has a reserved test send.' }, 409);
    throw error;
  }
  const result = await dispatchPromo(config, ctx.clock, body.channel, body.draft);
  await writeFile(reservation, JSON.stringify(result.ok ? { accepted: true, id: result.providerMessageId } : { status: result.status }));
  return jsonResponse({ message: result.ok ? 'Provider accepted the message. Delivery is not confirmed.' : 'Delivery was not confirmed. Check the delivery status before trying again.' }, result.ok ? 200 : 502);
});
