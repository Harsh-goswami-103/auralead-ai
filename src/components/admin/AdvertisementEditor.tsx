'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import type { RenderedPromo } from '@/lib/domain/promo';

const names = { email: 'Email', whatsapp: 'WhatsApp' };
type Channel = keyof typeof names;

export function AdvertisementEditor({ csrfToken, promo, ready, status }: {
  csrfToken: string;
  promo: RenderedPromo;
  ready: Record<Channel, boolean>;
  status: Record<Channel, string>;
}) {
  const originals = { email: promo.emailText, whatsapp: promo.whatsappText };
  const [channel, setChannel] = useState<Channel>('email');
  const [drafts, setDrafts] = useState(originals);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const router = useRouter();
  function updateDraft(text: string) {
    setDrafts(current => ({ ...current, [channel]: text }));
  }
  const canSend = ready[channel] && status[channel] === 'No test sent' && drafts[channel].trim().length > 0 &&
    (channel !== 'whatsapp' || drafts.whatsapp === originals.whatsapp);
  async function send() {
    if (!canSend || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/promo', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body: JSON.stringify({ channel, draft: drafts[channel] }) });
      const result = await res.json();
      setNotice(result.message ?? 'Check delivery status for the latest result.');
    } catch {
      setNotice('The connection was interrupted. Refresh the delivery status before trying again.');
    } finally { setBusy(false); router.refresh(); }
  }
  return <>
    <section className="space-y-4 rounded-xl border border-border-subtle bg-bg-2 p-5">
      <h2 className="font-display text-2xl font-semibold">Prepare your advertisement</h2>
      <label className="flex items-center gap-3">Message type
        <select className="rounded-md border border-border-subtle bg-bg-0 p-2" disabled={busy} value={channel} onChange={e => { setChannel(e.target.value as Channel); setEditing(false); setNotice(''); }}>
          <option value="email">Email</option><option value="whatsapp">WhatsApp</option>
        </select>
      </label>
      {editing ? <label className="block">Advertisement text<textarea className="mt-2 block min-h-64 w-full rounded-md border border-border-subtle bg-bg-0 p-3" maxLength={2500} value={drafts[channel]} onChange={e => updateDraft(e.target.value)} /></label>
      : <article className="rounded-lg bg-bg-0 p-5" aria-label="Advertisement preview">{channel === 'email' && <h3 className="mb-4 font-semibold">{promo.subject}</h3>}<p className="whitespace-pre-wrap text-sm leading-relaxed">{drafts[channel] || 'Your advertisement is empty.'}</p></article>}
      <div className="flex flex-wrap gap-2"><Button disabled={busy} variant="secondary" onClick={() => setEditing(!editing)}>{editing ? 'Preview advertisement' : 'Edit advertisement'}</Button>
      {drafts[channel] !== originals[channel] && <Button disabled={busy} variant="outline" onClick={() => updateDraft(originals[channel])}>Restore template</Button>}</div>
    </section>
    <section className="space-y-3 rounded-xl border border-border-subtle bg-bg-2 p-5"><h2 className="font-display text-2xl font-semibold">Test delivery</h2>
      <p>Each channel allows one test to the authorized recipient.</p>
      {!ready[channel] && <p className="text-sm text-fg-2">Check the provider settings and make sure outbound delivery is enabled.</p>}
      {channel === 'whatsapp' && drafts.whatsapp !== originals.whatsapp && <p>Restore the approved template before sending a WhatsApp test.</p>}
      <Button disabled={!canSend || editing || busy} onClick={send}>{busy ? 'Sending…' : 'Send test ' + names[channel]}</Button>
      <p role="status">{notice}</p>
      <h3 className="font-semibold">Delivery status</h3><ul className="text-sm"><li>Email · {status.email}</li><li>WhatsApp · {status.whatsapp}</li></ul>
      <Button variant="outline" onClick={() => { router.refresh(); setNotice('Showing the latest recorded provider status.'); }}>Refresh status</Button>
    </section>
  </>;
}
