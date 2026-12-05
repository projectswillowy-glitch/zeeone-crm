import { Skeleton } from '@/components/ui/skeleton';

export function TelecallerReportSkeleton(): React.JSX.Element {
  return (
    <div role="status" aria-label="Loading staff report" className="min-w-0 space-y-5">
      <span className="sr-only">Loading staff report…</span>
      <div className="space-y-2"><Skeleton className="h-7 w-52 max-w-full" /><Skeleton className="h-4 w-64 max-w-full" /></div>
      <div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-20 w-full rounded-xl" />)}
      </div>
      <Skeleton className="h-9 w-64 max-w-full" />
      <div className="space-y-3">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-32 w-full rounded-xl" />)}</div>
    </div>
  );
}
