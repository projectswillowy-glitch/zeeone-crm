import { FinancialReportScreen } from '@/features/financial-reports/components/report-screen';
export function IncomeReportContent(): Promise<React.JSX.Element> {
  return FinancialReportScreen({ kind: 'income' });
}
