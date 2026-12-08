-- AlterTable
ALTER TABLE "workbenchVaultConfigs" ADD COLUMN     "encryptedGroupsIv" VARCHAR(64),
ADD COLUMN     "encryptedGroupsPayload" TEXT;

