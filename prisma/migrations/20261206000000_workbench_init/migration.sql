-- AlterTable
ALTER TABLE "notes" ADD COLUMN     "dueDate" TIMESTAMPTZ(6),
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "recurrence" VARCHAR(50);

-- CreateTable
CREATE TABLE "workbenchBookmarkGroups" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "icon" VARCHAR(100) NOT NULL DEFAULT 'solar:folder-with-files-linear',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchBookmarkGroups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchBookmarks" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "groupId" INTEGER NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "url" VARCHAR(1000) NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "icon" VARCHAR(1000) NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchBookmarks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchRssFeeds" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "feedUrl" VARCHAR(1000) NOT NULL,
    "siteUrl" VARCHAR(1000) NOT NULL DEFAULT '',
    "icon" VARCHAR(1000) NOT NULL DEFAULT '',
    "category" VARCHAR(100) NOT NULL DEFAULT '默认',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastFetchedAt" TIMESTAMPTZ(6),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchRssFeeds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchRssItems" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "feedId" INTEGER,
    "guid" VARCHAR(1000) NOT NULL,
    "title" VARCHAR(500) NOT NULL,
    "link" VARCHAR(1000) NOT NULL,
    "author" VARCHAR(255) NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "publishedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isStarred" BOOLEAN NOT NULL DEFAULT false,
    "savedNoteId" INTEGER,
    "aiSummary" JSON,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workbenchRssItems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchTools" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "builtinKey" VARCHAR(50),
    "title" VARCHAR(255) NOT NULL,
    "url" VARCHAR(1000) NOT NULL DEFAULT '',
    "icon" VARCHAR(1000) NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchTools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchVaultConfigs" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "kdfParams" JSON NOT NULL,
    "masterSalt" VARCHAR(128) NOT NULL,
    "wrappedDekByMaster" TEXT NOT NULL,
    "masterVerifierHash" VARCHAR(256) NOT NULL,
    "recoverySalt" VARCHAR(128) NOT NULL,
    "wrappedDekByRecovery" TEXT NOT NULL,
    "recoveryVerifierHash" VARCHAR(256) NOT NULL,
    "autoLockMinutes" INTEGER NOT NULL DEFAULT 5,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchVaultConfigs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workbenchVaultItems" (
    "id" SERIAL NOT NULL,
    "accountId" INTEGER NOT NULL,
    "iv" VARCHAR(64) NOT NULL,
    "encryptedPayload" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workbenchVaultItems_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workbenchBookmarkGroups_accountId_sortOrder_idx" ON "workbenchBookmarkGroups"("accountId", "sortOrder");

-- CreateIndex
CREATE INDEX "workbenchBookmarks_accountId_groupId_sortOrder_idx" ON "workbenchBookmarks"("accountId", "groupId", "sortOrder");

-- CreateIndex
CREATE INDEX "workbenchRssFeeds_accountId_idx" ON "workbenchRssFeeds"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchRssFeeds_accountId_feedUrl_key" ON "workbenchRssFeeds"("accountId", "feedUrl");

-- CreateIndex
CREATE INDEX "workbenchRssItems_accountId_isRead_publishedAt_idx" ON "workbenchRssItems"("accountId", "isRead", "publishedAt");

-- CreateIndex
CREATE INDEX "workbenchRssItems_feedId_idx" ON "workbenchRssItems"("feedId");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchRssItems_accountId_guid_key" ON "workbenchRssItems"("accountId", "guid");

-- CreateIndex
CREATE INDEX "workbenchTools_accountId_sortOrder_idx" ON "workbenchTools"("accountId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "workbenchVaultConfigs_accountId_key" ON "workbenchVaultConfigs"("accountId");

-- CreateIndex
CREATE INDEX "workbenchVaultItems_accountId_updatedAt_idx" ON "workbenchVaultItems"("accountId", "updatedAt");

-- AddForeignKey
ALTER TABLE "workbenchBookmarkGroups" ADD CONSTRAINT "workbenchBookmarkGroups_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchBookmarks" ADD CONSTRAINT "workbenchBookmarks_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchBookmarks" ADD CONSTRAINT "workbenchBookmarks_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "workbenchBookmarkGroups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchRssFeeds" ADD CONSTRAINT "workbenchRssFeeds_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchRssItems" ADD CONSTRAINT "workbenchRssItems_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchRssItems" ADD CONSTRAINT "workbenchRssItems_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "workbenchRssFeeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchTools" ADD CONSTRAINT "workbenchTools_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchVaultConfigs" ADD CONSTRAINT "workbenchVaultConfigs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbenchVaultItems" ADD CONSTRAINT "workbenchVaultItems_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

