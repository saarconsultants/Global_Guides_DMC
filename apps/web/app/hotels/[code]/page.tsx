import { getHotelDetail, isLive } from '@gg/hotelbeds';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { ButtonLink } from '@/components/ui/button';
import { HotelDetailGallery } from '@/components/hotels/hotel-detail-gallery';
import { Star, MapPin, Mail, Phone, Globe, Check, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAgency } from '@/lib/auth/ctx';
import { cache } from 'react';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ from?: string }>;
}

// One supplier call per request, shared by the page and its title.
const loadHotel = cache((code: number) => getHotelDetail(code));

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const code = parseInt((await params).code.replace(/^HB-/, ''), 10);
  if (!isLive('hotels') || !Number.isFinite(code)) return { title: 'Hotel' };
  const hotel = await loadHotel(code).catch(() => null);
  return { title: hotel?.name ?? 'Hotel' };
}

export default async function HotelDetailPage({ params, searchParams }: PageProps) {
  // The proxy skips paths with a dot (HB-1234.5), so the page checks the session itself.
  await requireAgency();
  const { code: raw } = await params;
  const sp = await searchParams;
  const code = parseInt(raw.replace(/^HB-/, ''), 10);

  if (!isLive('hotels')) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-16 text-center">
        <PageHeader title="Hotel details" description="Hotel details aren't available right now. Please try again later." />
      </div>
    );
  }

  if (!Number.isFinite(code)) notFound();
  const hotel = await loadHotel(code);
  if (!hotel) notFound();

  // Only go back to a page on this site (searchParams are already decoded).
  const from = typeof sp.from === 'string' ? sp.from : '';
  const backHref = from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\') ? from : '/hotels';

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <Link href={backHref as any} className="inline-flex items-center gap-1.5 text-sm text-crimson-700 hover:underline">
        <ArrowLeft className="w-4 h-4" /> Back to results
      </Link>

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          {hotel.stars && (
            <span className="inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${hotel.stars} star`}>
              {Array.from({ length: hotel.stars }).map((_, i) => <Star key={i} className="w-4 h-4 fill-amber-700" />)}
            </span>
          )}
          <Pill variant="live">Live</Pill>
        </div>
        <h1 className="text-[28px] leading-[1.1] font-extrabold tracking-[-0.02em] text-ink">{hotel.name}</h1>
        {hotel.address && (
          <p className="text-sm text-[rgb(var(--text-secondary))] mt-1 inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4" /> {hotel.address}{hotel.city ? `, ${hotel.city}` : ''}
          </p>
        )}
      </div>

      {/* Gallery */}
      {hotel.images.length > 0 && <HotelDetailGallery images={hotel.images} hotelName={hotel.name} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        {/* Main */}
        <div className="space-y-6">
          {hotel.description && (
            <Card>
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold text-ink mb-2">About this property</h2>
                <p className="text-sm text-[rgb(var(--text-primary))] leading-relaxed whitespace-pre-line">{hotel.description}</p>
              </CardContent>
            </Card>
          )}

          {hotel.facilities.length > 0 && (
            <Card>
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold text-ink mb-3">Facilities &amp; amenities</h2>
                <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
                  {hotel.facilities.map((f) => (
                    <div key={f.name} className="flex items-center gap-2 text-sm text-[rgb(var(--text-primary))]">
                      <Check className="w-4 h-4 text-success-500 flex-shrink-0" /> {f.name}
                      {f.paid && <span className="text-xs text-[rgb(var(--text-secondary))]">(extra charge)</span>}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {hotel.roomTypes.length > 0 && (
            <Card>
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold text-ink mb-3">Room types</h2>
                <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">{hotel.roomTypes.map((r) => <li key={r}>{r}</li>)}</ul>
              </CardContent>
            </Card>
          )}

          {hotel.interestPoints.length > 0 && (
            <Card>
              <CardContent className="pt-6">
                <h2 className="text-lg font-semibold text-ink mb-3">Nearby</h2>
                <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">{hotel.interestPoints.map((p) => <li key={p.name}>{p.name}{p.distance ? <span className="text-[rgb(var(--text-secondary))]"> · {Math.round(Number(p.distance))} m</span> : null}</li>)}</ul>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar: contact + map */}
        <aside className="space-y-4">
          <Card>
            <CardContent className="pt-6 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Property contact</h3>
              {hotel.phone && (
                <a href={`tel:${hotel.phone}`} className="flex items-center gap-2 text-sm text-[rgb(var(--text-primary))] hover:text-crimson-700">
                  <Phone className="w-4 h-4 text-crimson-700" /> {hotel.phone}
                </a>
              )}
              {hotel.email && (
                <a href={`mailto:${hotel.email}`} className="flex items-center gap-2 text-sm text-[rgb(var(--text-primary))] hover:text-crimson-700 break-all">
                  <Mail className="w-4 h-4 text-crimson-700" /> {hotel.email}
                </a>
              )}
              {hotel.web && (
                <a href={hotel.web.startsWith('http') ? hotel.web : `https://${hotel.web}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-[rgb(var(--text-primary))] hover:text-crimson-700 break-all">
                  <Globe className="w-4 h-4 text-crimson-700" /> Website
                </a>
              )}
              {!hotel.phone && !hotel.email && !hotel.web && (
                <p className="text-xs text-[rgb(var(--text-secondary))]">Contact details not published for this property.</p>
              )}
            </CardContent>
          </Card>

          {hotel.latitude && hotel.longitude && (() => {
            const lat = hotel.latitude!, lon = hotel.longitude!;
            const d = 0.012; // ~1.3km bbox around the marker
            const bbox = `${lon - d}%2C${lat - d}%2C${lon + d}%2C${lat + d}`;
            const embed = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lon}`;
            return (
              <Card>
                <CardContent className="pt-6">
                  <h3 className="text-sm font-semibold text-ink mb-2 inline-flex items-center gap-1.5"><MapPin className="w-4 h-4 text-crimson-700" />Location</h3>
                  <div className="rounded-md overflow-hidden border border-border-subtle">
                    <iframe
                      title={`Map of ${hotel.name}`}
                      src={embed}
                      className="w-full aspect-video"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${lat},${lon}`}
                    target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-crimson-700 hover:underline mt-2"
                  >
                    Open in Google Maps →
                  </a>
                  <p className="text-[10px] text-[rgb(var(--text-tertiary))] mt-1 font-mono">{lat.toFixed(4)}, {lon.toFixed(4)}</p>
                </CardContent>
              </Card>
            );
          })()}

          <ButtonLink href={backHref as any} variant="secondary" className="w-full">Back to search results</ButtonLink>
        </aside>
      </div>
    </div>
  );
}
