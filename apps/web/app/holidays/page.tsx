import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Plane, Users, CalendarRange, ArrowRight } from 'lucide-react';

export const dynamic = 'force-dynamic';

const SECTIONS = [
  {
    href: '/holidays/fit',
    icon: Plane,
    eyebrow: 'FIT',
    title: 'FIT packages',
    body: 'Free Independent Traveller — fully tailored, family-of-4 style trips with private transfers and chosen hotels.',
    cta: 'Browse FIT inventory',
    pill: { variant: 'neutral' as const, label: 'Most popular' },
  },
  {
    href: '/holidays/group',
    icon: Users,
    eyebrow: 'GIT',
    title: 'Group tours',
    body: 'Pre-set departure dates that pool customers from many agencies. Lower per-head cost, fixed itinerary.',
    cta: 'See upcoming departures',
    pill: { variant: 'neutral' as const, label: 'Fixed dates' },
  },
  {
    href: '/holidays/adhoc',
    icon: CalendarRange,
    eyebrow: 'ADHOC',
    title: 'Ad-hoc group',
    body: 'Build a private group quote (15+ pax) — weddings, corporate offsites, college tours. We help you source net rates.',
    cta: 'Request a quote',
    pill: { variant: 'neutral' as const, label: 'Quote-based' },
  },
];

export const metadata = { title: 'Holidays' };

export default function HolidaysPage() {
  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        eyebrow="Holidays"
        title="What kind of trip are you putting together?"
        description="Pick the product type that fits your customer. Each one has its own pricing model, inventory pool, and turnaround time."
      />

      <div className="grid gap-4 md:grid-cols-3">
        {SECTIONS.map(({ href, icon: Icon, eyebrow, title, body, cta, pill }) => (
          <Card key={href} className="lift group">
            <CardContent className="pt-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]">
                  <Icon className="w-5 h-5" />
                </div>
                <Pill variant={pill.variant}>{pill.label}</Pill>
              </div>
              <h2 className="text-[18px] font-extrabold tracking-[-0.01em] text-ink">{title} <span className="font-mono text-[12px] font-bold text-[rgb(var(--text-tertiary))] ml-1">{eyebrow}</span></h2>
              <p className="text-sm text-[rgb(var(--text-secondary))] leading-relaxed">{body}</p>
              <ButtonLink href={href as any} variant="ghost" className="gap-1.5 text-crimson-700 hover:text-crimson-900 hover:bg-transparent px-0">{cta}<ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" /></ButtonLink>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
