import { Card, CardContent } from '@/components/ui/card';
import { LOOK_ONLY } from '@/lib/auth/permissions';

/** Grey notice above a settings form: why it can't be changed here. */
export function SettingsNotice({ lookOnly, children }: { lookOnly?: boolean; children?: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="pt-5 text-sm text-[rgb(var(--text-secondary))]" role="note">{lookOnly ? LOOK_ONLY : children}</CardContent>
    </Card>
  );
}
