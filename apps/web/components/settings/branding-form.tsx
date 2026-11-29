'use client';
import { useState, useTransition } from 'react';
import { useUnsavedGuard } from '@/components/ui/use-unsaved-guard';
import { isLightColor } from '@/lib/color';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { BrandingPreview } from './branding-preview';
import { saveAgencyBrandingAction } from '@/app/actions/branding';
import { Copy, Upload, X } from 'lucide-react';

const MAX_LOGO_BYTES = 5_000_000;   // the file you pick; it is shrunk before saving
const LOGO_MAX_PX = 512;             // longest side of the stored logo
const MAX_STORED = 300_000;          // characters of the stored data URL (it travels with every page of the app)
// The formats the proposal PDF and voucher can draw (WebP/GIF would leave a blank brand slot there).
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml'];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Redraws the logo at most 512px on its longest side as a PNG (a JPEG on white if the PNG is still too big). SVGs become PNGs too. */
function shrinkLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(src);
      const w0 = img.naturalWidth || LOGO_MAX_PX, h0 = img.naturalHeight || LOGO_MAX_PX;
      // Raster images only shrink; an SVG is drawn at full size because it has no pixels to lose.
      const scale = file.type === 'image/svg+xml' ? LOGO_MAX_PX / Math.max(w0, h0) : Math.min(1, LOGO_MAX_PX / Math.max(w0, h0));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w0 * scale));
      canvas.height = Math.max(1, Math.round(h0 * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('no canvas')); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let out = canvas.toDataURL('image/png');
      if (out.length > MAX_STORED) {
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        out = canvas.toDataURL('image/jpeg', 0.85);
      }
      if (out.length > MAX_STORED) reject(new Error('too large')); else resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('unreadable')); };
    img.src = src;
  });
}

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
  };
  /** Look-only (platform admin viewing as the agency): fields disabled, no Save. */
  readOnly?: boolean;
}

export function BrandingForm({ initial, readOnly }: Props) {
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
  const [pending, start] = useTransition();
  // Any edit marks the form unsaved until Save succeeds; leaving then asks first.
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty && !readOnly);

  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) { toast.error('Use a PNG, JPG or SVG logo', 'Other formats don\u2019t show on PDFs and vouchers.'); return; }
    if (file.size > MAX_LOGO_BYTES) { toast.error('Image too large', 'Please use a logo file under 5 MB.'); return; }
    shrinkLogo(file).then(
      (url) => { setLogoUrl(url); setLogoLink(''); setDirty(true); toast.success('Logo loaded', 'Click Save settings to apply it.'); },
      (e: Error) => toast.error(e.message === 'too large' ? 'Logo too detailed' : 'Could not read file', e.message === 'too large' ? 'Try a simpler logo, or a PNG with fewer colours.' : 'Try a different image.'),
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set('name', name); fd.set('tagline', tagline); fd.set('logoUrl', logoUrl);
    fd.set('primaryColor', primaryColor); fd.set('accentColor', accentColor);
    fd.set('footerText', footerText); fd.set('supportEmail', supportEmail); fd.set('supportPhone', supportPhone);
    start(async () => {
      try {
        const r = await saveAgencyBrandingAction(fd);
        if (!r.ok) { toast.error('Not saved', r.error); return; }
        setDirty(false);
        toast.success('Settings saved', 'Your branding will appear on every new proposal share link.');
      } catch (e: any) {
        toast.error('Save failed', e?.message ?? 'Try again');
      }
    });
  }

  return (
    // Phone order: fields → preview → Save. Desktop: fields + Save left, preview right.
    <form onSubmit={submit} onChange={() => setDirty(true)} className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-6">
      <fieldset disabled={readOnly} className="space-y-6 min-w-0 lg:col-start-1 lg:row-start-1">
        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink">Agency profile</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><Label htmlFor="brand-name" required>Agency name</Label><Input id="brand-name" value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div><Label htmlFor="brand-tagline">Tagline</Label><Input id="brand-tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Smarter outbound trips, faster." /></div>
              <div><Label htmlFor="brand-email">Support email</Label><Input id="brand-email" type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} /></div>
              <div><Label htmlFor="brand-phone">Support phone</Label><Input id="brand-phone" type="tel" value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} /></div>
              <div className="sm:col-span-2"><Label htmlFor="brand-footer">Footer text (shown on customer proposal)</Label><Input id="brand-footer" value={footerText} onChange={(e) => setFooterText(e.target.value)} maxLength={300} placeholder="e.g. Thank you for planning your trip with us" /></div>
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
                      ? <img key={logoUrl} src={logoUrl} alt="Logo preview" className="w-full h-full object-contain" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
                      : <span className="text-[10px] text-[rgb(var(--text-tertiary))] text-center px-1">No logo</span>}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="inline-flex items-center gap-1.5 min-h-6 text-sm font-medium text-crimson-700 hover:underline cursor-pointer rounded-sm focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-crimson-700">
                      <Upload className="w-3.5 h-3.5" /> Upload logo
                      <input type="file" accept={LOGO_TYPES.join(',')} onChange={onLogoFile} className="sr-only" />
                    </label>
                    {logoUrl && (
                      <button type="button" onClick={() => { setLogoUrl(''); setLogoLink(''); setDirty(true); }} className="hit-area inline-flex items-center gap-1 text-xs text-[rgb(var(--text-secondary))] hover:text-danger-500">
                        <X className="w-3 h-3" /> Remove
                      </button>
                    )}
                  </div>
                </div>
                {/* Only a pasted web link is shown here — uploaded images and built-in paths stay hidden. */}
                <Input aria-label="Logo image link" type="url" value={logoLink} onChange={(e) => { setLogoLink(e.target.value); setLogoUrl(e.target.value); }} placeholder="…or paste an image link (https://)" className="mt-2" />
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">PNG, JPG or SVG, ideally square. Uploads are resized to 512 pixels and stored with your branding.</p>
              </div>
              <div className="grid grid-cols-1 gap-4">
                <ColorField label="Primary colour" hint="Price stub, buttons and day markers" value={primaryColor} onChange={setPrimaryColor} warnLight />
                <ColorField label="Accent colour" hint="Request-changes button" value={accentColor} onChange={setAccentColor} />
              </div>
            </div>
          </CardContent>
        </Card>

      </fieldset>

      <aside className="space-y-4 min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <BrandingPreview agency={{ name, tagline, logoUrl, primaryColor, accentColor }} />
      </aside>

      {!readOnly && (
        <div className="flex flex-wrap items-center justify-end gap-3 lg:col-start-1 lg:row-start-2">
          {dirty && <span role="status" className="text-xs text-[rgb(var(--text-secondary))]">Unsaved changes</span>}
          <Button type="submit" disabled={pending || !HEX.test(primaryColor) || !HEX.test(accentColor)} className="gap-2">
            {pending ? <><Spinner size="sm" className="text-white" />Saving…</> : 'Save settings'}
          </Button>
        </div>
      )}
    </form>
  );
}

function ColorField({ label, hint, value, onChange, warnLight }: { label: string; hint?: string; value: string; onChange: (v: string) => void; warnLight?: boolean }) {
  const valid = HEX.test(value);
  return (
    <div className="min-w-0">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-12 shrink-0 rounded-md border border-border cursor-pointer" />
        <Input aria-label={`${label} hex value`} aria-invalid={!valid} value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} className="font-mono min-w-0 flex-1 max-w-[140px]" />
        <button type="button" onClick={() => navigator.clipboard.writeText(value).then(() => toast.success('Copied', value))} className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-navy-50 cursor-pointer text-[rgb(var(--text-tertiary))]" aria-label={`Copy ${label} hex`}>
          <Copy className="w-4 h-4" />
        </button>
      </div>
      {hint && <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">{hint}</p>}
      {!valid && <p className="text-xs text-danger-500 mt-1">Use a 6-digit hex code like #0369A1.</p>}
      {valid && warnLight && isLightColor(value) && <p className="text-xs text-warning-500 mt-1">White text is hard to read on this colour, and your price panel and buttons use white text. Pick a darker shade.</p>}
    </div>
  );
}
