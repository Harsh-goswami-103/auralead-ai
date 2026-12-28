import { registrationBody } from '@/lib/schemas/registration';
import { submitRegistration } from '@/server/services/admin/registrations';
import { withRoute } from '../_lib/with-route';

export const POST = withRoute({
  auth: 'none', body: registrationBody, maxBodyBytes: 65_536,
  rateLimit: [{ policy: 'registration', key: ({ ip }) => 'register:' + ip }],
}, async ({ ctx, body }) => {
  await submitRegistration(ctx, body);
  return { received: true };
});
