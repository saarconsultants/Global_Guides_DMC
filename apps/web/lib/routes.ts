/** Routes customers or signed-out visitors land on: no agency app chrome (nav, report button) there. */
export function isCustomerFacing(pathname: string | null): boolean {
  if (!pathname) return false;
  if (pathname === '/login' || pathname === '/signup') return true;
  return ['/p/', '/widget/', '/invite/', '/login/', '/signup/'].some((prefix) => pathname.startsWith(prefix));
}
