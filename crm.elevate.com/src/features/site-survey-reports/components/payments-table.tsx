import { Card, CardContent } from '@/components/ui/card';
import type { SiteSurveyReport } from '../types';
import { indiaDate, paymentLabels, surveyMoney } from '../report-utils';

export function SurveyPayments({ report }: { report: SiteSurveyReport }): React.JSX.Element {
  const totals = [
    ['Collected in Period', report.summary.collectedInPeriod], ['Paid to Date', report.summary.totalPaid],
    ['Current Outstanding', report.summary.outstanding], ['Currently Overdue', report.summary.overdue],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{totals.map(([label, value]) => <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="text-xl font-semibold">{surveyMoney(value)}</p></CardContent></Card>)}</div>
      <p className="text-sm text-muted-foreground">Values use the stored balance and all recorded receipts for the filtered surveys. Recorded gross value = balance + receipts + discount; net value = balance + receipts. The discount is included once. Balances and statuses are current, including cancelled records; cancellation does not imply a write-off.</p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <caption className="sr-only">Payments for surveys matching the report filters</caption>
          <thead className="bg-muted/50 text-left"><tr>{['Survey / Customer', 'Recorded Gross', 'Discount', 'Recorded Net', 'Paid to Date', 'Collected in Period', 'Outstanding / Credit', 'Due Date', 'Payment Status', 'Receipt History'].map(label => <th key={label} className="p-3 font-medium">{label}</th>)}</tr></thead>
          <tbody>{report.rows.map(row => <tr key={row.id} className="border-t align-top">
            <td className="p-3">{row.surveyNumber}<p className="text-muted-foreground">{row.customerName}</p></td>
            {[row.grossValue, row.discount, row.netValue, row.paidAmount, row.collectedInPeriod].map((value, index) => <td key={index} className="whitespace-nowrap p-3">{surveyMoney(value)}</td>)}
            <td className="whitespace-nowrap p-3">{surveyMoney(row.outstandingAmount)}<p className="text-xs text-muted-foreground">Credit: {surveyMoney(row.creditAmount)}</p></td>
            <td className="whitespace-nowrap p-3">{row.nextDueDate ? indiaDate(row.nextDueDate) : 'Not set'}</td><td className="p-3">{paymentLabels[row.paymentStatus]}</td>
            <td className="min-w-56 p-3">{row.payments.length ? <details><summary className="cursor-pointer">{row.payments.length} receipts</summary><ul className="mt-2 space-y-2">{row.payments.map(payment => <li key={payment.receiptNumber}>{payment.receiptNumber}: {surveyMoney(payment.amount)}<p className="text-xs text-muted-foreground">{indiaDate(payment.paymentDate)} · {payment.paymentMode} · {payment.inPeriod ? 'In period' : 'Outside period'}</p></li>)}</ul></details> : 'No receipts'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
