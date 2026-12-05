import { Prisma, PrismaClient, InvoiceStatus } from '@prisma/client';
import { ConflictError, NotFoundError } from '../../errors/app-error.js';

export class InvoiceRepository {
  constructor(private prisma: PrismaClient) {}

  async permanentlyDeleteCancelled(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "invoice" WHERE "id" = ${id} FOR UPDATE`);
      const invoice = await tx.invoice.findUnique({ where: { id }, select: { status: true } });
      if (!invoice) throw new NotFoundError('Invoice');
      if (invoice.status !== InvoiceStatus.CANCELLED) {
        throw new ConflictError('Only cancelled invoices can be permanently deleted.');
      }
      // Related items, payments and activities are removed by database cascades.
      await tx.invoice.delete({ where: { id } });
    });
  }
}
