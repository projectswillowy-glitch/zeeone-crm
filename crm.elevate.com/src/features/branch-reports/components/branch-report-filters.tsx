import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { BranchQuery } from '@/features/branch-reports/report-utils';

export function BranchReportFilters({ query }: { query: BranchQuery }): React.JSX.Element {
  return (
    <Card>
      <CardHeader><CardTitle>Filters</CardTitle></CardHeader>
      <CardContent>
        <form action="/reports/branch" method="get" className="flex flex-wrap items-end gap-4">
          {query.branchId && <input type="hidden" name="branchId" value={query.branchId} />}
          <div className="w-full space-y-2 sm:w-64">
            <label htmlFor="branch-search" className="text-sm font-medium">Branch name</label>
            <Input id="branch-search" name="search" defaultValue={query.search || ''} placeholder="Search branches…" />
          </div>
          <div className="space-y-2">
            <label htmlFor="branch-from" className="text-sm font-medium">From (India)</label>
            <Input id="branch-from" name="from" type="date" defaultValue={query.from} required />
          </div>
          <div className="space-y-2">
            <label htmlFor="branch-to" className="text-sm font-medium">To (India)</label>
            <Input id="branch-to" name="to" type="date" defaultValue={query.to} required />
          </div>
          <Button type="submit">Apply Filters</Button>
          <Button type="button" variant="outline" asChild><Link href="/reports/branch">Reset Filters</Link></Button>
        </form>
      </CardContent>
    </Card>
  );
}
