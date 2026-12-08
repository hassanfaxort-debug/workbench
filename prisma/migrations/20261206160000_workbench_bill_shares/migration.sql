-- AlterTable
ALTER TABLE "workbenchBillSheets" ADD COLUMN     "viewPrefs" JSONB;

-- CreateTable
CREATE TABLE "workbenchBillShares" (
    "id" SERIAL NOT NULL,
    "sheetId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "shareToken" VARCHAR(64) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mode" VARCHAR(20) NOT NULL DEFAULT 'view',
    "title" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "viewPrefs" JSONB,
    "currencyCode" VARCHAR(20) NOT NULL DEFAULT 'CNY',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "ownerSyncedRev" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchBillShares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchBillShareRequests" (
    "id" SERIAL NOT NULL,
    "shareId" INTEGER NOT NULL,
    "guestName" VARCHAR(60) NOT NULL DEFAULT '访客',
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "proposedTitle" TEXT NOT NULL,
    "proposedColumns" JSONB NOT NULL,
    "proposedRows" JSONB NOT NULL,
    "diffSummary" JSONB NOT NULL,
    "reviewNote" VARCHAR(200),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),

    CONSTRAINT "workbenchBillShareRequests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workbenchBillShares_sheetId_key" ON "workbenchBillShares"("sheetId");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchBillShares_shareToken_key" ON "workbenchBillShares"("shareToken");

-- CreateIndex
CREATE INDEX "workbenchBillShares_accountId_idx" ON "workbenchBillShares"("accountId");

-- CreateIndex
CREATE INDEX "workbenchBillShareRequests_shareId_status_createdAt_idx" ON "workbenchBillShareRequests"("shareId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "workbenchBillShares" ADD CONSTRAINT "workbenchBillShares_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "workbenchBillSheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchBillShares" ADD CONSTRAINT "workbenchBillShares_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchBillShareRequests" ADD CONSTRAINT "workbenchBillShareRequests_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "workbenchBillShares"("id") ON DELETE CASCADE ON UPDATE CASCADE;

