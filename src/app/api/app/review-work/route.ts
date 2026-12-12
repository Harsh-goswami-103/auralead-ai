import { ReviewAction } from '@/lib/schemas/review-work';
import { actOnReview } from '@/server/services/leads/review-work';
import { withRoute } from '../../_lib/with-route';
import { consoleContext } from '../leads/_lib/console-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withRoute({ auth: 'session', roles: ['USER', 'EMPLOYEE'], body: ReviewAction }, async ({ ctx, session, runtime, body }) => {
  const target = await consoleContext({ ctx, session, runtime }, body.workspaceSlug);
  return actOnReview(target, body);
});
