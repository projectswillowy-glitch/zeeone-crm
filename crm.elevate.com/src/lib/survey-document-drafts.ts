export interface PendingSurveyDocument {
  file: File;
  previewUrl: string;
  uploadedReference?: string;
}

export type PendingSurveyDocuments = Record<string, PendingSurveyDocument>;

export function removePendingDocument(pending: PendingSurveyDocuments, key: string): void {
  const document = pending[key];
  if (!document) return;
  URL.revokeObjectURL(document.previewUrl);
  delete pending[key];
}

export function discardPendingDocuments(pending: PendingSurveyDocuments): void {
  for (const key of Object.keys(pending)) removePendingDocument(pending, key);
}

export function selectPendingDocument(pending: PendingSurveyDocuments, key: string, file: File): string {
  removePendingDocument(pending, key);
  const previewUrl = URL.createObjectURL(file);
  pending[key] = { file, previewUrl };
  return previewUrl;
}

export async function uploadSurveyDocumentDrafts(
  documents: Record<string, string | undefined>,
  pending: PendingSurveyDocuments,
  upload: (file: File, key: string) => Promise<string>,
): Promise<Record<string, string | undefined>> {
  const savedDocuments = { ...documents };
  for (const [key, document] of Object.entries(pending)) {
    if (!document.uploadedReference) document.uploadedReference = await upload(document.file, key);
    savedDocuments[key] = document.uploadedReference;
  }
  if (Object.values(savedDocuments).some(url => url?.startsWith('blob:'))) {
    throw new Error('Please select the document again before saving.');
  }
  return savedDocuments;
}
