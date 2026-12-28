/**
 * /api/demo/promo: promotional message preview and real localhost-only test
 * send endpoint.
 *  - 404 in LIVE mode (production auth and rules remain completely untouched).
 *  - 403 for non-localhost or proxied requests (tunnel/reverse proxy blocked).
 *  - POST requires same-origin localhost and accepts ONLY { channel: 'email' | 'whatsapp' }.
 *    Recipients are read strictly from server-side .env (LOCAL_TEST_RECIPIENT_*).
 *  - Never fakes successful delivery: returns real provider outcomes or explicit missing setup.
 */
import { currentGuest } from '@/lib/guest-context';
import { z } from 'zod';
import { CsrfError, PermissionDeniedError } from '@/lib/errors';
import { isDirectLocalhostRequest, isSameLocalhostOrigin } from '@/lib/local-request';
import { getLocalPromoStatus, sendLocalPromo } from '@/server/services/demo/promo-send';
import { jsonResponse, withRoute } from '../../_lib/with-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ channel: z.enum(['email', 'whatsapp']) }).strict();

export const GET = withRoute({ auth: 'none', demoOnly: true }, async ({ req, runtime }) => {
  if (currentGuest() || !isDirectLocalhostRequest(req.headers, runtime.config.appOrigin)) {
    throw new PermissionDeniedError({
      code: 'LOCALHOST_ONLY',
      userMessage: 'Local test promo endpoint is restricted to direct localhost requests.',
    });
  }
  return getLocalPromoStatus(runtime.config);
});

export const POST = withRoute({ auth: 'none', demoOnly: true, origin: false, body: Body }, async ({ req, ctx, body, runtime }) => {
  if (currentGuest() || !isDirectLocalhostRequest(req.headers, runtime.config.appOrigin)) {
    throw new PermissionDeniedError({
      code: 'LOCALHOST_ONLY',
      userMessage: 'Local test sending is restricted to direct localhost requests.',
    });
  }
  if (!isSameLocalhostOrigin(req.headers, runtime.config.appOrigin)) {
    throw new CsrfError({ message: 'Cross-origin local promo send refused.' });
  }
  const result = await sendLocalPromo(runtime.config, ctx.clock, body.channel);
  if (!result.ok) {
    const status = result.status === 'unconfigured' || result.status === 'invalid_recipient' ? 422 : 502;
    return jsonResponse(result, status);
  }
  return result;
});
