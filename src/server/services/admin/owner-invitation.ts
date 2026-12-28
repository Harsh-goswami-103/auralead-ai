import type { Runtime } from '@/server/boot';
import { withTx } from '@/server/db/tx';
import { createResendTransport } from '@/server/adapters/email/resend';
import { readOutboundPause } from './outbound-pause';

export type Invitation = { workspaceId: string; inviteId: string; email: string; link: string };

export async function sendRegistrationInvitation(runtime: Runtime, registrationId: string, invitation: Invitation) {
  const status = await deliverInvitation(runtime, invitation);
  await withTx(runtime.prisma, tx => tx.businessRegistration.updateMany({
    where: { id: registrationId, workspaceId: invitation.workspaceId, inviteStatus: 'ISSUED' }, data: { inviteStatus: status },
  })).catch(() => runtime.logger.warn('Could not save invitation delivery status'));
  return status;
}

/** Send only an admin-approved one-time account invitation. The trial sender stays restricted. */
export async function deliverInvitation(runtime: Runtime, invitation: Invitation) {
  const { config, prisma, baseClock } = runtime;
  if (config.mode !== 'live') return 'DEMO';
  const { resend, recipient } = config.localTest;
  const from = process.env.OWNER_INVITE_FROM?.trim() || resend.fromAddress;
  if (!resend.apiKey || !from || (/@resend\.dev$/i.test(from) && invitation.email !== recipient.email?.toLowerCase())) return 'MANUAL';
  try {
    const pause = await readOutboundPause(prisma, { envPaused: config.outboundPaused, lockFile: config.paths.outboundLockFile });
    if (pause.paused) return 'MANUAL';
    const mail = createResendTransport({ mode: config.mode, apiKey: resend.apiKey, fromAddress: from, clock: baseClock });
    const outcome = await mail.send({
      attemptId: invitation.inviteId, idempotencyKey: 'owner-invite-' + invitation.inviteId, workspaceId: invitation.workspaceId,
      from: { name: 'AuraLead AI', address: from }, to: invitation.email, subject: 'Your AuraLead AI workspace is ready',
      text: ['Your business registration has been approved.', '', 'Open this single-use link within 72 hours to join as the owner.',
        invitation.link, '', 'If you did not request a workspace, ignore this email.'].join('\n'),
      headers: {}, attachments: [],
    });
    if (outcome.status === 'sent' && !outcome.simulated) return 'ACCEPTED';
    return outcome.status === 'ambiguous' ? 'UNCONFIRMED' : 'MANUAL';
  } catch {
    return 'UNCONFIRMED';
  }
}
