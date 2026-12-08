import crypto from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, publicProcedure, router } from '../middleware';
import {
  computeBillSummary,
  computeSheetDiffSummary,
  evaluateSheet,
  isEncryptedSheetData,
  makeHiddenCellKey,
  resolveSheetCurrency,
  sanitizeBillViewPrefs,
  type BillColumn,
  type BillRow,
  type BillViewPrefs,
} from '../../shared/workbench/sheetFormula';
import {
  assertBillVerifierIfLocked,
  readBillLockConfig,
  readUserCategories,
  readUserCurrencies,
  readUserFlowTypes,
  ZBillColumn,
  ZBillRow,
  ZBillViewPrefs,
} from './billRouter';

const ZShareMode = z.enum(['view', 'approval', 'edit']);

function redactShareForViewOnly(
  columns: BillColumn[],
  rows: BillRow[],
  viewPrefs: BillViewPrefs,
): { columns: BillColumn[]; rows: BillRow[] } {
  const hiddenRowSet = new Set(viewPrefs.hiddenRowIds);
  const hiddenColSet = new Set(viewPrefs.hiddenColIds);
  const hiddenCellSet = new Set(viewPrefs.hiddenCellKeys);

  // Evaluate formulas before redacting hidden rows/cols/cells so visible summary formulas stay accurate
  const evalAll = evaluateSheet(columns, rows);

  const visibleColumns = columns.filter((c) => !hiddenColSet.has(c.id));
  const finalColumns =
    visibleColumns.length > 0 ? visibleColumns : columns.slice(0, 1);

  const visibleRows = rows
    .filter((r) => !hiddenRowSet.has(r.id))
    .map((row) => {
      const origRowIdx = rows.findIndex((x) => x.id === row.id);
      const nextCells: Record<string, string | number | null> = {};
      for (const col of finalColumns) {
        const origColIdx = columns.findIndex((x) => x.id === col.id);
        const key = makeHiddenCellKey(row.id, col.key);
        if (hiddenCellSet.has(key)) {
          nextCells[col.key] = '已隐藏';
        } else {
          const evalCell =
            origRowIdx >= 0 && origColIdx >= 0
              ? evalAll.matrix[origRowIdx]?.[origColIdx]
              : undefined;
          // If formula depends on a hidden row/column that got removed from array indices,
          // preserve the pre-computed numeric/string result instead of broken coordinates!
          const raw = row.cells?.[col.key];
          if (
            typeof raw === 'string' &&
            raw.trim().startsWith('=') &&
            (hiddenRowSet.size > 0 || hiddenColSet.size > 0)
          ) {
            nextCells[col.key] =
              evalCell && !evalCell.error
                ? (evalCell.numValue ?? evalCell.display)
                : evalCell?.display ?? raw;
          } else {
            nextCells[col.key] = raw ?? '';
          }
        }
      }
      return { id: row.id, cells: nextCells };
    });

  return { columns: finalColumns, rows: visibleRows };
}

export const workbenchBillShareRouter = router({
  listShareSummaries: authProcedure.query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const shares = await prisma.workbenchBillShares.findMany({
      where: { accountId },
      include: {
        requests: {
          where: { status: 'pending' },
          select: { id: true },
        },
      },
    });
    return shares.map((s) => ({
      sheetId: s.sheetId,
      isActive: s.isActive,
      mode: s.mode,
      shareToken: s.shareToken,
      revision: s.revision,
      ownerSyncedRev: s.ownerSyncedRev,
      hasUnsyncedUpdates: s.revision > s.ownerSyncedRev,
      pendingCount: s.requests.length,
    }));
  }),

  getShareConfig: authProcedure
    .input(z.object({ sheetId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.sheetId, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      const share = await prisma.workbenchBillShares.findFirst({
        where: { sheetId: sheet.id, accountId },
        include: {
          requests: {
            orderBy: [{ createdAt: 'desc' }],
            take: 30,
          },
        },
      });
      if (!share) {
        return { exists: false as const };
      }
      return {
        exists: true as const,
        id: share.id,
        sheetId: share.sheetId,
        shareToken: share.shareToken,
        isActive: share.isActive,
        mode: share.mode as 'view' | 'approval' | 'edit',
        revision: share.revision,
        ownerSyncedRev: share.ownerSyncedRev,
        hasUnsyncedUpdates: share.revision > share.ownerSyncedRev,
        requests: share.requests,
      };
    }),

  upsertShare: authProcedure
    .input(
      z.object({
        sheetId: z.number().int().positive(),
        isActive: z.boolean().default(true),
        mode: ZShareMode.default('view'),
        title: z.string().trim().min(1).max(80),
        columns: z.array(ZBillColumn).min(1).max(50),
        rows: z.array(ZBillRow).max(2000),
        viewPrefs: ZBillViewPrefs.optional(),
        currencyCode: z.string().trim().max(20).default('CNY'),
        regenerateToken: z.boolean().optional(),
        clientVerifier: z.string().length(64).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await assertBillVerifierIfLocked(accountId, input.clientVerifier);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: input.sheetId, accountId },
      });
      if (!sheet) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '账单表不存在' });
      }
      if (isEncryptedSheetData(input.columns, input.rows)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '请传入已解密的账单内容生成分享快照',
        });
      }

      const viewPrefs = sanitizeBillViewPrefs(input.viewPrefs);
      const existing = await prisma.workbenchBillShares.findFirst({
        where: { sheetId: sheet.id, accountId },
      });

      const nextToken =
        !existing || input.regenerateToken
          ? crypto.randomBytes(18).toString('base64url')
          : existing.shareToken;

      const saved = existing
        ? await prisma.workbenchBillShares.update({
            where: { id: existing.id },
            data: {
              shareToken: nextToken,
              isActive: input.isActive,
              mode: input.mode,
              title: input.title,
              columns: input.columns as any,
              rows: input.rows as any,
              viewPrefs: viewPrefs as any,
              currencyCode: input.currencyCode,
              revision: existing.revision + 1,
              ownerSyncedRev: existing.revision + 1,
            },
            include: {
              requests: { orderBy: [{ createdAt: 'desc' }], take: 30 },
            },
          })
        : await prisma.workbenchBillShares.create({
            data: {
              sheetId: sheet.id,
              accountId,
              shareToken: nextToken,
              isActive: input.isActive,
              mode: input.mode,
              title: input.title,
              columns: input.columns as any,
              rows: input.rows as any,
              viewPrefs: viewPrefs as any,
              currencyCode: input.currencyCode,
              revision: 1,
              ownerSyncedRev: 1,
            },
            include: {
              requests: { orderBy: [{ createdAt: 'desc' }], take: 30 },
            },
          });

      return {
        exists: true as const,
        id: saved.id,
        sheetId: saved.sheetId,
        shareToken: saved.shareToken,
        isActive: saved.isActive,
        mode: saved.mode as 'view' | 'approval' | 'edit',
        revision: saved.revision,
        ownerSyncedRev: saved.ownerSyncedRev,
        hasUnsyncedUpdates: false,
        requests: saved.requests,
      };
    }),

  syncOwnerToShare: authProcedure
    .input(
      z.object({
        sheetId: z.number().int().positive(),
        title: z.string().trim().min(1).max(80),
        columns: z.array(ZBillColumn).min(1).max(50),
        rows: z.array(ZBillRow).max(2000),
        viewPrefs: ZBillViewPrefs.optional(),
        currencyCode: z.string().trim().max(20).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const share = await prisma.workbenchBillShares.findFirst({
        where: { sheetId: input.sheetId, accountId, isActive: true },
      });
      if (!share) return { synced: false };
      if (isEncryptedSheetData(input.columns, input.rows)) {
        return { synced: false };
      }
      const nextRev = share.revision + 1;
      await prisma.workbenchBillShares.update({
        where: { id: share.id },
        data: {
          title: input.title,
          columns: input.columns as any,
          rows: input.rows as any,
          ...(input.viewPrefs
            ? { viewPrefs: sanitizeBillViewPrefs(input.viewPrefs) as any }
            : {}),
          ...(input.currencyCode ? { currencyCode: input.currencyCode } : {}),
          revision: nextRev,
          ownerSyncedRev: nextRev,
        },
      });
      return { synced: true, revision: nextRev };
    }),

  pullShareSnapshot: authProcedure
    .input(z.object({ sheetId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const share = await prisma.workbenchBillShares.findFirst({
        where: { sheetId: input.sheetId, accountId },
      });
      if (!share) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '未找到共享记录' });
      }
      await prisma.workbenchBillShares.update({
        where: { id: share.id },
        data: { ownerSyncedRev: share.revision },
      });
      return {
        sheetId: share.sheetId,
        title: share.title,
        columns: share.columns as unknown as BillColumn[],
        rows: share.rows as unknown as BillRow[],
        viewPrefs: sanitizeBillViewPrefs(share.viewPrefs),
        currencyCode: share.currencyCode,
        revision: share.revision,
      };
    }),

  reviewRequest: authProcedure
    .input(
      z.object({
        requestId: z.number().int().positive(),
        decision: z.enum(['approve', 'reject']),
        reviewNote: z.string().trim().max(200).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const req = await prisma.workbenchBillShareRequests.findFirst({
        where: { id: input.requestId },
        include: { share: true },
      });
      if (!req || req.share.accountId !== accountId) {
        throw new TRPCError({ code: 'NOT_FOUND', message: '审批申请不存在' });
      }
      if (req.status !== 'pending') {
        throw new TRPCError({ code: 'BAD_REQUEST', message: '该申请已处理' });
      }

      if (input.decision === 'reject') {
        await prisma.workbenchBillShareRequests.update({
          where: { id: req.id },
          data: {
            status: 'rejected',
            reviewNote: input.reviewNote ?? '',
            reviewedAt: new Date(),
          },
        });
        return {
          decision: 'reject' as const,
          requiresClientEncryptSync: false,
          approvedSnapshot: null,
        };
      }

      // Approve: merge proposed title/columns/rows onto active share
      const nextRev = req.share.revision + 1;
      const { cfg } = await readBillLockConfig(accountId);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: req.share.sheetId, accountId },
      });
      const ownerIsEncrypted =
        Boolean(cfg?.enabled) ||
        (sheet ? isEncryptedSheetData(sheet.columns, sheet.rows) : false);

      await prisma.$transaction(async (tx) => {
        await tx.workbenchBillShares.update({
          where: { id: req.share.id },
          data: {
            title: req.proposedTitle,
            columns: req.proposedColumns as any,
            rows: req.proposedRows as any,
            revision: nextRev,
            ownerSyncedRev: ownerIsEncrypted ? req.share.ownerSyncedRev : nextRev,
          },
        });

        await tx.workbenchBillShareRequests.update({
          where: { id: req.id },
          data: {
            status: 'approved',
            reviewNote: input.reviewNote ?? '',
            reviewedAt: new Date(),
          },
        });

        if (!ownerIsEncrypted && sheet) {
          await tx.workbenchBillSheets.update({
            where: { id: sheet.id },
            data: {
              title: req.proposedTitle,
              columns: req.proposedColumns as any,
              rows: req.proposedRows as any,
            },
          });
        }
      });

      return {
        decision: 'approve' as const,
        requiresClientEncryptSync: ownerIsEncrypted,
        approvedSnapshot: {
          sheetId: req.share.sheetId,
          title: req.proposedTitle,
          columns: req.proposedColumns as unknown as BillColumn[],
          rows: req.proposedRows as unknown as BillRow[],
          viewPrefs: sanitizeBillViewPrefs(req.share.viewPrefs),
          revision: nextRev,
        },
      };
    }),

  // --- Public Link Endpoints (Google-Sheets-style Shared Access) ---
  getPublicShare: publicProcedure
    .input(z.object({ token: z.string().trim().min(8).max(80) }))
    .query(async ({ input }) => {
      const share = await prisma.workbenchBillShares.findFirst({
        where: { shareToken: input.token },
        include: {
          account: {
            select: { name: true, nickname: true },
          },
          requests: {
            where: { status: 'pending' },
            select: { id: true },
          },
        },
      });

      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '分享链接无效或已被创建者关闭',
        });
      }

      const [flowTypes, categories, currencies] = await Promise.all([
        readUserFlowTypes(share.accountId),
        readUserCategories(share.accountId),
        readUserCurrencies(share.accountId),
      ]);

      const rawCols = Array.isArray(share.columns)
        ? (share.columns as unknown as BillColumn[])
        : [];
      const rawRows = Array.isArray(share.rows)
        ? (share.rows as unknown as BillRow[])
        : [];
      const viewPrefs = sanitizeBillViewPrefs(share.viewPrefs);
      const activeCurrency = resolveSheetCurrency(
        rawCols,
        currencies,
        share.currencyCode,
      );

      let outCols = rawCols;
      let outRows = rawRows;
      let summary = computeBillSummary(rawCols, rawRows, undefined, flowTypes);

      if (share.mode === 'view') {
        const redacted = redactShareForViewOnly(rawCols, rawRows, viewPrefs);
        outCols = redacted.columns;
        outRows = redacted.rows;
      }

      return {
        token: share.shareToken,
        mode: share.mode as 'view' | 'approval' | 'edit',
        title: share.title,
        columns: outCols,
        rows: outRows,
        viewPrefs,
        currencyCode: activeCurrency.code,
        revision: share.revision,
        ownerName: share.account.nickname || share.account.name,
        flowTypes,
        categories,
        currencies,
        summary,
        pendingRequestsCount: share.requests.length,
        updatedAt: share.updatedAt,
      };
    }),

  savePublicEdit: publicProcedure
    .input(
      z.object({
        token: z.string().trim().min(8).max(80),
        expectedRevision: z.number().int().positive().optional(),
        title: z.string().trim().min(1).max(80).optional(),
        columns: z.array(ZBillColumn).min(1).max(50),
        rows: z.array(ZBillRow).max(2000),
      }),
    )
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchBillShares.findFirst({
        where: { shareToken: input.token },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '分享链接无效或已被关闭',
        });
      }
      if (share.mode !== 'edit') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message:
            share.mode === 'approval'
              ? '当前为审批编辑模式，请使用「提交修改申请」等待创建者同意'
              : '当前链接仅支持只读查看，无编辑权限',
        });
      }

      const nextRev = share.revision + 1;
      const nextTitle = input.title ?? share.title;
      const { cfg } = await readBillLockConfig(share.accountId);
      const sheet = await prisma.workbenchBillSheets.findFirst({
        where: { id: share.sheetId, accountId: share.accountId },
      });
      const ownerIsEncrypted =
        Boolean(cfg?.enabled) ||
        (sheet ? isEncryptedSheetData(sheet.columns, sheet.rows) : false);

      await prisma.$transaction(async (tx) => {
        await tx.workbenchBillShares.update({
          where: { id: share.id },
          data: {
            title: nextTitle,
            columns: input.columns as any,
            rows: input.rows as any,
            revision: nextRev,
            ownerSyncedRev: ownerIsEncrypted ? share.ownerSyncedRev : nextRev,
          },
        });
        if (!ownerIsEncrypted && sheet) {
          await tx.workbenchBillSheets.update({
            where: { id: sheet.id },
            data: {
              title: nextTitle,
              columns: input.columns as any,
              rows: input.rows as any,
            },
          });
        }
      });

      return { ok: true, revision: nextRev };
    }),

  submitPublicApprovalRequest: publicProcedure
    .input(
      z.object({
        token: z.string().trim().min(8).max(80),
        guestName: z.string().trim().min(1).max(60).default('访客'),
        note: z.string().trim().max(200).default(''),
        proposedTitle: z.string().trim().min(1).max(80),
        proposedColumns: z.array(ZBillColumn).min(1).max(50),
        proposedRows: z.array(ZBillRow).max(2000),
      }),
    )
    .mutation(async ({ input }) => {
      const share = await prisma.workbenchBillShares.findFirst({
        where: { shareToken: input.token },
      });
      if (!share || !share.isActive) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: '分享链接无效或已被关闭',
        });
      }
      if (share.mode !== 'approval') {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message:
            share.mode === 'view'
              ? '当前链接仅支持查看，不允许提交修改'
              : '当前为直接编辑模式，请直接保存修改',
        });
      }

      const oldCols = Array.isArray(share.columns)
        ? (share.columns as unknown as BillColumn[])
        : [];
      const oldRows = Array.isArray(share.rows)
        ? (share.rows as unknown as BillRow[])
        : [];
      const diffs = computeSheetDiffSummary(
        oldCols,
        oldRows,
        input.proposedColumns as BillColumn[],
        input.proposedRows as BillRow[],
        share.title,
        input.proposedTitle,
      );

      if (diffs.length === 0) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '未检测到任何修改内容',
        });
      }

      const req = await prisma.workbenchBillShareRequests.create({
        data: {
          shareId: share.id,
          guestName: input.guestName,
          note: input.note,
          status: 'pending',
          proposedTitle: input.proposedTitle,
          proposedColumns: input.proposedColumns as any,
          proposedRows: input.proposedRows as any,
          diffSummary: diffs.slice(0, 80) as any,
        },
      });

      return {
        ok: true,
        requestId: req.id,
        diffCount: diffs.length,
        diffSummary: diffs.slice(0, 80),
      };
    }),
});
