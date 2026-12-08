import crypto from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, publicProcedure, router } from '../middleware';
import {
  computeCryptoPlatformDiffSummary,
  createStarterCryptoPlatforms,
  DEFAULT_CRYPTO_ASSETS,
  DEFAULT_CRYPTO_TIMEZONE,
  isValidIanaTimeZone,
  sanitizeCryptoAssets,
  sanitizeCryptoEntries,
  sanitizeCryptoSyncConfig,
  sanitizeCryptoTimeZone,
  sanitizeTrackedAddresses,
  sanitizeTrackedAssetIds,
  type CryptoAssetColor,
  type CryptoAssetItem,
  type CryptoTrackedAddress,
  type CryptoTransferEntry,
} from '../../shared/workbench/cryptoTracker';
import {
  normalizeAndValidateCryptoAddress,
  syncTrackedAddressFromChain,
} from './cryptoChainSync';
import { fetchCryptoUsdQuotes } from './cryptoPriceService';

const CRYPTO_INIT_KEY = 'workbenchCryptoInitialized';
const ZCryptoShareMode = z.enum(['view', 'approval', 'edit']);
const ZCryptoDirection = z.enum(['receive', 'send']);
const ZCryptoColor = z.enum([
  'amber',
  'indigo',
  'emerald',
  'teal',
  'yellow',
  'violet',
  'blue',
  'rose',
  'slate',
]);

export const ZCryptoTransferEntry = z.object({
  id: z.string().min(1).max(80),
  assetId: z.string().min(1).max(64),
  direction: ZCryptoDirection,
  amount: z.union([z.string(), z.number()]).transform((v) => String(v)),
  occurredAt: z.string().min(1).max(64),
  trackedAddressId: z.string().max(80).optional(),
  source: z.enum(['manual', 'chain']).optional(),
  confirmationsStatus: z.enum(['confirmed', 'mempool']).optional(),
  feeAmount: z.string().max(40).optional(),
  counterParty: z.string().max(120).optional(),
  txHash: z.string().max(120).optional(),
  note: z.string().max(200).optional(),
});

export const ZCryptoChainStats = z.object({
  provider: z.string().max(40),
  confirmedReceive: z.number(),
  confirmedSend: z.number(),
  confirmedBalance: z.number(),
  unconfirmedReceive: z.number(),
  unconfirmedSend: z.number(),
  unconfirmedDelta: z.number(),
  totalTxCount: z.number(),
  unconfirmedTxCount: z.number(),
  syncedTxCount: z.number(),
  lastSyncedAt: z.string(),
  syncError: z.string().max(200).optional(),
  explorerUrl: z.string().max(240).optional(),
});

export const ZCryptoSyncConfig = z.object({
  protocol: z.enum([
    'auto',
    'btc_esplora',
    'evm_blockscout',
    'tron_trongrid',
    'solana_rpc',
    'evm_rpc',
    'manual',
  ]),
  apiUrl: z.string().max(260).optional(),
  contractAddress: z.string().max(140).optional(),
  explorerBaseUrl: z.string().max(260).optional(),
  apiKey: z.string().max(160).optional(),
});

export const ZCryptoTrackedAddress = z.object({
  id: z.string().min(1).max(80),
  assetId: z.string().min(1).max(64),
  address: z.string().min(4).max(160),
  label: z.string().max(60).optional(),
  syncConfigOverride: ZCryptoSyncConfig.optional(),
  chainStats: ZCryptoChainStats.optional(),
});

async function ensureCryptoConfig(accountId: number): Promise<{
  timezone: string;
  assets: CryptoAssetItem[];
}> {
  let row = await prisma.workbenchCryptoConfigs.findUnique({
    where: { accountId },
  });
  if (!row) {
    row = await prisma.workbenchCryptoConfigs.create({
      data: {
        accountId,
        timezone: DEFAULT_CRYPTO_TIMEZONE,
        assets: DEFAULT_CRYPTO_ASSETS as any,
      },
    });
  }
  return {
    timezone: sanitizeCryptoTimeZone(row.timezone),
    assets: sanitizeCryptoAssets(row.assets),
  };
}

async function ensureStarterPlatformsOnce(accountId: number) {
  const existingCount = await prisma.workbenchCryptoPlatforms.count({
    where: { accountId },
  });
  if (existingCount > 0) return;

  const initFlag = await prisma.config.findFirst({
    where: { key: CRYPTO_INIT_KEY, userId: accountId },
  });
  if (initFlag) return;

  const starters = createStarterCryptoPlatforms();
  await prisma.$transaction(async (tx) => {
    for (const p of starters) {
      await tx.workbenchCryptoPlatforms.create({
        data: {
          accountId,
          name: p.name,
          notes: p.notes,
          trackedAssetIds: p.trackedAssetIds as any,
          addresses: p.addresses as any,
          entries: p.entries as any,
          sortOrder: p.sortOrder,
        },
      });
    }
    await tx.config.create({
      data: {
        key: CRYPTO_INIT_KEY,
        userId: accountId,
        config: { initialized: true },
      },
    });
  });
}

function serializePlatform(
  row: {
    id: number;
    name: string;
    notes: string;
    trackedAssetIds: unknown;
    addresses?: unknown;
    entries: unknown;
    sortOrder: number;
    updatedAt: Date;
  },
  assets: CryptoAssetItem[],
) {
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    trackedAssetIds: sanitizeTrackedAssetIds(row.trackedAssetIds, assets),
    addresses: sanitizeTrackedAddresses(row.addresses ?? [], assets),
    entries: sanitizeCryptoEntries(row.entries),
    sortOrder: row.sortOrder,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const workbenchCryptoRouter = router({
  getState: authProcedure.query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const config = await ensureCryptoConfig(accountId);
    await ensureStarterPlatformsOnce(accountId);

    const [platforms, shares] = await Promise.all([
      prisma.workbenchCryptoPlatforms.findMany({
        where: { accountId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      }),
      prisma.workbenchCryptoShares.findMany({
        where: { accountId },
        include: {
          requests: {
            where: { status: 'pending' },
            select: { id: true },
          },
        },
      }),
    ]);

    const usdPrices = await fetchCryptoUsdQuotes(config.assets).catch(() => ({}));

    const shareSummaries: Record<
      number,
      {
        isActive: boolean;
        mode: string;
        shareToken: string;
        revision: number;
        ownerSyncedRev: number;
        hasUnsyncedUpdates: boolean;
        pendingCount: number;
      }
    > = {};
    for (const s of shares) {
      shareSummaries[s.platformId] = {
        isActive: s.isActive,
        mode: s.mode,
        shareToken: s.shareToken,
        revision: s.revision,
        ownerSyncedRev: s.ownerSyncedRev,
        hasUnsyncedUpdates: s.revision > s.ownerSyncedRev,
        pendingCount: s.requests.length,
      };
    }

    return {
      timezone: config.timezone,
      assets: config.assets,
      platforms: platforms.map((p) => serializePlatform(p, config.assets)),
      shareSummaries,
      usdPrices,
    };
  }),

  refreshUsdPrices: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const config = await ensureCryptoConfig(accountId);
    const usdPrices = await fetchCryptoUsdQuotes(config.assets, true);
    return { usdPrices };
  }),

  setTimeZone: authProcedure
    .input(z.object({ timezone: z.string().min(1).max(80) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const tz = input.timezone.trim();
      if (!isValidIanaTimeZone(tz)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `无效的时区标识: ${tz}`,
        });
      }
      await ensureCryptoConfig(accountId);
      await prisma.workbenchCryptoConfigs.update({
        where: { accountId },
        data: { timezone: tz },
      });
      return { timezone: tz };
    }),

  addAsset: authProcedure
    .input(
      z.object({
        symbol: z.string().min(1).max(24),
        name: z.string().min(1).max(40).optional(),
        network: z.string().max(30).optional(),
        color: ZCryptoColor.optional(),
        decimals: z.number().int().min(0).max(8).optional(),
        syncConfig: ZCryptoSyncConfig.optional(),
        coingeckoId: z.string().max(80).optional(),
        manualUsdPrice: z.number().positive().max(1e9).optional(),
        attachToPlatformIds: z.array(z.number().int().positive()).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const symbol = input.symbol.trim().toUpperCase();
      if (!symbol) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '币种代号不能为空' });
      }
      if (config.assets.some((a) => a.symbol.toUpperCase() === symbol)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `币种「${symbol}」已存在`,
        });
      }

      const idBase = `coin_${symbol.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      const uniqueId = config.assets.some((a) => a.id === idBase)
        ? `${idBase}_${Date.now().toString(36)}`
        : idBase;

      const cleanCgId =
        input.coingeckoId && /^[a-z0-9-]+$/i.test(input.coingeckoId.trim())
          ? input.coingeckoId.trim().toLowerCase()
          : undefined;
      const created: CryptoAssetItem = {
        id: uniqueId,
        symbol,
        name: (input.name || symbol).trim(),
        network: input.network?.trim() || undefined,
        color: (input.color as CryptoAssetColor) ?? 'blue',
        decimals: input.decimals ?? 4,
        syncConfig: sanitizeCryptoSyncConfig(input.syncConfig),
        coingeckoId: cleanCgId,
        manualUsdPrice: input.manualUsdPrice,
      };
      const nextAssets = [...config.assets, created];

      await prisma.$transaction(async (tx) => {
        await tx.workbenchCryptoConfigs.update({
          where: { accountId },
          data: { assets: nextAssets as any },
        });
        if (input.attachToPlatformIds && input.attachToPlatformIds.length > 0) {
          const targetPlatforms = await tx.workbenchCryptoPlatforms.findMany({
            where: {
              accountId,
              id: { in: input.attachToPlatformIds },
            },
          });
          for (const plat of targetPlatforms) {
            const currentIds = sanitizeTrackedAssetIds(
              plat.trackedAssetIds,
              nextAssets,
            );
            if (!currentIds.includes(created.id)) {
              const updatedIds = [...currentIds, created.id];
              await tx.workbenchCryptoPlatforms.update({
                where: { id: plat.id },
                data: { trackedAssetIds: updatedIds as any },
              });
              const share = await tx.workbenchCryptoShares.findUnique({
                where: { platformId: plat.id },
              });
              if (share && share.isActive) {
                const nextRev = share.revision + 1;
                await tx.workbenchCryptoShares.update({
                  where: { id: share.id },
                  data: {
                    trackedAssetIds: updatedIds as any,
                    revision: nextRev,
                    ownerSyncedRev: nextRev,
                  },
                });
              }
            }
          }
        }
      });

      return { asset: created, assets: nextAssets };
    }),

  updateAsset: authProcedure
    .input(
      z.object({
        id: z.string().min(1).max(64),
        symbol: z.string().min(1).max(24),
        name: z.string().min(1).max(40),
        network: z.string().max(30).optional(),
        color: ZCryptoColor.optional(),
        decimals: z.number().int().min(0).max(8).optional(),
        syncConfig: ZCryptoSyncConfig.nullable().optional(),
        coingeckoId: z.string().max(80).nullable().optional(),
        manualUsdPrice: z.number().positive().max(1e9).nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const symbol = input.symbol.trim().toUpperCase();
      if (
        config.assets.some(
          (a) => a.id !== input.id && a.symbol.toUpperCase() === symbol,
        )
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `已存在代号为「${symbol}」的币种`,
        });
      }
      const nextAssets = config.assets.map((a) =>
        a.id === input.id
          ? {
              ...a,
              symbol,
              name: input.name.trim() || symbol,
              network: input.network?.trim() || undefined,
              color: (input.color as CryptoAssetColor) ?? a.color,
              decimals: input.decimals ?? a.decimals,
              syncConfig:
                input.syncConfig === undefined
                  ? a.syncConfig
                  : input.syncConfig === null
                    ? undefined
                    : sanitizeCryptoSyncConfig(input.syncConfig),
              coingeckoId:
                input.coingeckoId === undefined
                  ? a.coingeckoId
                  : input.coingeckoId === null || !input.coingeckoId.trim()
                    ? undefined
                    : /^[a-z0-9-]+$/i.test(input.coingeckoId.trim())
                      ? input.coingeckoId.trim().toLowerCase()
                      : a.coingeckoId,
              manualUsdPrice:
                input.manualUsdPrice === undefined
                  ? a.manualUsdPrice
                  : input.manualUsdPrice === null
                    ? undefined
                    : input.manualUsdPrice,
            }
          : a,
      );
      await prisma.workbenchCryptoConfigs.update({
        where: { accountId },
        data: { assets: nextAssets as any },
      });
      return { assets: nextAssets };
    }),

  deleteAsset: authProcedure
    .input(z.object({ id: z.string().min(1).max(64) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      if (config.assets.length <= 1) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '至少需要保留一种加密货币',
        });
      }
      const nextAssets = config.assets.filter((a) => a.id !== input.id);
      await prisma.$transaction(async (tx) => {
        await tx.workbenchCryptoConfigs.update({
          where: { accountId },
          data: { assets: nextAssets as any },
        });
        const plats = await tx.workbenchCryptoPlatforms.findMany({
          where: { accountId },
        });
        for (const p of plats) {
          const filtered = sanitizeTrackedAssetIds(
            p.trackedAssetIds,
            nextAssets,
          );
          await tx.workbenchCryptoPlatforms.update({
            where: { id: p.id },
            data: { trackedAssetIds: filtered as any },
          });
        }
      });
      return { assets: nextAssets };
    }),

  createPlatform: authProcedure
    .input(
      z.object({
        name: z.string().min(1).max(80),
        notes: z.string().max(300).optional(),
        trackedAssetIds: z.array(z.string().max(64)).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const maxOrder = await prisma.workbenchCryptoPlatforms.aggregate({
        where: { accountId },
        _max: { sortOrder: true },
      });
      const tracked =
        input.trackedAssetIds !== undefined
          ? sanitizeTrackedAssetIds(input.trackedAssetIds, config.assets)
          : config.assets.slice(0, 4).map((a) => a.id);

      const created = await prisma.workbenchCryptoPlatforms.create({
        data: {
          accountId,
          name: input.name.trim(),
          notes: (input.notes ?? '').trim(),
          trackedAssetIds: tracked as any,
          addresses: [] as any,
          entries: [] as any,
          sortOrder: (maxOrder._max.sortOrder ?? -1) + 1,
        },
      });
      return serializePlatform(created, config.assets);
    }),

  renamePlatform: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        name: z.string().min(1).max(80),
        notes: z.string().max(300).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.id, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }
      const nextName = input.name.trim();
      const nextNotes =
        input.notes !== undefined ? input.notes.trim() : existing.notes;
      const updated = await prisma.workbenchCryptoPlatforms.update({
        where: { id: existing.id },
        data: { name: nextName, notes: nextNotes },
      });
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: existing.id },
      });
      if (share && share.isActive) {
        const nextRev = share.revision + 1;
        await prisma.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            name: nextName,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
      }
      return serializePlatform(updated, config.assets);
    }),

  savePlatformData: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        name: z.string().min(1).max(80).optional(),
        notes: z.string().max(300).optional(),
        trackedAssetIds: z.array(z.string().max(64)).optional(),
        addresses: z.array(ZCryptoTrackedAddress).max(100).optional(),
        entries: z.array(ZCryptoTransferEntry).max(5000).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.id, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }

      const nextName =
        input.name !== undefined ? input.name.trim() : existing.name;
      const nextNotes =
        input.notes !== undefined ? input.notes.trim() : existing.notes;
      const nextTracked =
        input.trackedAssetIds !== undefined
          ? sanitizeTrackedAssetIds(input.trackedAssetIds, config.assets)
          : sanitizeTrackedAssetIds(existing.trackedAssetIds, config.assets);
      const nextAddresses =
        input.addresses !== undefined
          ? sanitizeTrackedAddresses(input.addresses, config.assets)
          : sanitizeTrackedAddresses(existing.addresses, config.assets);
      const nextEntries =
        input.entries !== undefined
          ? sanitizeCryptoEntries(input.entries)
          : sanitizeCryptoEntries(existing.entries);

      const updated = await prisma.workbenchCryptoPlatforms.update({
        where: { id: existing.id },
        data: {
          name: nextName,
          notes: nextNotes,
          trackedAssetIds: nextTracked as any,
          addresses: nextAddresses as any,
          entries: nextEntries as any,
        },
      });

      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: existing.id },
      });
      if (share && share.isActive) {
        const nextRev = share.revision + 1;
        await prisma.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            name: nextName,
            trackedAssetIds: nextTracked as any,
            addresses: nextAddresses as any,
            entries: nextEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
      }

      return serializePlatform(updated, config.assets);
    }),

  addAddressAndSync: authProcedure
    .input(
      z.object({
        platformId: z.number().int().positive(),
        assetId: z.string().min(1).max(64),
        address: z.string().min(4).max(160),
        label: z.string().max(60).optional(),
        syncConfigOverride: ZCryptoSyncConfig.optional(),
        syncNow: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.platformId, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }
      const asset = config.assets.find((a) => a.id === input.assetId);
      if (!asset) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '指定币种不存在' });
      }
      const cleanOverride = sanitizeCryptoSyncConfig(input.syncConfigOverride);
      const check = normalizeAndValidateCryptoAddress(
        input.address,
        asset,
        cleanOverride,
      );
      if (!check.valid) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: check.error || '地址格式不正确',
        });
      }

      const currentAddresses = sanitizeTrackedAddresses(
        existing.addresses,
        config.assets,
      );
      if (
        currentAddresses.some(
          (a) =>
            a.assetId === asset.id &&
            a.address.toLowerCase() === check.normalized.toLowerCase(),
        )
      ) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `该平台已添加了地址 ${check.normalized}`,
        });
      }

      const newTracked: CryptoTrackedAddress = {
        id: `addr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        assetId: asset.id,
        address: check.normalized,
        label: input.label?.trim() || undefined,
        syncConfigOverride: cleanOverride,
      };

      const currentEntries = sanitizeCryptoEntries(existing.entries);
      let finalAddr = newTracked;
      let nextEntries = currentEntries;
      let syncError: string | undefined;

      if (input.syncNow !== false) {
        const synced = await syncTrackedAddressFromChain({
          asset,
          trackedAddress: newTracked,
          existingEntries: currentEntries,
        });
        finalAddr = synced.updatedAddress;
        nextEntries = synced.mergedEntries;
        syncError = synced.error;
      }

      const nextAddresses = [...currentAddresses, finalAddr];
      const currentTracked = sanitizeTrackedAssetIds(
        existing.trackedAssetIds,
        config.assets,
      );
      const nextTracked = currentTracked.includes(asset.id)
        ? currentTracked
        : [...currentTracked, asset.id];

      const updated = await prisma.workbenchCryptoPlatforms.update({
        where: { id: existing.id },
        data: {
          trackedAssetIds: nextTracked as any,
          addresses: nextAddresses as any,
          entries: nextEntries as any,
        },
      });

      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: existing.id },
      });
      if (share && share.isActive) {
        const nextRev = share.revision + 1;
        await prisma.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            trackedAssetIds: nextTracked as any,
            addresses: nextAddresses as any,
            entries: nextEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
      }

      return {
        platform: serializePlatform(updated, config.assets),
        addedAddress: finalAddr,
        syncError,
      };
    }),

  syncPlatformAddress: authProcedure
    .input(
      z.object({
        platformId: z.number().int().positive(),
        addressId: z.string().min(1).max(80),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.platformId, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }

      const addresses = sanitizeTrackedAddresses(existing.addresses, config.assets);
      const target = addresses.find((a) => a.id === input.addressId);
      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '未找到该追踪地址' });
      }
      const asset = config.assets.find((a) => a.id === target.assetId);
      if (!asset) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '地址关联币种不存在' });
      }

      const currentEntries = sanitizeCryptoEntries(existing.entries);
      const synced = await syncTrackedAddressFromChain({
        asset,
        trackedAddress: target,
        existingEntries: currentEntries,
      });

      const nextAddresses = addresses.map((a) =>
        a.id === target.id ? synced.updatedAddress : a,
      );

      const updated = await prisma.workbenchCryptoPlatforms.update({
        where: { id: existing.id },
        data: {
          addresses: nextAddresses as any,
          entries: synced.mergedEntries as any,
        },
      });

      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: existing.id },
      });
      if (share && share.isActive) {
        const nextRev = share.revision + 1;
        await prisma.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            addresses: nextAddresses as any,
            entries: synced.mergedEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
      }

      return {
        platform: serializePlatform(updated, config.assets),
        syncedAddress: synced.updatedAddress,
        syncError: synced.error,
      };
    }),

  updateAddressSyncConfig: authProcedure
    .input(
      z.object({
        platformId: z.number().int().positive(),
        addressId: z.string().min(1).max(80),
        syncConfigOverride: ZCryptoSyncConfig.nullable(),
        syncNow: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.platformId, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }

      const addresses = sanitizeTrackedAddresses(existing.addresses, config.assets);
      const target = addresses.find((a) => a.id === input.addressId);
      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '未找到该追踪地址' });
      }
      const asset = config.assets.find((a) => a.id === target.assetId);
      if (!asset) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '地址关联币种不存在' });
      }

      const cleanOverride =
        input.syncConfigOverride === null
          ? undefined
          : sanitizeCryptoSyncConfig(input.syncConfigOverride);
      const check = normalizeAndValidateCryptoAddress(
        target.address,
        asset,
        cleanOverride,
      );
      if (!check.valid) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: check.error || '地址格式与所选追踪来源不匹配',
        });
      }

      const modifiedTarget: CryptoTrackedAddress = {
        ...target,
        address: check.normalized,
        syncConfigOverride: cleanOverride,
      };
      const currentEntries = sanitizeCryptoEntries(existing.entries);

      let finalAddr = modifiedTarget;
      let nextEntries = currentEntries;
      let syncError: string | undefined;

      if (input.syncNow !== false) {
        // Clear old chain entries from previous wrong contract/chain when switching override cleanly
        const cleanOtherEntries = currentEntries.filter(
          (e) => e.trackedAddressId !== modifiedTarget.id || e.source !== 'chain',
        );
        const synced = await syncTrackedAddressFromChain({
          asset,
          trackedAddress: modifiedTarget,
          existingEntries: cleanOtherEntries,
        });
        finalAddr = synced.updatedAddress;
        nextEntries = synced.mergedEntries;
        syncError = synced.error;
      }

      const nextAddresses = addresses.map((a) =>
        a.id === target.id ? finalAddr : a,
      );

      const updated = await prisma.workbenchCryptoPlatforms.update({
        where: { id: existing.id },
        data: {
          addresses: nextAddresses as any,
          entries: nextEntries as any,
        },
      });

      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: existing.id },
      });
      if (share && share.isActive) {
        const nextRev = share.revision + 1;
        await prisma.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            addresses: nextAddresses as any,
            entries: nextEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
      }

      return {
        platform: serializePlatform(updated, config.assets),
        updatedAddress: finalAddr,
        syncError,
      };
    }),

  deletePlatform: authProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const count = await prisma.workbenchCryptoPlatforms.count({
        where: { accountId },
      });
      if (count <= 1) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '至少需要保留一个追踪平台',
        });
      }
      const existing = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.id, accountId },
      });
      if (!existing) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }
      await prisma.workbenchCryptoPlatforms.delete({
        where: { id: existing.id },
      });
      return { success: true };
    }),

  reorderPlatforms: authProcedure
    .input(z.object({ ids: z.array(z.number().int().positive()).min(1) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.$transaction(
        input.ids.map((id, idx) =>
          prisma.workbenchCryptoPlatforms.updateMany({
            where: { id, accountId },
            data: { sortOrder: idx },
          }),
        ),
      );
      return { success: true };
    }),

  // --- Platform-Level Sharing (3 Modes: view / approval / edit) ---
  getShareConfig: authProcedure
    .input(z.object({ platformId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const platform = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.platformId, accountId },
      });
      if (!platform) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }
      const share = await prisma.workbenchCryptoShares.findFirst({
        where: { platformId: platform.id, accountId },
        include: {
          requests: {
            orderBy: { createdAt: 'desc' },
            take: 30,
          },
        },
      });
      return {
        platformId: platform.id,
        platformName: platform.name,
        share: share
          ? {
              id: share.id,
              shareToken: share.shareToken,
              isActive: share.isActive,
              mode: share.mode,
              revision: share.revision,
              ownerSyncedRev: share.ownerSyncedRev,
              hasUnsyncedUpdates: share.revision > share.ownerSyncedRev,
            }
          : null,
        requests: share
          ? share.requests.map((r) => ({
              id: r.id,
              guestName: r.guestName,
              note: r.note,
              status: r.status,
              diffSummary: Array.isArray(r.diffSummary) ? r.diffSummary : [],
              reviewNote: r.reviewNote,
              createdAt: r.createdAt.toISOString(),
              reviewedAt: r.reviewedAt?.toISOString() ?? null,
            }))
          : [],
      };
    }),

  upsertShare: authProcedure
    .input(
      z.object({
        platformId: z.number().int().positive(),
        isActive: z.boolean(),
        mode: ZCryptoShareMode,
        regenerateToken: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const config = await ensureCryptoConfig(accountId);
      const platform = await prisma.workbenchCryptoPlatforms.findFirst({
        where: { id: input.platformId, accountId },
      });
      if (!platform) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '平台不存在' });
      }
      const tracked = sanitizeTrackedAssetIds(
        platform.trackedAssetIds,
        config.assets,
      );
      const addresses = sanitizeTrackedAddresses(
        platform.addresses,
        config.assets,
      );
      const entries = sanitizeCryptoEntries(platform.entries);

      const existing = await prisma.workbenchCryptoShares.findUnique({
        where: { platformId: platform.id },
      });
      const nextToken =
        !existing || input.regenerateToken
          ? crypto.randomBytes(18).toString('base64url')
          : existing.shareToken;

      if (existing) {
        const nextRev = existing.revision + 1;
        const updated = await prisma.workbenchCryptoShares.update({
          where: { id: existing.id },
          data: {
            shareToken: nextToken,
            isActive: input.isActive,
            mode: input.mode,
            name: platform.name,
            trackedAssetIds: tracked as any,
            addresses: addresses as any,
            entries: entries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
        return {
          id: updated.id,
          shareToken: updated.shareToken,
          isActive: updated.isActive,
          mode: updated.mode,
          revision: updated.revision,
        };
      }

      const created = await prisma.workbenchCryptoShares.create({
        data: {
          platformId: platform.id,
          accountId,
          shareToken: nextToken,
          isActive: input.isActive,
          mode: input.mode,
          name: platform.name,
          trackedAssetIds: tracked as any,
          addresses: addresses as any,
          entries: entries as any,
        },
      });
      return {
        id: created.id,
        shareToken: created.shareToken,
        isActive: created.isActive,
        mode: created.mode,
        revision: created.revision,
      };
    }),

  reviewRequest: authProcedure
    .input(
      z.object({
        requestId: z.number().int().positive(),
        action: z.enum(['approve', 'reject']),
        reviewNote: z.string().max(200).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const req = await prisma.workbenchCryptoShareRequests.findUnique({
        where: { id: input.requestId },
        include: { share: true },
      });
      if (!req || req.share.accountId !== accountId) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '修改申请不存在' });
      }
      if (req.status !== 'pending') {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '该申请已经被审批处理',
        });
      }

      const config = await ensureCryptoConfig(accountId);
      const proposedTracked = sanitizeTrackedAssetIds(
        req.proposedTrackedAssetIds,
        config.assets,
      );
      const proposedAddresses = sanitizeTrackedAddresses(
        req.proposedAddresses,
        config.assets,
      );
      const proposedEntries = sanitizeCryptoEntries(req.proposedEntries);

      if (input.action === 'reject') {
        await prisma.workbenchCryptoShareRequests.update({
          where: { id: req.id },
          data: {
            status: 'rejected',
            reviewNote: input.reviewNote?.trim() || null,
            reviewedAt: new Date(),
          },
        });
        return { status: 'rejected' as const };
      }

      const nextRev = req.share.revision + 1;
      await prisma.$transaction(async (tx) => {
        await tx.workbenchCryptoShareRequests.update({
          where: { id: req.id },
          data: {
            status: 'approved',
            reviewNote: input.reviewNote?.trim() || null,
            reviewedAt: new Date(),
          },
        });
        await tx.workbenchCryptoShares.update({
          where: { id: req.share.id },
          data: {
            name: req.proposedName,
            trackedAssetIds: proposedTracked as any,
            addresses: proposedAddresses as any,
            entries: proposedEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
        await tx.workbenchCryptoPlatforms.update({
          where: { id: req.share.platformId },
          data: {
            name: req.proposedName,
            trackedAssetIds: proposedTracked as any,
            addresses: proposedAddresses as any,
            entries: proposedEntries as any,
          },
        });
      });

      return {
        status: 'approved' as const,
        revision: nextRev,
      };
    }),

  // --- Anonymous Public Share Endpoints ---
  getPublicShare: publicProcedure
    .input(z.object({ token: z.string().min(4).max(80) }))
    .query(async ({ input }) => {
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { shareToken: input.token.trim() },
        include: {
          account: {
            select: { name: true, nickname: true },
          },
        },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '该平台分享链接无效或已被关闭',
        });
      }
      const config = await ensureCryptoConfig(share.accountId);
      const mode = (['view', 'approval', 'edit'].includes(share.mode)
        ? share.mode
        : 'view') as 'view' | 'approval' | 'edit';
      const usdPrices = await fetchCryptoUsdQuotes(config.assets).catch(() => ({}));

      return {
        platformId: share.platformId,
        mode,
        ownerName: share.account.nickname || share.account.name || '创建者',
        timezone: config.timezone,
        assets: config.assets,
        usdPrices,
        revision: share.revision,
        name: share.name,
        trackedAssetIds: sanitizeTrackedAssetIds(
          share.trackedAssetIds,
          config.assets,
        ),
        addresses: sanitizeTrackedAddresses(share.addresses, config.assets),
        entries: sanitizeCryptoEntries(share.entries),
      };
    }),

  refreshPublicUsdPrices: publicProcedure
    .input(z.object({ token: z.string().min(4).max(80) }))
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { shareToken: input.token.trim() },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '该平台分享链接无效或已被关闭',
        });
      }
      const config = await ensureCryptoConfig(share.accountId);
      const usdPrices = await fetchCryptoUsdQuotes(config.assets, true);
      return { usdPrices };
    }),

  savePublicEdit: publicProcedure
    .input(
      z.object({
        token: z.string().min(4).max(80),
        expectedRevision: z.number().int().positive().optional(),
        name: z.string().min(1).max(80),
        trackedAssetIds: z.array(z.string().max(64)),
        addresses: z.array(ZCryptoTrackedAddress).max(100).optional(),
        entries: z.array(ZCryptoTransferEntry).max(5000),
      }),
    )
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { shareToken: input.token.trim() },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '分享链接无效或已关闭',
        });
      }
      if (share.mode !== 'edit') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: '当前平台未开启自由编辑权限',
        });
      }
      if (
        input.expectedRevision !== undefined &&
        input.expectedRevision !== share.revision
      ) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: '数据刚刚被其他人更新，请先点击刷新获取最新版本后再试',
        });
      }

      const config = await ensureCryptoConfig(share.accountId);
      const cleanName = input.name.trim() || share.name;
      const cleanTracked = sanitizeTrackedAssetIds(
        input.trackedAssetIds,
        config.assets,
      );
      const cleanAddresses =
        input.addresses !== undefined
          ? sanitizeTrackedAddresses(input.addresses, config.assets)
          : sanitizeTrackedAddresses(share.addresses, config.assets);
      const cleanEntries: CryptoTransferEntry[] = sanitizeCryptoEntries(
        input.entries,
      );

      const nextRev = share.revision + 1;
      await prisma.$transaction(async (tx) => {
        await tx.workbenchCryptoShares.update({
          where: { id: share.id },
          data: {
            name: cleanName,
            trackedAssetIds: cleanTracked as any,
            addresses: cleanAddresses as any,
            entries: cleanEntries as any,
            revision: nextRev,
            ownerSyncedRev: nextRev,
          },
        });
        await tx.workbenchCryptoPlatforms.update({
          where: { id: share.platformId },
          data: {
            name: cleanName,
            trackedAssetIds: cleanTracked as any,
            addresses: cleanAddresses as any,
            entries: cleanEntries as any,
          },
        });
      });

      return { revision: nextRev };
    }),

  syncPublicShareAddress: publicProcedure
    .input(
      z.object({
        token: z.string().min(4).max(80),
        assetId: z.string().min(1).max(64),
        address: z.string().min(4).max(160),
        label: z.string().max(60).optional(),
        addressId: z.string().max(80).optional(),
        syncConfigOverride: ZCryptoSyncConfig.optional(),
        currentAddresses: z.array(ZCryptoTrackedAddress).max(100).optional(),
        currentEntries: z.array(ZCryptoTransferEntry).max(5000).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { shareToken: input.token.trim() },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '分享链接无效或已关闭' });
      }
      if (share.mode !== 'edit' && share.mode !== 'approval') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: '仅看权限不可新增或同步链上地址',
        });
      }
      const config = await ensureCryptoConfig(share.accountId);
      const asset = config.assets.find((a) => a.id === input.assetId);
      if (!asset) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '币种不存在' });
      }
      const cleanOverride = sanitizeCryptoSyncConfig(input.syncConfigOverride);
      const check = normalizeAndValidateCryptoAddress(
        input.address,
        asset,
        cleanOverride,
      );
      if (!check.valid) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: check.error || '地址格式不正确',
        });
      }

      const baseAddresses = input.currentAddresses
        ? sanitizeTrackedAddresses(input.currentAddresses, config.assets)
        : sanitizeTrackedAddresses(share.addresses, config.assets);
      const baseEntries = input.currentEntries
        ? sanitizeCryptoEntries(input.currentEntries)
        : sanitizeCryptoEntries(share.entries);

      let target = input.addressId
        ? baseAddresses.find((a) => a.id === input.addressId)
        : baseAddresses.find(
            (a) =>
              a.assetId === asset.id &&
              a.address.toLowerCase() === check.normalized.toLowerCase(),
          );
      if (!target) {
        target = {
          id: `addr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
          assetId: asset.id,
          address: check.normalized,
          label: input.label?.trim() || undefined,
          syncConfigOverride: cleanOverride,
        };
      } else if (cleanOverride !== undefined) {
        target = { ...target, syncConfigOverride: cleanOverride };
      }

      const synced = await syncTrackedAddressFromChain({
        asset,
        trackedAddress: target,
        existingEntries: baseEntries,
      });

      const nextAddresses = baseAddresses.some((a) => a.id === synced.updatedAddress.id)
        ? baseAddresses.map((a) =>
            a.id === synced.updatedAddress.id ? synced.updatedAddress : a,
          )
        : [...baseAddresses, synced.updatedAddress];

      const shareTracked = sanitizeTrackedAssetIds(share.trackedAssetIds, config.assets);
      const nextTracked = shareTracked.includes(asset.id)
        ? shareTracked
        : [...shareTracked, asset.id];

      if (share.mode === 'edit') {
        const nextRev = share.revision + 1;
        await prisma.$transaction(async (tx) => {
          await tx.workbenchCryptoShares.update({
            where: { id: share.id },
            data: {
              trackedAssetIds: nextTracked as any,
              addresses: nextAddresses as any,
              entries: synced.mergedEntries as any,
              revision: nextRev,
              ownerSyncedRev: nextRev,
            },
          });
          await tx.workbenchCryptoPlatforms.update({
            where: { id: share.platformId },
            data: {
              trackedAssetIds: nextTracked as any,
              addresses: nextAddresses as any,
              entries: synced.mergedEntries as any,
            },
          });
        });
        return {
          persisted: true,
          revision: nextRev,
          trackedAssetIds: nextTracked,
          addresses: nextAddresses,
          entries: synced.mergedEntries,
          syncError: synced.error,
        };
      }

      // Approval mode returns draft synced data so guest submits approval before touching owner DB
      return {
        persisted: false,
        revision: share.revision,
        trackedAssetIds: nextTracked,
        addresses: nextAddresses,
        entries: synced.mergedEntries,
        syncError: synced.error,
      };
    }),

  submitPublicApprovalRequest: publicProcedure
    .input(
      z.object({
        token: z.string().min(4).max(80),
        guestName: z.string().min(1).max(60),
        note: z.string().max(200).optional(),
        proposedName: z.string().min(1).max(80),
        proposedTrackedAssetIds: z.array(z.string().max(64)),
        proposedAddresses: z.array(ZCryptoTrackedAddress).max(100).optional(),
        proposedEntries: z.array(ZCryptoTransferEntry).max(5000),
      }),
    )
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchCryptoShares.findUnique({
        where: { shareToken: input.token.trim() },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '分享链接无效或已关闭',
        });
      }
      if (share.mode !== 'approval') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: '当前分享模式不支持提交修改审批申请',
        });
      }

      const config = await ensureCryptoConfig(share.accountId);
      const cleanTracked = sanitizeTrackedAssetIds(
        input.proposedTrackedAssetIds,
        config.assets,
      );
      const cleanAddresses =
        input.proposedAddresses !== undefined
          ? sanitizeTrackedAddresses(input.proposedAddresses, config.assets)
          : sanitizeTrackedAddresses(share.addresses, config.assets);
      const cleanEntries = sanitizeCryptoEntries(input.proposedEntries);
      const cleanName = input.proposedName.trim() || share.name;

      const diffs = computeCryptoPlatformDiffSummary(
        share.name,
        sanitizeTrackedAssetIds(share.trackedAssetIds, config.assets),
        sanitizeCryptoEntries(share.entries),
        cleanName,
        cleanTracked,
        cleanEntries,
        config.assets,
        config.timezone,
        sanitizeTrackedAddresses(share.addresses, config.assets),
        cleanAddresses,
      );
      if (diffs.length === 0) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '未检测到任何新增或修改内容，无需提交审批',
        });
      }

      const req = await prisma.workbenchCryptoShareRequests.create({
        data: {
          shareId: share.id,
          guestName: input.guestName.trim(),
          note: input.note?.trim() || '',
          status: 'pending',
          proposedName: cleanName,
          proposedTrackedAssetIds: cleanTracked as any,
          proposedAddresses: cleanAddresses as any,
          proposedEntries: cleanEntries as any,
          diffSummary: diffs as any,
        },
      });

      return {
        requestId: req.id,
        diffCount: diffs.length,
        diffSummary: diffs,
      };
    }),
});
