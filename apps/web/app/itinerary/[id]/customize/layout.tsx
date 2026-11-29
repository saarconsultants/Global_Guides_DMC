// Page title only: the page itself is a client component and cannot export metadata.
export const metadata = { title: 'Trip builder' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
