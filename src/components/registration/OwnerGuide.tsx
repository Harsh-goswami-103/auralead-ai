import Link from 'next/link';
import { CredentialForm } from '@/components/integrations/CredentialForm';
import { TestConnectionButton } from '@/components/integrations/TestConnectionButton';
import { testConnectionGate } from '@/components/integrations/vocabulary';
import { ImportWorkspace } from '@/components/leads/import/ImportWorkspace';
import { registrationBody, sourceLabels } from '@/lib/schemas/registration';
import type { AppCtx } from '@/server/auth/context';
import { hasCapability } from '@/server/auth/guards';
import { dbMode } from '@/server/auth/session';
import { loadLeadImportPage } from '@/server/services/leads/import';
import { getIntegrationSetup } from '@/server/services/integrations/center';
import { FirstLead } from './FirstLead';

const action = 'font-semibold text-aura underline underline-offset-4';
const row = 'border-t border-border-subtle py-3';
const connections = { maps: 'GOOGLE_PLACES', sheets: 'GOOGLE_SHEETS', meta: 'META_ADS' } as const;

export async function OwnerGuide({ ctx, storageDir, importId }: { ctx: AppCtx; storageDir: string; importId?: string }) {
  if (ctx.actor?.role !== 'USER' || !ctx.workspaceId || !hasCapability(ctx, 'integrations.manage')) return null;
  const registration = await ctx.db.businessRegistration.findFirst({
    where: { mode: dbMode(ctx.mode), status: 'APPROVED', workspaceId: ctx.workspaceId }, select: { details: true },
  });
  if (!registration) return null;
  const { sources } = registrationBody.parse(registration.details);
  const kinds = ['EMAIL_RESEND', 'WHATSAPP_CLOUD', ...sources.flatMap(source => source === 'manual' || source === 'files' ? [] : [connections[source]])] as const;
  const [upload, setups] = await Promise.all([
    loadLeadImportPage(ctx, { importId: importId && /^[a-zA-Z0-9_-]{1,64}$/.test(importId) ? importId : null, storageDir }),
    Promise.all(kinds.map(kind => getIntegrationSetup(ctx, kind))),
  ]);
  const { workspace } = upload;
  return <section className="min-w-0 space-y-3 rounded-xl border border-aura/30 bg-bg-1 p-5 text-sm">
    <h2 className="font-display text-xl font-semibold">Get started with {workspace.name}</h2>
    <p className="text-fg-2">You chose {sources.map(key => sourceLabels[key]).join(', ')}. Add a lead or bring in a list, then open <Link href="/dashboard/user/leads" className={action}>Leads</Link> to check scores and update each customer’s stage.</p>
    <details className={row}><summary className="cursor-pointer font-semibold">Add a lead manually</summary><FirstLead key={workspace.slug} workspaceSlug={workspace.slug} /></details>
    <details className={row} open={!!importId || undefined}><summary className="mb-3 cursor-pointer font-semibold">Import Excel or CSV</summary>
      <ImportWorkspace workspaceSlug={workspace.slug} basePath="/dashboard/user" leadsHref="/dashboard/user/leads" gate={null}
        consent={{ allowed: upload.canImportConsent, noticeDefault: upload.noticeDefault, attestationText: upload.attestationText, businessName: workspace.name }} initial={upload.current} />
    </details>
    <p className={row}><Link href="/dashboard/user/pricing" className={action}>Check your price list</Link> before preparing a quotation. Prices are in Indian rupees.</p>
    <details className={row}><summary className="cursor-pointer font-semibold">Connect email, WhatsApp and lead sources</summary>
      <p className="my-3 text-fg-2">Save each provider’s private settings here and test the connection. You can do this later. Your team can manage imports and campaigns from their assigned workspace.</p>
      {setups.map(({ card, entry, mode, webhookUrlPath }) => <details key={card.kind} id={'setup-' + entry.slug} className="rounded-lg border border-border-subtle p-3">
        <summary className="cursor-pointer font-medium">{entry.label} · {card.status === 'CONNECTED' ? 'Connected' : card.simulated ? 'Simulated' : 'Set up'}</summary>
        <div className="mt-3 space-y-4">
          <CredentialForm workspaceSlug={workspace.slug} workspaceName={workspace.name} kind={card.kind} kindSlug={entry.slug} label={entry.label}
            provider={entry.provider} mode={mode} timeZone={workspace.timezone} config={card.config} credentials={card.credentials} credentialProblem={card.credentialProblem} />
          {webhookUrlPath && <p className="break-all text-fg-2">Webhook path · {webhookUrlPath}</p>}
          <TestConnectionButton workspaceSlug={workspace.slug} kindSlug={entry.slug} label={entry.label}
            gate={testConnectionGate({ mode, canManage: true, status: card.status, label: entry.label, setupHref: '#setup-' + entry.slug })} />
        </div>
      </details>)}
    </details>
  </section>;
}
