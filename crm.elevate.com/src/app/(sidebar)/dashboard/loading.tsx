import { PageContainer } from '@/components/ui/page-header';

export default function DashboardLoading() {
  return (
    <PageContainer className="min-w-0" role="status" aria-label="Loading dashboard" aria-busy="true">
      <span className="sr-only">Loading dashboard...</span>
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <p className="text-xs text-muted-foreground">Preparing your dashboard…</p>
    </PageContainer>
  );
}
