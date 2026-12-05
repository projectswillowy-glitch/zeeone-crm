import { z } from 'zod';

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).optional().or(z.literal('')),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(1000).optional(),
  state: z.string().trim().max(80).optional(),
  gstin: z.string().trim().max(32).optional(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const invoiceCustomerPageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  search: z.string().trim().max(160).default(''),
});

export type InvoiceCustomerPageQuery = z.infer<typeof invoiceCustomerPageQuerySchema>;

export const invoiceCustomerPageRouteSchema = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      page: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
      search: { type: 'string', maxLength: 160, default: '' },
    },
  },
  response: {
    200: {
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean' },
        data: {
          type: 'object',
          required: ['customers', 'page', 'hasMore'],
          properties: {
            page: { type: 'integer' },
            hasMore: { type: 'boolean' },
            customers: {
              type: 'array',
              maxItems: 10,
              items: {
                type: 'object',
                required: ['id', 'name', 'email', 'phone', 'address', 'state', 'gstin', 'savedCustomer'],
                properties: {
                  id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' },
                  phone: { type: 'string' }, address: { type: 'string' }, state: { type: 'string' },
                  gstin: { type: 'string' }, savedCustomer: { type: 'boolean' },
                  sourceType: { type: 'string', enum: ['admission', 'enquiry'] },
                },
              },
            },
          },
        },
      },
    },
  },
};
