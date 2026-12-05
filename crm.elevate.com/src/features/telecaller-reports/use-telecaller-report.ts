'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getTelecallerPerformanceReport, exportTelecallerReportCSV } from '@/server/actions/report-actions';
import { defaultTelecallerRange, telecallerCSV, telecallerFilters, type TelecallerFilters, type TelecallerSort } from '@/lib/telecaller-report';
import type { DateRangeFilter, TelecallerReport } from '@/types/reports';

export interface StaffOption { id: string; name: string }

export function useTelecallerReport() {
  const [report, setReport] = useState<TelecallerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [branch, setBranch] = useState('all');
  const [staff, setStaff] = useState('all');
  const [range, setRange] = useState<DateRangeFilter | undefined>(() => defaultTelecallerRange());
  const [draftRange, setDraftRange] = useState<DateRangeFilter | undefined>(() => defaultTelecallerRange());
  const [datePickerKey, setDatePickerKey] = useState(0);
  const [options, setOptions] = useState<{ branch: string; staff: StaffOption[] }>({ branch: '', staff: [] });
  const [sortBy, setSortBy] = useState<TelecallerSort>('conversion');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [exporting, setExporting] = useState(false);
  const [applied, setApplied] = useState<string | null>(null);
  const filters = useRef<TelecallerFilters>(telecallerFilters(range, branch, search, staff));
  filters.current = telecallerFilters(range, branch, search, staff);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    const requested = filters.current;
    setLoading(true);
    setError(null);
    try {
      const result = await getTelecallerPerformanceReport(requested);
      if (id !== requestId.current) return;
      if (!result?.data) throw new Error(result?.serverError || 'Could not load the report.');
      setReport(result.data);
      setApplied(JSON.stringify(requested));
      // Unfiltered results contain every permitted caller, including those with no activity.
      if (!requested.userId && !requested.search) {
        const staff = result.data.performance.map(person => ({ id: person.telecallerId, name: person.telecallerName }));
        staff.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        setOptions({ branch: requested.branchId || 'all', staff });
      }
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : 'Could not load the report.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void refresh(); }, 300);
    return () => { clearTimeout(timer); requestId.current += 1; };
  }, [range, branch, search, staff, refresh]);

  function changeBranch(value: string) {
    setBranch(value);
    setStaff('all');
    setSearch('');
  }

  function reset() {
    const defaults = defaultTelecallerRange();
    setRange(defaults);
    setDraftRange(defaults);
    setDatePickerKey(value => value + 1);
    setBranch('all');
    setStaff('all');
    setSearch('');
    setSortBy('conversion');
    setSortOrder('desc');
  }

  const updating = loading || applied !== JSON.stringify(filters.current);
  const canExport = !!report && !updating && !exporting && !error;

  async function exportCSV() {
    if (!report || !canExport) return;
    setExporting(true);
    try {
      const dates = report.filters.dateRange;
      const result = await exportTelecallerReportCSV({ ...report.filters,
        dateRange: dates ? { from: new Date(dates.from), to: new Date(dates.to) } : undefined, sortBy, sortOrder });
      if (!result?.data) throw new Error(result?.serverError || 'Could not export the report.');
      const url = URL.createObjectURL(new Blob([telecallerCSV(result.data.headers, result.data.rows)], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = result.data.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not export the report. Please try again.');
    } finally {
      setExporting(false);
    }
  }

  const performance = [...(report?.performance || [])].sort((a, b) => {
    let comparison = a.telecallerName.localeCompare(b.telecallerName);
    if (sortBy === 'enquiries') comparison = a.totalEnquiries - b.totalEnquiries;
    if (sortBy === 'conversion') comparison = a.conversionRate - b.conversionRate;
    return (sortOrder === 'asc' ? comparison : -comparison) || a.telecallerName.localeCompare(b.telecallerName) || a.telecallerId.localeCompare(b.telecallerId);
  });

  return { report, loading, updating, error, search, setSearch, branch, changeBranch, staff, setStaff,
    draftRange, setDraftRange, datePickerKey, applyDates: () => setRange(draftRange ? { ...draftRange } : undefined),
    staffOptions: options.branch === branch ? options.staff : [], staffReady: options.branch === branch,
    sortBy, setSortBy, sortOrder, setSortOrder, exporting, canExport, exportCSV, refresh, reset, performance };
}

export type TelecallerReportState = ReturnType<typeof useTelecallerReport>;
