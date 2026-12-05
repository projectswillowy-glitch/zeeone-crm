'use client';

import { useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FEASIBILITY_STATUS_OPTIONS } from '@/constants/enquiry';
import { FeasibilityStatus } from '@/types/enquiry';
import { updateFeasibilityStatus } from '@/lib/api/enquiry-api';

interface FeasibilityStatusDialogProps {
  enquiryId: string;
  candidateName: string;
  currentStatus?: FeasibilityStatus | null;
  currentRemarks?: string | null;
  onSuccess: () => void;
}

export function FeasibilityStatusDialog({ enquiryId, candidateName, currentStatus, currentRemarks, onSuccess }: FeasibilityStatusDialogProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<FeasibilityStatus | ''>('');
  const [remarks, setRemarks] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const currentLabel = FEASIBILITY_STATUS_OPTIONS.find((option) => option.value === currentStatus)?.label || 'Not set';

  const handleOpenChange = (nextOpen: boolean) => {
    if (isSaving) return;
    if (nextOpen) {
      setStatus(currentStatus || '');
      setRemarks(currentRemarks || '');
    }
    setOpen(nextOpen);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!status || isSaving) return;
    setIsSaving(true);
    try {
      await updateFeasibilityStatus(enquiryId, status, remarks.trim());
      toast.success('Feasibility status updated successfully');
      setOpen(false);
      onSuccess();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update feasibility status');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs font-medium">
          <ClipboardCheck className="size-3.5" />
          Feasibility Status
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[525px]">
        <DialogHeader>
          <DialogTitle>Update Feasibility Status</DialogTitle>
          <DialogDescription>
            Update feasibility for {candidateName}. Current status: {currentLabel}.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="feasibility-status">Feasibility Status</Label>
            <Select value={status} onValueChange={(value) => setStatus(value as FeasibilityStatus)} disabled={isSaving} required>
              <SelectTrigger id="feasibility-status"><SelectValue placeholder="Select feasibility status" /></SelectTrigger>
              <SelectContent>
                {FEASIBILITY_STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="feasibility-remarks">Remarks (Optional)</Label>
            <Textarea id="feasibility-remarks" value={remarks} onChange={(event) => setRemarks(event.target.value)}
              maxLength={2000} disabled={isSaving} className="min-h-[80px]"
              placeholder="Add any remarks about this feasibility status..." />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSaving} onClick={() => handleOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!status || isSaving}>{isSaving ? 'Saving...' : 'Update Feasibility Status'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
