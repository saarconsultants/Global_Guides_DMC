import { TransferSearch } from '@/components/transfers/transfer-search';
import { promoSrc } from '@/lib/promos';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Transfers' };

export default function TransfersPage() {
  return <TransferSearch heroImg={promoSrc('banner-sea.jpg')} />;
}
