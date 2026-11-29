import { redirect } from 'next/navigation';

// FIT packages are the published templates; Suggested itineraries is the one place that lists them.
export default function FITPackagesPage() {
  redirect('/suggested');
}
