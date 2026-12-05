import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import type { SiteSurveyReportRow } from '../types';
import { documentLabels, indiaDate, stageLabels } from '../report-utils';

export function SurveyTable({ rows }: { rows: SiteSurveyReportRow[] }): React.JSX.Element {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">Site surveys matching the applied report filters</caption>
        <thead className="bg-muted/50 text-left"><tr>{['Survey / Customer', 'Site Address', 'Branch / Staff', 'Capacity', 'Survey Date', 'Current Stage', 'Documents'].map(label => <th key={label} className="p-3 font-medium">{label}</th>)}</tr></thead>
        <tbody>{rows.map(row => (
          <tr key={row.id} className="border-t align-top">
            <td className="p-3"><Link href={`/admissions/${encodeURIComponent(row.id)}`} className="font-medium text-primary hover:underline">{row.surveyNumber}</Link><p>{row.customerName}</p><p className="text-muted-foreground">{row.phone}</p></td>
            <td className="min-w-48 p-3">{row.address}</td>
            <td className="p-3">{row.branchName}<p className="text-muted-foreground">{row.assignedToName}</p></td>
            <td className="p-3">{row.capacityName}</td>
            <td className="whitespace-nowrap p-3">{indiaDate(row.surveyDate)}{row.dateInferred && <p className="text-xs text-muted-foreground">Record creation date</p>}</td>
            <td className="p-3"><Badge variant={row.stage === 'CANCELLED' ? 'destructive' : 'outline'}>{stageLabels[row.stage]}</Badge></td>
            <td className="min-w-44 p-3">
              <p>{documentLabels[row.documentStatus]}</p><p className="text-xs text-muted-foreground">{row.uploadedDocuments}/{row.expectedDocuments} expected uploads</p>
              {row.missingDocuments.length > 0 && <details className="mt-1 text-xs"><summary className="cursor-pointer">Missing upload references</summary><p className="mt-1 text-muted-foreground">{row.missingDocuments.join(', ')}</p></details>}
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
