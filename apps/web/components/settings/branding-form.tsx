'use client';
import { useState, useTransition } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { BrandingPreview } from './branding-preview';
import { saveAgencyBrandingAction } from '@/app/actions/branding';
import { Eye, Copy, Upload, X } from 'lucide-react';

const MAX_LOGO_BYTES = 250_000; // ~250 KB — keep the stored data URL small

interface Props {
  initial: {
    name: string;
    tagline: string | null;
    logoUrl: string | null;
    primaryColor: string | null;
    accentColor: string | null;
    footerText: string | null;
    supportEmail: string | null;
    supportPhone: string | null;
    markupPct: number;
  };
}

export function BrandingForm({ initial }: Props) {
  // Controlled fields so the live preview updates as you type.
  const [name, setName] = useState(initial.name);
  const [tagline, setTagline] = useState(initial.tagline ?? '');
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl ?? '');
  // The link field shows only a pasted web link, never an uploaded image or a built-in path.
  const [logoLink, setLogoLink] = useState(/^https?:\/\//i.test(initial.logoUrl ?? '') ? initial.logoUrl ?? '' : '');
  const [primaryColor, setPrimaryColor] = useState(initial.primaryColor ?? '#0369A1');
  const [accentColor, setAccentColor] = useState(initial.accentColor ?? '#C9A24A');
  const [footerText, setFooterText] = useState(initial.footerText ?? '');
  const [supportEmail, setSupportEmail] = useState(initial.supportEmail ?? '');
  const [supportPhone, setSupportPhone] = useState(initial.supportPhone ?? '');
  const [markupPct, setMarkupPct] = useState(String(initial.markupPct));
  const [pending, start] = useTransition();

  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Invalid file', 'Choose an image (PNG, JPG, or SVG).'); return; }
    if (file.size > MAX_LOGO_BYTES) { toast.error('Image too large', 'Please use a logo under 250 KB (a 256×256 PNG is plenty).'); return; }
    const reader = new FileReader();
    reader.onload = () => { setLogoUrl(String(reader.result)); setLogoLink(''); toast.success('Logo loaded', 'Click Save settings to apply it.'); };
    reader.onerror = () => toast.error('Could not read file', 'Try a different image.');
    reader.readAsDataURL(file);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set('name', name); fd.set('tagline', tagline); fd.set('logoUrl', logoUrl);
    fd.set('primaryColor', primaryColor); fd.set('accentColor', accentColor);
    fd.set('footerText', footerText); fd.set('supportEmail', supportEmail); fd.set('supportPhone', supportPhone);
    fd.set('markupPct', markupPct);
    start(async () => {
      try {
        const r = await saveAgencyBrandingAction(fd);
        if (!r.ok) { toast.error('Not saved', r.error ?? 'Please try again.'); return; }
        toast.success('Settings saved', 'Your branding will appear on every new proposal share link.');
      } catch {
        toast.error('Save failed', 'Please try again.');
      }
    });
  }

  return (
    // Phone order: fields → preview → Save. Desktop: fields + Save left, preview right.
    <form onSubmit={submit} className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-6">
      <div className="space-y-6 min-w-0 lg:col-start-1 lg:row-start-1">
        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">Agency profile</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><Label required>Agency name</Label><Input value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div><Label>Tagline</Label><Input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Smarter outbound trips, faster." /></div>
              <div><Label>Support email</Label><Input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} /></div>
              <div><Label>Support phone</Label><Input value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} /></div>
              <div className="sm:col-span-2"><Label>Footer text (shown on customer proposal)</Label><Input value={footerText} onChange={(e) => setFooterText(e.target.value)} placeholder="e.g. Licensed travel agent · Mumbai" /></div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">White-label branding</h2>
            <p className="text-xs text-[rgb(var(--text-secondary))]">Your logo and colours show on every customer-facing proposal page. The platform brand disappears from your customer's view.</p>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <Label>Logo</Label>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-md border border-border-subtle bg-surface-2 flex items-center justify-center overflow-hidden flex-shrink-0">
                    {logoUrl
                      ? <img src={logoUrl} alt="Logo preview" className="w-full h-full object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
                      : <span className="text-[10px] text-[rgb(var(--text-tertiary))] text-center px-1">No logo</span>}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 text-sm font-medium text-crimson-700 hover:underline cursor-pointer rounded focus-within:ring-2 focus-within:ring-crimson-500">
                      <Upload className="w-3.5 h-3.5" /> Upload logo
                      <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={onLogoFile} className="sr-only" />
                    </label>
                    {logoUrl && (
                      <button type="button" onClick={() => { setLogoUrl(''); setLogoLink(''); }} className="hit-area inline-flex items-center gap-1 text-xs text-[rgb(var(--text-secondary))] hover:text-danger-500">
                        <X className="w-3 h-3" /> Remove
                      </button>
                    )}
                  </div>
                </div>
                {/* Only a pasted web link is shown here — uploaded images and built-in paths stay hidden. */}
                <Input aria-label="Logo image link" type="url" value={logoLink} onChange={(e) => { setLogoLink(e.target.value); setLogoUrl(e.target.value); }} placeholder="…or paste an image link (https://)" className="mt-2" />
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">Square PNG/JPG, 256×256+ recommended (under 250 KB). Uploads are stored with your branding.</p>
              </div>
              <div className="grid grid-cols-1 gap-4">
                <ColorField label="Primary colour" hint="Price stub, buttons and day markers" value={primaryColor} onChange={setPrimaryColor} />
                <ColorField label="Accent colour" hint="Request-changes button" value={accentColor} onChange={setAccentColor} />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">Markup default</h2>
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <Label>Default markup %</Label>
                <Input value={markupPct} onChange={(e) => setMarkupPct(e.target.value)} type="number" step="0.1" min="0" max="100" />
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">Applied automatically over net cost. You can override per proposal at save time.</p>
              </div>
            </div>
          </CardContent>
        </Card>

      </div>

      <aside className="space-y-4 min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <BrandingPreview agency={{ name, tagline, logoUrl, primaryColor, accentColor }} />
      </aside>

      <div className="flex flex-wrap items-center justify-end gap-3 lg:col-start-1 lg:row-start-2">
        <Button type="button" variant="ghost" onClick={() => window.open('/p/preview', '_blank')} className="gap-1.5"><Eye className="w-4 h-4" />Preview as customer</Button>
        <Button type="submit" disabled={pending} className="gap-2">
          {pending ? <><Spinner size="sm" className="text-white" />Saving…</> : 'Save settings'}
        </Button>
      </div>
    </form>
  );
}

function ColorField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="min-w-0">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-12 shrink-0 rounded-md border border-border cursor-pointer" />
        <Input aria-label={`${label} hex value`} value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} className="font-mono min-w-0 flex-1 max-w-[140px]" />
        <button type="button" onClick={() => navigator.clipboard.writeText(value).then(() => toast.success('Copied', value))} className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-navy-50 cursor-pointer text-[rgb(var(--text-tertiary))]" aria-label={`Copy ${label} hex`}>
          <Copy className="w-4 h-4" />
        </button>
      </div>
      {hint && <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">{hint}</p>}
    </div>
  );
}
