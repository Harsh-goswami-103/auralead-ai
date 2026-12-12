'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/patterns/ConfirmDialog';
import { useCsrfToken } from '@/components/patterns/csrf';
import { postAction } from '@/components/inbox/api';
import { formatDateTime } from '@/lib/format/date';
import type { ReviewAction } from '@/lib/schemas/review-work';
import type { listReviewWork } from '@/server/services/leads/review-work';

type Work = Awaited<ReturnType<typeof listReviewWork>>;
type Action = ReviewAction['action'];
const labels: Record<Action, string> = {
  REVIEWED: 'Mark reviewed',
  CLAIM: 'Assign to me',
  RELEASE: 'Release',
  DONE: 'Mark done',
  CANCELLED: 'Cancel callback',
  KEPT_SEPARATE: 'Keep separate',
  DISMISSED: 'Dismiss review',
};
const descriptions: Record<Action, string> = {
  REVIEWED: 'Close this internal reminder. No message will be sent.',
  CLAIM: 'You will be responsible for this item. This replaces any previous assignment.',
  RELEASE: 'Anyone on the team with editing permission can pick this up.',
  DONE: 'Close this request after you have handled the callback.',
  CANCELLED: 'Remove this request from open callbacks without placing a call.',
  KEPT_SEPARATE: 'Close the review and leave all existing leads and their consent unchanged.',
  DISMISSED: 'Ignore this incoming match and close the review. No lead will be created or merged.',
};

export function ReviewWork({ items, workspaceName, timezone, workspaceSlug }: { items: Work; workspaceName: string; timezone: string; workspaceSlug?: string }) {
  const csrf = useCsrfToken();
  const router = useRouter();
  if (!items.length) return null;
  const path = workspaceSlug ? '/dashboard/employee/' + workspaceSlug : '/dashboard/user';
  function actionButton(row: Work[number], action: Action) {
    const label = action === 'CLAIM' && row.claimed ? 'Take over assignment' : labels[action];
    return (
      <ConfirmDialog
        key={action}
        title={label + '?'}
        workspaceName={workspaceName}
        description={descriptions[action]}
        confirmLabel={label}
        destructive={action === 'CANCELLED' || action === 'DISMISSED'}
        trigger={
          <button type="button" className="min-h-10 rounded-lg border border-border-strong px-3 text-sm hover:bg-bg-3">
            {label}
          </button>
        }
        onConfirm={async () => {
          const result = await postAction('/api/app/review-work', { kind: row.kind, id: row.id, version: row.version, action, workspaceSlug }, csrf);
          if (!result.ok) return result;
          toast.success('Work queue updated.');
          router.refresh();
          return { ok: true };
        }}
      />
    );
  }
  return (
    <section className="min-w-0 rounded-xl border border-border-subtle bg-bg-1 p-4">
      <h2 className="font-semibold text-fg-1">Follow-ups, callbacks and duplicate reviews</h2>
      <p className="mt-1 text-sm text-fg-2">Up to 20 oldest requests of each kind. Open the linked leads to check details before deciding.</p>
      <ul className="mt-2 divide-y divide-border-subtle">
        {items.map((row) => (
          <li className="grid min-w-0 gap-2 py-3 text-sm" key={row.kind + row.id}>
            <p className="text-fg-2">
              <strong className="text-fg-1">{row.kind === 'reminder' ? 'No WhatsApp reply after 24 hours' : row.kind === 'callback' ? 'Callback' : 'Possible duplicate'}</strong> ·{' '}
              {formatDateTime(new Date(row.when), timezone)}
              {row.source && ' · ' + row.source.toLowerCase().replaceAll('_', ' ')} ·{' '}
              {row.kind === 'reminder' ? 'Internal reminder' : row.mine ? 'Assigned to you' : row.claimed ? 'Assigned to a teammate' : 'Unassigned'}
            </p>
            <div className="flex flex-wrap gap-3">
              {row.leads.map((l) => (
                <Link className="min-w-0 break-words font-medium underline" key={l.id} href={path + '/leads/' + l.id}>
                  {l.displayName || 'Open lead'}
                </Link>
              ))}
            </div>
            {row.writable ? (
              <div className="flex flex-wrap gap-2">
                {row.kind === 'reminder' ? actionButton(row, 'REVIEWED') : actionButton(row, row.mine ? 'RELEASE' : 'CLAIM')}
                {row.kind !== 'reminder' &&
                  (!row.claimed || row.mine) &&
                  (row.kind === 'callback' ? (
                    <>
                      {actionButton(row, 'DONE')}
                      {actionButton(row, 'CANCELLED')}
                    </>
                  ) : (
                    <>
                      {actionButton(row, 'KEPT_SEPARATE')}
                      {actionButton(row, 'DISMISSED')}
                    </>
                  ))}
              </div>
            ) : (
              <p className="text-fg-2">Read only for your role or after client handoff.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
