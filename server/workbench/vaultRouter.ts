import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export function hashClientVerifier(clientVerifier: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(clientVerifier, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyClientVerifier(clientVerifier: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actual = scryptSync(clientVerifier, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function computeFailureState(currentFailedAttempts: number, now = new Date()): {
  failedAttempts: number;
  lockedUntil: Date | null;
  isNowLocked: boolean;
  remainingAttempts: number;
} {
  const next = currentFailedAttempts + 1;
  if (next >= MAX_FAILED_ATTEMPTS) {
    return {
      failedAttempts: 0,
      lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000),
      isNowLocked: true,
      remainingAttempts: 0,
    };
  }
  return {
    failedAttempts: next,
    lockedUntil: null,
    isNowLocked: false,
    remainingAttempts: MAX_FAILED_ATTEMPTS - next,
  };
}

async function assertUnlockedVerifier(accountId: number, clientVerifier: string) {
  const cfg = await prisma.workbenchVaultConfigs.findUnique({ where: { accountId } });
  if (!cfg) throw new Error('密码保险箱尚未初始化');

  const now = new Date();
  if (cfg.lockedUntil && cfg.lockedUntil > now) {
    const mins = Math.max(1, Math.ceil((cfg.lockedUntil.getTime() - now.getTime()) / 60000));
    throw new Error(`密码连续输错次数过多，请等待 ${mins} 分钟后再试`);
  }

  if (!verifyClientVerifier(clientVerifier, cfg.masterVerifierHash)) {
    const state = computeFailureState(cfg.failedAttempts, now);
    await prisma.workbenchVaultConfigs.update({
      where: { accountId },
      data: {
        failedAttempts: state.failedAttempts,
        lockedUntil: state.lockedUntil,
      },
    });
    if (state.isNowLocked) {
      throw new Error(`主密码连续输错 ${MAX_FAILED_ATTEMPTS} 次，保险箱已暂停解锁 ${LOCKOUT_MINUTES} 分钟`);
    }
    throw new Error(`主密码错误，还可尝试 ${state.remainingAttempts} 次`);
  }

  if (cfg.failedAttempts > 0 || cfg.lockedUntil) {
    await prisma.workbenchVaultConfigs.update({
      where: { accountId },
      data: { failedAttempts: 0, lockedUntil: null },
    });
  }

  return cfg;
}

const KdfParamsSchema = z.object({
  t: z.number().int().min(1).max(10),
  m: z.number().int().min(4096).max(262144),
  p: z.number().int().min(1).max(8),
});

export const workbenchVaultRouter = router({
  getStatus: authProcedure.input(z.void()).query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const cfg = await prisma.workbenchVaultConfigs.findUnique({ where: { accountId } });
    if (!cfg) {
      return {
        initialized: false as const,
        autoLockMinutes: 5,
        lockedUntil: null,
        kdfParams: null,
        masterSalt: null,
        recoverySalt: null,
      };
    }

    const isStillLocked = cfg.lockedUntil && cfg.lockedUntil > new Date();
    return {
      initialized: true as const,
      autoLockMinutes: cfg.autoLockMinutes,
      lockedUntil: isStillLocked ? cfg.lockedUntil.toISOString() : null,
      kdfParams: cfg.kdfParams as { t: number; m: number; p: number },
      masterSalt: cfg.masterSalt,
      recoverySalt: cfg.recoverySalt,
    };
  }),

  setup: authProcedure
    .input(
      z.object({
        kdfParams: KdfParamsSchema,
        masterSalt: z.string().min(8).max(128),
        wrappedDekByMaster: z.string().min(20),
        masterClientVerifier: z.string().length(64),
        recoverySalt: z.string().min(8).max(128),
        wrappedDekByRecovery: z.string().min(20),
        recoveryClientVerifier: z.string().length(64),
        autoLockMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(60)]).default(5),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const existing = await prisma.workbenchVaultConfigs.findUnique({ where: { accountId } });
      if (existing) {
        throw new Error('密码保险箱已存在，请勿重复初始化');
      }

      await prisma.workbenchVaultConfigs.create({
        data: {
          accountId,
          kdfParams: input.kdfParams,
          masterSalt: input.masterSalt,
          wrappedDekByMaster: input.wrappedDekByMaster,
          masterVerifierHash: hashClientVerifier(input.masterClientVerifier),
          recoverySalt: input.recoverySalt,
          wrappedDekByRecovery: input.wrappedDekByRecovery,
          recoveryVerifierHash: hashClientVerifier(input.recoveryClientVerifier),
          autoLockMinutes: input.autoLockMinutes,
        },
      });

      return { ok: true };
    }),

  unlock: authProcedure
    .input(z.object({ masterClientVerifier: z.string().length(64) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await assertUnlockedVerifier(accountId, input.masterClientVerifier);
      const items = await prisma.workbenchVaultItems.findMany({
        where: { accountId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });

      return {
        wrappedDekByMaster: cfg.wrappedDekByMaster,
        autoLockMinutes: cfg.autoLockMinutes,
        encryptedGroupsIv: cfg.encryptedGroupsIv,
        encryptedGroupsPayload: cfg.encryptedGroupsPayload,
        items: items.map((it) => ({
          id: it.id,
          iv: it.iv,
          encryptedPayload: it.encryptedPayload,
          createdAt: it.createdAt,
          updatedAt: it.updatedAt,
        })),
      };
    }),

  prepareRecovery: authProcedure
    .input(z.object({ recoveryClientVerifier: z.string().length(64) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await prisma.workbenchVaultConfigs.findUnique({ where: { accountId } });
      if (!cfg) throw new Error('密码保险箱尚未初始化');

      const now = new Date();
      if (cfg.lockedUntil && cfg.lockedUntil > now) {
        const mins = Math.max(1, Math.ceil((cfg.lockedUntil.getTime() - now.getTime()) / 60000));
        throw new Error(`尝试次数过多，请等待 ${mins} 分钟后再试`);
      }

      if (!verifyClientVerifier(input.recoveryClientVerifier, cfg.recoveryVerifierHash)) {
        const state = computeFailureState(cfg.failedAttempts, now);
        await prisma.workbenchVaultConfigs.update({
          where: { accountId },
          data: { failedAttempts: state.failedAttempts, lockedUntil: state.lockedUntil },
        });
        if (state.isNowLocked) {
          throw new Error(`恢复密钥连续输错 ${MAX_FAILED_ATTEMPTS} 次，已暂停 ${LOCKOUT_MINUTES} 分钟`);
        }
        throw new Error(`恢复密钥无效，还可尝试 ${state.remainingAttempts} 次`);
      }

      return {
        wrappedDekByRecovery: cfg.wrappedDekByRecovery,
      };
    }),

  completeRecovery: authProcedure
    .input(
      z.object({
        recoveryClientVerifier: z.string().length(64),
        newMasterSalt: z.string().min(8).max(128),
        newWrappedDekByMaster: z.string().min(20),
        newMasterClientVerifier: z.string().length(64),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await prisma.workbenchVaultConfigs.findUnique({ where: { accountId } });
      if (!cfg) throw new Error('密码保险箱尚未初始化');

      if (!verifyClientVerifier(input.recoveryClientVerifier, cfg.recoveryVerifierHash)) {
        throw new Error('恢复密钥验证失败');
      }

      await prisma.workbenchVaultConfigs.update({
        where: { accountId },
        data: {
          masterSalt: input.newMasterSalt,
          wrappedDekByMaster: input.newWrappedDekByMaster,
          masterVerifierHash: hashClientVerifier(input.newMasterClientVerifier),
          failedAttempts: 0,
          lockedUntil: null,
        },
      });

      const items = await prisma.workbenchVaultItems.findMany({
        where: { accountId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });

      return {
        autoLockMinutes: cfg.autoLockMinutes,
        encryptedGroupsIv: cfg.encryptedGroupsIv,
        encryptedGroupsPayload: cfg.encryptedGroupsPayload,
        items: items.map((it) => ({
          id: it.id,
          iv: it.iv,
          encryptedPayload: it.encryptedPayload,
          createdAt: it.createdAt,
          updatedAt: it.updatedAt,
        })),
      };
    }),

  changeMasterPassword: authProcedure
    .input(
      z.object({
        oldMasterClientVerifier: z.string().length(64),
        newMasterSalt: z.string().min(8).max(128),
        newWrappedDekByMaster: z.string().min(20),
        newMasterClientVerifier: z.string().length(64),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.oldMasterClientVerifier);

      await prisma.workbenchVaultConfigs.update({
        where: { accountId },
        data: {
          masterSalt: input.newMasterSalt,
          wrappedDekByMaster: input.newWrappedDekByMaster,
          masterVerifierHash: hashClientVerifier(input.newMasterClientVerifier),
          failedAttempts: 0,
          lockedUntil: null,
        },
      });

      return { ok: true };
    }),

  updateAutoLock: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        autoLockMinutes: z.union([z.literal(1), z.literal(5), z.literal(15), z.literal(60)]),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);
      await prisma.workbenchVaultConfigs.update({
        where: { accountId },
        data: { autoLockMinutes: input.autoLockMinutes },
      });
      return { ok: true };
    }),

  saveGroups: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        iv: z.string().min(8).max(64),
        encryptedPayload: z.string().min(8),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);
      await prisma.workbenchVaultConfigs.update({
        where: { accountId },
        data: {
          encryptedGroupsIv: input.iv,
          encryptedGroupsPayload: input.encryptedPayload,
        },
      });
      return { ok: true };
    }),

  batchUpdateItems: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        items: z
          .array(
            z.object({
              id: z.number(),
              iv: z.string().min(8).max(64),
              encryptedPayload: z.string().min(16),
            }),
          )
          .max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);

      if (input.items.length === 0) return { updated: 0 };
      await prisma.$transaction(
        input.items.map((it) =>
          prisma.workbenchVaultItems.updateMany({
            where: { id: it.id, accountId },
            data: {
              iv: it.iv,
              encryptedPayload: it.encryptedPayload,
            },
          }),
        ),
      );
      return { updated: input.items.length };
    }),

  upsertItem: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        id: z.number().optional(),
        iv: z.string().min(8).max(64),
        encryptedPayload: z.string().min(16),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);

      if (input.id) {
        return await prisma.workbenchVaultItems.update({
          where: { id: input.id, accountId },
          data: {
            iv: input.iv,
            encryptedPayload: input.encryptedPayload,
          },
        });
      }

      return await prisma.workbenchVaultItems.create({
        data: {
          accountId,
          iv: input.iv,
          encryptedPayload: input.encryptedPayload,
        },
      });
    }),

  batchImportItems: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        items: z
          .array(
            z.object({
              iv: z.string().min(8).max(64),
              encryptedPayload: z.string().min(16),
            }),
          )
          .max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);

      if (input.items.length === 0) return { imported: 0 };
      await prisma.workbenchVaultItems.createMany({
        data: input.items.map((it) => ({
          accountId,
          iv: it.iv,
          encryptedPayload: it.encryptedPayload,
        })),
      });
      return { imported: input.items.length };
    }),

  deleteItem: authProcedure
    .input(
      z.object({
        masterClientVerifier: z.string().length(64),
        id: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertUnlockedVerifier(accountId, input.masterClientVerifier);
      await prisma.workbenchVaultItems.delete({
        where: { id: input.id, accountId },
      });
      return { ok: true };
    }),
});
