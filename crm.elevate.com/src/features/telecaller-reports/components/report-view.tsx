"use client";

import { IconDownload, IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { TelecallerReportState } from '../use-telecaller-report';
import { TelecallerReportFilters } from '@/features/telecaller-reports/components/report-filters';
import { TelecallerReportSummary } from '@/features/telecaller-reports/components/report-summary';
import { TelecallerReportResults } from '@/features/telecaller-reports/components/report-results';
import { TelecallerReportSkeleton } from '@/components/reports/telecaller/telecaller-report-skeleton';

export function TelecallerReportView({ state }: { state: TelecallerReportState }): React.JSX.Element {
  if (state.loading && !state.report) return <TelecallerReportSkeleton />;

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Telecaller report</h1>
          <p className="mt-1 text-sm text-muted-foreground">Staff activity and survey conversions.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={state.loading} onClick={() => { void state.refresh(); }} aria-label="Refresh report">
            <IconRefresh className={`size-4 ${state.loading ? 'motion-safe:animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button type="button" size="sm" disabled={!state.canExport} onClick={() => { void state.exportCSV(); }}>
            <IconDownload className="size-4" />{state.exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
      </header>
      <TelecallerReportFilters state={state} />
      {state.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 px-4 py-3 text-sm text-destructive">
        <p>{state.error}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => { void state.refresh(); }}>Retry</Button>
      </div>}
      <div role="status" className="min-h-4 text-xs text-muted-foreground">
        {state.updating && !state.error ? 'Updating report…' : 'Showing results for the applied filters.'}
      </div>
      {state.report && <div aria-busy={state.updating} className="min-w-0 space-y-5">
        <TelecallerReportSummary report={state.report} />
        <TelecallerReportResults state={state} />
      </div>}
      <details className="rounded-lg border px-4 py-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium">How these metrics are calculated</summary>
        <p className="mt-3 leading-relaxed">Calls and submitted site surveys use the selected dates in India time. Assigned leads include older leads created by the period end.</p>
        <p className="mt-2 leading-relaxed">Conversion rate is submitted survey conversions divided by assigned leads. First response runs from lead creation to the staff member’s earliest logged call; uncontacted leads are excluded. Follow-up rate covers follow-ups scheduled in the period.</p>
      </details>
    </div>
  );
}
