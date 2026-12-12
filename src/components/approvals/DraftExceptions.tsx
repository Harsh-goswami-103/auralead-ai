import Link from 'next/link';
import type { AppCtx } from '@/server/auth/context';
import { listDraftExceptions } from '@/server/services/pipeline/review';

export async function DraftExceptions({ ctx, leadPath }: { ctx: AppCtx; leadPath: string }) {
  const { total, items } = await listDraftExceptions(ctx);
  if (!total) return null;
  return (
    <section className="min-w-0 rounded-xl border border-border-subtle bg-bg-1 p-4">
      <h2 className="font-semibold text-fg-1">First contact needs attention ({total})</h2>
      <p className="mt-1 text-sm text-fg-2">No message was queued. Open a lead to check contact details, templates and drafting. Update the sales stage after handling it.</p>
      {total > items.length && <p className="text-sm text-fg-2">Showing the oldest {items.length} leads.</p>}
      <ul className="mt-2 divide-y divide-border-subtle">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <Link className="min-w-0 break-words font-medium underline" href={leadPath + '/' + item.id}>{item.displayName}</Link>
            <span className="text-fg-2">{item.reasonCode === 'NO_DRAFT' ? 'Missing draft' : 'No usable message or channel'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
