import { FastifyPluginAsync } from 'fastify';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/permission.middleware.js';
import { CustomerController } from './customer.controller.js';
import { invoiceCustomerPageRouteSchema } from './customer.schema.js';

export const customerRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/invoice-options', CustomerController.listInvoiceCustomers);
  fastify.get('/invoice-options/page', { schema: invoiceCustomerPageRouteSchema }, CustomerController.listInvoiceCustomerPage);
  fastify.post('/', { preHandler: [requireRole(['admin', 'executive'])] }, CustomerController.createCustomer);
  fastify.post('/from-admission/:id', { preHandler: [requireRole(['admin', 'executive'])] }, CustomerController.createFromAdmission);
};
