import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Plane, CalendarRange, ArrowRight } from 'lucide-react';

export const dynamic = 'force-dynamic';

const SECTIONS = [
  {
    href: '/suggested',
    icon: Plane,
    eyebrow: 'FIT',
    title: 'FIT packages',
    body: 'Free Independent Traveller: ready-made itineraries for couples and families that you clone and tailor.',
    cta: 'See suggested itineraries',
    pill: { variant: 'neutral' as const, label: 'Ready-made' },
  },
  {
    href: '/holidays/adhoc',
    icon: CalendarRange,
    eyebrow: 'ADHOC',
    title: 'Ad-hoc group',
    body: "Build a private group quote (15+ pax) — weddings, corporate offsites, college tours. Send us the brief and we'll get back to you.",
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
        description="Pick the product type that fits your customer."
      />

      <div className="grid gap-4 md:grid-cols-2">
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
