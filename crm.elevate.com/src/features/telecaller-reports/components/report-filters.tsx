'use client';

import { IconFilter, IconSearch } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePickerWithRange } from '@/components/ui/date-range-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { TelecallerReportState } from '../use-telecaller-report';

export function TelecallerReportFilters({ state }: { state: TelecallerReportState }): React.JSX.Element {
  return (
    <section aria-label="Report filters" className="rounded-xl border bg-card p-4">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-medium"><IconFilter className="size-4 text-muted-foreground" />Filters</h2>
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={state.reset}>Reset filters</Button>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr]">
        <div className="min-w-0 space-y-1.5">
          <label htmlFor="report-staff" className="text-xs font-medium text-muted-foreground">Staff</label>
          <Select value={state.staff} onValueChange={state.setStaff} disabled={!state.staffReady}>
            <SelectTrigger id="report-staff" className="w-full"><SelectValue placeholder="All Staff">{state.staff === 'all' ? 'All Staff' : state.staffOptions.find(person => person.id === state.staff)?.name}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Staff</SelectItem>
              {state.staffOptions.map(person => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <label htmlFor="report-branch" className="text-xs font-medium text-muted-foreground">Branch</label>
          <Select value={state.branch} onValueChange={state.changeBranch}>
            <SelectTrigger id="report-branch" className="w-full"><SelectValue placeholder="All branches">{state.branch === 'all' ? 'All branches' : state.report?.branches.find(branch => branch.id === state.branch)?.name}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {state.report?.branches.map(branch => <SelectItem key={branch.id} value={branch.id}>{branch.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-1">
          <label htmlFor="date" className="text-xs font-medium text-muted-foreground">Date range</label>
          <div className="flex min-w-0 gap-2">
            <DatePickerWithRange key={state.datePickerKey} value={state.draftRange} onChange={state.setDraftRange} className="min-w-0 flex-1 [&_button]:min-w-0 [&_button]:truncate [&_button]:text-xs sm:[&_button]:text-sm" />
            <Button type="button" variant="outline" onClick={state.applyDates}>Apply</Button>
          </div>
        </div>
      </div>
      <div className="relative mt-3 max-w-sm">
        <label htmlFor="report-search" className="sr-only">Search staff by name</label>
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="report-search" placeholder="Search staff by name…" value={state.search} onChange={event => state.setSearch(event.target.value)} className="pl-9" />
      </div>
    </section>
  );
}
