import { hasFeatureAccess } from '@/lib/permissions';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { TelecallerReportContent } from '@/components/reports/telecaller/telecaller-report-content';
import { TelecallerReportSkeleton } from '@/components/reports/telecaller/telecaller-report-skeleton';

export default async function TelecallerReportPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect('/login');
  }

  // Check role-based access
  const hasAccess = hasFeatureAccess(session.user, 'reports');

  if (!hasAccess) {
    redirect('/reports');
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-6 px-5 py-4 sm:p-6">
        <Suspense fallback={<TelecallerReportSkeleton />}>
          <TelecallerReportContent />
        </Suspense>
      </div>
    </div>
  );
}
