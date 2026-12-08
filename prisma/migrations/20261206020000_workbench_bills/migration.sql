-- CreateTable
CREATE TABLE "workbenchBillSheets" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "monthKey" TEXT,
    "columns" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchBillSheets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workbenchBillSheets_accountId_sortOrder_idx" ON "workbenchBillSheets"("accountId", "sortOrder");

-- AddForeignKey
ALTER TABLE "workbenchBillSheets" ADD CONSTRAINT "workbenchBillSheets_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

