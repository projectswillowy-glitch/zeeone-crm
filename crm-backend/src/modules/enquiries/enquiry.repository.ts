import type { Prisma, PrismaClient } from '@prisma/client';

export async function enquiryPhoneExists(
    prisma: PrismaClient | Prisma.TransactionClient,
    phone: string,
): Promise<boolean> {
    return (await findDuplicateEnquiry(prisma, phone)) !== null;
}

export async function findDuplicateEnquiry(
    prisma: PrismaClient | Prisma.TransactionClient,
    phone: string,
) {
    return prisma.enquiry.findFirst({
        where: { phone },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, candidateName: true, assignedTo: { select: { name: true } } },
    });
}
