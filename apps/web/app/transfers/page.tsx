import { TransferSearch, type TransferSearchParams } from '@/components/transfers/transfer-search';
import { promoSrc } from '@/lib/promos';
import { searchPriceView } from '@/lib/search/sell-markups';
import { PriceViewProvider } from '@/components/search/price-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Transfers' };

export default async function TransfersPage({ searchParams }: { searchParams: Promise<TransferSearchParams> }) {
  return (
    <PriceViewProvider view={await searchPriceView()}>
      <TransferSearch heroImg={promoSrc('banner-sea.jpg')} defaults={await searchParams} />
    </PriceViewProvider>
  );
}
