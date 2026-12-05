import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { FinancialAnalysisReport, FinancialTable } from '../types';
import { financialCSV, financialMoney } from '../report-utils';
import { FinancialReportActions } from './report-actions';
import { FinancialReportFilters } from './report-filters';

function cellText(key: string, value: string): string {
  if (!value) return '—';
  if (key === 'paymentState' && value === 'upcoming') return 'Due today or upcoming';
  if (['status', 'paymentState', 'priority'].includes(key)) return value.toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
  return value;
}

function ReportTable({ table }: { table: FinancialTable }): React.JSX.Element {
  return <Card className="min-w-0"><CardHeader><CardTitle>{table.title}</CardTitle></CardHeader><CardContent>
    {table.rows.length ? <div className="overflow-x-auto"><Table><TableHeader><TableRow>{table.columns.map(column => <TableHead key={column.key} className="whitespace-nowrap">{column.label}</TableHead>)}</TableRow></TableHeader><TableBody>{table.rows.map((row, index) => <TableRow key={row.id || row.name || index}>{table.columns.map(column => <TableCell key={column.key} className="whitespace-nowrap">{column.money ? financialMoney(row[column.key]) : cellText(column.key, row[column.key])}</TableCell>)}</TableRow>)}</TableBody></Table></div> : <p className="py-6 text-muted-foreground">No records match the selected filters.</p>}
  </CardContent></Card>;
}

export function FinancialReportContent({ report }: { report: FinancialAnalysisReport }): React.JSX.Element {
  return <div className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div className="space-y-2"><h1 className="text-3xl font-bold tracking-tight">{report.title}</h1><p className="max-w-3xl text-muted-foreground">{report.description}</p><p className="text-sm text-muted-foreground">Date basis: {report.dateBasis}</p></div><FinancialReportActions csv={financialCSV(report)} filename={report.csv.filename} /></div>
    <FinancialReportFilters kind={report.kind} query={report.filters} options={report.options} />
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{report.metrics.map(metric => <Card key={metric.label}><CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{metric.label}</CardTitle></CardHeader><CardContent className="break-words text-2xl font-semibold">{metric.money ? financialMoney(metric.value) : metric.value}</CardContent></Card>)}</div>
    {report.tables.map(table => <ReportTable key={table.title} table={table} />)}
  </div>;
}
