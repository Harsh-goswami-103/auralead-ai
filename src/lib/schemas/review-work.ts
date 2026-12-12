import { z } from 'zod';
import { workspaceSlugField } from './lead-console';

const common = { workspaceSlug: workspaceSlugField.optional(), id: z.string().min(1).max(64), version: z.number().int().nonnegative() };
export const ReviewAction = z.discriminatedUnion('kind', [
  z.strictObject({ ...common, kind: z.literal('reminder'), action: z.literal('REVIEWED'), version: z.literal(0) }),
  z.strictObject({ ...common, kind: z.literal('callback'), action: z.enum(['CLAIM', 'RELEASE', 'DONE', 'CANCELLED']) }),
  z.strictObject({ ...common, kind: z.literal('duplicate'), action: z.enum(['CLAIM', 'RELEASE', 'KEPT_SEPARATE', 'DISMISSED']) }),
]);
export type ReviewAction = z.output<typeof ReviewAction>;
