'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { deleteInvoiceRecord, permanentlyDeleteInvoiceRecord } from '@/lib/api/invoice-api';
import { toast } from 'sonner';

interface DeleteInvoiceDialogProps {
  permanent?: boolean;
  invoiceId: string;
  invoiceNumber: string;
  onSuccess?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function DeleteInvoiceDialog({
  permanent = false,
  invoiceId,
  invoiceNumber,
  onSuccess,
  open,
  onOpenChange,
}: DeleteInvoiceDialogProps) {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    setIsDeleting(true);

    try {
      await (permanent ? permanentlyDeleteInvoiceRecord(invoiceId) : deleteInvoiceRecord(invoiceId));
      toast.success(permanent ? 'Invoice permanently deleted' : 'Invoice cancelled successfully');
      onSuccess?.();
      onOpenChange?.(false);
    } catch (error) {
      console.error('Error removing invoice:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to remove invoice');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => { if (!isDeleting) onOpenChange?.(nextOpen); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{permanent ? 'Permanently Delete Invoice' : 'Cancel Invoice'}</AlertDialogTitle>
          <AlertDialogDescription>
            {permanent ? <>Permanently delete cancelled invoice <strong>{invoiceNumber}</strong>?
              All invoice items, payment records, and activity history will be deleted. This cannot be undone.</>
              : <>Are you sure you want to cancel invoice <strong>{invoiceNumber}</strong>? Payment history will be retained.
                Public sharing and payment reminders will be disabled.</>}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => { event.preventDefault(); void handleDelete(); }}
            disabled={isDeleting}
            className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
          >
            {isDeleting ? (permanent ? 'Deleting...' : 'Cancelling...') : (permanent ? 'Permanently Delete' : 'Cancel Invoice')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
