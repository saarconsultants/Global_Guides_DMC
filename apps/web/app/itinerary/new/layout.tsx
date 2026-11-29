// Page title only: the page itself is a client component and cannot export metadata.
export const metadata = { title: 'New trip' };
// Building a trip waits on live hotel and transfer searches (about 9 seconds at most).
export const maxDuration = 30;

export default function NewTripLayout({ children }: { children: React.ReactNode }) {
  return children;
}
