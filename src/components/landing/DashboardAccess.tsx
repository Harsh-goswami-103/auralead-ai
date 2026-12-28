import Link from 'next/link';
import { Building2, ChevronRight, Shield, User } from 'lucide-react';
import { PANELS, PANEL_KEYS } from '@/lib/domain/dashboard-access';

const icons = { admin: Shield, user: Building2, employee: User };

export function DashboardAccess() {
  return (
    <nav id="dashboards" aria-labelledby="access-label" className="relative mx-auto flex w-full max-w-[1280px] scroll-mt-16 flex-col gap-3 px-4 pt-5 sm:px-6 lg:flex-row lg:items-center lg:gap-5 lg:px-8 lg:pt-7">
      <h2 id="access-label" className="shrink-0 text-sm font-medium text-fg-2">Sign in as</h2>
      <div className="grid min-w-0 flex-1 gap-2.5 md:grid-cols-[0.82fr_1.12fr_1.06fr] lg:gap-4">
        {PANEL_KEYS.map(panel => {
          const Icon = icons[panel];
          return (
            <Link key={panel} prefetch={false} href={'/login?panel=' + panel}
              className="group flex min-h-14 items-center gap-3 rounded-xl border border-aura/25 bg-bg-1/90 px-3 py-2.5 text-sm font-semibold text-fg-1 transition-colors hover:border-aura/70 hover:bg-bg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-aura lg:min-h-16 lg:px-4 lg:text-md">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-aura/10 text-aura">
                <Icon aria-hidden="true" className="size-5" />
              </span>
              {PANELS[panel].label}
              <ChevronRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-aura motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
