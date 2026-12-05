import type { PrismaClient } from '@prisma/client';
import type { FeasibilityInput } from './feasibility.schema.js';

export class FeasibilityRepository {
  constructor(private prisma: PrismaClient) {}

  findEnquiry(id: string) {
    return this.prisma.enquiry.findUnique({
      where: { id }, select: { id: true, assignedToUserId: true },
    });
  }

  update(id: string, input: FeasibilityInput) {
    return this.prisma.enquiry.update({
      where: { id },
      data: { feasibilityStatus: input.status, feasibilityRemarks: input.remarks || null },
      select: { id: true, feasibilityStatus: true, feasibilityRemarks: true },
    });
  }
}
