import { Badge } from '@/components/ui/badge';
import type { TelecallerEnquiryStats } from '@/types/reports';

export function TelecallerEnquiryAnalysis({ stats }: { stats: TelecallerEnquiryStats[] }): React.JSX.Element {
  return (
    <div className="divide-y rounded-xl border bg-card">
      {stats.map(person => (
        <article key={person.telecallerId} className="p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{person.telecallerName}</h3>
            <p className="text-xs text-muted-foreground">{person.enrolledEnquiries} survey conversions</p>
          </div>
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {person.statusDistribution.map(item => (
              <div key={item.status}>
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="capitalize text-muted-foreground">{item.status.toLowerCase().replaceAll('_', ' ')}</span>
                  <Badge variant="outline" className="font-normal tabular-nums">{item.count}</Badge>
                </div>
                <div role="meter" aria-label={`${person.telecallerName}: ${item.status}`} aria-valuenow={item.percentage} aria-valuemin={0} aria-valuemax={100} className="h-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${item.percentage}%` }} />
                </div>
              </div>
            ))}
            {person.statusDistribution.length === 0 && <p className="text-xs text-muted-foreground">No assigned leads.</p>}
          </div>
        </article>
      ))}
    </div>
  );
}
