import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SurveyDocumentService } from './survey-document.service.js';
import { DOCUMENT_CHUNK_BYTES } from './survey-document.service.js';
import { randomBytes } from 'node:crypto';

type Id = { id: string };
type Part = { id: string; index: number };
type Start = { name: string; mimeType: string; size: number };

export class SurveyDocumentController {
  constructor(private readonly service: SurveyDocumentService) {}

  start = async (request: FastifyRequest<{ Body: Start }>, reply: FastifyReply) => {
    const document = await this.service.start(request.currentUser.id, request.body);
    return reply.code(201).send({ success: true, data: { id: document.id, chunkSize: DOCUMENT_CHUNK_BYTES, chunkCount: document.chunkCount } });
  };

  put = async (request: FastifyRequest<{ Params: Part; Body: Buffer }>, reply: FastifyReply) => {
    await this.service.put(request.params.id, request.params.index, request.body, request.currentUser.id);
    return reply.code(204).send();
  };

  finish = async (request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) => {
    const reference = await this.service.finish(request.params.id, request.currentUser.id);
    return reply.send({ success: true, data: { reference } });
  };

  metadata = async (request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) => {
    const document = await this.service.readable(request.params.id, request.currentUser);
    return reply.send({ success: true, data: { name: document.name, mimeType: document.mimeType, size: document.size, chunkCount: document.chunkCount } });
  };

  part = async (request: FastifyRequest<{ Params: Part }>, reply: FastifyReply) => {
    const bytes = await this.service.readPart(request.params.id, request.params.index, request.currentUser);
    return reply.type('application/octet-stream').header('X-Content-Type-Options', 'nosniff').send(bytes);
  };

  // Browsers fetch the same small parts with their session cookie, then download a local Blob.
  download = async (request: FastifyRequest<{ Params: Id }>, reply: FastifyReply) => {
    const document = await this.service.readable(request.params.id, request.currentUser);
    const nonce = randomBytes(16).toString('base64');
    const metadata = JSON.stringify({ name: document.name, type: document.mimeType, parts: document.chunkCount }).replace(/</g, '\\u003c');
    const html = `<!doctype html><meta charset="utf-8"><title>Survey document</title><p id="status">Preparing document…</p><script nonce="${nonce}">
      (async()=>{try{const meta=${metadata};const parts=[];for(let i=0;i<meta.parts;i++){const response=await fetch(location.pathname+'/chunks/'+i,{credentials:'same-origin',cache:'no-store'});if(!response.ok)throw Error('Unable to download document');parts.push(await response.arrayBuffer());}const url=URL.createObjectURL(new Blob(parts,{type:meta.type}));const link=document.createElement('a');link.href=url;link.download=meta.name;link.textContent='Download document';document.body.append(link);document.getElementById('status').textContent='Document ready.';link.click();}catch(error){document.getElementById('status').textContent='Could not download document. Please sign in and try again.';}})();</script>`;
    return reply.header('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'`).type('text/html').send(html);
  };
}
