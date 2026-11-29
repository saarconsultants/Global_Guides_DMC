import { redirect } from 'next/navigation';

// Group tours stay hidden until the platform team loads real departures (no demo inventory).
export default function GroupToursPage() {
  redirect('/holidays');
}
