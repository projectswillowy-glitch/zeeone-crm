import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { TelecallerPerformanceMetrics } from '@/types/reports';

export function TelecallerPerformanceTable({ performance }: { performance: TelecallerPerformanceMetrics[] }): React.JSX.Element {
  return (
    <div className="overflow-hidden rounded-xl border bg-card pb-3">
      <Table>
        <TableCaption>Staff performance for the selected filters.</TableCaption>
        <TableHeader>
          <TableRow>
            {['Staff', 'Assigned leads', 'Calls', 'Uncontacted', 'Site surveys', 'Conversion', 'Avg. call', 'Follow-up rate', 'First response'].map((heading, index) => (
              <TableHead key={heading} className={index ? 'text-right' : ''}>{heading}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {performance.map(person => (
            <TableRow key={person.telecallerId}>
              <TableCell className="min-w-36 font-medium">{person.telecallerName}</TableCell>
              {[person.totalEnquiries, person.callsMade, person.uncontactedEnquiries, person.conversions,
                `${person.conversionRate}%`, `${person.averageCallDuration}m`, `${person.followUpCompletion}%`,
                person.responseTime === null ? 'N/A' : `${person.responseTime}h`,
              ].map((value, index) => <TableCell key={index} className="whitespace-nowrap text-right tabular-nums">{value}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
