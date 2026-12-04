'use client';
// Admin › Contracts: pick converted contract JSON files; each is checked and saved as a Draft on the server, one by one.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { importContractAction } from '@/app/actions/contracts';

export function ContractImport() {
  const [busy, start] = useTransition();
  const [log, setLog] = useState<Array<{ ok: boolean; text: string }>>([]);
  const router = useRouter();
  const run = (files: FileList) => start(async () => {
    const out: Array<{ ok: boolean; text: string }> = [];
    for (const f of Array.from(files)) {
      const r = await importContractAction(f.name, await f.text()).catch(() => ({ ok: false as const, error: `${f.name}: could not upload.` }));
      out.push(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      setLog([...out]);
    }
    router.refresh();
  });
  return (
    <div className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3">
      <label className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold text-ink">Import contract files (.json)</span>
        <input type="file" accept="application/json,.json" multiple disabled={busy} onChange={(e) => e.target.files?.length && run(e.target.files)} className="text-sm" />
        {busy && <Button size="sm" type="button" variant="secondary" disabled>Importing…</Button>}
      </label>
      <p className="text-xs text-[rgb(var(--text-secondary))]">A file for a contract that is already here (same resort, markets, title and end date) replaces it and puts it back to Draft.</p>
      {log.length > 0 && (
        <ul className="max-h-48 overflow-y-auto text-xs space-y-0.5" aria-live="polite">
          {log.map((l, i) => <li key={i} className={l.ok ? 'text-success-600' : 'text-danger-500'}>{l.ok ? '✓' : '✗'} {l.text}</li>)}
        </ul>
      )}
    </div>
  );
}
