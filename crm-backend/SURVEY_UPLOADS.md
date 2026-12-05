# Survey documents

Documents are stored durably in PostgreSQL, separately from survey JSON. Each file may contain 1–26,214,400 bytes (25 MiB); there is no combined per-survey byte limit. JPEG, PNG and PDF are supported. Incomplete/unreferenced uploads remain owner-only. Retention/cleanup for abandoned upload sessions should be configured for the deployment's retention policy.

All endpoints require the existing authenticated CRM session and Projects permission. Read access to attached documents follows survey assignments and branch/admin access. Do not expose chunk routes without authentication.

- `POST /api/v1/survey-documents/` with `{name,mimeType,size}` → 201 `{success:true,data:{id,chunkSize:1048576,chunkCount}}`.
- `PUT /api/v1/survey-documents/:id/chunks/:index`, `Content-Type: application/octet-stream`. Each part is exactly 1 MiB, except the last part. Returns 204. Identical retries are safe; conflicting retries return 409.
- `POST /api/v1/survey-documents/:id/complete` → `{success:true,data:{reference:"/api/v1/survey-documents/:id"}}`. Incomplete or mismatched content returns 400.
- Store the reference under the existing `additionalNotes.documents` key when creating the survey. New references must belong to the creating user and be complete.
- `GET /api/v1/survey-documents/:id/metadata` → `{success:true,data:{name,mimeType,size,chunkCount}}`.
- `GET /api/v1/survey-documents/:id/chunks/:index` returns a binary part, at most 1 MiB.
- `GET /api/v1/survey-documents/:id` serves a browser download page. It reads the parts with the browser's existing CRM cookie. Existing frontend `/api/v1` rewrites must remain enabled.

Keeping all requests and binary responses at 1 MiB avoids Vercel's function payload limits. Mobile uploads one document at a time and keeps only server references for completed files, including during a retry after a failed survey submission.

## Deployment

1. Generate Prisma client: `npm run db:generate`.
2. Apply the migration to the intended database: `npx prisma migrate deploy`.
3. Deploy the updated backend before distributing the new Android APK.

The migration and production deployment are not run automatically by this change. No object-storage credentials or additional runtime dependency are required. Database storage and backups now include document bytes; budget capacity accordingly. Existing embedded documents and external links remain readable by mobile.

Validation: `npx tsx --test src/modules/survey-documents/survey-document.test.ts`, `npm run typecheck`, and `npm test`.
