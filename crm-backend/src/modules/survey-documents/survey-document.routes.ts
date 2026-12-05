import type { FastifyPluginAsync } from 'fastify';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requireWorkflowAccess } from '../workflows/workflow-access.js';
import { SurveyDocumentRepository, type DocumentStore } from './survey-document.repository.js';
import { SurveyDocumentService, DOCUMENT_CHUNK_BYTES, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from './survey-document.service.js';
import { SurveyDocumentController } from './survey-document.controller.js';

const id = { type: 'string', format: 'uuid' };
const params = { type: 'object', required: ['id'], properties: { id }, additionalProperties: false };
const partParams = { type: 'object', required: ['id', 'index'], properties: { id, index: { type: 'integer', minimum: 0, maximum: 24 } }, additionalProperties: false };
const envelope = (data: object) => ({ type: 'object', required: ['success', 'data'], properties: { success: { type: 'boolean' }, data } });

export const surveyDocumentRoutes: FastifyPluginAsync<{ store?: DocumentStore }> = async (app, options) => {
  const controller = new SurveyDocumentController(new SurveyDocumentService(options.store ?? new SurveyDocumentRepository(app.prisma)));
  app.addHook('onRequest', authenticate);
  app.addHook('preHandler', async request => requireWorkflowAccess(request.currentUser, 'admission-actions', 'getAdmissions'));
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'private, no-store'); return payload; });
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: DOCUMENT_CHUNK_BYTES }, (_request, body, done) => done(null, body));
  app.post('/', { schema: { body: { type: 'object', required: ['name', 'mimeType', 'size'], additionalProperties: false, properties: {
    name: { type: 'string', minLength: 1, maxLength: 200 }, mimeType: { type: 'string', enum: DOCUMENT_TYPES }, size: { type: 'integer', minimum: 1, maximum: MAX_DOCUMENT_BYTES },
  } }, response: { 201: envelope({ type: 'object', properties: { id, chunkSize: { type: 'integer' }, chunkCount: { type: 'integer' } } }) } } }, controller.start);
  app.put('/:id/chunks/:index', { bodyLimit: DOCUMENT_CHUNK_BYTES, schema: { params: partParams, response: { 204: { type: 'null' } } } }, controller.put);
  app.post('/:id/complete', { schema: { params, response: { 200: envelope({ type: 'object', properties: { reference: { type: 'string' } } }) } } }, controller.finish);
  app.get('/:id/metadata', { schema: { params, response: { 200: envelope({ type: 'object', properties: { name: { type: 'string' }, mimeType: { type: 'string' }, size: { type: 'integer' }, chunkCount: { type: 'integer' } } }) } } }, controller.metadata);
  app.get('/:id/chunks/:index', { schema: { params: partParams } }, controller.part);
  app.get('/:id', { schema: { params } }, controller.download);
};
