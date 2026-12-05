import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../errors/app-error.js';
import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from '../workflows/workflow-user.js';
import type { DocumentRecord, DocumentStore } from './survey-document.repository.js';

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const DOCUMENT_CHUNK_BYTES = 1024 * 1024;
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export class SurveyDocumentService {
  constructor(private readonly store: DocumentStore) {}

  async start(ownerId: string, input: { name: string; mimeType: string; size: number }): Promise<DocumentRecord> {
    return this.store.create({ ...input, ownerId, chunkCount: Math.ceil(input.size / DOCUMENT_CHUNK_BYTES) });
  }

  private async owned(id: string, userId: string): Promise<DocumentRecord> {
    const document = await this.store.get(id);
    if (!document) throw new NotFoundError('Document');
    if (document.ownerId !== userId) throw new ForbiddenError();
    return document;
  }

  async put(id: string, index: number, bytes: Buffer, userId: string): Promise<void> {
    const document = await this.owned(id, userId);
    const expected = Math.min(DOCUMENT_CHUNK_BYTES, document.size - index * DOCUMENT_CHUNK_BYTES);
    if (index >= document.chunkCount || bytes.length !== expected) throw new BadRequestError('Invalid document part size or index');
    const existing = await this.store.getChunk(id, index);
    if (existing) {
      if (!Buffer.from(existing).equals(bytes)) throw new ConflictError('A different part already exists at this index');
      return;
    }
    if (document.complete) throw new ConflictError('Document is already complete');
    await this.store.putChunk(id, index, bytes);
    const stored = await this.store.getChunk(id, index);
    if (!stored || !Buffer.from(stored).equals(bytes)) throw new ConflictError('Conflicting document part');
  }

  async finish(id: string, userId: string): Promise<string> {
    const document = await this.owned(id, userId);
    if (await this.store.chunkCount(id) !== document.chunkCount) throw new BadRequestError('Upload is incomplete');
    const first = Buffer.from((await this.store.getChunk(id, 0))!);
    const valid = document.mimeType === 'application/pdf' ? first.subarray(0, 5).equals(Buffer.from('%PDF-'))
      : document.mimeType === 'image/png' ? first.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : first[0] === 255 && first[1] === 216 && first[2] === 255;
    if (!valid) throw new BadRequestError('File contents do not match the document type');
    await this.store.finish(id);
    return `/api/v1/survey-documents/${id}`;
  }

  async readable(id: string, user: WorkflowUser): Promise<DocumentRecord> {
    const document = await this.store.get(id);
    if (!document || !document.complete) throw new NotFoundError('Document');
    if (!await this.store.canRead(document, user)) throw new ForbiddenError();
    return document;
  }

  async readPart(id: string, index: number, user: WorkflowUser): Promise<Buffer> {
    const document = await this.readable(id, user);
    if (index >= document.chunkCount) throw new NotFoundError('Document part');
    const bytes = await this.store.getChunk(id, index);
    if (!bytes) throw new NotFoundError('Document part');
    return Buffer.from(bytes);
  }
}

export async function validateSurveyDocumentReferences(prisma: PrismaClient, ownerId: string, notes?: string, existingNotes?: string | null): Promise<void> {
  if (!notes) return;
  const existingIds = new Set([...(existingNotes || '').matchAll(/\/api\/v1\/survey-documents\/([a-f0-9-]{36})/g)].map(match => match[1]));
  const ids = [...new Set([...notes.matchAll(/\/api\/v1\/survey-documents\/([a-f0-9-]{36})/g)].map(match => match[1]))].filter(id => !existingIds.has(id));
  if (!ids.length) return;
  const count = await prisma.surveyDocument.count({ where: { id: { in: ids }, ownerId, complete: true } });
  if (count !== ids.length) throw new ForbiddenError('Survey documents must be completed uploads owned by you');
}
