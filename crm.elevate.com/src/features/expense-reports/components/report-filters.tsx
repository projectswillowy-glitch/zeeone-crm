import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { categoryLabels, type ExpenseQuery } from '../report-utils';
import type { ExpenseAnalysisReport } from '../types';

type Choice = { id: string; name: string };
function FilterSelect({ name, label, value, choices, all = true }: { name: string; label: string; value?: string; choices: Choice[]; all?: boolean }): React.JSX.Element {
  return (
    <div className="min-w-40 space-y-2">
      <label htmlFor={`expense-${name}`} className="text-sm font-medium">{label}</label>
      <select id={`expense-${name}`} name={name} defaultValue={value || ''} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
        {all && <option value="">All</option>}
        {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
      </select>
    </div>
  );
}

export function ExpenseReportFilters({ query, options }: { query: ExpenseQuery; options?: ExpenseAnalysisReport['options'] }): React.JSX.Element {
  const categories = options?.categories ?? Object.entries(categoryLabels).map(([id, name]) => ({ id, name }));
  return (
    <Card><CardHeader><CardTitle>Report Filters</CardTitle></CardHeader><CardContent>
      <form action="/reports/expense" method="get" className="flex flex-wrap items-end gap-4">
        <div className="w-full space-y-2 sm:w-64"><label htmlFor="expense-search" className="text-sm font-medium">Title, description or notes</label><Input id="expense-search" name="search" defaultValue={query.search || ''} placeholder="Search expenses…" /></div>
        <div className="space-y-2"><label htmlFor="expense-from" className="text-sm font-medium">From (India)</label><Input id="expense-from" type="date" name="from" defaultValue={query.from} required /></div>
        <div className="space-y-2"><label htmlFor="expense-to" className="text-sm font-medium">To (India)</label><Input id="expense-to" type="date" name="to" defaultValue={query.to} required /></div>
        <FilterSelect name="category" label="Category" value={query.category} choices={categories} />
        <FilterSelect name="userId" label="Recorded By" value={query.userId} choices={options?.users || []} />
        <FilterSelect name="branchId" label="Recorder's Current Branch" value={query.branchId} choices={options?.branches || []} />
        <FilterSelect name="sortBy" label="Sort Transactions By" value={query.sortBy || 'date'} all={false} choices={[{ id: 'date', name: 'Expense Date' }, { id: 'amount', name: 'Amount' }, { id: 'category', name: 'Category' }]} />
        <FilterSelect name="sortOrder" label="Transaction Order" value={query.sortOrder || 'desc'} all={false} choices={[{ id: 'desc', name: 'Descending' }, { id: 'asc', name: 'Ascending' }]} />
        <Button type="submit">Apply Filters</Button><Button variant="outline" asChild><Link href="/reports/expense">Reset Filters</Link></Button>
      </form>
    </CardContent></Card>
  );
}
