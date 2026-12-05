import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { FinancialQuery } from '../report-utils';
import type { FinancialAnalysisReport, FinancialReportKind } from '../types';

type Choice = { id: string; name: string };
function SelectFilter({ name, label, value, choices, all = true }: { name: string; label: string; value?: string; choices: Choice[]; all?: boolean }): React.JSX.Element {
  return <div className="min-w-40 space-y-2"><label htmlFor={`financial-${name}`} className="text-sm font-medium">{label}</label><select id={`financial-${name}`} name={name} defaultValue={value || ''} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">{all && <option value="">All</option>}{choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></div>;
}
const choices = (values: string[]): Choice[] => values.map(id => ({ id, name: id.replaceAll('_', ' ') }));

export function FinancialReportFilters({ kind, query, options }: { kind: FinancialReportKind; query: FinancialQuery; options?: FinancialAnalysisReport['options'] }): React.JSX.Element {
  const survey = kind === 'pending-payment';
  const dateLabel = survey ? 'Due' : kind === 'income' ? 'Payment' : 'Invoice';
  return <Card><CardHeader><CardTitle>Report Filters</CardTitle></CardHeader><CardContent>
    <form action={`/reports/${kind}`} method="get" className="flex flex-wrap items-end gap-4">
      <div className="w-full space-y-2 sm:w-64"><label htmlFor="financial-search" className="text-sm font-medium">{survey ? 'Customer, survey number or phone' : 'Customer, invoice number or notes'}</label><Input id="financial-search" name="search" defaultValue={query.search || ''} placeholder="Search…" /></div>
      <div className="space-y-2"><label htmlFor="financial-from" className="text-sm font-medium">{dateLabel} From (India)</label><Input id="financial-from" name="from" type="date" defaultValue={query.from || ''} required={!survey} /></div>
      <div className="space-y-2"><label htmlFor="financial-to" className="text-sm font-medium">{dateLabel} To (India)</label><Input id="financial-to" name="to" type="date" defaultValue={query.to || ''} required={!survey} /></div>
      <SelectFilter name="branchId" label={survey ? 'Survey Branch' : "Creator's Current Branch"} value={query.branchId} choices={options?.branches || []} />
      <SelectFilter name="userId" label={survey ? 'Assigned To' : 'Invoice Created By'} value={query.userId} choices={options?.users || []} />
      {kind === 'invoice' && <SelectFilter name="status" label="Status (Overdue includes past-due balances)" value={query.status} choices={choices(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'])} />}
      {kind === 'income' && <><SelectFilter name="paymentMode" label="Payment Method" value={query.paymentMode} choices={choices(options?.paymentModes || [])} /><SelectFilter name="category" label="Service Category" value={query.category} choices={choices(options?.categories || [])} /></>}
      {survey && <><SelectFilter name="priority" label="Priority" value={query.priority} choices={choices(['high', 'medium', 'low'])} /><SelectFilter name="paymentState" label="Due State" value={query.paymentState} choices={[{ id: 'overdue', name: 'Overdue' }, { id: 'upcoming', name: 'Due today or upcoming' }, { id: 'no_due_date', name: 'No due date' }]} /></>}
      <SelectFilter name="sortBy" label="Sort By" value={query.sortBy || 'date'} all={false} choices={[{ id: 'date', name: `${dateLabel} Date` }, { id: 'amount', name: kind === 'invoice' ? 'Outstanding Balance' : 'Amount' }, { id: 'name', name: 'Customer' }, ...(kind === 'income' ? [] : [{ id: 'daysOverdue', name: 'Days Overdue' }])]} />
      <SelectFilter name="sortOrder" label="Order" value={query.sortOrder || 'desc'} all={false} choices={[{ id: 'desc', name: 'Descending' }, { id: 'asc', name: 'Ascending' }]} />
      <Button type="submit">Apply Filters</Button><Button variant="outline" asChild><Link href={`/reports/${kind}`}>Reset Filters</Link></Button>
    </form>
  </CardContent></Card>;
}
