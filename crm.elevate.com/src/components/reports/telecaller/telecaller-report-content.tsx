"use client";

import { useTelecallerReport } from '@/features/telecaller-reports/use-telecaller-report';
import { TelecallerReportView } from '@/features/telecaller-reports/components/report-view';

export function TelecallerReportContent(): React.JSX.Element {
  const state = useTelecallerReport();
  return <TelecallerReportView state={state} />;
}
