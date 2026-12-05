import { KpiCard } from '@/components/dashboard/kpi-card';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { SiteSurveyReport } from '../types';
import { stageLabels, surveyCSV } from '../report-utils';
import { SurveyReportFilters } from './report-filters';
import { SurveyReportActions } from './report-actions';
import { SurveyTable } from './survey-table';
import { SurveyPayments } from './payments-table';

export function SiteSurveyReportContent({ report }: { report: SiteSurveyReport }): React.JSX.Element {
  const summary = report.summary;
  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-bold tracking-tight">Site Survey Reports</h1><p className="mt-2 text-muted-foreground">Survey progress, document readiness and customer payment balances.</p></div><SurveyReportActions csv={surveyCSV(report)} filename={report.csv.filename} /></div>
      <SurveyReportFilters query={report.filters} options={report.options} />
      <p className="text-sm text-muted-foreground">Dates use India time. Survey Date uses the recorded survey date, falling back to creation date for pending or legacy records. Payment Date includes older surveys with receipts in the period. Stages and balances show the current state. Document uploads and recorded workflow verification are shown separately.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard title="Survey Records" value={summary.totalSurveys} showChevron={false} />
        <KpiCard title="Documents Pending" value={summary.documentsPending} showChevron={false} />
        <KpiCard title="Installation in Progress" value={summary.installationInProgress} showChevron={false} />
        <KpiCard title="Installed" value={summary.installed} showChevron={false} />
        <KpiCard title="Cancelled" value={summary.cancelled} showChevron={false} />
      </div>
      {report.rows.length === 0 && <Card><CardContent className="p-6 text-muted-foreground" role="status">No site surveys match these filters.</CardContent></Card>}
      <Tabs defaultValue="surveys" className="space-y-4">
        <TabsList><TabsTrigger value="surveys">Survey Progress</TabsTrigger><TabsTrigger value="payments">Collections &amp; Balances</TabsTrigger></TabsList>
        <TabsContent value="surveys" className="space-y-4">
          <div className="flex flex-wrap gap-2">{report.stageCounts.map(item => <span key={item.stage} className="rounded-md border px-3 py-2 text-sm">{stageLabels[item.stage]}: {item.count}</span>)}</div>
          <SurveyTable rows={report.rows} />
        </TabsContent>
        <TabsContent value="payments"><SurveyPayments report={report} /></TabsContent>
      </Tabs>
    </div>
  );
}
