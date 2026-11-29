import { redirect } from 'next/navigation';

// Monthly sales moved into Reports (one definition of sales); old bookmarks land there.
export default function MonthlySalesPage() {
  redirect('/reports');
}
