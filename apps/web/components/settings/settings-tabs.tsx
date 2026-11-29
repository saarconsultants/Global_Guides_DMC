import Link from 'next/link';
import { cn } from '@/lib/utils';

const TABS = [
  { key: 'profile', href: '/settings', label: 'Profile & branding', agency: true },
  { key: 'sales', href: '/settings/sales', label: 'Sales & markup', agency: true },
  { key: 'team', href: '/settings/team', label: 'Team', agency: true },
  { key: 'password', href: '/settings/password', label: 'Password', agency: false },
] as const;

/** The same tabs on every settings page. `agencyTabs: false` (counsellors, platform admin without an
 *  agency) shows only the tabs that person can use. */
export function SettingsTabs({ active, agencyTabs = true }: { active: (typeof TABS)[number]['key']; agencyTabs?: boolean }) {
  const tabs = TABS.filter((t) => agencyTabs || !t.agency);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Settings sections" className="flex flex-wrap gap-2 text-[13px]">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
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
