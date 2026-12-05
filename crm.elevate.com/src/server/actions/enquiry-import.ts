'use server';

import { backendPost } from '@/lib/api/backend-server';

export interface ImportLeadRow {
  candidateName: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
}

export interface ImportJobProgress {
  id: string;
  status: 'UPLOADING' | 'QUEUED' | 'SAVING' | 'FAILED' | 'COMPLETED';
  savedRows: number;
  totalRows: number;
  error: string | null;
}

const importPath = '/workflows/enquiry/importJobs';

export async function createImportJob(branchId: string, totalRows: number, totalBatches: number) {
  return backendPost<ImportJobProgress>(importPath, { branchId, totalRows, totalBatches });
}

export async function uploadImportBatch(id: string, number: number, rows: ImportLeadRow[]) {
  return backendPost<{ success: boolean }>(`${importPath}/${encodeURIComponent(id)}/batches`, { number, rows });
}

export async function startImportJob(id: string) {
  return backendPost<ImportJobProgress>(`${importPath}/${encodeURIComponent(id)}/start`, {});
}

export async function advanceImportJob(id: string) {
  return backendPost<ImportJobProgress>(`${importPath}/${encodeURIComponent(id)}/progress`, {});
}
