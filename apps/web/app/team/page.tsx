import { redirect } from 'next/navigation';

// Team performance now lives on Settings › Team, next to the members list.
export default async function TeamPerformancePage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d } = await searchParams;
  redirect(`/settings/team${d ? `?d=${encodeURIComponent(d)}` : ''}` as any);
}
