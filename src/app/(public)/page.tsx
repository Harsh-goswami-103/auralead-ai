import type { Metadata } from 'next';
import { LandingPage } from '@/components/landing/LandingPage';
import { getConfig } from '@/lib/config';

export const metadata: Metadata = {
  title: { absolute: 'AuraLead AI: leads in, quotes out' },
  description: 'Find and score leads, automate follow-ups by WhatsApp and email, and create PDF quotations with AuraLead AI.',
};

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const config = getConfig();
  return <LandingPage mode={config.mode} />;
}
