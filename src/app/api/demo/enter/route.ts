// The hosted demo accepts only named destinations inside an isolated guest runtime.
// The original free-form practice entry remains restricted to direct localhost in DEMO.
import { currentGuest } from '@/lib/guest-context';
import { guestSection } from '@/server/services/demo/sections';
import { NotFoundError, PermissionDeniedError } from '@/lib/errors';
import { isDirectLocalhostRequest, safeDashboardPath } from '@/lib/local-request';
import { DEMO_PERSONA_KEYS, DEMO_PERSONAS, type DemoPersona } from '@/server/auth/demo-personas';
import { issueSession } from '@/server/auth/issue';
import { withRoute } from '../../_lib/with-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function pickPersona(raw: string | null): DemoPersona {
  if (raw && (DEMO_PERSONA_KEYS as readonly string[]).includes(raw)) return raw as DemoPersona;
  return 'user';
}

export const GET = withRoute({ auth: 'none', demoOnly: true }, async ({ req, ctx, runtime, setCookie }) => {
  const url = new URL(req.url);
  const hosted = !!currentGuest();
  const section = guestSection(url.searchParams.get('section'));
  if ((hosted || url.searchParams.has('section')) && !section) throw new NotFoundError();
  if (!hosted && !isDirectLocalhostRequest(req.headers, runtime.config.appOrigin)) {
    throw new PermissionDeniedError({
      code: 'LOCALHOST_ONLY',
      userMessage: 'Passwordless demo entry is restricted to direct localhost requests.',
    });
  }

  const personaKey = section?.persona ?? pickPersona(url.searchParams.get('persona'));
  const persona = DEMO_PERSONAS[personaKey];
  const next = section?.path ?? safeDashboardPath(url.searchParams.get('next'), persona.home);

  let activeWorkspaceId: string | null = null;
  if (section?.workspace) {
    const workspace = await runtime.prisma.workspace.findFirst({
      where: { slug: section.workspace, mode: 'DEMO' }, select: { id: true },
    });
    if (!workspace) throw new NotFoundError();
    activeWorkspaceId = workspace.id;
  }
  const user = await runtime.prisma.user.findUnique({ where: { email: persona.email } });
  if (!user || !user.isDemo || user.status !== 'ACTIVE' || user.globalRole !== persona.globalRole) {
    throw new NotFoundError({ message: `demo persona ${personaKey} is not available` });
  }

  const issued = await issueSession(runtime.prisma, runtime.config, req, {
    user,
    mode: 'DEMO',
    activeWorkspaceId,
    now: ctx.clock.now(),
  });
  setCookie(issued.cookie);

  return new Response(null, {
    status: 307,
    headers: { location: next, 'cache-control': 'private, no-store' },
  });
});
