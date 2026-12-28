import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AuroraBackdrop } from '@/components/visual/AuroraBackdrop';
import { getConfig } from '@/lib/config';
import { BusinessForm } from './BusinessForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Register your business' };

export default function RegisterPage() {
  const demo = getConfig().mode === 'demo';
  return <main className="relative isolate min-h-screen overflow-hidden px-4 py-6 text-fg-1 sm:py-10">
    <AuroraBackdrop variant="hero" />
    <div className="mx-auto max-w-5xl">
      <div className="mb-7 flex items-center justify-between gap-3 text-sm">
        <Link href="/" className="inline-flex items-center gap-2 text-fg-2 hover:text-aura"><ArrowLeft className="size-4" />AuraLead AI</Link>
        <Link href="/login" className="text-aura hover:underline">Already registered? Sign in</Link>
      </div>
      {demo && <p className="mb-3 rounded-lg border border-demo/40 p-3 text-sm text-demo">Practice registration · Use sample details. No email will be sent.</p>}
      <BusinessForm demo={demo} />
    </div>
  </main>;
}
