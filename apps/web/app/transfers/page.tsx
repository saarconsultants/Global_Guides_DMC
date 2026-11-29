import { TransferSearch, type TransferSearchParams } from '@/components/transfers/transfer-search';
import { promoSrc } from '@/lib/promos';

export const dynamic = 'force-dynamic';

export default async function TransfersPage({ searchParams }: { searchParams: Promise<TransferSearchParams> }) {
  return <TransferSearch heroImg={promoSrc('banner-sea.jpg')} defaults={await searchParams} />;
}
