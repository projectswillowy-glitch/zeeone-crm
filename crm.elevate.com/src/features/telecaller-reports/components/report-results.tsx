'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { TelecallerSort } from '@/lib/telecaller-report';
import type { TelecallerReportState } from '../use-telecaller-report';
import { TelecallerPerformanceList } from './performance-list';
import { TelecallerEnquiryAnalysis } from './enquiry-analysis';
import { TelecallerPerformanceTable } from './performance-table';

export function TelecallerReportResults({ state }: { state: TelecallerReportState }): React.JSX.Element | null {
  if (!state.report) return null;
  if (state.performance.length === 0) return (
    <div role="status" className="rounded-xl border border-dashed px-4 py-12 text-center">
      <h2 className="text-sm font-medium">No staff match these filters</h2>
      <p className="mt-1 text-xs text-muted-foreground">Choose All Staff or adjust your branch and search.</p>
    </div>
  );
  const statsByStaff = new Map(state.report.enquiryStats.map(person => [person.telecallerId, person]));
  const stats = state.performance.flatMap(person => {
    const entry = statsByStaff.get(person.telecallerId);
    return entry ? [entry] : [];
  });
  return (
    <Tabs defaultValue="performance" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList className="grid w-full grid-cols-3 sm:w-auto">
          <TabsTrigger value="performance">Overview</TabsTrigger>
          <TabsTrigger value="enquiry-stats">Enquiries</TabsTrigger>
          <TabsTrigger value="detailed-view">Details</TabsTrigger>
        </TabsList>
        <div className="flex w-full gap-2 sm:w-auto">
          <Select value={state.sortBy} onValueChange={value => state.setSortBy(value as TelecallerSort)}>
            <SelectTrigger aria-label="Sort staff by" className="h-8 min-w-0 flex-1 text-xs sm:w-40"><SelectValue>{({ conversion: 'Conversion rate', enquiries: 'Assigned leads', name: 'Staff name' })[state.sortBy]}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="conversion">Conversion rate</SelectItem>
              <SelectItem value="enquiries">Assigned leads</SelectItem>
              <SelectItem value="name">Staff name</SelectItem>
            </SelectContent>
          </Select>
          <Select value={state.sortOrder} onValueChange={value => state.setSortOrder(value as 'asc' | 'desc')}>
            <SelectTrigger aria-label="Sort order" className="h-8 min-w-0 flex-1 text-xs sm:w-36"><SelectValue>{state.sortOrder === 'asc' ? 'Ascending' : 'Descending'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="desc">Descending</SelectItem>
              <SelectItem value="asc">Ascending</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <TabsContent value="performance"><TelecallerPerformanceList performance={state.performance} /></TabsContent>
      <TabsContent value="enquiry-stats"><TelecallerEnquiryAnalysis stats={stats} /></TabsContent>
      <TabsContent value="detailed-view"><TelecallerPerformanceTable performance={state.performance} /></TabsContent>
    </Tabs>
  );
}
