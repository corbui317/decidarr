import DevDataToggle from '@/components/dev/DevDataToggle';
import { isE2eDatasetSwitchEnabled } from '@/lib/e2e-datasets';

// Reads the environment on every request, so the dev-only toggle never appears in a build.
export const dynamic = 'force-dynamic';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {process.env.NODE_ENV !== 'production' && isE2eDatasetSwitchEnabled() && <DevDataToggle />}
    </>
  );
}
