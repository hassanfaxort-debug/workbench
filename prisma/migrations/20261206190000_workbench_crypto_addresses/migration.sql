ALTER TABLE "workbenchCryptoPlatforms"
  ADD COLUMN IF NOT EXISTS "addresses" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "workbenchCryptoShares"
  ADD COLUMN IF NOT EXISTS "addresses" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "workbenchCryptoShareRequests"
  ADD COLUMN IF NOT EXISTS "proposedAddresses" JSONB NOT NULL DEFAULT '[]'::jsonb;
