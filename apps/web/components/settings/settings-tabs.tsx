import Link from 'next/link';
import { cn } from '@/lib/utils';
import { can, type Action } from '@/lib/auth/permissions';

const TABS: ReadonlyArray<{ key: string; href: string; label: string; needs?: Action }> = [
  { key: 'profile', href: '/settings', label: 'Profile & branding', needs: 'settings.branding' },
  { key: 'sales', href: '/settings/sales', label: 'Sales & markup', needs: 'settings.markup' },
  { key: 'business', href: '/settings/business', label: 'Business & tax', needs: 'settings.tax' },
  { key: 'team', href: '/settings/team', label: 'Team' },
  { key: 'account', href: '/settings/account', label: 'My account' },
];

export type SettingsTab = 'profile' | 'sales' | 'business' | 'team' | 'account';

/** The settings tabs, showing only the sections this role may change (plus Team and My account). */
export function SettingsTabs({ active, role }: { active: SettingsTab; role: string }) {
  return (
    <nav aria-label="Settings sections" className="flex flex-wrap gap-2 text-[13px]">
      {TABS.filter((t) => !t.needs || can(role as any, t.needs)).map((t) => ({ ...t, label: t.key === 'team' && !can(role as any, 'performance.viewAll') ? 'My performance' : t.label })).map((t) => (
        <Link
          key={t.key}
          href={t.href as any}
          aria-current={t.key === active ? 'page' : undefined}
          className={cn(
            'px-3.5 h-11 sm:h-9 inline-flex items-center rounded-md font-bold transition-colors',
            t.key === active ? 'bg-ink text-white' : 'bg-surface border border-border text-navy-700 hover:border-border-strong',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** One container for every settings page — same width and left edge as the rest of the app. */
export const SETTINGS_CONTAINER = 'shell py-8 lg:py-10 space-y-6';
