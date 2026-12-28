/**
 * Platform admin home, "Global metrics" (T09, M1; T25): platform health, account counts, the global
 * business totals and one row per workspace, all read by `loadPlatformMetrics` (services/metrics)
 * in a fixed number of statements. Aggregates only, never tenant records: drilling into a
 * workspace's records goes through the audited adminContext (T29). Business totals and the
 * workspace table use the same definitions as each owner's command center (printed under the
 * table); confirmed revenue reads unavailable because AuraLead records no payments (O6).
 *
 * Look (design spec §6): the PageHeader with its "As of" time, then the two platform health cards,
 * each with its state chip in the card header: the worker (its facts, and how far the last
 * heartbeat is into the stale window as a static bar) and outbound delivery (read through the same
 * pause model as Jobs and queue, so a hand-made outbound.lock shows here too, with its three
 * switches), then the account counts as tiles in one description
 * list (each role tile in the signature hue of the panel those people use: workspace owners and
 * members the Client panel's aura, employees the Operator panel's zest, super admins this panel's
 * flare; disabled accounts turn danger only when there are any), then links to the admin tools.
 * Values are final from the first frame. The word "Running" appears once (the worker state).
 */
import { registrationQueue } from '@/server/services/admin/registrations';
import { RegistrationQueue } from '@/components/admin/RegistrationQueue';
import { AdvertisementEditor } from '@/components/admin/AdvertisementEditor';
import { deliveryStatus } from '@/server/services/demo/promo-receipt';
import { getLocalPromoStatus } from '@/server/services/demo/promo-send';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CircleSlash,
  ClipboardCheck,
  Cpu,
  Crown,
  Gauge,
  HeartCrack,
  HeartPulse,
  ListChecks,
  MessagesSquare,
  Send,
  ShieldCheck,
  TrendingUp,
  UserCog,
  UserRoundX,
  UsersRound,
  Webhook,
} from 'lucide-react';
import { formatAge } from '@/components/admin/admin-vocabulary';
import { DetailField } from '@/components/admin/DetailField';
import { InlineEmpty } from '@/components/admin/InlineEmpty';
import { MetricTile } from '@/components/admin/MetricTile';
import { OutboundSources, OutboundStateChip, pauseSources } from '@/components/admin/OutboundState';
import { SectionTitle } from '@/components/admin/SectionTitle';
import { StatusChip } from '@/components/admin/StatusChip';
import { RefreshButton } from '@/components/metrics/RefreshButton';
import { WorkspaceMetricsTable } from '@/components/metrics/WorkspaceMetricsTable';
import { PageHeader } from '@/components/patterns/PageHeader';
import { SectionCard } from '@/components/patterns/SectionCard';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { BorderBeam } from '@/components/visual/BorderBeam';
import { Reveal } from '@/components/visual/Reveal';
import { SpotlightCard } from '@/components/visual/SpotlightCard';
import { formatDateTime } from '@/lib/format/date';
import { formatINR } from '@/lib/money';
import { getPageContext } from '@/server/auth/page-context';
import { getRuntime } from '@/server/boot';
import { CONFIRMED_REVENUE } from '@/server/services/metrics/definitions';
import { loadPlatformMetrics, PLATFORM_METRICS, type PlatformMetrics } from '@/server/services/metrics/platform';
import { WORKER_STALE_AFTER_MS } from '@/server/services/shell/panel-home';

export const metadata: Metadata = { title: 'Global metrics' };
export const dynamic = 'force-dynamic';

/** A stretched link's focus ring goes around the whole card (its ::after), not the title text. */
const STRETCHED_FOCUS = 'focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-aura';

const TOOLS = [
  {
    href: '/dashboard/admin/jobs',
    title: 'Jobs and queue',
    body: 'Worker liveness, the outbound pause, every job with its attempts, and safe retries.',
    icon: ListChecks,
  },
  {
    href: '/dashboard/admin/webhooks',
    title: 'Webhooks',
    body: 'Stored provider deliveries with redacted payloads, the jobs that processed them, and rejections.',
    icon: Webhook,
  },
  {
    href: '/dashboard/admin/productivity',
    title: 'Employee productivity',
    body: 'Per-employee counts from the audit trail for the last 7 or 30 days, each with its definition. No combined score.',
    icon: Gauge,
  },
] as const;

export default async function AdminHomePage() {
  const page = await getPageContext();
  if (!page) redirect('/login');
  const { config } = getRuntime();
  const promo = config.mode === 'live' && page.ctx.actor?.role === 'SUPER_ADMIN' ? getLocalPromoStatus(config) : null;
  const home = await loadPlatformMetrics(page.ctx, {
    envOutboundPaused: config.outboundPaused,
    lockFile: config.paths.outboundLockFile,
  });
  const asOf = home.asOf;
  const { people, worker, outbound, totals } = home;
  const workspaces = totals.workspaces;
  const paused = workspaces.automationPaused;
  const beatAge = worker ? Math.max(0, asOf.getTime() - worker.lastBeatAt.getTime()) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Platform admin"
        title="Global metrics"
        description={`Counts for this ${page.ctx.mode === 'demo' ? 'DEMO' : 'LIVE'} database. Workspace records open only through an audited drilldown.`}
        meta={`As of ${formatDateTime(asOf)}`}
        actions={<RefreshButton />}
      />

      <RegistrationQueue mode={config.mode} queue={await registrationQueue(page.ctx)} />
      {promo && <details className="space-y-3 rounded-xl border border-border-subtle bg-bg-1 p-5">
        <summary className="cursor-pointer font-semibold">Promotional message tests</summary>
        <AdvertisementEditor csrfToken={page.csrfToken} promo={promo.promo}
          ready={{
            email: promo.email.ready && !home.outboundPaused,
            whatsapp: promo.whatsapp.ready && !!promo.whatsapp.templateName && !!process.env.LOCAL_TEST_WA_BUSINESS_ACCOUNT_ID && !home.outboundPaused,
          }}
          status={{
            email: await deliveryStatus(config.paths.modeDir, 'email'),
            whatsapp: await deliveryStatus(config.paths.modeDir, 'whatsapp'),
          }} />
      </details>}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Reveal delay={0.06} className="flex min-w-0">
          <SectionCard
            title={
              <SectionTitle icon={<Cpu />} hue="volt">
                Worker
              </SectionTitle>
            }
            meta="Background jobs: sends, AI drafts, PDFs, webhook processing."
            actions={<WorkerChip worker={worker} />}
            className="flex-1"
            accent
          >
            {worker === null ? (
              <InlineEmpty icon={<HeartCrack />}>No worker has reported yet. Start it with npm run worker.</InlineEmpty>
            ) : (
              <>
                <HeartbeatWindow ageMs={beatAge ?? 0} running={worker.running} />
                {worker.running ? null : (
                  <p className="flex items-start gap-2 rounded-lg border border-danger/35 bg-danger/8 px-3 py-2.5 text-sm text-fg-1">
                    <HeartCrack aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" />
                    The worker stopped reporting. Restart it with npm run worker.
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border-subtle bg-bg-0/40 p-3">
                  <DetailField label="Last heartbeat" value={formatDateTime(worker.lastBeatAt)} className="col-span-2 sm:col-span-1" />
                  <DetailField label="Activity" value={worker.running ? (worker.currentJobId ? 'Processing a job' : 'Idle, waiting for due jobs') : 'Not reporting'} className="col-span-2 sm:col-span-1" />
                  <DetailField label="Worker id" value={worker.workerId} mono />
                  <DetailField
                    label="Current job"
                    value={
                      worker.running && worker.currentJobId ? (
                        <Link href={`/dashboard/admin/jobs/${worker.currentJobId}`} className="font-mono text-[13px] break-all text-cyan underline-offset-4 hover:underline">
                          {worker.currentJobId}
                        </Link>
                      ) : (
                        'None'
                      )
                    }
                  />
                </dl>
              </>
            )}
          </SectionCard>
        </Reveal>

        <Reveal delay={0.1} className="flex min-w-0">
          <SectionCard
            title={
              <SectionTitle icon={<Send />}>
                Outbound delivery
              </SectionTitle>
            }
            meta="Any one switch holds every WhatsApp and email send."
            actions={<OutboundStateChip paused={home.outboundPaused} size="md" />}
            className={cn('flex-1', home.outboundPaused && 'border-danger/45 [--grad-hairline:linear-gradient(var(--danger),var(--danger))]')}
            accent
          >
            {home.outboundPaused ? null : <BorderBeam duration={10} />}
            {home.outboundPaused ? (
              <p className="text-sm text-fg-1">{outbound ? `Held by ${pauseSources(outbound).join(', ')}. Nothing new passes preflight.` : 'Paused globally. Nothing new passes preflight.'}</p>
            ) : null}
            {outbound ? <OutboundSources state={outbound} /> : null}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
              <p className="text-sm text-fg-2">
                <span className="tabular font-medium text-fg-1">{paused}</span> {paused === 1 ? 'workspace has' : 'workspaces have'} automation paused
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link href="/dashboard/admin/jobs">
                  Pause controls
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </SectionCard>
        </Reveal>
      </div>

      <section aria-labelledby="accounts-heading" className="flex flex-col gap-3">
        <Reveal as="h2" delay={0.12} id="accounts-heading" className="font-display text-lg font-semibold text-fg-1">
          Workspaces and accounts
        </Reveal>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <MetricTile
            index={0}
            label="Workspaces"
            value={workspaces.total.toLocaleString('en-IN')}
            hue="client"
            icon={<Building2 />}
            hint={`${workspaces.active} active, ${workspaces.suspended} suspended`}
          />
          <MetricTile index={1} label="Owners" value={people.owners.toLocaleString('en-IN')} hue="client" icon={<Crown />} hint="Client panel" />
          <MetricTile index={2} label="Members" value={people.members.toLocaleString('en-IN')} hue="client" icon={<UsersRound />} hint="Client panel" />
          <MetricTile index={3} label="Employees" value={people.employees.toLocaleString('en-IN')} hue="operator" icon={<UserCog />} hint={`${home.activeAssignments} active assignments`} />
          <MetricTile index={4} label="Super admins" value={people.superAdmins.toLocaleString('en-IN')} hue="admin" icon={<ShieldCheck />} hint="Platform admin" />
          <MetricTile
            index={5}
            label="Disabled"
            value={people.disabled.toLocaleString('en-IN')}
            hue={people.disabled > 0 ? 'danger' : 'neutral'}
            icon={<UserRoundX />}
            hint={people.disabled > 0 ? 'accounts that cannot sign in' : 'no accounts disabled'}
          />
        </dl>
      </section>

      <section aria-labelledby="business-heading" className="flex flex-col gap-3">
        <Reveal as="h2" delay={0.14} id="business-heading" className="font-display text-lg font-semibold text-fg-1">
          Leads and quotations, all workspaces
        </Reveal>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <MetricTile index={0} label={PLATFORM_METRICS.leads.label} value={totals.leads.toLocaleString('en-IN')} hue="client" icon={<UsersRound />} hint={`${totals.newLeads.toLocaleString('en-IN')} new in 7 days`} />
          <MetricTile index={1} label={PLATFORM_METRICS.openConversations.label} value={totals.openConversations.toLocaleString('en-IN')} hue="client" icon={<MessagesSquare />} hint="Not closed" />
          <MetricTile index={2} label={PLATFORM_METRICS.quotesAwaitingApproval.label} value={totals.quotesAwaitingApproval.toLocaleString('en-IN')} hue="client" icon={<ClipboardCheck />} hint="Drafts" />
          <MetricTile index={3} label={PLATFORM_METRICS.pipelineValue.label} value={formatINR(totals.pipelineValue.paise)} hue="client" icon={<TrendingUp />} hint={`${totals.pipelineValue.count.toLocaleString('en-IN')} sent or opened`} />
          <MetricTile index={4} label={PLATFORM_METRICS.acceptedQuoteValue.label} value={formatINR(totals.acceptedQuoteValue.paise)} hue="client" icon={<BadgeCheck />} hint={`${totals.acceptedQuoteValue.count.toLocaleString('en-IN')} accepted; not payments`} />
          <MetricTile index={5} label={totals.confirmedRevenue.label} value={totals.confirmedRevenue.value} hue="neutral" icon={<CircleSlash />} hint={totals.confirmedRevenue.reason} />
        </dl>
        <p className="text-xs text-fg-2">{CONFIRMED_REVENUE.definition}</p>
      </section>

      <SectionCard
        title={
          <SectionTitle icon={<Building2 />} hue="volt">
            Workspaces
          </SectionTitle>
        }
        meta={`${home.workspaces.length.toLocaleString('en-IN')} in this ${page.ctx.mode === 'demo' ? 'DEMO' : 'LIVE'} database. Counts and sums only; opening a workspace's records is an audited drilldown.`}
      >
        {home.workspaces.length === 0 ? (
          <InlineEmpty icon={<Building2 />}>No workspaces yet.</InlineEmpty>
        ) : (
          <WorkspaceMetricsTable
            rows={home.workspaces}
            definitions={{
              people: PLATFORM_METRICS.people,
              assignments: PLATFORM_METRICS.assignments,
              leads: PLATFORM_METRICS.leads,
              newLeads: PLATFORM_METRICS.newLeads,
              openConversations: PLATFORM_METRICS.openConversations,
              quotesAwaitingApproval: PLATFORM_METRICS.quotesAwaitingApproval,
              pipelineValue: PLATFORM_METRICS.pipelineValue,
              acceptedQuoteValue: PLATFORM_METRICS.acceptedQuoteValue,
              lastActivity: PLATFORM_METRICS.lastActivity,
            }}
          />
        )}
      </SectionCard>

      <nav aria-label="Admin tools" className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TOOLS.map((tool, i) => {
          const Icon = tool.icon;
          return (
            <Reveal key={tool.href} delay={0.18 + i * 0.05} inView className="flex min-w-0">
              <SpotlightCard className="group relative flex-1 p-4 transition-[translate,border-color] duration-fast ease-enter hover:border-panel/45 has-[a:focus-visible]:border-panel/45 motion-safe:hover:-translate-y-0.5 sm:p-5">
                <div className="flex items-start gap-4">
                  <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-panel/14 text-panel ring-1 ring-panel/30 ring-inset">
                    <Icon className="size-5" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Link href={tool.href} className={cn('font-display text-lg font-semibold text-fg-1 after:absolute after:inset-0 after:rounded-xl', STRETCHED_FOCUS)}>
                      {tool.title}
                    </Link>
                    <p className="text-sm text-fg-2">{tool.body}</p>
                  </div>
                  <ArrowRight aria-hidden="true" className="mt-1 size-5 shrink-0 text-fg-3 transition-transform duration-fast group-hover:text-panel motion-safe:group-hover:translate-x-0.5" />
                </div>
              </SpotlightCard>
            </Reveal>
          );
        })}
      </nav>
    </div>
  );
}

/** The worker state chip: the one element on this page whose text is exactly "Running". */
function WorkerChip(props: { worker: PlatformMetrics['worker'] }) {
  const { worker } = props;
  if (worker === null) return <StatusChip entry={{ label: 'No heartbeat yet', tone: 'neutral', icon: HeartCrack }} state="none" size="md" />;
  return (
    <StatusChip
      entry={worker.running ? { label: 'Running', tone: 'success', icon: HeartPulse } : { label: 'Worker not running', tone: 'danger', icon: HeartCrack }}
      state={worker.running ? 'running' : 'stale'}
      size="md"
    />
  );
}

/**
 * The worker's pulse as one fact: how long since the last heartbeat (final value from the first
 * frame, never ticking), and a static bar of how far that is into the stale window
 * (WORKER_STALE_AFTER_MS). Success inside the window, danger and full once the worker is stale.
 * The text carries the value; the bar is decorative.
 */
function HeartbeatWindow(props: { ageMs: number; running: boolean }) {
  const share = Math.min(1, props.ageMs / WORKER_STALE_AFTER_MS);
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="tabular font-display text-3xl font-semibold text-fg-1">{formatAge(props.ageMs)}</span>
        <span className="text-sm text-fg-2">since the last heartbeat</span>
      </p>
      <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-bg-2 ring-1 ring-border-subtle ring-inset">
        <span className={cn('block h-full rounded-full', props.running ? 'bg-success' : 'bg-danger')} style={{ width: `${Math.max(3, share * 100)}%` }} />
      </span>
      <p className="text-xs text-fg-2">Marked not running after {formatAge(WORKER_STALE_AFTER_MS)} without one.</p>
    </div>
  );
}
