CREATE TYPE "EnquiryImportStatus" AS ENUM ('UPLOADING', 'QUEUED', 'SAVING', 'FAILED', 'COMPLETED');

CREATE TABLE "EnquiryImportJob" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "totalBatches" INTEGER NOT NULL,
    "savedRows" INTEGER NOT NULL DEFAULT 0,
    "status" "EnquiryImportStatus" NOT NULL DEFAULT 'UPLOADING',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EnquiryImportJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EnquiryImportBatch" (
    "jobId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "rows" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "saved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EnquiryImportBatch_pkey" PRIMARY KEY ("jobId", "number"),
    CONSTRAINT "EnquiryImportBatch_jobId_fkey" FOREIGN KEY ("jobId")
        REFERENCES "EnquiryImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "EnquiryImportJob_status_createdAt_idx" ON "EnquiryImportJob"("status", "createdAt");
