'use client';
import { useState } from 'react';
import { Copy, Check, ExternalLink } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

export function WidgetSnippet({ slug, origin }: { slug: string; origin: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const url = `${origin}/widget/${slug}`;
  const iframe = `<iframe src="${url}" style="border:0;width:100%;max-width:480px;height:640px" loading="lazy" title="Plan your trip"></iframe>`;
  const link = url;

  function copy(label: string, value: string) {
    // "Copied" only once the browser really copied it.
    navigator.clipboard.writeText(value).then(
      () => { setCopied(label); setTimeout(() => setCopied(null), 1800); },
      () => toast.error('Could not copy', 'Select the text and copy it by hand.'),
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[rgb(var(--text-secondary))]">Embed on your website (iframe)</p>
          <button type="button" aria-label={copied === 'iframe' ? 'Embed code copied' : 'Copy embed code'} onClick={() => copy('iframe', iframe)} className="hit-area inline-flex items-center gap-1 text-xs text-crimson-700 hover:underline cursor-pointer">
            {copied === 'iframe' ? <><Check className="w-3 h-3" />Copied</> : <><Copy className="w-3 h-3" />Copy</>}
          </button>
        </div>
        <pre tabIndex={0} aria-label="Embed code" className="text-xs leading-relaxed font-mono bg-surface-2 border border-border-subtle rounded-md p-3 max-h-28 overflow-y-auto whitespace-pre-wrap break-all text-ink">{iframe}</pre>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[rgb(var(--text-secondary))]">Direct link (share on WhatsApp, bio, etc.)</p>
          <button type="button" aria-label={copied === 'link' ? 'Direct link copied' : 'Copy direct link'} onClick={() => copy('link', link)} className="hit-area inline-flex items-center gap-1 text-xs text-crimson-700 hover:underline cursor-pointer">
            {copied === 'link' ? <><Check className="w-3 h-3" />Copied</> : <><Copy className="w-3 h-3" />Copy</>}
          </button>
        </div>
        <pre tabIndex={0} aria-label="Direct link" className="text-xs font-mono bg-surface-2 border border-border-subtle rounded-md p-3 overflow-x-auto text-ink">{link}</pre>
      </div>

      <div className="flex justify-end">
        <ButtonLink href={link} target="_blank" rel="noreferrer" variant="secondary" className="gap-1.5"><ExternalLink className="w-4 h-4" />Preview widget</ButtonLink>
      </div>
    </div>
  );
}
