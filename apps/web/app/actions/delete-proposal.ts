'use server';
import { deleteDraft } from '@/lib/db/proposals';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { errSummary } from '@/lib/observability';

export async function deleteDraftAction(id: string) {
  try {
    const code = await deleteDraft(String(id));
    revalidatePath('/proposals'); revalidatePath('/dashboard'); revalidatePath('/leads');
    return { ok: true as const, message: `${code} deleted.` };
  } catch (e) {
    unstable_rethrow(e);
    console.error('[deleteDraftAction]', errSummary(e));
    const own = e instanceof Error && ['Error', 'PermissionError'].includes(e.name);
    return { ok: false as const, error: own ? e.message : 'The draft could not be deleted. Try again.' };
  }
}
