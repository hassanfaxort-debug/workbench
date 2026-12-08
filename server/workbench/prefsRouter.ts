import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import {
  DEFAULT_BILL_GRID_ELEMENT_ORDER,
  DEFAULT_BILL_SECTION_ORDER,
  DEFAULT_BILL_TOOLBAR_GROUP_ORDER,
  DEFAULT_CRYPTO_MODULE_ORDER,
  DEFAULT_DASHBOARD_MODULES,
  DEFAULT_SIDEBAR_ORDER,
  getDefaultBillsLayoutPref,
  getDefaultCryptoLayoutPref,
  getDefaultWorkbenchPrefs,
  sanitizeWorkbenchPrefs,
} from '../../shared/workbench/prefs';

const PREFS_CONFIG_KEY = 'workbenchPrefs';

async function readUserPrefs(accountId: number) {
  const row = await prisma.config.findFirst({
    where: {
      key: PREFS_CONFIG_KEY,
      userId: accountId,
    },
  });
  return sanitizeWorkbenchPrefs(row?.config);
}

async function writeUserPrefs(
  accountId: number,
  data: ReturnType<typeof sanitizeWorkbenchPrefs>,
) {
  const existing = await prisma.config.findFirst({
    where: {
      key: PREFS_CONFIG_KEY,
      userId: accountId,
    },
  });
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: data as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: PREFS_CONFIG_KEY,
        userId: accountId,
        config: data as any,
      },
    });
  }
  return data;
}

export const workbenchPrefsRouter = router({
  get: authProcedure.query(async ({ ctx }) => {
    return await readUserPrefs(Number(ctx.id));
  }),

  saveSidebar: authProcedure
    .input(
      z.object({
        sidebarOrder: z.array(z.string().min(1).max(60)).optional(),
        sidebarLabels: z.record(z.string(), z.string().max(40)).optional(),
        lockedSidebarItems: z.array(z.string().min(1).max(60)).max(100).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserPrefs(accountId);
      const next = sanitizeWorkbenchPrefs({
        ...current,
        ...(input.sidebarOrder !== undefined
          ? { sidebarOrder: input.sidebarOrder }
          : {}),
        ...(input.sidebarLabels !== undefined
          ? { sidebarLabels: input.sidebarLabels }
          : {}),
        ...(input.lockedSidebarItems !== undefined
          ? { lockedSidebarItems: input.lockedSidebarItems }
          : {}),
      });
      return await writeUserPrefs(accountId, next);
    }),

  saveDashboard: authProcedure
    .input(
      z.object({
        dashboardModules: z.array(
          z.object({
            id: z.enum(['quick-capture', 'todo', 'bills']),
            span: z.enum(['full', 'wide', 'half', 'narrow']),
            visible: z.boolean(),
            locked: z.boolean().optional(),
          }),
        ),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserPrefs(accountId);
      const next = sanitizeWorkbenchPrefs({
        ...current,
        dashboardModules: input.dashboardModules,
      });
      return await writeUserPrefs(accountId, next);
    }),

  resetSidebar: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const current = await readUserPrefs(accountId);
    const next = sanitizeWorkbenchPrefs({
      ...current,
      sidebarOrder: [...DEFAULT_SIDEBAR_ORDER],
      sidebarLabels: {},
      lockedSidebarItems: [],
    });
    return await writeUserPrefs(accountId, next);
  }),

  resetDashboard: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const current = await readUserPrefs(accountId);
    const next = sanitizeWorkbenchPrefs({
      ...current,
      dashboardModules: DEFAULT_DASHBOARD_MODULES.map((m) => ({ ...m })),
    });
    return await writeUserPrefs(accountId, next);
  }),

  saveBillsLayout: authProcedure
    .input(
      z.object({
        tableWidthPx: z
          .union([z.number().int().min(0).max(2600), z.null()])
          .optional(),
        sectionOrder: z
          .array(
            z.enum(['sheets-header', 'kpi-cards', 'quick-entry', 'sheet-grid']),
          )
          .optional(),
        hiddenSections: z
          .array(
            z.enum(['sheets-header', 'kpi-cards', 'quick-entry', 'sheet-grid']),
          )
          .optional(),
        lockedSections: z
          .array(
            z.enum(['sheets-header', 'kpi-cards', 'quick-entry', 'sheet-grid']),
          )
          .optional(),
        toolbarGroupOrder: z
          .array(
            z.enum([
              'row-col-ops',
              'clipboard-ops',
              'move-ops',
              'view-ops',
              'currency-ops',
              'col-props-ops',
            ]),
          )
          .optional(),
        lockedToolbarGroups: z
          .array(
            z.enum([
              'row-col-ops',
              'clipboard-ops',
              'move-ops',
              'view-ops',
              'currency-ops',
              'col-props-ops',
            ]),
          )
          .optional(),
        gridElementOrder: z
          .array(z.enum(['toolbar', 'formula', 'grid']))
          .optional(),
        lockedGridElements: z
          .array(z.enum(['toolbar', 'formula', 'grid']))
          .optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserPrefs(accountId);
      const next = sanitizeWorkbenchPrefs({
        ...current,
        billsLayout: {
          ...current.billsLayout,
          ...(input.tableWidthPx !== undefined
            ? { tableWidthPx: input.tableWidthPx }
            : {}),
          ...(input.sectionOrder !== undefined
            ? { sectionOrder: input.sectionOrder }
            : {}),
          ...(input.hiddenSections !== undefined
            ? { hiddenSections: input.hiddenSections }
            : {}),
          ...(input.lockedSections !== undefined
            ? { lockedSections: input.lockedSections }
            : {}),
          ...(input.toolbarGroupOrder !== undefined
            ? { toolbarGroupOrder: input.toolbarGroupOrder }
            : {}),
          ...(input.lockedToolbarGroups !== undefined
            ? { lockedToolbarGroups: input.lockedToolbarGroups }
            : {}),
          ...(input.gridElementOrder !== undefined
            ? { gridElementOrder: input.gridElementOrder }
            : {}),
          ...(input.lockedGridElements !== undefined
            ? { lockedGridElements: input.lockedGridElements }
            : {}),
        },
      });
      return await writeUserPrefs(accountId, next);
    }),

  resetBillsLayout: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const current = await readUserPrefs(accountId);
    const next = sanitizeWorkbenchPrefs({
      ...current,
      billsLayout: {
        ...getDefaultBillsLayoutPref(),
        sectionOrder: [...DEFAULT_BILL_SECTION_ORDER],
        toolbarGroupOrder: [...DEFAULT_BILL_TOOLBAR_GROUP_ORDER],
        gridElementOrder: [...DEFAULT_BILL_GRID_ELEMENT_ORDER],
      },
    });
    return await writeUserPrefs(accountId, next);
  }),

  saveCryptoLayout: authProcedure
    .input(
      z.object({
        moduleOrder: z
          .array(
            z.enum([
              'tracked-coins',
              'wallet-addresses',
              'coin-summary',
              'transfer-ledger',
            ]),
          )
          .optional(),
        collapsedModules: z
          .array(
            z.enum([
              'tracked-coins',
              'wallet-addresses',
              'coin-summary',
              'transfer-ledger',
            ]),
          )
          .optional(),
        collapsedAddressIds: z.array(z.string().min(1).max(80)).max(200).optional(),
        lockedModules: z
          .array(
            z.enum([
              'tracked-coins',
              'wallet-addresses',
              'coin-summary',
              'transfer-ledger',
            ]),
          )
          .optional(),
        lockedAddressIds: z.array(z.string().min(1).max(80)).max(200).optional(),
        lockedSummaryAssetIds: z
          .array(z.string().min(1).max(80))
          .max(200)
          .optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserPrefs(accountId);
      const next = sanitizeWorkbenchPrefs({
        ...current,
        cryptoLayout: {
          ...current.cryptoLayout,
          ...(input.moduleOrder !== undefined
            ? { moduleOrder: input.moduleOrder }
            : {}),
          ...(input.collapsedModules !== undefined
            ? { collapsedModules: input.collapsedModules }
            : {}),
          ...(input.collapsedAddressIds !== undefined
            ? { collapsedAddressIds: input.collapsedAddressIds }
            : {}),
          ...(input.lockedModules !== undefined
            ? { lockedModules: input.lockedModules }
            : {}),
          ...(input.lockedAddressIds !== undefined
            ? { lockedAddressIds: input.lockedAddressIds }
            : {}),
          ...(input.lockedSummaryAssetIds !== undefined
            ? { lockedSummaryAssetIds: input.lockedSummaryAssetIds }
            : {}),
        },
      });
      return await writeUserPrefs(accountId, next);
    }),

  resetCryptoLayout: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const current = await readUserPrefs(accountId);
    const next = sanitizeWorkbenchPrefs({
      ...current,
      cryptoLayout: {
        ...getDefaultCryptoLayoutPref(),
        moduleOrder: [...DEFAULT_CRYPTO_MODULE_ORDER],
      },
    });
    return await writeUserPrefs(accountId, next);
  }),

  saveFloatingToolsLock: authProcedure
    .input(
      z.object({
        lockedFloatingToolIds: z.array(z.string().min(1).max(40)).max(200),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const current = await readUserPrefs(accountId);
      const next = sanitizeWorkbenchPrefs({
        ...current,
        lockedFloatingToolIds: input.lockedFloatingToolIds,
      });
      return await writeUserPrefs(accountId, next);
    }),

  resetAll: authProcedure.mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    return await writeUserPrefs(accountId, getDefaultWorkbenchPrefs());
  }),
});
