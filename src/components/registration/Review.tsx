import { sourceLabels, type Registration } from '@/lib/schemas/registration';

export const steps = ['Business details', 'Owner details', 'Products and services', 'Lead sources', 'Communication channels', 'Review and register'];

export function RegistrationReview({ data, edit }: { data: Registration; edit?: (step: number) => void }) {
  const { business, owner, items, sources, channels } = data;
  const groups = [
    [business.name, [business.industry, business.location].join(' · '), business.website, business.description],
    [owner.name, owner.email, owner.phone],
    items.length ? items.map(item => item.type + ' · ' + item.name + ' · ₹' + item.price + (item.description ? ' — ' + item.description : '')) : ['Add later'],
    [sources.map(key => sourceLabels[key]).join(', ')],
    [channels.email && 'Email · ' + channels.email.sender, channels.whatsapp && ['WhatsApp', channels.whatsapp.number, channels.whatsapp.phoneNumberId && 'Phone ID ' + channels.whatsapp.phoneNumberId, channels.whatsapp.wabaId && 'Business ID ' + channels.whatsapp.wabaId].filter(Boolean).join(' · '), !channels.email && !channels.whatsapp && 'Set up later'],
  ];
  return <div className="divide-y divide-border-subtle text-sm">
    {groups.map((lines, index) => <section key={index} className="py-3 first:pt-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{steps[index]}</h3>
        {edit && <button type="button" onClick={() => edit(index)} className="cursor-pointer text-aura underline underline-offset-4" aria-label={'Edit ' + steps[index]}>Edit</button>}
      </div>
      {lines.map((line,i) => line && <p key={i} className="text-fg-2 [overflow-wrap:anywhere]">{line}</p>)}
    </section>)}
  </div>;
}
