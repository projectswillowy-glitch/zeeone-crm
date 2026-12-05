'use client';

import { authenticatedFetch } from './authenticated-fetch';

const DOCUMENT_ENDPOINT = '/api/v1/survey-documents';
const CHUNK_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 25 * CHUNK_BYTES;
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

async function uploadRequest(path: string, options: RequestInit): Promise<Response> {
  const headers = new Headers(options.headers);
  const token = localStorage.getItem('token');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await authenticatedFetch(`${DOCUMENT_ENDPOINT}${path}`, {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error?.message || result?.message || 'Document upload failed. Please try again.');
  }
  return response;
}

export async function uploadDocumentFile(file: File): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) throw new Error('Select a JPEG, PNG or PDF document.');
  if (file.size === 0) throw new Error('The selected document is empty.');
  if (file.size > MAX_FILE_BYTES) throw new Error('Documents must be 25 MiB or smaller.');

  const started = await uploadRequest('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, mimeType: file.type, size: file.size }),
  });
  const { data }: { data: { id: string; chunkSize: number; chunkCount: number } } = await started.json();
  if (data.chunkSize !== CHUNK_BYTES || data.chunkCount !== Math.ceil(file.size / CHUNK_BYTES)) {
    throw new Error('Unable to start the document upload. Please try again.');
  }

  for (let index = 0; index < data.chunkCount; index++) {
    await uploadRequest(`/${data.id}/chunks/${index}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES),
    });
  }

  const completed = await uploadRequest(`/${data.id}/complete`, { method: 'POST' });
  const result: { data: { reference: string } } = await completed.json();
  return result.data.reference;
}
