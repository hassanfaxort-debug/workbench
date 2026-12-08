import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import {
  colIndexToLetter,
  computeBillSummary,
  createStarterBillSheetData,
  DEFAULT_BILL_CATEGORIES,
  DEFAULT_BILL_CURRENCIES,
  DEFAULT_BILL_FLOW_TYPES,
  getDefaultBillColumns,
  getDefaultBillViewPrefs,
  insertBillRowSmart,
  isEncryptedSheetData,
  RESERVED_SUMMARY_FLOW_NAMES,
  resolveSheetCurrency,
  sanitizeBillCategories,
  sanitizeBillCurrencies,
  sanitizeBillFlowTypes,
  sanitizeBillViewPrefs,
  type BillCategoryItem,
  type BillColumn,
  type BillCurrencyItem,
  type BillFlowTypeItem,
  type BillRow,
} from '../../shared/workbench/sheetFormula';
import {
  computeFailureState,
  hashClientVerifier,
  verifyClientVerifier,
} from './vaultRouter';

const BILLS_INIT_KEY = 'workbenchBillsInitialized';
const BILL_CATEGORIES_KEY = 'workbenchBillCategories';
const BILL_FLOW_TYPES_KEY = 'workbenchBillFlowTypes';
const BILL_CURRENCIES_KEY = 'workbenchBillCurrencies';
const BILL_LOCK_KEY = 'workbenchBillLock';

interface BillLockConfigRecord {
  enabled: boolean;
  kdfParams: { t: number; m: number; p: number };
  masterSalt: string;
  wrappedDekByMaster: string;
  recoverySalt: string;
  wrappedDekByRecovery: string;
  verifierHash: string;
  autoLockMinutes: number;
  failedAttempts: number;
  lockedUntil: string | null;
}

export const ZBillColumn = z.object({
  id: z.string().min(1).max(80),
  key: z.string().min(1).max(80),
  title: z.string().max(80),
  type: z.enum(['text', 'number', 'currency', 'date', 'flow', 'category']),
  width: z.number().int().min(50).max(600).optional(),
  currencyCode: z.string().max(20).optional(),
});

export const ZBillRow = z.object({
  id: z.string().min(1).max(80),
  cells: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.null()]),
  ),
});

export const ZBillViewPrefs = z.object({
  rowLimit: z.union([
    z.literal(15),
    z.literal(50),
    z.literal(100),
    z.literal(300),
    z.literal(0),
  ]),
  hiddenRowIds: z.array(z.string().max(80)).max(2000),
  hiddenColIds: z.array(z.string().max(80)).max(100),
  hiddenCellKeys: z.array(z.string().max(180)).max(5000),
});

const ZKdfParams = z.object({
  t: z.number().int().min(1).max(10),
  m: z.number().int().min(1024).max(131072),
  p: z.number().int().min(1).max(4),
});

export async function readUserCategories(accountId: number): Promise<BillCategoryItem[]> {
  const row = await prisma.config.findFirst({
    where: { key: BILL_CATEGORIES_KEY, userId: accountId },
  });
  if (!row) {
    const defaults = DEFAULT_BILL_CATEGORIES.map((c) => ({ ...c }));
    await prisma.config.create({
      data: {
        key: BILL_CATEGORIES_KEY,
        userId: accountId,
        config: defaults as any,
      },
    });
    return defaults;
  }
  return sanitizeBillCategories(row.config);
}

async function writeUserCategories(
  accountId: number,
  categories: BillCategoryItem[],
): Promise<BillCategoryItem[]> {
  const sanitized = sanitizeBillCategories(categories);
  const existing = await prisma.config.findFirst({
    where: { key: BILL_CATEGORIES_KEY, userId: accountId },
  });
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: sanitized as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: BILL_CATEGORIES_KEY,
        userId: accountId,
        config: sanitized as any,
      },
    });
  }
  return sanitized;
}

export async function readUserCurrencies(accountId: number): Promise<BillCurrencyItem[]> {
  const row = await prisma.config.findFirst({
    where: { key: BILL_CURRENCIES_KEY, userId: accountId },
  });
  if (!row) {
    const defaults = DEFAULT_BILL_CURRENCIES.map((c) => ({ ...c }));
    await prisma.config.create({
      data: {
        key: BILL_CURRENCIES_KEY,
        userId: accountId,
        config: defaults as any,
      },
    });
    return defaults;
  }
  return sanitizeBillCurrencies(row.config);
}

async function writeUserCurrencies(
  accountId: number,
  currencies: BillCurrencyItem[],
): Promise<BillCurrencyItem[]> {
  const sanitized = sanitizeBillCurrencies(currencies);
  const existing = await prisma.config.findFirst({
    where: { key: BILL_CURRENCIES_KEY, userId: accountId },
  });
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: sanitized as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: BILL_CURRENCIES_KEY,
        userId: accountId,
        config: sanitized as any,
      },
    });
  }
  return sanitized;
}

export async function readUserFlowTypes(accountId: number): Promise<BillFlowTypeItem[]> {
  const row = await prisma.config.findFirst({
    where: { key: BILL_FLOW_TYPES_KEY, userId: accountId },
  });
  if (!row) {
    const defaults = DEFAULT_BILL_FLOW_TYPES.map((f) => ({ ...f }));
    await prisma.config.create({
      data: {
        key: BILL_FLOW_TYPES_KEY,
        userId: accountId,
        config: defaults as any,
      },
    });
    return defaults;
  }
  return sanitizeBillFlowTypes(row.config);
}

async function writeUserFlowTypes(
  accountId: number,
  flowTypes: BillFlowTypeItem[],
): Promise<BillFlowTypeItem[]> {
  const sanitized = sanitizeBillFlowTypes(flowTypes);
  const existing = await prisma.config.findFirst({
    where: { key: BILL_FLOW_TYPES_KEY, userId: accountId },
  });
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: sanitized as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: BILL_FLOW_TYPES_KEY,
        userId: accountId,
        config: sanitized as any,
      },
    });
  }
  return sanitized;
}

export async function readBillLockConfig(
  accountId: number,
): Promise<{ rowId: number | null; cfg: BillLockConfigRecord | null }> {
  const row = await prisma.config.findFirst({
    where: { key: BILL_LOCK_KEY, userId: accountId },
  });
  if (!row || !row.config || typeof row.config !== 'object') {
    return { rowId: row?.id ?? null, cfg: null };
  }
  const obj = row.config as unknown as BillLockConfigRecord;
  if (!obj.enabled) {
    return { rowId: row.id, cfg: null };
  }
  return { rowId: row.id, cfg: obj };
}

async function writeBillLockConfig(
  accountId: number,
  cfg: BillLockConfigRecord | null,
) {
  const existing = await prisma.config.findFirst({
    where: { key: BILL_LOCK_KEY, userId: accountId },
  });
  if (!cfg) {
    if (existing) {
      await prisma.config.delete({ where: { id: existing.id } });
    }
    return;
  }
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: cfg as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: BILL_LOCK_KEY,
        userId: accountId,
        config: cfg as any,
      },
    });
  }
}

export async function assertBillVerifierIfLocked(
  accountId: number,
  clientVerifier?: string,
): Promise<BillLockConfigRecord | null> {
  const { cfg } = await readBillLockConfig(accountId);
  if (!cfg || !cfg.enabled) return null;

  const now = new Date();
  if (cfg.lockedUntil && new Date(cfg.lockedUntil) > now) {
    const mins = Math.max(
      1,
      Math.ceil((new Date(cfg.lockedUntil).getTime() - now.getTime()) / 60000),
    );
    throw new TRPCError({
      code: 'TOO_MANY_REQUESTS',
      message: `账单密码错误次数过多，请等待 ${mins} 分钟后再试`,
    });
  }

  if (!clientVerifier) {
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: '账单已开启密码器保护，请先解锁',
    });
  }

  if (!verifyClientVerifier(clientVerifier, cfg.verifierHash)) {
    const failState = computeFailureState(cfg.failedAttempts || 0, now);
    await writeBillLockConfig(accountId, {
      ...cfg,
      failedAttempts: failState.failedAttempts,
      lockedUntil: failState.lockedUntil
        ? failState.lockedUntil.toISOString()
        : null,
    });
    if (failState.lockedUntil) {
      throw new TRPCError({
        code: 'TOO_MANY_REQUESTS',
        message: '连续 5 次密码错误，账单密码器已暂停解锁 15 分钟',
      });
    }
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: `账单密码错误，还可尝试 ${failState.remainingAttempts} 次`,
    });
  }

  if ((cfg.failedAttempts || 0) > 0 || cfg.lockedUntil) {
    await writeBillLockConfig(accountId, {
      ...cfg,
      failedAttempts: 0,
      lockedUntil: null,
    });
  }

  return cfg;
}

async function ensureInitialBillSheet(accountId: number) {
  const existing = await prisma.workbenchBillSheets.findMany({
    where: { accountId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  if (existing.length > 0) return existing;

  const initFlag = await prisma.config.findFirst({
    where: { key: BILLS_INIT_KEY, userId: accountId },
  });
  if (initFlag) return [];

  const { cfg } = await readBillLockConfig(accountId);
  if (cfg?.enabled) {
    // Do not auto-seed plaintext sheets when user enabled E2E bill lock
    return [];
  }

  const starter = createStarterBillSheetData();
  const created = await prisma.workbenchBillSheets.create({
    data: {
      accountId,
      title: starter.title,
      monthKey: starter.monthKey,
      columns: starter.columns as any,
      rows: starter.rows as any,
      sortOrder: 0,
    },
  });
  await prisma.config.create({
    data: {
      key: BILLS_INIT_KEY,
      userId: accountId,
      config: { initialized: true } as any,
    },
  });
  return [created];
}

function serializeSheet(
  sheet: {
    id: number;
    title: string;
    monthKey: string | null;
    columns: unknown;
    rows: unknown;
    viewPrefs?: unknown;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
  },
  customFlowTypes?: BillFlowTypeItem[],
  forceRedactIfLocked = false,
) {
  const columns = Array.isArray(sheet.columns)
    ? (sheet.columns as BillColumn[])
    : getDefaultBillColumns();
  const rows = Array.isArray(sheet.rows) ? (sheet.rows as BillRow[]) : [];
  const viewPrefs = sanitizeBillViewPrefs(sheet.viewPrefs);
  const isEncrypted = isEncryptedSheetData(columns, rows);

  if (isEncrypted || forceRedactIfLocked) {
    return {
      id: sheet.id,
      title: isEncrypted ? '🔒 已加密账单' : '🔒 已锁定',
      monthKey: null,
      columns: isEncrypted ? columns : [],
      rows: isEncrypted ? rows : [],
      viewPrefs: getDefaultBillViewPrefs(),
      sortOrder: sheet.sortOrder,
      createdAt: sheet.createdAt,
      updatedAt: sheet.updatedAt,
      isEncrypted: true,
      summary: null,
    };
  }

  const summary = computeBillSummary(columns, rows, undefined, customFlowTypes);
  return {
    id: sheet.id,
    title: sheet.title,
    monthKey: sheet.monthKey,
    columns,
    rows,
    viewPrefs,
    sortOrder: sheet.sortOrder,
    createdAt: sheet.createdAt,
    updatedAt: sheet.updatedAt,
    isEncrypted: false,
    summary,
  };
}

export const workbenchBillRouter = router({
  lockStatus: authProcedure.query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const { cfg } = await readBillLockConfig(accountId);
    if (!cfg || !cfg.enabled) {
      return {
        enabled: false,
        meta: null,
        autoLockMinutes: 5,
        failedAttempts: 0,
        lockedUntil: null,
      };
    }
    return {
      enabled: true,
      meta: {
        kdfParams: cfg.kdfParams,
        masterSalt: cfg.masterSalt,
        wrappedDekByMaster: cfg.wrappedDekByMaster,
        recoverySalt: cfg.recoverySalt,
        wrappedDekByRecovery: cfg.wrappedDekByRecovery,
      },
      autoLockMinutes: cfg.autoLockMinutes ?? 5,
      failedAttempts: cfg.failedAttempts ?? 0,
      lockedUntil: cfg.lockedUntil ?? null,
    };
  }),

  enableLock: authProcedure
    .input(
      z.object({
        kdfParams: ZKdfParams,
        masterSalt: z.string().min(8),
        wrappedDekByMaster: z.string().min(16),
        recoverySalt: z.string().min(8),
        wrappedDekByRecovery: z.string().min(16),
        masterClientVerifier: z.string().length(64),
        autoLockMinutes: z.number().int().min(0).max(120).default(5),
        encryptedSheets: z.array(
          z.object({
            id: z.number().int().positive(),
            title: z.string().min(1).max(80),
            columns: z.array(ZBillColumn).min(1),
            rows: z.array(ZBillRow).min(1),
          }),
        ),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const { cfg } = await readBillLockConfig(accountId);
      if (cfg?.enabled) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: '账单密码器已开启',
        });
      }

      for (const item of input.encryptedSheets) {
        if (!isEncryptedSheetData(item.columns, item.rows)) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: '账单密文格式无效',
          });
        }
      }

      const verifierHash = hashClientVerifier(input.masterClientVerifier);

      await prisma.$transaction(async (tx) => {
        for (const item of input.encryptedSheets) {
          await tx.workbenchBillSheets.updateMany({
            where: { id: item.id, accountId },
            data: {
              title: item.title,
              monthKey: null,
              columns: item.columns as any,
              rows: item.rows as any,
            },
          });
        }
      });

      await writeBillLockConfig(accountId, {
        enabled: true,
        kdfParams: input.kdfParams,
        masterSalt: input.masterSalt,
        wrappedDekByMaster: input.wrappedDekByMaster,
        recoverySalt: input.recoverySalt,
        wrappedDekByRecovery: input.wrappedDekByRecovery,
        verifierHash,
        autoLockMinutes: input.autoLockMinutes,
        failedAttempts: 0,
        lockedUntil: null,
      });

      return { ok: true, autoLockMinutes: input.autoLockMinutes };
    }),

  unlock: authProcedure
    .input(z.object({ clientVerifier: z.string().length(64) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await assertBillVerifierIfLocked(
        accountId,
        input.clientVerifier,
      );
      const sheets = await prisma.workbenchBillSheets.findMany({
        where: { accountId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });
      return {
        ok: true,
        autoLockMinutes: cfg?.autoLockMinutes ?? 5,
        sheets: sheets.map((s) => serializeSheet(s)),
      };
    }),

  setAutoLockMinutes: authProcedure
    .input(
      z.object({
        clientVerifier: z.string().length(64),
        autoLockMinutes: z.number().int().min(0).max(120),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await assertBillVerifierIfLocked(
        accountId,
        input.clientVerifier,
      );
      if (!cfg) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '未开启账单密码器' });
      }
      await writeBillLockConfig(accountId, {
        ...cfg,
        autoLockMinutes: input.autoLockMinutes,
      });
      return { ok: true, autoLockMinutes: input.autoLockMinutes };
    }),

  changeLockPassword: authProcedure
    .input(
      z.object({
        oldVerifier: z.string().length(64),
        newVerifier: z.string().length(64),
        newMasterSalt: z.string().min(8),
        newWrappedDekByMaster: z.string().min(16),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const cfg = await assertBillVerifierIfLocked(accountId, input.oldVerifier);
      if (!cfg) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '未开启账单密码器' });
      }
      await writeBillLockConfig(accountId, {
        ...cfg,
        masterSalt: input.newMasterSalt,
        wrappedDekByMaster: input.newWrappedDekByMaster,
        verifierHash: hashClientVerifier(input.newVerifier),
        failedAttempts: 0,
        lockedUntil: null,
      });
      return { ok: true };
    }),

  resetLockWithRecovery: authProcedure
    .input(
      z.object({
        newVerifier: z.string().length(64),
        newMasterSalt: z.string().min(8),
        newWrappedDekByMaster: z.string().min(16),
        kdfParams: ZKdfParams.optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const { cfg } = await readBillLockConfig(accountId);
      if (!cfg || !cfg.enabled) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '未开启账单密码器' });
      }
      await writeBillLockConfig(accountId, {
        ...cfg,
        ...(input.kdfParams ? { kdfParams: input.kdfParams } : {}),
        masterSalt: input.newMasterSalt,
        wrappedDekByMaster: input.newWrappedDekByMaster,
        verifierHash: hashClientVerifier(input.newVerifier),
        failedAttempts: 0,
        lockedUntil: null,
      });
      return { ok: true };
    }),

  disableLock: authProcedure
    .input(
      z.object({
        clientVerifier: z.string().length(64),
        decryptedSheets: z.array(
          z.object({
            id: z.number().int().positive(),
            title: z.string().trim().min(1).max(80),
            monthKey: z.string().trim().max(20).nullable().optional(),
            columns: z.array(ZBillColumn).min(1).max(50),
            rows: z.array(ZBillRow).max(2000),
          }),
        ),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertBillVerifierIfLocked(accountId, input.clientVerifier);
      await prisma.$transaction(async (tx) => {
        for (const item of input.decryptedSheets) {
          await tx.workbenchBillSheets.updateMany({
            where: { id: item.id, accountId },
            data: {
              title: item.title,
              monthKey: item.monthKey ?? null,
              columns: item.columns as any,
              rows: item.rows as any,
            },
          });
        }
      });
      await writeBillLockConfig(accountId, null);
      return { ok: true };
    }),

  listSheets: authProcedure
    .input(z.object({ clientVerifier: z.string().length(64).optional() }).optional())
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const { cfg } = await readBillLockConfig(accountId);
      const sheets = await ensureInitialBillSheet(accountId);

      if (cfg?.enabled) {
        // When password lock is active, require verifier to receive encrypted blobs cleanly,
        // or return redacted metadata only so nothing leaks.
        const hasValid =
          input?.clientVerifier &&
          verifyClientVerifier(input.clientVerifier, cfg.verifierHash);
        if (!hasValid) {
          return sheets.map((s) => serializeSheet(s, undefined, true));
        }
        return sheets.map((s) => serializeSheet(s));
      }

      const flowTypes = await readUserFlowTypes(accountId);
      return sheets.map((s) => serializeSheet(s, flowTypes));
    }),

  getSheet: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertBillVerifierIfLocked(accountId, input.clientVerifier);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.id, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      const flowTypes = await readUserFlowTypes(accountId);
      return serializeSheet(sheet, flowTypes);
    }),

  createSheet: authProcedure
    .input(
      z.object({
        title: z.string().trim().min(1).max(80),
        monthKey: z.string().trim().max(20).optional(),
        fromTemplate: z.boolean().default(true),
        columns: z.array(ZBillColumn).max(50).optional(),
        rows: z.array(ZBillRow).max(2000).optional(),
        viewPrefs: ZBillViewPrefs.optional(),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const lockCfg = await assertBillVerifierIfLocked(
        accountId,
        input.clientVerifier,
      );
      if (lockCfg?.enabled && !isEncryptedSheetData(input.columns, input.rows)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '密码器已启用，新增账单表必须使用客户端加密保存',
        });
      }

      const count = await prisma.workbenchBillSheets.count({
        where: { accountId },
      });
      const starter = createStarterBillSheetData(input.monthKey);
      const columns = input.columns?.length
        ? input.columns
        : starter.columns;
      const rows = input.rows
        ? input.rows
        : input.fromTemplate
          ? starter.rows
          : Array.from({ length: 5 }, (_, idx) => ({
              id: `row_${Date.now()}_${idx}`,
              cells: Object.fromEntries(columns.map((c) => [c.key, ''])),
            }));

      const created = await prisma.workbenchBillSheets.create({
        data: {
          accountId,
          title: input.title,
          monthKey: input.monthKey ?? starter.monthKey,
          columns: columns as any,
          rows: rows as any,
          viewPrefs: (input.viewPrefs ?? getDefaultBillViewPrefs()) as any,
          sortOrder: count,
        },
      });

      const initFlag = await prisma.config.findFirst({
        where: { key: BILLS_INIT_KEY, userId: accountId },
      });
      if (!initFlag) {
        await prisma.config.create({
          data: {
            key: BILLS_INIT_KEY,
            userId: accountId,
            config: { initialized: true } as any,
          },
        });
      }
      const flowTypes = await readUserFlowTypes(accountId);
      return serializeSheet(created, flowTypes);
    }),

  renameSheet: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        title: z.string().trim().min(1).max(80),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const lockCfg = await assertBillVerifierIfLocked(
        accountId,
        input.clientVerifier,
      );
      if (lockCfg?.enabled) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '加密状态下请通过加密保存接口修改表名',
        });
      }
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.id, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      const updated = await prisma.workbenchBillSheets.update({
        where: { id: sheet.id },
        data: { title: input.title },
      });
      const flowTypes = await readUserFlowTypes(accountId);
      return serializeSheet(updated, flowTypes);
    }),

  saveSheetData: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        title: z.string().trim().min(1).max(80).optional(),
        columns: z.array(ZBillColumn).min(1).max(50),
        rows: z.array(ZBillRow).max(2000),
        viewPrefs: ZBillViewPrefs.optional(),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const lockCfg = await assertBillVerifierIfLocked(
        accountId,
        input.clientVerifier,
      );
      if (lockCfg?.enabled && !isEncryptedSheetData(input.columns, input.rows)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '密码器已启用，禁止写入未加密账单数据',
        });
      }
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.id, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      const nextViewPrefs = input.viewPrefs
        ? sanitizeBillViewPrefs(input.viewPrefs)
        : undefined;
      const updated = await prisma.workbenchBillSheets.update({
        where: { id: sheet.id },
        data: {
          ...(input.title ? { title: input.title } : {}),
          columns: input.columns as any,
          rows: input.rows as any,
          ...(nextViewPrefs ? { viewPrefs: nextViewPrefs as any } : {}),
        },
      });

      // Keep active share snapshot synchronized when sheet is stored in plaintext
      if (!isEncryptedSheetData(input.columns, input.rows)) {
        const share = await prisma.workbenchBillShares.findFirst({
          where: { sheetId: sheet.id, accountId, isActive: true },
        });
        if (share) {
          const currencies = await readUserCurrencies(accountId);
          const cur = resolveSheetCurrency(
            input.columns as BillColumn[],
            currencies,
            share.currencyCode,
          );
          const nextRev = share.revision + 1;
          await prisma.workbenchBillShares.update({
            where: { id: share.id },
            data: {
              title: input.title ?? updated.title,
              columns: input.columns as any,
              rows: input.rows as any,
              ...(nextViewPrefs ? { viewPrefs: nextViewPrefs as any } : {}),
              currencyCode: cur.code,
              revision: nextRev,
              ownerSyncedRev: nextRev,
            },
          });
        }
      }

      const flowTypes = await readUserFlowTypes(accountId);
      return serializeSheet(updated, flowTypes);
    }),

  appendQuickEntry: authProcedure
    .input(
      z.object({
        sheetId: z.number().int().positive().optional(),
        date: z.string().trim().max(30).optional(),
        flow: z.string().trim().min(1).max(20),
        category: z.string().trim().max(40).default('其他'),
        item: z.string().trim().min(1).max(120),
        unitPrice: z.number().finite().nonnegative().optional(),
        qty: z.number().finite().positive().optional(),
        amount: z.number().finite().optional(),
        note: z.string().trim().max(200).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const { cfg } = await readBillLockConfig(accountId);
      if (cfg?.enabled) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: '账单已开启密码器加密，请解锁后由客户端加密入账',
        });
      }

      let sheet = input.sheetId
        ? await prisma.workbenchBillSheets.findFirst({
            where: { id: input.sheetId, accountId },
          })
        : null;
      if (!sheet) {
        const sheets = await ensureInitialBillSheet(accountId);
        sheet = sheets[0] ?? null;
      }
      if (!sheet) {
        const starter = createStarterBillSheetData();
        sheet = await prisma.workbenchBillSheets.create({
          data: {
            accountId,
            title: starter.title,
            monthKey: starter.monthKey,
            columns: starter.columns as any,
            rows: [] as any,
            sortOrder: 0,
          },
        });
      }

      const columns = Array.isArray(sheet.columns)
        ? (sheet.columns as BillColumn[])
        : getDefaultBillColumns();
      const rows = Array.isArray(sheet.rows) ? (sheet.rows as BillRow[]) : [];

      const todayStr =
        input.date || new Date().toISOString().slice(0, 10);
      const unitColIdx = columns.findIndex(
        (c) => c.key === 'unitPrice' || c.title === '单价',
      );
      const qtyColIdx = columns.findIndex(
        (c) => c.key === 'qty' || c.title === '数量',
      );

      let amountCell: string = '';
      let unitVal: string = '';
      let qtyVal: string = '';

      if (
        input.unitPrice !== undefined &&
        unitColIdx >= 0 &&
        qtyColIdx >= 0
      ) {
        const q = input.qty ?? 1;
        unitVal = String(input.unitPrice);
        qtyVal = String(q);
        amountCell = `=${colIndexToLetter(unitColIdx)}{ROW}*${colIndexToLetter(qtyColIdx)}{ROW}`;
      } else if (input.amount !== undefined) {
        amountCell = String(input.amount);
        unitVal = String(input.amount);
        qtyVal = '1';
      } else {
        amountCell = '0';
      }

      const newRow: BillRow = {
        id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        cells: {
          date: todayStr,
          flow: input.flow,
          category: input.category,
          item: input.item,
          unitPrice: unitVal,
          qty: qtyVal,
          amount: amountCell,
          note: input.note ?? '',
        },
      };

      const nextRows = insertBillRowSmart(columns, rows, newRow);
      const updated = await prisma.workbenchBillSheets.update({
        where: { id: sheet.id },
        data: { rows: nextRows as any },
      });
      const flowTypes = await readUserFlowTypes(accountId);
      return serializeSheet(updated, flowTypes);
    }),

  deleteSheet: authProcedure
    .input(
      z.object({
        id: z.number().int().positive(),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertBillVerifierIfLocked(accountId, input.clientVerifier);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.id, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      await prisma.workbenchBillSheets.delete({ where: { id: sheet.id } });
      return { ok: true, id: sheet.id };
    }),

  summary: authProcedure.query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const { cfg } = await readBillLockConfig(accountId);
    const sheets = await ensureInitialBillSheet(accountId);

    if (cfg?.enabled || (sheets[0] && isEncryptedSheetData(sheets[0].columns, sheets[0].rows))) {
      return {
        lockEnabled: true,
        locked: true,
        sheetId: null,
        title: '🔒 已加密账单',
        monthKey: null,
        totalIncome: 0,
        totalExpense: 0,
        netBalance: 0,
        entryCount: 0,
        byFlowType: {},
        recentEntries: [],
        sheetCount: sheets.length,
      };
    }

    const primary = sheets[0];
    if (!primary) {
      return {
        lockEnabled: false,
        locked: false,
        sheetId: null,
        title: '暂无账单',
        monthKey: null,
        totalIncome: 0,
        totalExpense: 0,
        netBalance: 0,
        entryCount: 0,
        byFlowType: {},
        recentEntries: [],
        sheetCount: 0,
      };
    }
    const flowTypes = await readUserFlowTypes(accountId);
    const serialized = serializeSheet(primary, flowTypes);
    const currencyCode =
      serialized.columns.find(
        (c) => (c.type === 'currency' || c.key === 'amount') && c.currencyCode,
      )?.currencyCode ?? 'CNY';
    return {
      lockEnabled: false,
      locked: false,
      sheetId: serialized.id,
      title: serialized.title,
      monthKey: serialized.monthKey,
      currencyCode,
      ...(serialized.summary ?? {
        totalIncome: 0,
        totalExpense: 0,
        netBalance: 0,
        entryCount: 0,
        byFlowType: {},
        recentEntries: [],
      }),
      sheetCount: sheets.length,
    };
  }),

  listFlowTypes: authProcedure.query(async ({ ctx }) => {
    return await readUserFlowTypes(Number(ctx.id));
  }),

  createFlowType: authProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, '交易类型名称不能为空').max(20),
        effect: z.enum(['outflow', 'inflow', 'neutral']).default('outflow'),
        color: z
          .enum(['rose', 'emerald', 'amber', 'blue', 'violet', 'slate'])
          .default('violet'),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      if (RESERVED_SUMMARY_FLOW_NAMES.has(input.name)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `「${input.name}」为系统公式统计保留字，请更换其他名称`,
        });
      }
      const accountId = Number(ctx.id);
      const current = await readUserFlowTypes(accountId);
      if (current.some((f) => f.name === input.name)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `交易类型「${input.name}」已存在`,
        });
      }
      const next: BillFlowTypeItem[] = [
        ...current,
        {
          id: `flow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: input.name,
          effect: input.effect,
          color: input.color,
        },
      ];
      return await writeUserFlowTypes(accountId, next);
    }),

  updateFlowType: authProcedure
    .input(
      z.object({
        id: z.string().min(1).max(80),
        name: z.string().trim().min(1, '交易类型名称不能为空').max(20),
        effect: z.enum(['outflow', 'inflow', 'neutral']),
        color: z.enum(['rose', 'emerald', 'amber', 'blue', 'violet', 'slate']),
        syncExistingRows: z.boolean().default(true),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      if (RESERVED_SUMMARY_FLOW_NAMES.has(input.name)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `「${input.name}」为系统公式统计保留字，请更换其他名称`,
        });
      }
      const accountId = Number(ctx.id);
      const current = await readUserFlowTypes(accountId);
      const target = current.find((f) => f.id === input.id);
      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '交易类型不存在' });
      }
      if (current.some((f) => f.id !== input.id && f.name === input.name)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `交易类型「${input.name}」已存在`,
        });
      }

      const oldName = target.name;
      const nextList = current.map((f) =>
        f.id === input.id
          ? { ...f, name: input.name, effect: input.effect, color: input.color }
          : f,
      );
      const flowTypes = await writeUserFlowTypes(accountId, nextList);

      let updatedRowsCount = 0;
      if (input.syncExistingRows && oldName !== input.name) {
        const sheets = await prisma.workbenchBillSheets.findMany({
          where: { accountId },
        });
        for (const sheet of sheets) {
          const cols = Array.isArray(sheet.columns)
            ? (sheet.columns as BillColumn[])
            : [];
          const rows = Array.isArray(sheet.rows)
            ? (sheet.rows as BillRow[])
            : [];
          if (isEncryptedSheetData(cols, rows)) continue;

          const flowKeys = cols
            .filter((c) => c.type === 'flow' || c.key === 'flow')
            .map((c) => c.key);
          if (flowKeys.length === 0) continue;

          let sheetChanged = false;
          const nextRows = rows.map((row) => {
            let rowChanged = false;
            const nextCells = { ...row.cells };
            for (const key of flowKeys) {
              const rawVal = nextCells[key];
              if (typeof rawVal === 'string' && rawVal.trim() === oldName) {
                nextCells[key] = input.name;
                rowChanged = true;
              }
            }
            if (rowChanged) {
              sheetChanged = true;
              updatedRowsCount++;
              return { ...row, cells: nextCells };
            }
            return row;
          });

          if (sheetChanged) {
            await prisma.workbenchBillSheets.update({
              where: { id: sheet.id },
              data: { rows: nextRows as any },
            });
          }
        }
      }

      return { flowTypes, updatedRowsCount };
    }),

  deleteFlowType: authProcedure
    .input(z.object({ id: z.string().min(1).max(80) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserFlowTypes(accountId);
      if (current.length <= 1) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '至少保留一个交易类型',
        });
      }
      const next = current.filter((f) => f.id !== input.id);
      return await writeUserFlowTypes(accountId, next);
    }),

  resetFlowTypes: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    return await writeUserFlowTypes(
      accountId,
      DEFAULT_BILL_FLOW_TYPES.map((f) => ({ ...f })),
    );
  }),

  listCategories: authProcedure.query(async ({ ctx }) => {
    return await readUserCategories(Number(ctx.id));
  }),

  createCategory: authProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, '类型名称不能为空').max(30),
        flow: z.string().trim().min(1).max(20).default('支出'),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCategories(accountId);
      if (current.some((c) => c.name === input.name)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `类型「${input.name}」已存在`,
        });
      }
      const next: BillCategoryItem[] = [
        ...current,
        {
          id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: input.name,
          flow: input.flow,
        },
      ];
      return await writeUserCategories(accountId, next);
    }),

  updateCategory: authProcedure
    .input(
      z.object({
        id: z.string().min(1).max(80),
        name: z.string().trim().min(1, '类型名称不能为空').max(30),
        flow: z.string().trim().min(1).max(20),
        syncExistingRows: z.boolean().default(true),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCategories(accountId);
      const target = current.find((c) => c.id === input.id);
      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单类型不存在' });
      }
      if (current.some((c) => c.id !== input.id && c.name === input.name)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `类型「${input.name}」已存在`,
        });
      }

      const oldName = target.name;
      const nextList = current.map((c) =>
        c.id === input.id ? { ...c, name: input.name, flow: input.flow } : c,
      );
      const categories = await writeUserCategories(accountId, nextList);

      let updatedRowsCount = 0;
      if (input.syncExistingRows && oldName !== input.name) {
        const sheets = await prisma.workbenchBillSheets.findMany({
          where: { accountId },
        });
        for (const sheet of sheets) {
          const cols = Array.isArray(sheet.columns)
            ? (sheet.columns as BillColumn[])
            : [];
          const rows = Array.isArray(sheet.rows)
            ? (sheet.rows as BillRow[])
            : [];
          if (isEncryptedSheetData(cols, rows)) continue;

          const catKeys = cols
            .filter((c) => c.type === 'category' || c.key === 'category')
            .map((c) => c.key);
          if (catKeys.length === 0) continue;

          let sheetChanged = false;
          const nextRows = rows.map((row) => {
            let rowChanged = false;
            const nextCells = { ...row.cells };
            for (const key of catKeys) {
              const rawVal = nextCells[key];
              if (typeof rawVal === 'string' && rawVal.trim() === oldName) {
                nextCells[key] = input.name;
                rowChanged = true;
              }
            }
            if (rowChanged) {
              sheetChanged = true;
              updatedRowsCount++;
              return { ...row, cells: nextCells };
            }
            return row;
          });

          if (sheetChanged) {
            await prisma.workbenchBillSheets.update({
              where: { id: sheet.id },
              data: { rows: nextRows as any },
            });
          }
        }
      }

      return { categories, updatedRowsCount };
    }),

  deleteCategory: authProcedure
    .input(z.object({ id: z.string().min(1).max(80) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCategories(accountId);
      if (current.length <= 1) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '至少保留一个账单类型',
        });
      }
      const next = current.filter((c) => c.id !== input.id);
      return await writeUserCategories(accountId, next);
    }),

  resetCategories: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    return await writeUserCategories(
      accountId,
      DEFAULT_BILL_CATEGORIES.map((c) => ({ ...c })),
    );
  }),

  listCurrencies: authProcedure.query(async ({ ctx }) => {
    return await readUserCurrencies(Number(ctx.id));
  }),

  createCurrency: authProcedure
    .input(
      z.object({
        code: z.string().trim().min(1, '币种代码不能为空').max(16),
        symbol: z.string().trim().min(1, '货币符号不能为空').max(10),
        name: z.string().trim().min(1, '货币名称不能为空').max(30),
        position: z.enum(['prefix', 'suffix']).default('prefix'),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCurrencies(accountId);
      const upperCode = input.code.toUpperCase();
      if (current.some((c) => c.code === upperCode)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `货币「${upperCode}」已存在`,
        });
      }
      const next: BillCurrencyItem[] = [
        ...current,
        {
          id: `cur_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          code: upperCode,
          symbol: input.symbol,
          name: input.name,
          position: input.position,
        },
      ];
      return await writeUserCurrencies(accountId, next);
    }),

  updateCurrency: authProcedure
    .input(
      z.object({
        id: z.string().min(1).max(80),
        code: z.string().trim().min(1, '币种代码不能为空').max(16),
        symbol: z.string().trim().min(1, '货币符号不能为空').max(10),
        name: z.string().trim().min(1, '货币名称不能为空').max(30),
        position: z.enum(['prefix', 'suffix']),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCurrencies(accountId);
      const target = current.find((c) => c.id === input.id);
      if (!target) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '货币类型不存在' });
      }
      const upperCode = input.code.toUpperCase();
      if (current.some((c) => c.id !== input.id && c.code === upperCode)) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: `货币代码「${upperCode}」已存在`,
        });
      }
      const next = current.map((c) =>
        c.id === input.id
          ? {
              ...c,
              code: upperCode,
              symbol: input.symbol,
              name: input.name,
              position: input.position,
            }
          : c,
      );
      return await writeUserCurrencies(accountId, next);
    }),

  deleteCurrency: authProcedure
    .input(z.object({ id: z.string().min(1).max(80) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserCurrencies(accountId);
      if (current.length <= 1) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '至少保留一种货币类型',
        });
      }
      const next = current.filter((c) => c.id !== input.id);
      return await writeUserCurrencies(accountId, next);
    }),

  resetCurrencies: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    return await writeUserCurrencies(
      accountId,
      DEFAULT_BILL_CURRENCIES.map((c) => ({ ...c })),
    );
  }),
});
