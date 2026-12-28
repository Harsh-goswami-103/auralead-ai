'use client';

import { useRef, useState, type FormEvent, type ComponentProps } from 'react';
import { useFormReady } from '@/components/patterns/use-form-ready';
import Link from 'next/link';
import { ArrowRight, Check, CircleCheck, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/components/ui/native-select';
import { RegistrationReview, steps } from '@/components/registration/Review';
import { postJson } from '@/components/patterns/api-client';
import { registrationBody, sourceLabels, type Registration, type SourceChoice } from '@/lib/schemas/registration';

const start: Registration = {
  business: { name: '', industry: '', location: '', website: '', description: '' },
  owner: { name: '', email: '', phone: '' },
  items: [], sources: [], channels: { email: null, whatsapp: null },
};

const instructions = [
  'Tell us about the business you want to manage.',
  'The owner will receive a private invitation at this address after approval.',
  'Add what you sell and its price in rupees. You can update the price list later.',
  'Where do you find potential customers? Choose all that apply. You can connect accounts after approval.',
  'Choose how you want to contact leads. Save your sender details here and connect privately after approval. You can skip this step.',
  'Check your details before sending them to the administrator. Your workspace opens after approval and invitation acceptance.',
];
const sourceTips = {
  maps: 'Find nearby businesses', files: 'Upload a list you already have', sheets: 'Use a shared spreadsheet',
  meta: 'Collect leads from Facebook and Instagram', manual: 'Enter contacts one at a time',
};
const keys = ['business', 'owner', 'items', 'sources', 'channels'] as const;
const labelStyle = 'flex min-w-0 flex-col gap-2 text-sm font-medium';
const sectionStyle = 'space-y-4 rounded-xl border border-border-subtle bg-bg-0/50 p-4';
const choiceStyle = 'flex cursor-pointer items-center gap-3 rounded-xl border border-border-subtle bg-bg-2 p-4 text-sm hover:border-aura/50 has-checked:border-aura has-checked:bg-aura/5';
const grid = 'grid gap-4 sm:grid-cols-2';

function Field({ label, value, update, ...props }: { label: string; value: string; update: (text: string) => void } & ComponentProps<typeof Input>) {
  return <label className={labelStyle}>{label}<Input {...props} value={value} onChange={event => update(event.target.value)} /></label>;
}

export function BusinessForm({ demo }: { demo: boolean }) {
  const ready = useFormReady();
  const [data, setData] = useState(start);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const { business, owner, items, sources, channels } = data;
  const update = (changes: Partial<Registration>) => { setData(state => ({ ...state, ...changes })); setError(''); };
  const setBusiness = (changes: Partial<typeof business>) => update({ business: { ...business, ...changes } });
  const setOwner = (changes: Partial<typeof owner>) => update({ owner: { ...owner, ...changes } });
  const setItem = (i: number, changes: Partial<Registration['items'][number]>) =>
    update({ items: items.map((item, index) => index === i ? { ...item, ...changes } : item) });
  const setChannels = (changes: Partial<typeof channels>) => update({ channels: { ...channels, ...changes } });
  const go = (next: number) => {
    setError('');
    setStep(next);
    requestAnimationFrame(() => title.current?.focus());
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const result = registrationBody.safeParse(data);
    if (!result.success) {
      const issue = result.error.issues.find(i => i.path[0] === keys[step] || step === 5);
      if (issue) {
        if (step === 5) go(Math.max(0, keys.findIndex(key => key === issue.path[0])));
        const number = typeof issue.path[1] === 'number' ? 'Item ' + (issue.path[1] + 1) + ' · ' : '';
        setError(number + issue.message);
        return;
      }
    }
    if (step < 5) return go(step + 1);
    if (!result.success) return;
    setBusy(true);
    const response = await postJson('/api/registrations', result.data);
    setBusy(false);
    if (!response.ok) {
      setError(response.status === 429 ? 'Too many attempts. Please try again in an hour.' : response.message);
      return;
    }
    setData(start);
    setDone(true);
    window.scrollTo(0, 0);
  }

  if (done) return <section role="status" className="mx-auto mt-12 max-w-xl space-y-5 rounded-2xl border border-border-subtle bg-bg-1 p-8">
    <CircleCheck className="size-10 text-aura" />
    <h1 className="font-display text-3xl font-semibold">Registration request received</h1>
    <p className="text-fg-2">{demo ? 'Open the sample admin dashboard to review your practice request.' :
      'An administrator will review your request. After approval, use your private invitation within 72 hours to set your password and open your workspace.'}</p>
    <p className="text-sm text-fg-2">Your dashboard will guide you through adding leads, checking your prices and connecting your accounts.</p>
    <Button asChild><Link href={demo ? '/api/demo/enter?section=admin' : '/guest'} prefetch={false}>{demo ? 'Review practice requests' : 'Explore the guest dashboard'}</Link></Button>
  </section>;

  return <>
    <h1 className="mb-6 font-display text-3xl font-semibold tracking-tight sm:text-4xl">Register your business</h1>
    <div className="grid items-start gap-5 md:grid-cols-[270px_minmax(0,1fr)]">
      <aside className="space-y-4 rounded-2xl border border-border-subtle bg-bg-1 p-5">
        <p className="text-sm font-semibold text-aura">Step {step + 1} of 6</p>
        <progress aria-label="Registration progress" className="block h-1.5 w-full overflow-hidden rounded-full accent-aura [&::-webkit-progress-bar]:bg-bg-3 [&::-webkit-progress-value]:bg-aura" max={6} value={step + 1} />
        <ol className="hidden space-y-3 md:block">
          {steps.map((name, i) => <li key={name} aria-current={step === i ? 'step' : undefined}>
            <button type="button" disabled={i >= step || busy} className={'flex w-full items-center gap-3 text-left text-sm enabled:cursor-pointer enabled:hover:text-aura ' + (step === i ? 'font-semibold text-fg-1' : 'text-fg-2')} onClick={() => go(i)}>
              <span className={'grid size-7 shrink-0 place-items-center rounded-full border ' + (i <= step ? 'border-aura/40 bg-aura/10 text-aura' : 'border-border-strong')}>{i < step ? <Check className="size-4" /> : i + 1}</span>{name}
            </button>
          </li>)}
        </ol>
      </aside>
      <form method="post" onSubmit={submit} noValidate aria-busy={!ready || busy} className="min-w-0 space-y-5 rounded-2xl border border-border-subtle bg-bg-1 p-5 shadow-lg sm:p-7">
        <header>
          <h2 ref={title} tabIndex={-1} className="font-display text-2xl font-semibold outline-none">{steps[step]}</h2>
          <p className="mt-2 text-sm leading-6 text-fg-2">{instructions[step]}</p>
        </header>
        <fieldset disabled={!ready || busy} className="min-w-0 space-y-4" key={step}>
          {step === 0 && <>
            <Field label="Business name" value={business.name} update={name => setBusiness({ name })} autoComplete="organization" placeholder="Willow Studio" maxLength={120} />
            <div className={grid}>
              <Field label="Industry" value={business.industry} update={industry => setBusiness({ industry })} placeholder="Home furnishings" maxLength={80} />
              <Field label="Location" value={business.location} update={location => setBusiness({ location })} placeholder="Pune, India" maxLength={150} />
            </div>
            <Field label="Website (optional)" value={business.website} update={website => setBusiness({ website })} autoComplete="url" placeholder="example.com" maxLength={300} />
            <label className={labelStyle}>Business description<Textarea value={business.description} onChange={e => setBusiness({ description: e.target.value })} maxLength={1000} placeholder="What do you sell, and who do you serve?" rows={4} /></label>
          </>}
          {step === 1 && <>
            <Field label="Owner’s name" value={owner.name} update={name => setOwner({ name })} autoComplete="name" maxLength={120} />
            <Field label="Email address" type="email" autoComplete="email" value={owner.email} update={email => setOwner({ email })} maxLength={254} />
            <Field label="Contact number" type="tel" autoComplete="tel" value={owner.phone} update={phone => setOwner({ phone })} maxLength={28} />
            <p className="text-sm text-fg-2">For numbers outside India, include the country code.</p>
          </>}
          {step === 2 && <>
            {items.map((item, i) => <div key={i} className={sectionStyle}>
              <div className="flex items-center justify-between"><h3 className="font-semibold">Item {i + 1}</h3>
                <Button type="button" variant="ghost" size="sm" onClick={() => update({ items: items.filter((_, n) => n !== i) })}><Trash2 />Remove</Button>
              </div>
              <div className={grid}>
                <label className={labelStyle}>Type<NativeSelect value={item.type} onChange={e => setItem(i, { type: e.target.value as typeof item.type })}><option>Product</option><option>Service</option></NativeSelect></label>
                <Field label="Price (₹)" inputMode="decimal" value={item.price} update={price => setItem(i, { price })} placeholder="250.00" maxLength={12} />
              </div>
              <Field label="Item name" value={item.name} update={name => setItem(i, { name })} maxLength={120} />
              <Field label="Description (optional)" value={item.description} update={description => setItem(i, { description })} maxLength={500} />
            </div>)}
            {items.length < 30 && <Button type="button" variant="outline" onClick={() => update({ items: [...items, { type: 'Product', name: '', price: '', description: '' }] })}><Plus />Add product or service</Button>}
          </>}
          {step === 3 && (Object.keys(sourceLabels) as SourceChoice[]).map(key => <label key={key} className={choiceStyle}>
            <input type="checkbox" className="size-4 accent-aura" checked={sources.includes(key)} onChange={e => update({ sources: e.target.checked ? [...sources, key] : sources.filter(s => s !== key) })} />
            <span><strong className="block">{sourceLabels[key]}</strong><span className="text-fg-2">{sourceTips[key]}</span></span>
          </label>)}
          {step === 4 && <>
            <label className={choiceStyle}><input type="checkbox" className="size-4 accent-aura" checked={!!channels.email} onChange={e => setChannels({ email: e.target.checked ? { sender: owner.email } : null })} />Email with Resend</label>
            {channels.email && <Field label="Sender email address" type="email" value={channels.email.sender} update={sender => setChannels({ email: { sender } })} maxLength={254} />}
            <label className={choiceStyle}><input type="checkbox" className="size-4 accent-aura" checked={!!channels.whatsapp} onChange={e => setChannels({ whatsapp: e.target.checked ? { number: owner.phone, phoneNumberId: '', wabaId: '' } : null })} />WhatsApp Business</label>
            {channels.whatsapp && <div className={sectionStyle}>
              <Field label="WhatsApp business number" type="tel" value={channels.whatsapp.number} update={number => setChannels({ whatsapp: { ...channels.whatsapp!, number } })} />
              <details><summary className="cursor-pointer text-sm text-fg-2">Already using WhatsApp Manager? Add IDs (optional)</summary>
                <div className="mt-3 space-y-3">
                  <Field label="Phone number ID" value={channels.whatsapp.phoneNumberId} update={phoneNumberId => setChannels({ whatsapp: { ...channels.whatsapp!, phoneNumberId } })} />
                  <Field label="WhatsApp Business Account ID" value={channels.whatsapp.wabaId} update={wabaId => setChannels({ whatsapp: { ...channels.whatsapp!, wabaId } })} />
                </div>
              </details>
            </div>}
            <p className="text-sm text-fg-2">Keep passwords and API keys private. Sending stays off until you connect your account.</p>
          </>}
          {step === 5 && <RegistrationReview data={data} edit={go} />}
        </fieldset>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-5">
          {step > 0 && <Button type="button" variant="ghost" disabled={busy} onClick={() => go(step - 1)}>Back</Button>}
          <Button type="submit" className="ml-auto" disabled={!ready || busy}>{!ready ? 'Loading form…' : busy ? 'Submitting…' : step === 5 ? 'Submit registration' : (step === 2 && !items.length) || (step === 4 && !channels.email && !channels.whatsapp) ? 'Skip for now' : 'Continue'}<ArrowRight aria-hidden="true" /></Button>
        </div>
      </form>
    </div>
  </>;
}
