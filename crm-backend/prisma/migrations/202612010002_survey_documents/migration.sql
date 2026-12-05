CREATE TABLE "SurveyDocument" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL CHECK ("size" > 0 AND "size" <= 26214400),
  "chunkCount" INTEGER NOT NULL CHECK ("chunkCount" > 0 AND "chunkCount" <= 25),
  "complete" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurveyDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SurveyDocument_ownerId_idx" ON "SurveyDocument"("ownerId");
CREATE TABLE "SurveyDocumentChunk" (
  "documentId" TEXT NOT NULL,
  "index" INTEGER NOT NULL CHECK ("index" >= 0 AND "index" < 25),
  "bytes" BYTEA NOT NULL CHECK (octet_length("bytes") > 0 AND octet_length("bytes") <= 1048576),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SurveyDocumentChunk_pkey" PRIMARY KEY ("documentId", "index"),
  CONSTRAINT "SurveyDocumentChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "SurveyDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
