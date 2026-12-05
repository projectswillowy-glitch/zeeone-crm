import type { ReactNode } from 'react';

export function ExpenseReportTable({ headings, rows, caption }: { headings: string[]; rows: { id: string; cells: ReactNode[] }[]; caption: string }): React.JSX.Element {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-left"><tr>{headings.map(heading => <th key={heading} className="whitespace-nowrap p-3 font-medium">{heading}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} className="border-t align-top">{row.cells.map((cell, index) => <td key={index} className="p-3">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
