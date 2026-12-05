import { Badge } from '@/components/ui/badge';
import type { TelecallerPerformanceMetrics } from '@/types/reports';

export function TelecallerPerformanceList({ performance }: { performance: TelecallerPerformanceMetrics[] }): React.JSX.Element {
  return (
    <div className="divide-y rounded-xl border bg-card">
      {performance.map(person => (
        <article key={person.telecallerId} className="p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 break-words text-sm font-semibold">{person.telecallerName}</h3>
            <Badge variant="secondary" className="font-normal tabular-nums">{person.conversionRate}% conversion</Badge>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 xl:grid-cols-7">
            {[
              ['Assigned leads', person.totalEnquiries], ['Calls made', person.callsMade],
              ['Site surveys', person.conversions], ['Uncontacted', person.uncontactedEnquiries],
              ['Avg. call', `${person.averageCallDuration}m`], ['Follow-up rate', `${person.followUpCompletion}%`],
              ['First response', person.responseTime === null ? 'N/A' : `${person.responseTime}h`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-base font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}
