// Page title only: the page itself is a client component and cannot export metadata.
export const metadata = { title: 'Create your agency' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
