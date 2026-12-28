'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { RegistrationReview } from '@/components/registration/Review';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format/date';
import type { registrationQueue } from '@/server/services/admin/registrations';
import { OneTimeLink, type OneTimeLinkValue } from './OneTimeLink';
import { ReauthPanel, useAdminPost } from './use-admin-post';

type Queue = Awaited<ReturnType<typeof registrationQueue>>;
type Decision = 'reject' | 'approve';
type Result = { status: string; fallback?: OneTimeLinkValue };
const notices: Record<string, string> = {
  REJECTED: 'Request rejected. No workspace was created.',
  ACCEPTED: 'The email provider accepted the invitation. Delivery is unconfirmed.',
  MANUAL: 'Email was unavailable. Share the private link directly with the verified owner.',
  UNCONFIRMED: 'Email delivery is uncertain. Share the same link directly if needed.',
  DEMO: 'Practice workspace created. No email was sent.',
  ISSUED: 'Invitation created. Delivery status unavailable.',
};

export function RegistrationQueue({ queue, mode }: { queue: Queue; mode: 'demo' | 'live' }) {
  const auth = useAdminPost(mode);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState<{ id: string; decision: Decision } | null>(null);

  async function decide() {
    if (!choice || busy) return;
    setBusy(true);
    setError('');
    const response = await auth.send<Result>('/api/admin/registrations', choice);
    setBusy(false);
    if (!response.ok) {
      setError(response.message);
      return;
    }
    setResult(response.data);
    setChoice(null);
    router.refresh();
  }

  return <section className="min-w-0 space-y-3 rounded-xl border border-border-subtle bg-bg-1 p-5">
    <h2 className="font-display text-xl font-semibold">Business registrations · {queue.count} pending</h2>
    {!queue.count && <p className="text-sm text-fg-2">New requests will appear here for your review.</p>}
    {queue.count > 20 && <p className="text-sm text-fg-2">Showing the oldest 20 first. More will appear as you review them.</p>}
    {result && <p role="status" className="text-sm text-fg-2">{notices[result.status]}</p>}
    {result?.fallback && <OneTimeLink label="Owner invite link" value={result.fallback} onDone={() => setResult(null)} />}
    {queue.pending.map(({ id, details, date }) => <details key={id} className="rounded-xl border border-border-subtle bg-bg-2 p-4" open={choice?.id === id || undefined}>
      <summary className="cursor-pointer font-semibold [overflow-wrap:anywhere]">{details.business.name} · {details.business.location}
        <span className="ml-2 text-sm font-normal text-fg-2">{formatDateTime(new Date(date))} IST</span>
      </summary>
      <div className="mt-4"><RegistrationReview data={details} /></div>
      {choice?.id !== id ? <div className="flex flex-wrap gap-2">
        {(['approve', 'reject'] as const).map(decision => <Button key={decision} variant={decision === 'approve' ? 'default' : 'outline'}
          disabled={busy || !!result?.fallback} onClick={() => { setError(''); setChoice({ id, decision }); setResult(null); }}>
          {decision === 'approve' ? 'Approve' : 'Reject'}
        </Button>)}
      </div> : <div className="space-y-3 border-t border-border-subtle pt-4">
        <p className="text-sm">{choice.decision === 'approve' ?
          'Confirm you verified this business and owner. Create a separate workspace and issue a private invitation to ' + details.owner.email + '?' :
          'Reject this request without creating a workspace?'}</p>
        {auth.needsReauth && <ReauthPanel mode={mode} reauthing={auth.reauthing} error={auth.reauthError} onReauth={auth.reauthenticate} />}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || auth.needsReauth} onClick={decide}>{busy ? 'Saving…' : choice.decision === 'approve' ? 'Create workspace and invite' : 'Confirm rejection'}</Button>
          <Button variant="outline" disabled={busy} onClick={() => { setChoice(null); auth.resetReauth(); }}>Cancel</Button>
        </div>
      </div>}
    </details>)}
    {!!queue.recent.length && <details className="text-sm">
      <summary className="cursor-pointer text-fg-2">Recent decisions</summary>
      <ul className="mt-2 space-y-2">{queue.recent.map(row => <li key={row.id} className="[overflow-wrap:anywhere]">
        {row.workspaceId ? <Link href={'/dashboard/admin/workspaces/' + row.workspaceId} className="text-aura underline">{row.name}</Link> : row.name}
        {row.status === 'REJECTED' ? ' · Rejected' : ' · Approved · ' + (notices[row.inviteStatus ?? 'ISSUED'] ?? '')}
      </li>)}</ul>
    </details>}
  </section>;
}
