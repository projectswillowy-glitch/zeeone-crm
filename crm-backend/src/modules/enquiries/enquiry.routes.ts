import { feasibilityRouteSchema } from './feasibility.schema.js';
import { FastifyPluginAsync } from 'fastify';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/permission.middleware.js';
import { EnquiryController } from './enquiry.controller.js';

export const enquiryRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/', EnquiryController.listEnquiries);
  fastify.get('/:id', EnquiryController.getEnquiry);
  fastify.post('/', EnquiryController.createEnquiry);
  fastify.post('/check-phone', {
    schema: {
      body: {
        type: 'object', required: ['phone'], additionalProperties: false,
        properties: { phone: { type: 'string', minLength: 10, maxLength: 15 } },
      },
      response: {
        200: {
          type: 'object', required: ['success', 'data'],
          properties: {
            success: { type: 'boolean' },
            data: {
              type: 'object', required: ['exists', 'duplicate'],
              properties: {
                exists: { type: 'boolean' },
                duplicate: {
                  anyOf: [
                    { type: 'null' },
                    {
                      type: 'object', required: ['id', 'customerName', 'assignedToName'],
                      properties: {
                        id: { type: 'string' },
                        customerName: { type: 'string' },
                        assignedToName: { type: ['string', 'null'] },
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      },
    },
  }, EnquiryController.checkPhone);
  fastify.patch('/:id', EnquiryController.updateEnquiry);
  fastify.delete('/:id', EnquiryController.deleteEnquiry);

  fastify.post('/:id/status', EnquiryController.changeStatus);
  fastify.post('/:id/feasibility-status', { schema: feasibilityRouteSchema }, EnquiryController.updateFeasibility);
  fastify.post('/:id/assign', { preHandler: [requireRole(['admin', 'manager', 'executive', 'branch manager'])] }, EnquiryController.assignEnquiry);
  fastify.post('/bulk-assign', { preHandler: [requireRole(['admin', 'manager', 'executive', 'branch manager'])] }, EnquiryController.bulkAssign);

  fastify.get('/:id/activities', EnquiryController.listActivities);
};
