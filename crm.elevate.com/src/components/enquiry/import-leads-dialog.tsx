'use client';

import { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { FileInput } from '@/components/ui/file-input';
import { toast } from 'sonner';
import { FileDown, Upload } from 'lucide-react';
import {
  createImportJob, advanceImportJob, startImportJob, uploadImportBatch,
  type ImportJobProgress, type ImportLeadRow,
} from '@/server/actions/enquiry-import';
import { getAllBranches } from '@/server/actions/data-management';
import { Branch } from '@/types/data-management';

interface ImportLeadsDialogProps {
  onSuccess?: () => void;
  branches?: Branch[];
  trigger?: React.ReactNode;
}

const MAX_BATCH_ROWS = 500;
// Leave headroom for the request envelope and API body limits.
const MAX_BATCH_BYTES = 512 * 1024;

function prepareBatches(worksheet: XLSX.WorkSheet) {
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);
  if (!rows.length) throw new Error('No data found in the file');

  const batches: ImportLeadRow[][] = [];
  const encoder = new TextEncoder();
  let batch: ImportLeadRow[] = [];
  let batchBytes = 0;

  for (const [index, raw] of rows.entries()) {
    const candidateName = String(raw.candidateName || raw['Candidate Name'] || raw.Name || '').trim();
    const phone = String(raw.phone || raw.Phone || raw.Mobile || '').trim();
    if (!candidateName || !phone) {
      const sheetRow = (raw.__rowNum__ as number | undefined) ?? index + 1;
      throw new Error(`Candidate Name and Phone are required on spreadsheet row ${sheetRow + 1}.`);
    }

    const row = {
      candidateName,
      phone,
      email: String(raw.email || raw.Email || ''),
      address: String(raw.address || raw.Address || ''),
      notes: String(raw.notes || raw.Notes || ''),
    };
    const rowBytes = encoder.encode(JSON.stringify(row)).length + 1;
    if (rowBytes > MAX_BATCH_BYTES) throw new Error(`Data row ${index + 1} is too large to import.`);

    if (batch.length === MAX_BATCH_ROWS || batchBytes + rowBytes > MAX_BATCH_BYTES) {
      batches.push(batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(row);
    batchBytes += rowBytes;
  }

  if (batch.length) batches.push(batch);
  return { batches, totalRows: rows.length };
}

export function ImportLeadsDialog({ onSuccess, branches: passedBranches, trigger }: ImportLeadsDialogProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [branchId, setBranchId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [job, setJob] = useState<ImportJobProgress | null>(null);
  const [uploadMessage, setUploadMessage] = useState('');
  const [connectionMessage, setConnectionMessage] = useState('');
  const [readyToStart, setReadyToStart] = useState(false);
  const isSaving = job?.status === 'QUEUED' || job?.status === 'SAVING';
  const isImporting = isSubmitting || isSaving;
  const jobId = job?.id;
  const [localBranches, setLocalBranches] = useState<Branch[]>([]);

  const branches = passedBranches && passedBranches.length > 0 ? passedBranches : localBranches;

  useEffect(() => {
    if (open && (!passedBranches || passedBranches.length === 0)) {
      getAllBranches().then((res) => {
        if (res.success) setLocalBranches(res.data as Branch[]);
      });
    }
  }, [open, passedBranches]);

  const handleDownloadTemplate = () => {
    const template = [
      {
        'Candidate Name': 'John Doe',
        Phone: '9876543210',
        Email: 'john@example.com',
        Address: '123 Main St, City',
        Notes: 'Interested in digital marketing',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    XLSX.writeFile(wb, 'lead_import_template.xlsx');
  };

  useEffect(() => {
    if (!jobId || !isSaving) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function checkProgress(id: string) {
      try {
        const progress = await advanceImportJob(id);
        if (cancelled) return;
        setJob(progress);
        setConnectionMessage('');

        if (progress.status === 'COMPLETED') {
          toast.success(`${progress.savedRows} enquiries imported successfully`);
          onSuccess?.();
          return;
        }
        if (progress.status === 'FAILED') {
          if (progress.savedRows > 0) onSuccess?.();
          return;
        }
      } catch {
        if (cancelled) return;
        setConnectionMessage('Could not check progress. Reconnecting…');
      }
      timer = setTimeout(() => void checkProgress(id), 1500);
    }

    timer = setTimeout(() => void checkProgress(jobId), 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId, isSaving, onSuccess]);

  const handleImport = async () => {
    if (!file || !branchId) {
      toast.error('Select a file and branch');
      return;
    }

    setIsSubmitting(true);
    setJob(null);
    setReadyToStart(false);
    setConnectionMessage('');
    setUploadMessage('Reading spreadsheet…');
    let uploadFinished = false;

    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!worksheet) throw new Error('No worksheet found in the file');

      const { batches, totalRows } = prepareBatches(worksheet);
      const created = await createImportJob(branchId, totalRows, batches.length);
      setJob(created);

      for (const [index, rows] of batches.entries()) {
        setUploadMessage(`Uploading batch ${index + 1} of ${batches.length}…`);
        await uploadImportBatch(created.id, index + 1, rows);
      }

      uploadFinished = true;
      setReadyToStart(true);
      setJob(await startImportJob(created.id));
    } catch (error) {
      if (!uploadFinished) setJob(null);
      toast.error(error instanceof Error ? error.message : 'An error occurred during import');
      setConnectionMessage(uploadFinished ? 'Could not confirm the import started. Continue the same job below.' : '');
    } finally {
      setUploadMessage('');
      setIsSubmitting(false);
    }
  };

  const handleContinue = async () => {
    if (!jobId) return;
    setIsSubmitting(true);
    try {
      const progress = await startImportJob(jobId);
      setJob(progress);
      setConnectionMessage('');
      if (progress.status === 'COMPLETED') onSuccess?.();
    } catch {
      setConnectionMessage('Could not confirm the import started. Try continuing this job again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen && isSubmitting) return;
      setOpen(nextOpen);
    }}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <Upload className="mr-2 h-4 w-4" />
            Import Leads
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Import Leads from Excel</DialogTitle>
          <DialogDescription>
            Select a branch, then upload your Excel file.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label>Branch</Label>
            <Select value={branchId} onValueChange={setBranchId} disabled={isImporting}>
              <SelectTrigger>
                <SelectValue placeholder="Select branch" />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label>Excel File</Label>
            <FileInput
              value={file}
              onChange={(nextFile) => {
                setFile(nextFile);
                if (job?.status === 'COMPLETED') setJob(null);
              }}
              accept=".xlsx, .xls, .csv"
              disabled={isImporting}
            />
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="w-fit text-xs h-8"
            onClick={handleDownloadTemplate}
          >
            <FileDown className="mr-2 h-3 w-3" />
            Download Sample Template
          </Button>
        </div>

        <div role="status" aria-live="polite" className="space-y-1 text-sm">
          {uploadMessage && <p>{uploadMessage}</p>}
          {job && (
            <>
              <p>
                {job.savedRows.toLocaleString()} / {job.totalRows.toLocaleString()} saved
                {' '}({Math.floor(job.savedRows / job.totalRows * 100)}%)
              </p>
              {job.status === 'QUEUED' && <p>Queued for saving…</p>}
              {job.status === 'SAVING' && <p>Saving enquiries…</p>}
              {job.status === 'COMPLETED' && <p>Import completed.</p>}
              {job.status === 'FAILED' && <p>Import failed. {job.error}</p>}
            </>
          )}
          {connectionMessage && <p>{connectionMessage}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={isSubmitting} onClick={() => setOpen(false)}>
            Close
          </Button>
          {job?.status === 'FAILED' || (job?.status === 'UPLOADING' && readyToStart) ? (
            <Button onClick={handleContinue} disabled={isSubmitting}>
              {job.status === 'FAILED' ? 'Retry failed batch' : 'Continue import'}
            </Button>
          ) : (
            <Button onClick={handleImport} disabled={isImporting || !file || !branchId || job?.status === 'COMPLETED'}>
              {isImporting ? 'Importing…' : 'Start Import'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
