import type { TelecallerReport } from '@/types/reports';

export function TelecallerReportSummary({ report }: { report: TelecallerReport }): React.JSX.Element {
  const leads = report.performance.reduce((total, person) => total + person.totalEnquiries, 0);
  const conversions = report.performance.reduce((total, person) => total + person.conversions, 0);
  const metrics = [
    { label: 'Staff', value: report.totalTelecallers },
    { label: 'Assigned leads', value: leads },
    { label: 'Survey conversion', value: `${leads ? Math.round(conversions / leads * 1000) / 10 : 0}%` },
    { label: 'Top performer', value: report.topPerformer === 'None' ? '—' : report.topPerformer },
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
      {metrics.map(metric => (
        <div key={metric.label} className="min-w-0 bg-card px-4 py-4">
          <dt className="text-xs text-muted-foreground">{metric.label}</dt>
          <dd className="mt-1 break-words text-xl font-semibold tracking-tight tabular-nums">{metric.value}</dd>
        </div>
      ))}
    </dl>
  );
}
