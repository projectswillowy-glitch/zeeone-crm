import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { stageLabels, documentLabels, paymentLabels, type SurveyQuery } from '../report-utils';
import type { SiteSurveyReport } from '../types';

type Choice = { id: string; name: string };
function FilterSelect({ name, label, value, options }: { name: string; label: string; value?: string; options: Choice[] }): React.JSX.Element {
  return (
    <div className="min-w-40 space-y-2">
      <label htmlFor={`survey-${name}`} className="text-sm font-medium">{label}</label>
      <select id={`survey-${name}`} name={name} defaultValue={value || ''} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
        <option value="">All</option>
        {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </div>
  );
}
const choices = (labels: Record<string, string>): Choice[] => Object.entries(labels).map(([id, name]) => ({ id, name }));

export function SurveyReportFilters({ query, options }: { query: SurveyQuery; options?: SiteSurveyReport['options'] }): React.JSX.Element {
  return (
    <Card>
      <CardHeader><CardTitle>Report Filters</CardTitle></CardHeader>
      <CardContent>
        <form action="/reports/site-survey" method="get" className="flex flex-wrap items-end gap-4">
          <div className="w-full space-y-2 sm:w-64">
            <label htmlFor="survey-search" className="text-sm font-medium">Customer, phone, survey ID or address</label>
            <Input id="survey-search" name="search" defaultValue={query.search || ''} placeholder="Search survey records…" />
          </div>
          <div className="space-y-2"><label htmlFor="survey-from" className="text-sm font-medium">From (India)</label><Input id="survey-from" name="from" type="date" defaultValue={query.from} required /></div>
          <div className="space-y-2"><label htmlFor="survey-to" className="text-sm font-medium">To (India)</label><Input id="survey-to" name="to" type="date" defaultValue={query.to} required /></div>
          <div className="min-w-40 space-y-2">
            <label htmlFor="survey-dateBasis" className="text-sm font-medium">Date Filter Uses</label>
            <select id="survey-dateBasis" name="dateBasis" defaultValue={query.dateBasis || 'survey'} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="survey">Survey Date</option><option value="payment">Payment Date</option>
            </select>
          </div>
          <FilterSelect name="branchId" label="Branch" value={query.branchId} options={options?.branches || []} />
          <FilterSelect name="userId" label="Assigned Staff" value={query.userId} options={options?.staff || []} />
          <FilterSelect name="capacityId" label="System Capacity" value={query.capacityId} options={options?.capacities || []} />
          <FilterSelect name="stage" label="Current Survey Stage" value={query.stage} options={choices(stageLabels)} />
          <FilterSelect name="documentStatus" label="Document Readiness" value={query.documentStatus} options={choices(documentLabels)} />
          <FilterSelect name="paymentStatus" label="Payment Status" value={query.paymentStatus} options={choices(paymentLabels)} />
          <Button type="submit">Apply Filters</Button>
          <Button variant="outline" asChild><Link href="/reports/site-survey">Reset Filters</Link></Button>
        </form>
      </CardContent>
    </Card>
  );
}
