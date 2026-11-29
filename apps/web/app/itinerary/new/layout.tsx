// Page title only: the page itself is a client component and cannot export metadata.
export const metadata = { title: 'New trip' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
