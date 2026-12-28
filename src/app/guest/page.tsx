import { ArrowLeft, ChevronRight, ContactRound, MessagesSquare, Plug, PanelsTopLeft } from 'lucide-react';
import { getConfig } from '@/lib/config';
import { guestGroups } from '@/server/services/demo/sections';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Guest dashboard' };

const icons = [ContactRound, MessagesSquare, Plug, PanelsTopLeft];

function GuestTools({ origin }: { origin: string }) {
  return <nav aria-label="Demo tools" className="grid gap-4 md:grid-cols-2">
    {guestGroups.map((group, index) => {
      const Icon = icons[index]!;
      return <section key={group.title} className="min-w-0 rounded-xl border border-border-subtle bg-bg-2 p-4">
        <h2 className="mb-2 flex items-center gap-2 px-1 font-display text-lg font-semibold">
          <Icon aria-hidden="true" className="size-5 shrink-0 text-aura" />{group.title}
        </h2>
        <ul className="divide-y divide-border-subtle">
          {group.items.map(item => <li key={item.key}>
            <a href={origin + '/api/demo/enter?section=' + item.key} className="flex min-h-14 items-center justify-between gap-2 rounded-md px-1 py-2 hover:bg-bg-3 focus-visible:outline-2 focus-visible:outline-aura">
              <span><span className="block text-sm font-semibold">{item.title}</span>
                <span className="block text-xs leading-5 text-fg-2">{item.hint}</span></span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-2" />
            </a>
          </li>)}
        </ul>
      </section>;
    })}
  </nav>;
}

export default function GuestWorkspace() {
  const origin = getConfig().mode === 'demo' ? '' : process.env.AURALEAD_DEMO_ORIGIN?.trim().replace(/\/$/, '') || null;
  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 text-fg-1 sm:px-5 sm:py-8">
    <a href="/" className="inline-flex items-center gap-2 text-sm text-fg-2 hover:text-aura">
      <ArrowLeft className="size-4" aria-hidden="true" />AuraLead AI home
    </a>
    <header>
      <h1 className="font-display text-3xl font-semibold sm:text-4xl">Guest dashboard</h1>
      <p className="mt-2 max-w-3xl text-fg-2">{origin === null
        ? 'The guest workspace is temporarily unavailable. Please try again later.'
        : 'Choose a tool to explore with sample data. Messages and integrations are simulated.'}</p>
    </header>
    {origin !== null && <GuestTools origin={origin} />}
  </main>;
}
