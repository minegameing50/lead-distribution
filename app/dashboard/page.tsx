import type { Metadata } from 'next';
import DashboardClient from './dashboard-client';

export const metadata: Metadata = {
  title: 'Dashboard — Request a Service',
  description: 'View provider quotas and incoming service leads.',
};

export default function DashboardPage() {
  return <DashboardClient />;
}
