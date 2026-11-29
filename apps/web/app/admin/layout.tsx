import { requireSuperAdmin } from '@/lib/auth/ctx';
import { AdminSidebar } from '@/components/admin/sidebar';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireSuperAdmin();
  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[260px_1fr]">
      <a href="#admin-content" className="sr-only focus:not-sr-only focus:fixed focus:z-[100] focus:top-2 focus:left-2 focus:inline-flex focus:items-center focus:min-h-[44px] focus:rounded-md focus:bg-crimson-900 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white">Skip to admin content</a>
      <AdminSidebar />
      <div id="admin-content" tabIndex={-1} className="min-w-0 focus:outline-none">{children}</div>
    </div>
  );
}
