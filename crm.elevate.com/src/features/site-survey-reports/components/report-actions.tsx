'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

export function SurveyReportActions({ csv, filename }: { csv?: string; filename?: string }): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function download(): void {
    if (!csv || !filename) return;
    let url: string | undefined;
    try {
      url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
    } catch {
      toast.error('Could not export Site Survey Reports. Please try again.');
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={pending} onClick={() => startTransition(() => router.refresh())}>{pending ? 'Refreshing…' : 'Refresh'}</Button>
      {csv && <Button type="button" disabled={pending} onClick={download}>Export CSV</Button>}
    </div>
  );
}
