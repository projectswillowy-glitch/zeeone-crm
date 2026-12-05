import { FinancialReportScreen } from '@/features/financial-reports/components/report-screen';
export function InvoiceReportContent(): Promise<React.JSX.Element> {
  return FinancialReportScreen({ kind: 'invoice' });
}
