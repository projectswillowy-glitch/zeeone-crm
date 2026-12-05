import { PrismaClient } from '@prisma/client';
import { InvoiceCustomerPageQuery } from './customer.schema.js';

export interface InvoiceCustomerOption {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  state: string;
  gstin: string;
  savedCustomer: boolean;
  sourceType: 'admission' | 'enquiry' | null;
}

export class CustomerRepository {
  constructor(private prisma: PrismaClient) {}

  async listInvoiceCustomerPage(query: InvoiceCustomerPageQuery): Promise<InvoiceCustomerOption[]> {
    const offset = (query.page - 1) * 10;
    // Merge identities before searching/paging so duplicates cannot consume page slots.
    // Fetch one extra row to detect the end without a separate count query.
    return this.prisma.$queryRaw<InvoiceCustomerOption[]>`
      WITH candidates AS (
        SELECT id, name, COALESCE(email, '') AS email, COALESCE(phone, '') AS phone,
          COALESCE(address, '') AS address, COALESCE(state, '') AS state,
          COALESCE(gstin, '') AS gstin, true AS "savedCustomer", NULL::text AS "sourceType", 0 AS priority
        FROM customer
        UNION ALL
        SELECT 'admission:' || id, "candidateName", COALESCE(email, ''), "mobileNumber",
          address, '', '', false, 'admission', 1 FROM admission
        UNION ALL
        SELECT 'enquiry:' || id, "candidateName", COALESCE(email, ''), phone,
          COALESCE(address, ''), '', '', false, 'enquiry', 2 FROM enquiry
      ), identities AS (
        SELECT *, COALESCE(NULLIF(lower(trim(email)), ''),
          NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), ''), lower(trim(name))) AS identity
        FROM candidates
      ), merged AS (
        SELECT (array_agg(id ORDER BY priority, name, id))[1] AS id,
          COALESCE((array_agg(NULLIF(name, '') ORDER BY priority, name, id)
            FILTER (WHERE name <> ''))[1], '') AS name,
          COALESCE((array_agg(email ORDER BY priority, name, id) FILTER (WHERE email <> ''))[1], '') AS email,
          COALESCE((array_agg(phone ORDER BY priority, name, id) FILTER (WHERE phone <> ''))[1], '') AS phone,
          COALESCE((array_agg(address ORDER BY priority, name, id) FILTER (WHERE address <> ''))[1], '') AS address,
          COALESCE((array_agg(state ORDER BY priority, name, id) FILTER (WHERE state <> ''))[1], '') AS state,
          COALESCE((array_agg(gstin ORDER BY priority, name, id) FILTER (WHERE gstin <> ''))[1], '') AS gstin,
          bool_or("savedCustomer") AS "savedCustomer",
          (array_agg("sourceType" ORDER BY priority, name, id))[1] AS "sourceType"
        FROM identities GROUP BY identity
      )
      SELECT * FROM merged
      WHERE strpos(lower(name || ' ' || email || ' ' || phone), lower(${query.search})) > 0
      ORDER BY lower(name), id
      LIMIT 11 OFFSET ${offset}
    `;
  }
}
