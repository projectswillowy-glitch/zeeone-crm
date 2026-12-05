CREATE TABLE "meta_integration_setting" (
  "id" TEXT NOT NULL,
  "verifyToken" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "meta_integration_setting_pkey" PRIMARY KEY ("id")
);
