import type { PrismaClient } from '@prisma/client';
import type { WorkflowUser } from '../workflows/workflow-user.js';

export interface DocumentRecord {
  id: string;
  ownerId: string;
  name: string;
  mimeType: string;
  size: number;
  chunkCount: number;
  complete: boolean;
}

export interface DocumentStore {
  create(input: Omit<DocumentRecord, 'id' | 'complete'>): Promise<DocumentRecord>;
  get(id: string): Promise<DocumentRecord | null>;
  getChunk(id: string, index: number): Promise<Uint8Array | null>;
  putChunk(id: string, index: number, bytes: Buffer): Promise<void>;
  chunkCount(id: string): Promise<number>;
  finish(id: string): Promise<void>;
  canRead(document: DocumentRecord, user: WorkflowUser): Promise<boolean>;
}

export class SurveyDocumentRepository implements DocumentStore {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: Omit<DocumentRecord, 'id' | 'complete'>): Promise<DocumentRecord> {
    return this.prisma.surveyDocument.create({ data: input });
  }

  async get(id: string): Promise<DocumentRecord | null> {
    return this.prisma.surveyDocument.findUnique({ where: { id } });
  }

  async getChunk(documentId: string, index: number): Promise<Uint8Array | null> {
    const chunk = await this.prisma.surveyDocumentChunk.findUnique({ where: { documentId_index: { documentId, index } } });
    return chunk?.bytes ?? null;
  }

  async putChunk(documentId: string, index: number, bytes: Buffer): Promise<void> {
    // Immutable parts make network retries idempotent without corrupting completed uploads.
    await this.prisma.surveyDocumentChunk.createMany({ data: [{ documentId, index, bytes: new Uint8Array(bytes) }], skipDuplicates: true });
  }

  async chunkCount(documentId: string): Promise<number> {
    return this.prisma.surveyDocumentChunk.count({ where: { documentId } });
  }

  async finish(id: string): Promise<void> {
    await this.prisma.surveyDocument.update({ where: { id }, data: { complete: true } });
  }

  async canRead(document: DocumentRecord, user: WorkflowUser): Promise<boolean> {
    const reference = `/api/v1/survey-documents/${document.id}`;
    const linked = { additionalNotes: { contains: reference } };
    const exists = await this.prisma.admission.findFirst({ where: linked, select: { id: true } });
    if (!exists) return document.ownerId === user.id;
    const role = (user.role || '').trim().toLowerCase();
    if (role === 'admin') return true;
    const manager = ['manager', 'branch manager'].includes(role);
    if (manager && !user.branch) return false;
    const scope = manager ? { OR: [
      { enquiry: { branchId: user.branch! } },
      { enquiryId: null, createdBy: { branch: user.branch! } },
    ] } : { assignedToUserId: user.id };
    return Boolean(await this.prisma.admission.findFirst({ where: { AND: [linked, scope] }, select: { id: true } }));
  }
}
