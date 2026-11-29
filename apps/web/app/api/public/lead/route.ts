// Public enquiry endpoint used by the agency website widget (/widget/<slug>) and agencies' own forms.
// No sign-in: honeypot, database-backed rate limits and strict validation instead.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/client';
import { emitNotification, later } from '@/lib/db/notifications';
import { notifyStaff } from '@/lib/email/notify';
import { hit, clientIp } from '@/lib/rate-limit';
import { todayIST } from '@/lib/format';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: CORS_HEADERS });

const text = (max: number) => z.preprocess((v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim()), z.string().max(max));
const schema = z.object({
  slug: text(64).pipe(z.string().min(1, 'This form is not set up correctly.')),
  customerName: text(120).pipe(z.string().min(2, 'Please enter your name.')),
  customerEmail: text(254).pipe(z.union([z.literal(''), z.string().email('Please enter a valid email address.')])),
  customerPhone: text(32).pipe(z.union([z.literal(''), z.string().regex(/^\+?[\d\s().-]{6,20}$/, 'Please enter a valid phone number.')])),
  destinations: text(300).pipe(z.string().min(2, 'Please tell us where you want to go.')),
  originCity: text(80),
  travelDate: text(10).pipe(z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please pick a valid travel date.')])),
  nights: text(3).pipe(z.union([z.literal(''), z.string().regex(/^\d{1,2}$/, 'Nights must be a number from 1 to 60.')])),
  message: text(1000),
});

export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    const ct = req.headers.get('content-type') ?? '';
    body = ct.includes('application/json') ? await req.json() : Object.fromEntries((await req.formData()).entries());
    if (!body || typeof body !== 'object') throw new Error('bad body');
  } catch {
    return reply({ ok: false, error: 'We could not read the form. Please try again.' }, 400);
  }

  // Honeypot: robots fill the hidden field, people never see it. Pretend it worked.
  if (body._hp) return reply({ ok: true });

  const ip = clientIp(req);
  if (!(await hit(`lead:ip:${ip}`, 8, 600)).ok) {
    return reply({ ok: false, error: 'Too many requests. Please try again in a few minutes.' }, 429);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return reply({ ok: false, error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' }, 400);
  }
  const d = parsed.data;
  if (!d.customerEmail && !d.customerPhone) {
    return reply({ ok: false, error: 'Please add an email or a phone number so the agency can reply.' }, 400);
  }
  const nights = d.nights ? parseInt(d.nights, 10) : null;
  if (nights !== null && (nights < 1 || nights > 60)) return reply({ ok: false, error: 'Nights must be a number from 1 to 60.' }, 400);
  const travelDate = d.travelDate ? new Date(`${d.travelDate}T00:00:00Z`) : null;
  if (travelDate && (Number.isNaN(travelDate.getTime()) || d.travelDate < todayIST())) {
    return reply({ ok: false, error: 'Please pick a travel date that is not in the past.' }, 400);
  }

  const agency = await db.agency.findUnique({ where: { slug: d.slug }, select: { id: true, status: true } });
  if (!agency || agency.status !== 'ACTIVE') return reply({ ok: false, error: 'This form is not available.' }, 404);
  // Per agency, so one flood cannot fill an agency's lead list.
  if (!(await hit(`lead:agency:${agency.id}`, 300, 86400)).ok) {
    return reply({ ok: false, error: 'This form is busy right now. Please try again later.' }, 429);
  }

  const lead = await db.lead.create({
    data: {
      agencyId: agency.id,
      customerName: d.customerName,
      customerEmail: d.customerEmail || null,
      customerPhone: d.customerPhone || null,
      destinations: d.destinations,
      originCity: d.originCity || null,
      nights,
      travelDate,
      source: 'widget',
      status: 'NEW',
    },
  });
  if (d.message) {
    await db.leadNote.create({ data: { leadId: lead.id, authorId: null, kind: 'NOTE', body: `Message from the enquiry form:\n${d.message}` } });
  }

  await emitNotification({
    agencyId: agency.id,
    kind: 'LEAD_NEW',
    title: `New lead: ${d.customerName}`,
    body: `${d.destinations}${nights ? ` · ${nights} nights` : ''} (website form)`,
    href: `/leads/${lead.id}`,
  });
  // Email the owners after the customer's form has its answer, so Resend never slows the widget.
  later(() => notifyStaff({
    agencyId: agency.id,
    template: 'lead_new',
    data: {
      customerName: d.customerName, destination: `${d.destinations}${nights ? ` (${nights} nights)` : ''}`, travelDate: d.travelDate || undefined,
      phone: d.customerPhone || undefined, email: d.customerEmail || undefined, message: d.message || undefined,
      href: `/leads/${lead.id}`,
    },
  }));

  return reply({ ok: true });
}
