-- CreateTable
CREATE TABLE "workbenchCryptoConfigs" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "timezone" VARCHAR(80) NOT NULL DEFAULT 'Asia/Shanghai',
    "assets" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchCryptoConfigs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchCryptoPlatforms" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "notes" VARCHAR(300) NOT NULL DEFAULT '',
    "trackedAssetIds" JSONB NOT NULL,
    "entries" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchCryptoPlatforms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchCryptoShares" (
    "id" SERIAL NOT NULL,
    "platformId" INTEGER NOT NULL,
    "accountId" INTEGER NOT NULL,
    "shareToken" VARCHAR(64) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mode" VARCHAR(20) NOT NULL DEFAULT 'view',
    "name" VARCHAR(80) NOT NULL,
    "trackedAssetIds" JSONB NOT NULL,
    "entries" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "ownerSyncedRev" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchCryptoShares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchCryptoShareRequests" (
    "id" SERIAL NOT NULL,
    "shareId" INTEGER NOT NULL,
    "guestName" VARCHAR(60) NOT NULL DEFAULT '协作访客',
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "proposedName" VARCHAR(80) NOT NULL,
    "proposedTrackedAssetIds" JSONB NOT NULL,
    "proposedEntries" JSONB NOT NULL,
    "diffSummary" JSONB NOT NULL,
    "reviewNote" VARCHAR(200),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),

    CONSTRAINT "workbenchCryptoShareRequests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workbenchCryptoConfigs_accountId_key" ON "workbenchCryptoConfigs"("accountId");

-- CreateIndex
CREATE INDEX "workbenchCryptoPlatforms_accountId_sortOrder_idx" ON "workbenchCryptoPlatforms"("accountId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchCryptoShares_platformId_key" ON "workbenchCryptoShares"("platformId");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchCryptoShares_shareToken_key" ON "workbenchCryptoShares"("shareToken");

-- CreateIndex
CREATE INDEX "workbenchCryptoShares_accountId_idx" ON "workbenchCryptoShares"("accountId");

-- CreateIndex
CREATE INDEX "workbenchCryptoShareRequests_shareId_status_createdAt_idx" ON "workbenchCryptoShareRequests"("shareId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "workbenchCryptoConfigs" ADD CONSTRAINT "workbenchCryptoConfigs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchCryptoPlatforms" ADD CONSTRAINT "workbenchCryptoPlatforms_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchCryptoShares" ADD CONSTRAINT "workbenchCryptoShares_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "workbenchCryptoPlatforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchCryptoShares" ADD CONSTRAINT "workbenchCryptoShares_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchCryptoShareRequests" ADD CONSTRAINT "workbenchCryptoShareRequests_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "workbenchCryptoShares"("id") ON DELETE CASCADE ON UPDATE CASCADE;
