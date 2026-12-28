import { reviewBody } from '@/lib/schemas/registration';
import { requireFreshAuthentication } from '@/server/services/admin/fresh-auth';
import { sendRegistrationInvitation } from '@/server/services/admin/owner-invitation';
import { decideRegistration } from '@/server/services/admin/registrations';
import { withRoute } from '../../_lib/with-route';
import { INVITE_RATE } from '../people/_lib/links';

export const POST = withRoute({
  auth: 'session', roles: ['SUPER_ADMIN'], body: reviewBody, maxBodyBytes: 1024, rateLimit: [INVITE_RATE],
}, async ({ runtime, body, ctx, session }) => {
  requireFreshAuthentication(session!.session, ctx.clock.now());
  const approved = await decideRegistration(ctx, body.id, body.decision);
  if (!approved) return { status: 'REJECTED' };
  // No provider calls inside a retried SQLite transaction. Only the winning approval gets the token.
  const { workspace, invite } = approved;
  const link = new URL('/invite/' + invite.token, runtime.config.appOrigin).href;
  const status = await sendRegistrationInvitation(runtime, body.id, { workspaceId: workspace.id, inviteId: invite.inviteId, email: invite.email, link });
  return { status, ...(status === 'ACCEPTED' ? {} : { fallback: { kind: 'invite', link, expiresAt: invite.expiresAt, email: invite.email } }) };
});
