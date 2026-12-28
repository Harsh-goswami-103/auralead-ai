import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';

export type LandingMode = 'demo' | 'live';

export function PrimaryCta(props: { mode: LandingMode; size?: 'default' | 'sm' | 'lg'; className?: string }) {
  return (
    <Button asChild size={props.size ?? 'lg'} className={cn('font-semibold', props.className)}>
      <Link href="/guest" data-landing-cta="primary">
        Explore Demo
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}
