'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SiteSurveyNotice({ enquiry }: { enquiry: {
    id: string; status: string; surveyDueAt?: string | Date | null; surveyCompleted?: boolean;
} }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);

    if (enquiry.status !== 'COMPLETED' || enquiry.surveyCompleted || !enquiry.surveyDueAt) return null;
    const deadline = new Date(enquiry.surveyDueAt);
    if (Number.isNaN(deadline.getTime())) return null;
    const overdue = now >= deadline.getTime();

    return <div role="status" className={cn('flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between',
        overdue ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30' : 'border-border bg-muted/30')}>
        <div className="flex min-w-0 items-start gap-3">
            <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div><p className="text-sm font-medium">{overdue ? 'Site survey overdue' : 'Site survey pending'}</p>
                <p className="mt-1 text-sm text-muted-foreground">{overdue ? 'Survey was due' : 'Complete the survey by'} {deadline.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.</p>
            </div>
        </div>
        <Button asChild size="sm" variant={overdue ? 'default' : 'outline'} className="shrink-0"><Link href={`/admissions?enquiryId=${enquiry.id}`}>Start site survey</Link></Button>
    </div>;
}
