import { FinancialReportScreen } from '@/features/financial-reports/components/report-screen';
export function PendingPaymentReportContent(): Promise<React.JSX.Element> {
  return FinancialReportScreen({ kind: 'pending-payment' });
}
