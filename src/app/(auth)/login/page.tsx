import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DemoPersonaSignIn } from '@/components/patterns/DemoChrome';
import { ModeBanner } from '@/components/patterns/ModeBanner';
import { getConfig } from '@/lib/config';
import { PANEL_FOR_ROLE, PANEL_KEYS, PANELS } from '@/lib/domain/dashboard-access';
import { homeForRole } from '@/server/auth/demo-personas';
import { getPageContext } from '@/server/auth/page-context';
import { AuthFrame } from '../_components/auth-frame';
import { CredentialForm } from '../_components/credential-form';

export const metadata: Metadata = { title: { absolute: 'Sign in | AuraLead AI' } };
export const dynamic = 'force-dynamic';

/**
 * Live accounts require an invitation. Local demo visitors can choose a practice role.
 */
export default async function LoginPage({ searchParams }: { searchParams?: Promise<{ panel?: string | string[] }> } = {}) {
  const config = getConfig();
  const requested = (await searchParams)?.panel;
  const panel = PANEL_KEYS.find(key => key === requested);
  const page = panel ? await getPageContext() : null;
  const account = page?.session.user;
  if (account && PANEL_FOR_ROLE[account.globalRole] === panel) redirect(homeForRole(account.globalRole));
  const changeRole = panel && <Link href="/#dashboards" className="text-sm text-aura underline underline-offset-4">Choose another role</Link>;
  if (config.mode === 'demo') {
    return (
      <AuthFrame
        banner={<ModeBanner mode="demo" />}
        title="Open the demo"
        description={panel ? 'Choose a sample account for the ' + PANELS[panel].dashboard + '.' : 'Choose a sample account to explore a dashboard.'}
        footnote="Demo identities exist only in DEMO mode and never carry production privileges."
      >
        <DemoPersonaSignIn panel={panel} />
        {changeRole}
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title="Sign in"
      description={panel ? <>
        <p className="font-medium text-aura">{PANELS[panel].label}</p>
        {account ? <p className="mt-2">
          Your current account does not have access to the {PANELS[panel].dashboard}.{' '}
          <Link className="text-aura underline underline-offset-4" href={homeForRole(account.globalRole)}>Open my dashboard</Link>
          {' '}or sign in with a different account.
        </p> : <p className="mt-2">Use your account email and password to open the {PANELS[panel].dashboard}.</p>}
      </> : 'Accounts are created by invitation from your administrator.'}
      footnote="Five failed attempts lock the account for 15 minutes. Lost your password? Ask your administrator for a reset link."
    >
      <CredentialForm
        action="/api/app/auth/login"
        extra={panel ? { panel } : undefined}
        submitLabel="Sign in"
        pendingLabel="Signing in..."
        fields={[
          { name: 'email', label: 'Email', type: 'email', autoComplete: 'username' },
          { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
        ]}
      />
      {changeRole}
    </AuthFrame>
  );
}
