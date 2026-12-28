'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { postJson } from '@/components/patterns/api-client';
import { useCsrfToken } from '@/components/patterns/csrf';
import { useFormReady } from '@/components/patterns/use-form-ready';
import { firstLeadBody } from '@/lib/schemas/registration';

export function FirstLead({ workspaceSlug }: { workspaceSlug: string }) {
  const csrf = useCsrfToken();
  const ready = useFormReady();
  const router = useRouter();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const requestKey = key || crypto.randomUUID();
    const parsed = firstLeadBody.safeParse({ ...Object.fromEntries(new FormData(form)), requestKey, workspaceSlug });
    if (!parsed.success) return setMessage(parsed.error.issues[0]!.message);
    setKey(requestKey);
    setBusy(true);
    const response = await postJson<{ counts: { accepted: number; duplicate: number; review: number } }>('/api/app/leads/manual', parsed.data, csrf);
    setBusy(false);
    if (!response.ok) return setMessage(response.message);
    const { counts } = response.data;
    setMessage(counts.accepted ? 'Lead added. Open Leads to track their progress.' : counts.duplicate ? 'This contact is already in Leads.' :
      counts.review ? 'This contact may match another lead. Check your matches before following up.' : 'Check the email or phone number. Use a real contact instead of a placeholder.');
    if (counts.accepted) form.reset();
    setKey('');
    router.refresh();
  }
  return <form method="post" className="mt-3 space-y-3" onSubmit={save} noValidate onChange={() => { setKey(''); setMessage(''); }}>
    <p className="text-fg-2">Enter a name and at least one contact method. This does not give permission to send marketing messages.</p>
    <fieldset className="grid min-w-0 gap-3 md:grid-cols-3" disabled={!ready || busy}>
      <label>Lead name<Input name="name" maxLength={120} /></label>
      <label>Lead email<Input name="email" type="email" /></label>
      <label>Lead phone<Input name="phone" type="tel" /></label>
    </fieldset>
    <Button type="submit" disabled={!ready || busy}>{!ready ? 'Loading form…' : busy ? 'Saving…' : 'Save lead'}</Button>
    <p role="status">{message}</p>
  </form>;
}
