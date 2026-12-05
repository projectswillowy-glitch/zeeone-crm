import { createEnquirySchema, type CreateEnquiryInput } from '../enquiries/enquiry.schema.js';
import type { GraphLead, MetaSettings } from './meta-lead.schema.js';
import { z } from 'zod';

const metaEnquirySchema = createEnquirySchema.extend({
  phone: createEnquirySchema.shape.phone.or(z.literal('unknown')),
});

export function mapMetaLead(lead: GraphLead, settings: MetaSettings): CreateEnquiryInput | null {
  const fields = new Map(lead.field_data.map(field => [field.name, field.values.join(', ')]));
  const fullName = fields.get('full_name')?.trim()
    || [fields.get('first_name')?.trim(), fields.get('last_name')?.trim()].filter(Boolean).join(' ');
  const phone = fields.get('phone_number')?.trim() || fields.get('phone')?.trim();
  const known = new Set(['full_name', 'first_name', 'last_name', 'phone_number', 'phone', 'email', 'street_address', 'city', 'state', 'zip_code', 'country']);
  const customAnswers = lead.field_data.filter(field => !known.has(field.name))
    .map(field => `${field.name}: ${field.values.join(', ')}`);
  const address = ['street_address', 'city', 'state', 'zip_code', 'country'].map(key => fields.get(key)).filter(Boolean).join(', ');
  const parsed = metaEnquirySchema.safeParse({
    candidateName: fullName || 'unknown',
    phone: phone ? phone.replace(/[^0-9]/g, '') : 'unknown',
    email: fields.get('email')?.trim() || null,
    address: address || null,
    notes: [`Meta lead ${lead.id}; form ${lead.form_id}`, ...customAnswers].join('\n'),
    source: 'Social Media',
    branchId: settings.branchId,
    assignedToUserId: settings.assigneeId || null,
    status: 'NEW',
  });
  return parsed.success ? parsed.data : null;
}
