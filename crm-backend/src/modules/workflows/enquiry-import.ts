import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { EnquiryStatus, type Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { BadRequestError, ConflictError, NotFoundError } from '../../errors/app-error.js';
import { invalidateDashboardCache } from './support/lib/cache/cache-invalidation.js';

// The hosted database can take more than five seconds for several sequential queries.
const IMPORT_TRANSACTION_TIMEOUT_MS = 25_000;

export const importRow = z.object({
    candidateName: z.string().trim().min(1),
    phone: z.string().trim().min(1),
    email: z.string().optional(),
    address: z.string().optional(),
    notes: z.string().optional(),
});
export const importBatchRows = z.array(importRow).min(1).max(500);

export const importProgress = {
    id: true, status: true, savedRows: true, totalRows: true, error: true,
} as const;

export async function createImportJob(
    prisma: PrismaClient, userId: string,
    input: { branchId: string; totalRows: number; totalBatches: number },
) {
    const branch = await prisma.branch.findUnique({
        where: { id: input.branchId }, select: { id: true },
    });
    if (!branch) throw new NotFoundError('Branch');
    return prisma.enquiryImportJob.create({
        data: { ...input, userId },
        select: importProgress,
    });
}

export async function advanceImportJob(app: FastifyInstance, userId: string, id: string) {
    const job = await app.prisma.enquiryImportJob.findFirst({
        where: { id, userId },
        select: importProgress,
    });
    if (!job) throw new NotFoundError('Import job');
    if (job.status !== 'QUEUED' && job.status !== 'SAVING') return job;

    // Serverless deployments advance the queue during a progress request.
    await saveNextBatch(app, id);
    return app.prisma.enquiryImportJob.findUniqueOrThrow({
        where: { id },
        select: importProgress,
    });
}

async function lockOwnedJob(tx: Prisma.TransactionClient, id: string, userId: string) {
    const jobs = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "EnquiryImportJob"
        WHERE "id" = ${id} AND "userId" = ${userId}
        FOR UPDATE
    `;
    if (!jobs.length) throw new NotFoundError('Import job');
    return tx.enquiryImportJob.findUniqueOrThrow({ where: { id } });
}

export async function uploadImportBatch(
    prisma: PrismaClient, userId: string, jobId: string, number: number,
    rows: z.infer<typeof importBatchRows>,
) {
    const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex');

    await prisma.$transaction(async (tx) => {
        const job = await lockOwnedJob(tx, jobId, userId);
        const existing = await tx.enquiryImportBatch.findUnique({
            where: { jobId_number: { jobId, number } },
        });
        if (existing) {
            if (existing.digest !== digest) throw new ConflictError('Batch already uploaded with different rows');
            return;
        }
        if (job.status !== 'UPLOADING' || number > job.totalBatches) {
            throw new BadRequestError('This job cannot accept the batch');
        }
        await tx.enquiryImportBatch.create({
            data: { jobId, number, rows, rowCount: rows.length, digest },
        });
    }, { timeout: IMPORT_TRANSACTION_TIMEOUT_MS });
    return { success: true };
}

export async function startImportJob(prisma: PrismaClient, userId: string, id: string) {
    return prisma.$transaction(async (tx) => {
        const job = await lockOwnedJob(tx, id, userId);
        if (job.status === 'UPLOADING') {
            const batches = await tx.enquiryImportBatch.aggregate({
                where: { jobId: id },
                _count: true,
                _sum: { rowCount: true },
            });
            if (batches._count !== job.totalBatches || batches._sum.rowCount !== job.totalRows) {
                throw new BadRequestError('Upload all rows before starting the import');
            }
        } else if (job.status !== 'FAILED') {
            return tx.enquiryImportJob.findUniqueOrThrow({ where: { id }, select: importProgress });
        }
        return tx.enquiryImportJob.update({
            where: { id },
            data: { status: 'QUEUED', error: null },
            select: importProgress,
        });
    }, { timeout: IMPORT_TRANSACTION_TIMEOUT_MS });
}

async function saveNextBatch(app: FastifyInstance, jobId?: string) {
    const attempt: { jobId?: string; savedRows?: number; batchNumber?: number } = {};
    try {
        const saved = await app.prisma.$transaction(async (tx) => {
            // A transaction lock prevents two backend instances from saving the same job.
            const [next] = await tx.$queryRaw<{ id: string }[]>`
                SELECT "id" FROM "EnquiryImportJob"
                WHERE "status" IN ('QUEUED', 'SAVING')
                  AND (${jobId ?? null}::text IS NULL OR "id" = ${jobId ?? null})
                ORDER BY "createdAt", "id"
                LIMIT 1 FOR UPDATE SKIP LOCKED
            `;
            if (!next) return false;

            const job = await tx.enquiryImportJob.findUniqueOrThrow({ where: { id: next.id } });
            attempt.jobId = job.id;
            attempt.savedRows = job.savedRows;
            const batch = await tx.enquiryImportBatch.findFirstOrThrow({
                where: { jobId: job.id, saved: false },
                orderBy: { number: 'asc' },
            });
            attempt.batchNumber = batch.number;

            const rows = importBatchRows.parse(batch.rows);
            const { count } = await tx.enquiry.createMany({
                data: rows.map((row) => ({
                    candidateName: row.candidateName,
                    phone: row.phone,
                    email: row.email || null,
                    address: row.address || null,
                    notes: row.notes || 'Imported via Bulk Upload',
                    status: EnquiryStatus.NEW,
                    branchId: job.branchId,
                    createdByUserId: job.userId,
                    assignedToUserId: null,
                    lastContactDate: new Date(),
                })),
            });

            const savedRows = job.savedRows + count;
            await tx.enquiryImportBatch.update({
                where: { jobId_number: { jobId: job.id, number: batch.number } },
                data: { saved: true, rows: [] },
            });
            await tx.enquiryImportJob.update({
                where: { id: job.id },
                data: { savedRows, status: savedRows === job.totalRows ? 'COMPLETED' : 'SAVING' },
            });
            return true;
        }, { timeout: IMPORT_TRANSACTION_TIMEOUT_MS });
        if (saved) {
            await invalidateDashboardCache().catch((err) => {
                app.log.warn({ err }, 'Could not invalidate dashboard cache after import');
            });
        }
    } catch (err) {
        if (attempt.jobId) {
            await app.prisma.enquiryImportJob.updateMany({
                where: {
                    id: attempt.jobId,
                    savedRows: attempt.savedRows,
                    status: { in: ['QUEUED', 'SAVING'] },
                },
                data: {
                    status: 'FAILED',
                    error: attempt.batchNumber
                        ? `Could not save batch ${attempt.batchNumber}.`
                        : 'Could not read the next batch.',
                },
            });
        }
        app.log.error({ err, ...attempt }, 'Enquiry import batch failed');
    }
}

export function registerImportWorker(app: FastifyInstance) {
    let timer: ReturnType<typeof setInterval> | undefined;
    let processing: Promise<void> | undefined;

    app.addHook('onReady', async () => {
        timer = setInterval(() => {
            if (processing) return;
            processing = saveNextBatch(app)
                .catch((err) => app.log.error({ err }, 'Enquiry import worker failed'))
                .finally(() => { processing = undefined; });
        }, 1000);
        timer.unref();
    });

    app.addHook('preClose', async () => {
        clearInterval(timer);
        await processing;
    });
}
