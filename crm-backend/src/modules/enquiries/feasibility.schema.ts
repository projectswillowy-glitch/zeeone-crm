import { FeasibilityStatus } from '@prisma/client';
import { z } from 'zod';

export const feasibilitySchema = z.object({
  status: z.nativeEnum(FeasibilityStatus),
  remarks: z.string().trim().max(2000).optional(),
});
export type FeasibilityInput = z.infer<typeof feasibilitySchema>;

export const feasibilityRouteSchema = {
  params: {
    type: 'object', required: ['id'],
    properties: { id: { type: 'string', minLength: 1 } },
  },
  body: {
    type: 'object', required: ['status'], additionalProperties: false,
    properties: {
      status: { type: 'string', enum: Object.values(FeasibilityStatus) },
      remarks: { type: 'string', maxLength: 2000 },
    },
  },
  response: {
    200: {
      type: 'object', properties: {
        success: { type: 'boolean' }, message: { type: 'string' },
        data: {
          type: 'object', properties: {
            id: { type: 'string' },
            feasibilityStatus: { type: 'string', enum: Object.values(FeasibilityStatus) },
            feasibilityRemarks: { type: ['string', 'null'] },
          },
        },
      },
    },
  },
};
