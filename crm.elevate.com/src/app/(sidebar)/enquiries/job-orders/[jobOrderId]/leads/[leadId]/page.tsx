'use client';

import { useState, useEffect, useCallback, use } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { FollowUpDateTimePicker } from '@/components/follow-up/date-time-picker';
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from '@/components/ui/form';

import {
    CheckCircle,
    User as UserIcon,
    Phone,
    Mail,
    MapPin,
    Calendar as CalendarIcon,
    Briefcase,
    MessageSquare,
    Clock,
    PhoneCall,
    CalendarPlus,
    GraduationCap,
    Activity,
    ArrowUpCircle,
    MessageCircle,
    Star,
    Loader2,
    ClipboardList
} from 'lucide-react';
import { getJobLead, updateJobLeadStatus } from '@/server/actions/job-order';
import { createFollowUp } from '@/server/actions/follow-up';
import { createCallLog } from '@/server/actions/call-log';
import { getEnquiryActivities } from '@/server/actions/enquiry-activity-actions';
import { toast } from 'sonner';
import { format } from 'date-fns';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { ENQUIRY_STATUS_OPTIONS } from '@/constants/enquiry';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAction } from 'next-safe-action/hooks';
import { EnquiryActivity, ActivityType } from '@/types/enquiry-activity';
import { FollowUp, CallLog, Enquiry } from '@/types/enquiry';
import { EnquiryFormDialog } from '@/components/enquiry/enquiry-form-dialog';
import { StatusUpdateDialog } from '@/components/enquiry/status-update-dialog';
import { SiteSurveyNotice } from '@/components/enquiry/site-survey-notice';

// Form schemas
const followUpSchema = z.object({
    scheduledAt: z.date({
        required_error: 'A date and time is required.',
    }),
    notes: z.string().max(1000).optional(),
});

const callLogSchema = z.object({
    duration: z.number().min(0).optional(),
    outcome: z.string().min(1, 'Call outcome is required').max(500),
    notes: z.string().max(1000).optional(),
});

type FollowUpFormData = z.infer<typeof followUpSchema>;
type CallLogFormData = z.infer<typeof callLogSchema>;

interface JobLeadDetail {
    id: string;
    status: 'PENDING' | 'CLOSED';
    job: {
        id: string;
        name: string;
        description?: string | null;
        manager: {
            id: string;
            name: string;
            email: string;
        };
        branch: {
            id: string;
            name: string;
        };
    };
    lead: Enquiry & {
        assignedTo?: {
            id: string;
            name: string;
        } | null;
        preferredCourse?: {
            id: string;
            name: string;
        } | null;
        enquirySource?: {
            id: string;
            name: string;
        } | null;
        requiredService?: {
            id: string;
            name: string;
        } | null;
        branch?: {
            id: string;
            name: string;
        } | null;
    };
    assigneeId?: string | null; // From schema: assignee User
}

export default function JobLeadDetailPage({ params }: { params: Promise<{ jobOrderId: string; leadId: string }> }) {
    const { jobOrderId, leadId } = use(params);
    const router = useRouter();
    const [jobLead, setJobLead] = useState<JobLeadDetail | null>(null);

    // Activity state
    const [activities, setActivities] = useState<EnquiryActivity[]>([]);

    // Loading states
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingActivities, setIsLoadingActivities] = useState(false);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
    const [isCreatingFollowUp, setIsCreatingFollowUp] = useState(false);
    const [isCreatingCallLog, setIsCreatingCallLog] = useState(false);

    // Dialog states
    const [isFollowUpDialogOpen, setIsFollowUpDialogOpen] = useState(false);
    const [isCallLogDialogOpen, setIsCallLogDialogOpen] = useState(false);
    const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);


    // Safe action for fetching activities
    const {
        execute: fetchActivities,
        result: activitiesResult,
        isExecuting: isFetchingActivities,
    } = useAction(getEnquiryActivities);

    // Forms
    const followUpForm = useForm<FollowUpFormData>({
        resolver: zodResolver(followUpSchema),
    });

    const callLogForm = useForm<CallLogFormData>({
        resolver: zodResolver(callLogSchema),
    });

    const fetchJobLead = useCallback(async () => {
        setIsLoading(true);
        try {
            const result = await getJobLead(leadId);
            if (result.success) {
                setJobLead(result.data as JobLeadDetail);
            } else {
                toast.error(result.message || 'Failed to fetch job lead details');
                router.push(`/enquiries/job-orders/${jobOrderId}`);
            }
        } catch {
            toast.error('An error occurred while fetching job lead details');
        } finally {
            setIsLoading(false);
        }
    }, [leadId, jobOrderId, router]);

    // Fetch activities data (always fetch all activities, filter on client side)
    const loadActivities = useCallback(async () => {
        if (!jobLead?.lead?.id) return;

        setIsLoadingActivities(true);
        try {
            await fetchActivities({
                enquiryId: jobLead.lead.id,
                page: 1,
                limit: 100,
                type: undefined,
            });
        } catch (error) {
            console.error('Error loading activities:', error);
            toast.error('Failed to load activities');
        } finally {
            setIsLoadingActivities(false);
        }
    }, [jobLead?.lead?.id, fetchActivities]);

    useEffect(() => {
        fetchJobLead();
    }, [fetchJobLead]);

    useEffect(() => {
        if (jobLead?.lead) {
            // Load activities once lead is loaded
            loadActivities();
        }
    }, [jobLead?.lead?.id, loadActivities]);

    // Handle activities result
    useEffect(() => {
        if (activitiesResult?.data?.success) {
            setActivities((activitiesResult.data.data || []) as EnquiryActivity[]);
        }
    }, [activitiesResult]);

    const handleJobStatusChange = async () => {
        if (!jobLead) return;

        const newStatus = jobLead.status === 'PENDING' ? 'CLOSED' : 'PENDING';

        setIsUpdatingStatus(true);
        try {
            const result = await updateJobLeadStatus(leadId, newStatus);
            if (result.success) {
                toast.success(`Job lead marked as ${newStatus.toLowerCase()}`);
                setJobLead((prev) => {
                    if (!prev) return null;
                    return { ...prev, status: newStatus };
                });
            } else {
                toast.error(result.message || 'Failed to update status');
            }
        } catch {
            toast.error('Failed to update status');
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    const handleEnquiryStatusUpdateSuccess = useCallback(() => {
        fetchJobLead();
        loadActivities();
    }, [fetchJobLead, loadActivities]);

    const handleCreateFollowUp = async (data: FollowUpFormData) => {
        if (!jobLead?.lead) return;
        setIsCreatingFollowUp(true);
        try {
            const result = await createFollowUp({
                enquiryId: jobLead.lead.id,
                scheduledAt: data.scheduledAt,
                notes: data.notes,
            });

            if (result.success) {
                toast.success(result.message);
                setIsFollowUpDialogOpen(false);
                followUpForm.reset();
                handleEnquiryStatusUpdateSuccess();
            } else {
                toast.error(result.message || 'Failed to create follow-up');
            }
        } catch {
            toast.error('Failed to create follow-up');
        } finally {
            setIsCreatingFollowUp(false);
        }
    };

    const handleCreateCallLog = async (data: CallLogFormData) => {
        if (!jobLead?.lead) return;
        setIsCreatingCallLog(true);
        try {
            const result = await createCallLog({
                enquiryId: jobLead.lead.id,
                duration: data.duration,
                outcome: data.outcome,
                notes: data.notes,
            });

            if (result.success) {
                toast.success(result.message);
                setIsCallLogDialogOpen(false);
                callLogForm.reset();
                handleEnquiryStatusUpdateSuccess();
            } else {
                toast.error(result.message || 'Failed to create call log');
            }
        } catch {
            toast.error('Failed to create call log');
        } finally {
            setIsCreatingCallLog(false);
        }
    };


    const getStatusColor = (status: string) => {
        const statusConfig = ENQUIRY_STATUS_OPTIONS.find((s) => s.value === status);
        const tones: Record<string, string> = {
            blue: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
            yellow: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
            orange: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
            green: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
            red: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
        };
        return tones[statusConfig?.color || ''] || 'border-border bg-muted text-muted-foreground';
    };

    const formatDate = (dateString: string | Date) => {
        return new Date(dateString).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const calculateDaysInPipeline = (createdAt: string | Date) => {
        const days = Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24));
        return Math.max(0, days);
    };

    // Activity helper functions
    const getActivityIcon = (type: ActivityType) => {
        switch (type) {
            case ActivityType.STATUS_CHANGE:
                return ArrowUpCircle;
            case ActivityType.FOLLOW_UP:
                return CalendarIcon;
            case ActivityType.CALL_LOG:
                return PhoneCall;
            case ActivityType.ENROLLMENT_DIRECT:
                return GraduationCap;
            default:
                return Activity;
        }
    };

    const getActivityColor = (type: ActivityType) => {
        switch (type) {
            case ActivityType.STATUS_CHANGE:
                return 'bg-blue-500/10 text-blue-700 dark:text-blue-300';
            case ActivityType.FOLLOW_UP:
                return 'bg-primary/10 text-primary';
            case ActivityType.CALL_LOG:
                return 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
            case ActivityType.ENROLLMENT_DIRECT:
                return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
            default:
                return 'bg-muted text-muted-foreground';
        }
    };

    const getActivityTitle = (activity: EnquiryActivity) => {
        if (activity.title) return activity.title;

        switch (activity.type) {
            case ActivityType.STATUS_CHANGE:
                return `Status changed to ${activity.newStatus}`;
            case ActivityType.FOLLOW_UP:
                return 'Follow-up created';
            case ActivityType.CALL_LOG:
                return 'Call logged';
            case ActivityType.ENROLLMENT_DIRECT:
                return 'Direct enrollment completed';
            default:
                return 'Activity recorded';
        }
    };

    // Type for unified timeline items
    type TimelineItem = {
        id: string;
        type: 'activity' | 'followup' | 'calllog';
        data: EnquiryActivity | FollowUp | CallLog;
        createdAt: string | Date;
    };

    // Merge activities with existing follow-ups and call logs for unified timeline
    const getAllActivities = (): TimelineItem[] => {
        const allItems: TimelineItem[] = [];

        // Add enquiry activities
        activities.forEach(activity => {
            allItems.push({
                id: `activity-${activity.id}`,
                type: 'activity',
                data: activity,
                createdAt: activity.createdAt,
            });
        });

        // Add follow-ups that aren't already tracked as activities
        if (jobLead?.lead?.followUps) {
            jobLead.lead.followUps.forEach(followUp => {
                const hasActivity = activities.some(a => a.followUpId === followUp.id);
                if (!hasActivity) {
                    allItems.push({
                        id: `followup-${followUp.id}`,
                        type: 'followup',
                        data: followUp,
                        createdAt: followUp.createdAt,
                    });
                }
            });
        }

        // Add call logs that aren't already tracked as activities
        if (jobLead?.lead?.callLogs) {
            jobLead.lead.callLogs.forEach(callLog => {
                const hasActivity = activities.some(a => a.callLogId === callLog.id);
                if (!hasActivity) {
                    allItems.push({
                        id: `calllog-${callLog.id}`,
                        type: 'calllog',
                        data: callLog,
                        createdAt: callLog.createdAt,
                    });
                }
            });
        }

        // Sort by creation date (newest first)
        return allItems.sort((a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    };


    if (isLoading) {
        return (
            <div role="status" aria-label="Loading job lead details" className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-5 px-5 py-1.5 pb-24 sm:p-4 sm:pb-24 md:p-6">
                <div aria-hidden="true" className="space-y-5 motion-safe:animate-pulse">
                    <div className="flex items-center gap-2">
                        <div className="h-4 w-20 rounded bg-muted" />
                        <div className="h-4 w-28 rounded bg-muted" />
                        <div className="h-4 w-16 rounded bg-muted" />
                    </div>
                    <div className="space-y-4">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div className="space-y-2">
                                <div className="h-8 w-52 max-w-full rounded bg-muted" />
                                <div className="flex gap-2"><div className="h-7 w-20 rounded-full bg-muted" /><div className="h-7 w-32 rounded-full bg-muted" /></div>
                            </div>
                            <div className="flex flex-wrap gap-2">{[24, 28, 32].map(width => <div key={width} style={{ width: `${width / 4}rem` }} className="h-9 rounded-md bg-muted" />)}</div>
                        </div>
                        <div className="h-4 w-60 max-w-full rounded bg-muted" />
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 border-y py-3">
                        {[28, 20, 24, 44].map(width => <div key={width} style={{ width: `${width / 4}rem` }} className="h-5 max-w-full rounded bg-muted" />)}
                    </div>
                    <div className="flex flex-wrap gap-2">{[28, 24, 26, 30, 32].map(width => <div key={width} style={{ width: `${width / 4}rem` }} className="h-9 rounded-md bg-muted" />)}</div>
                    <div className="flex h-11 items-center gap-8 border-b px-4">
                        {[20, 16, 12].map(width => <div key={width} style={{ width: `${width / 4}rem` }} className="h-4 rounded bg-muted" />)}
                    </div>
                    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.65fr)]">
                        <div className="min-w-0 space-y-7">
                            <div>
                                <div className="mb-4 mt-2 h-5 w-40 rounded bg-muted" />
                                <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                                    {[0, 1, 2, 3].map(item => <div key={item} className="space-y-2"><div className="h-4 w-24 rounded bg-muted" /><div className="h-5 w-40 max-w-full rounded bg-muted" /></div>)}
                                </div>
                            </div>
                            <div>
                                <div className="mb-4 mt-2 h-5 w-32 rounded bg-muted" />
                                <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                                    {[0, 1, 2, 3].map(item => <div key={item} className="space-y-2"><div className="h-4 w-20 rounded bg-muted" /><div className="h-5 w-28 rounded bg-muted" /></div>)}
                                </div>
                            </div>
                        </div>
                        <div className="min-w-0 lg:border-l lg:pl-6">
                            <div className="mb-4 mt-2 h-5 w-24 rounded bg-muted" />
                            <div className="space-y-5">
                                <div className="space-y-2"><div className="h-5 w-40 max-w-full rounded bg-muted" /><div className="h-4 w-full rounded bg-muted" /><div className="h-4 w-2/3 rounded bg-muted" /></div>
                                <div className="space-y-4 border-t pt-5">{[0, 1].map(item => <div key={item} className="space-y-2"><div className="h-4 w-24 rounded bg-muted" /><div className="h-5 w-32 rounded bg-muted" /></div>)}</div>
                            </div>
                        </div>
                    </div>
                </div>
                <span className="sr-only">Loading job lead details...</span>
            </div>
        );
    }

    if (!jobLead) {
        return <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-6 py-20 text-center">
            <Briefcase className="size-8 text-muted-foreground" />
            <h1 className="text-xl font-semibold">Lead details unavailable</h1>
            <p className="text-sm text-muted-foreground">We couldn’t load this lead. Try again or return to the job order.</p>
            <div className="flex flex-wrap justify-center gap-2"><Button onClick={fetchJobLead}>Try again</Button><Button asChild variant="outline"><Link href={`/enquiries/job-orders/${jobOrderId}`}>View job order</Link></Button></div>
        </div>;
    }

    const enquiry = jobLead.lead;
    const timeline = getAllActivities();
    const phoneDigits = enquiry.phone.replace(/[^0-9]/g, '');
    const whatsappUrl = `https://wa.me/${phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits}`;

    return (
        <div className="@container/main mx-auto flex w-full min-w-0 max-w-[1150px] flex-1 flex-col gap-5 px-5 py-1.5 pb-24 sm:p-4 sm:pb-24 md:p-6">
            <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Link href="/enquiries/job-orders" className="transition-colors hover:text-foreground">Job orders</Link>
                <span aria-hidden="true">/</span>
                <Link href={`/enquiries/job-orders/${jobOrderId}`} className="max-w-64 truncate transition-colors hover:text-foreground">{jobLead.job.name}</Link>
                <span aria-hidden="true">/</span>
                <span className="text-foreground">Lead details</span>
            </nav>

            <section className="space-y-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex min-w-0 items-start gap-4">
                        <div className="min-w-0 space-y-2">
                            <h1 className="break-words text-2xl font-semibold tracking-tight">{enquiry.candidateName}</h1>
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline" className={cn('gap-1.5 px-2.5 py-1', jobLead.status === 'PENDING'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300')}>
                                    {jobLead.status === 'PENDING' ? <Clock className="size-3.5" /> : <CheckCircle className="size-3.5" />}
                                    {jobLead.status === 'PENDING' ? 'Pending' : 'Closed'}
                                </Badge>
                                <Badge variant="outline" className={cn('px-2.5 py-1', getStatusColor(enquiry.status))}>
                                    Enquiry: {ENQUIRY_STATUS_OPTIONS.find(opt => opt.value === enquiry.status)?.label || enquiry.status}
                                </Badge>
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button asChild variant="outline"><a href={`tel:${enquiry.phone}`}><Phone className="size-4" />Call lead</a></Button>
                        <Button asChild variant="outline"><a href={whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" />WhatsApp</a></Button>
                        {jobLead.status === 'PENDING' && (
                            <Button onClick={handleJobStatusChange} disabled={isUpdatingStatus}>
                                {isUpdatingStatus ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle className="size-4" />}
                                {isUpdatingStatus ? 'Closing…' : 'Mark as closed'}
                            </Button>
                        )}
                    </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-2"><CalendarIcon className="size-4 shrink-0" />Created {formatDate(enquiry.createdAt)}</span>
                </div>
            </section>

            <div className="flex flex-wrap gap-x-6 gap-y-2 border-y py-3 text-sm text-muted-foreground">
                <span><strong className="font-medium text-foreground">{calculateDaysInPipeline(enquiry.createdAt)}</strong> days in pipeline</span>
                <span><strong className="font-medium text-foreground">{enquiry.followUps?.length || 0}</strong> follow-ups</span>
                <span><strong className="font-medium text-foreground">{enquiry.callLogs?.length || 0}</strong> calls logged</span>
                <span>Last contact: <span className="text-foreground">{enquiry.lastContactDate ? format(new Date(enquiry.lastContactDate), 'dd MMM yyyy') : 'Not contacted'}</span></span>
            </div>

            <section aria-label="Lead actions" className="flex flex-wrap gap-2 [&_button]:h-9">
                <Button asChild size="sm"><Link href={`/admissions?enquiryId=${enquiry.id}`}><ClipboardList className="size-4" />Site survey</Link></Button>
                <Button size="sm" variant="outline" onClick={() => setIsCallLogDialogOpen(true)}><PhoneCall className="size-4" />Log call</Button>
                <Button size="sm" variant="outline" onClick={() => setIsFollowUpDialogOpen(true)}><CalendarPlus className="size-4" />Follow-up</Button>
                <EnquiryFormDialog mode="edit" enquiry={enquiry} onSuccess={fetchJobLead} />
                <StatusUpdateDialog enquiryId={enquiry.id} currentStatus={enquiry.status} candidateName={enquiry.candidateName}
                    onSuccess={handleEnquiryStatusUpdateSuccess} open={isStatusDialogOpen} onOpenChange={setIsStatusDialogOpen}
                    trigger={<Button size="sm" variant="outline">Update status</Button>} />
            </section>

            {/* Call Log Dialog Content */}
            <SiteSurveyNotice enquiry={enquiry} />
            <Dialog open={isCallLogDialogOpen} onOpenChange={setIsCallLogDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Log Call</DialogTitle>
                        <DialogDescription>
                            Record details about your call with {enquiry.candidateName}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={callLogForm.handleSubmit(handleCreateCallLog)} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="duration">Duration (minutes)</Label>
                            <Input
                                id="duration"
                                type="number"
                                placeholder="e.g., 15"
                                {...callLogForm.register('duration', { valueAsNumber: true })}
                            />
                            {callLogForm.formState.errors.duration && (
                                <p className="text-sm text-red-500">
                                    {callLogForm.formState.errors.duration.message}
                                </p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="outcome">Call Outcome *</Label>
                            <Input
                                id="outcome"
                                placeholder="e.g., Interested in course, will call back"
                                {...callLogForm.register('outcome')}
                            />
                            {callLogForm.formState.errors.outcome && (
                                <p className="text-sm text-red-500">
                                    {callLogForm.formState.errors.outcome.message}
                                </p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="callNotes">Notes</Label>
                            <Textarea
                                id="callNotes"
                                placeholder="Additional notes about the call..."
                                {...callLogForm.register('notes')}
                            />
                            {callLogForm.formState.errors.notes && (
                                <p className="text-sm text-red-500">{callLogForm.formState.errors.notes.message}</p>
                            )}
                        </div>
                        <DialogFooter>
                            <Button type="submit" disabled={isCreatingCallLog}>
                                {isCreatingCallLog ? 'Saving...' : 'Save Call Log'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Follow-up Dialog Content */}
            <Dialog open={isFollowUpDialogOpen} onOpenChange={setIsFollowUpDialogOpen}>
                <DialogContent className="sm:max-w-[600px]">
                    <DialogHeader>
                        <DialogTitle>Schedule Follow-up</DialogTitle>
                        <DialogDescription>Schedule a follow-up with {enquiry.candidateName}</DialogDescription>
                    </DialogHeader>
                    <Form {...followUpForm}>
                        <form onSubmit={followUpForm.handleSubmit(handleCreateFollowUp)} className="space-y-5">
                            <FormField
                                control={followUpForm.control}
                                name="scheduledAt"
                                render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                        <FormLabel>Schedule Date & Time</FormLabel>
                                        <FormControl>
                                          <FollowUpDateTimePicker value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <FormField
                                control={followUpForm.control}
                                name="notes"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Notes (Optional)</FormLabel>
                                        <FormControl>
                                            <Textarea
                                                placeholder="Add any notes for the follow-up..."
                                                className="min-h-[80px]"
                                                {...field}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            <DialogFooter>
                                <Button type="submit" disabled={isCreatingFollowUp}>
                                    {isCreatingFollowUp ? 'Scheduling...' : 'Schedule Follow-up'}
                                </Button>
                            </DialogFooter>
                        </form>
                    </Form>
                </DialogContent>
            </Dialog>

            <Tabs defaultValue="overview" className="min-w-0 gap-5">
                <TabsList aria-label="Lead information" className="h-11 w-full justify-start rounded-none border-b bg-transparent p-0">
                    <TabsTrigger value="overview" className="h-11 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-4 text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-primary">Overview</TabsTrigger>
                    <TabsTrigger value="activity" className="h-11 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-4 text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-primary">Activity <span className="text-xs tabular-nums text-muted-foreground">{timeline.length}</span></TabsTrigger>
                    <TabsTrigger value="notes" className="h-11 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent px-4 text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent dark:data-[state=active]:border-primary">Notes</TabsTrigger>
                </TabsList>

                <TabsContent value="overview">
                    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.65fr)]">
                        <div className="min-w-0 space-y-7">
                            <Card className="gap-0 rounded-none border-0 bg-transparent py-0 shadow-none">
                                <CardHeader className="px-0 pb-4 pt-2"><CardTitle className="text-base">Contact information</CardTitle></CardHeader>
                                <CardContent className="grid gap-x-6 gap-y-4 px-0 sm:grid-cols-2">
                                    {[
                                        { label: 'Primary phone', value: enquiry.phone, href: `tel:${enquiry.phone}`, icon: Phone },
                                        { label: 'Alternate phone', value: enquiry.contact2, href: `tel:${enquiry.contact2}`, icon: Phone },
                                        { label: 'Email address', value: enquiry.email, href: `mailto:${enquiry.email}`, icon: Mail },
                                        { label: 'Address', value: enquiry.address, href: undefined, icon: MapPin },
                                    ].filter(item => item.value).map(({ label, value, href }) => (
                                        <div key={label} className="flex min-w-0 items-start gap-3">
                                            <div className="min-w-0 flex-1"><p className="text-sm text-muted-foreground">{label}</p>
                                                {href ? <a href={href} className="mt-1 block break-words text-base font-medium underline-offset-4 hover:text-primary hover:underline">{value}</a> : <p className="mt-1 whitespace-pre-wrap break-words text-base">{value}</p>}
                                            </div>
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                            <Card className="gap-0 rounded-none border-0 bg-transparent py-0 shadow-none">
                                <CardHeader className="px-0 pb-4 pt-2"><CardTitle className="text-base">Enquiry details</CardTitle></CardHeader>
                                <CardContent className="px-0"><dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                                    {[
                                        ['Source', enquiry.enquirySource?.name || 'Not specified'],
                                        ['Branch', enquiry.branch?.name || 'Not specified'],
                                        ['Assigned to', enquiry.assignedTo?.name || 'Unassigned'],
                                        ['Required service', enquiry.requiredService?.name || 'Not specified'],
                                        ...(enquiry.preferredCourse ? [['Preferred course', enquiry.preferredCourse.name]] : []),
                                    ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-base font-medium">{value}</dd></div>)}
                                </dl></CardContent>
                            </Card>
                        </div>
                        <Card className="min-w-0 gap-0 rounded-none border-0 bg-transparent py-0 shadow-none lg:border-l lg:pl-6">
                            <CardHeader className="px-0 pb-4 pt-2"><CardTitle className="flex items-center gap-2 text-base">Job order</CardTitle></CardHeader>
                            <CardContent className="space-y-5 px-0">
                                <div><Link href={`/enquiries/job-orders/${jobOrderId}`} className="break-words text-base font-medium underline-offset-4 hover:text-primary hover:underline">{jobLead.job.name}</Link>
                                    {jobLead.job.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{jobLead.job.description}</p>}
                                </div>
                                <dl className="space-y-4 border-t pt-5">
                                    <div><dt className="text-sm text-muted-foreground">Job manager</dt><dd className="mt-1 break-words font-medium">{jobLead.job.manager?.name || 'Unassigned'}</dd></div>
                                    <div><dt className="text-sm text-muted-foreground">Job branch</dt><dd className="mt-1 break-words font-medium">{jobLead.job.branch?.name || 'Not specified'}</dd></div>
                                </dl>
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                <TabsContent value="activity">
                    <Card className="gap-0 rounded-none border-0 bg-transparent py-0 shadow-none">
                        <CardHeader className="px-0 pb-4 pt-2"><CardTitle className="text-base">Activity timeline</CardTitle></CardHeader>
                        <CardContent className="px-0 py-2">
                            {isLoadingActivities || isFetchingActivities ? (
                                <div role="status" className="flex items-center justify-center gap-3 py-12 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />Loading activities…</div>
                            ) : timeline.length ? (
                                <ol className="space-y-0">
                                    {timeline.map(item => {
                                        let title: string;
                                        let description: string;
                                        let Icon = Activity;
                                        let tone = 'bg-muted text-muted-foreground';
                                        let detail = '';
                                        if (item.type === 'activity') {
                                            const activity = item.data as EnquiryActivity;
                                            title = getActivityTitle(activity);
                                            description = activity.description || '';
                                            Icon = getActivityIcon(activity.type);
                                            tone = getActivityColor(activity.type);
                                        } else if (item.type === 'followup') {
                                            const followUp = item.data as FollowUp;
                                            title = 'Follow-up scheduled';
                                            description = followUp.notes || '';
                                            detail = `Scheduled for ${formatDate(followUp.scheduledAt)}`;
                                            Icon = CalendarIcon;
                                            tone = 'bg-primary/10 text-primary';
                                        } else {
                                            const call = item.data as CallLog;
                                            title = 'Call logged';
                                            description = [call.outcome, call.notes].filter(Boolean).join(' — ');
                                            detail = call.duration ? `Duration: ${call.duration} minutes` : '';
                                            Icon = PhoneCall;
                                            tone = 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
                                        }
                                        return (
                                            <li key={item.id} className="relative flex gap-4 pb-7 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:bottom-0 [&:not(:last-child)]:before:left-[17px] [&:not(:last-child)]:before:top-10 [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-border">
                                                <div className={cn('relative flex size-9 shrink-0 items-center justify-center rounded-full', tone)}><Icon className="size-4" /></div>
                                                <div className="min-w-0 flex-1 pt-1">
                                                    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"><h3 className="break-words text-sm font-semibold">{title}</h3><time dateTime={new Date(item.createdAt).toISOString()} className="shrink-0 text-xs text-muted-foreground">{formatDate(item.createdAt)}</time></div>
                                                    {description && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{description}</p>}
                                                    {detail && <p className="mt-2 text-sm text-muted-foreground">{detail}</p>}
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            ) : (
                                <div className="flex flex-col items-center py-10 text-center"><div className="mb-4 rounded-full bg-muted p-3"><Activity className="size-6 text-muted-foreground" /></div><h3 className="font-medium">No activity yet</h3><p className="mt-2 max-w-sm text-sm text-muted-foreground">Log a call or schedule a follow-up to start this lead’s history.</p><Button variant="outline" className="mt-5" onClick={() => setIsCallLogDialogOpen(true)}><PhoneCall className="size-4" />Log first call</Button></div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="notes">
                    <Card className="gap-0 rounded-none border-0 bg-transparent py-0 shadow-none">
                        <CardHeader className="px-0 pb-4 pt-2"><CardTitle className="text-base">Notes & feedback</CardTitle></CardHeader>
                        <CardContent className="space-y-6 px-0 py-2">
                            <div><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><MessageSquare className="size-4 text-muted-foreground" />Enquiry notes</h3>
                                {enquiry.notes ? <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-4 text-base leading-relaxed">{enquiry.notes}</p> : <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">No notes added yet. Use Edit enquiry to add context about this lead.</p>}
                            </div>
                            {enquiry.feedback && <div className="border-t pt-6"><h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Star className="size-4 text-muted-foreground" />Feedback</h3><p className="whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-4 text-base leading-relaxed">{enquiry.feedback}</p></div>}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
}
