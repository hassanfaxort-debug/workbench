import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import { fetchPublicUrl } from '../lib/publicHttp';
import { fallbackFavicon, fetchUrlMetadata, normalizeHttpUrl } from './urlMeta';

export const DEFAULT_BUILTIN_TOOLS = [
  { builtinKey: 'json', title: 'JSON 格式化', icon: 'solar:code-square-linear' },
  { builtinKey: 'timestamp', title: '时间戳转换', icon: 'solar:clock-circle-linear' },
  { builtinKey: 'codec', title: 'Base64 / URL', icon: 'solar:transfer-horizontal-linear' },
  { builtinKey: 'qrcode', title: '二维码生成', icon: 'solar:qr-code-linear' },
  { builtinKey: 'calculator', title: '科学计算器', icon: 'solar:calculator-minimalistic-linear' },
  { builtinKey: 'converter', title: '单位与汇率', icon: 'solar:dollar-minimalistic-linear' },
  { builtinKey: 'color', title: '颜色与取色', icon: 'solar:pallete-2-linear' },
] as const;

const FALLBACK_USD_RATES: Record<string, number> = {
  USD: 1,
  CNY: 7.24,
  EUR: 0.92,
  HKD: 7.78,
  JPY: 154.5,
  GBP: 0.79,
  SGD: 1.34,
  AUD: 1.53,
  CAD: 1.39,
  KRW: 1395,
};

export const workbenchToolRouter = router({
  list: authProcedure.input(z.void()).query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const initFlag = await prisma.config.findFirst({
      where: { userId: accountId, key: 'workbenchToolsInitialized' },
    });

    if (!initFlag) {
      const existingCount = await prisma.workbenchTools.count({ where: { accountId } });
      if (existingCount === 0) {
        await prisma.workbenchTools.createMany({
          data: DEFAULT_BUILTIN_TOOLS.map((t, idx) => ({
            accountId,
            kind: 'builtin',
            builtinKey: t.builtinKey,
            title: t.title,
            icon: t.icon,
            url: '',
            sortOrder: idx,
          })),
        });
      }
      await prisma.config.create({
        data: {
          userId: accountId,
          key: 'workbenchToolsInitialized',
          config: { initializedAt: new Date().toISOString() },
        },
      });
    }

    return await prisma.workbenchTools.findMany({
      where: { accountId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
  }),

  fetchUrlMeta: authProcedure
    .input(z.object({ url: z.string().min(1) }))
    .mutation(async ({ input }) => {
      return await fetchUrlMetadata(input.url, false);
    }),

  upsertWebTool: authProcedure
    .input(
      z.object({
        id: z.number().optional(),
        url: z.string().min(1),
        title: z.string().optional(),
        icon: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const normalizedUrl = normalizeHttpUrl(input.url);
      let title = input.title?.trim() || '';
      let icon = input.icon?.trim() || '';

      if (!title || !icon) {
        const meta = await fetchUrlMetadata(normalizedUrl, false);
        if (!title) title = meta.title;
        if (!icon) icon = meta.icon || fallbackFavicon(normalizedUrl);
      }

      if (input.id) {
        return await prisma.workbenchTools.update({
          where: { id: input.id, accountId },
          data: {
            url: normalizedUrl,
            title: title.slice(0, 255),
            icon: icon.slice(0, 1000),
          },
        });
      }

      const count = await prisma.workbenchTools.count({ where: { accountId } });
      return await prisma.workbenchTools.create({
        data: {
          accountId,
          kind: 'web',
          builtinKey: null,
          url: normalizedUrl,
          title: title.slice(0, 255),
          icon: icon.slice(0, 1000),
          sortOrder: count,
        },
      });
    }),

  setBuiltinEnabled: authProcedure
    .input(
      z.object({
        builtinKey: z.string().min(1),
        enabled: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const def = DEFAULT_BUILTIN_TOOLS.find((d) => d.builtinKey === input.builtinKey);
      if (!def) throw new Error('未知内置工具');

      const existing = await prisma.workbenchTools.findFirst({
        where: { accountId, kind: 'builtin', builtinKey: input.builtinKey },
      });

      if (input.enabled && !existing) {
        const count = await prisma.workbenchTools.count({ where: { accountId } });
        return await prisma.workbenchTools.create({
          data: {
            accountId,
            kind: 'builtin',
            builtinKey: def.builtinKey,
            title: def.title,
            icon: def.icon,
            url: '',
            sortOrder: count,
          },
        });
      }

      if (!input.enabled && existing) {
        await prisma.workbenchTools.delete({ where: { id: existing.id } });
      }
      return { ok: true };
    }),

  updateTool: authProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().min(1).max(255),
        url: z.string().optional(),
        icon: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const existing = await prisma.workbenchTools.findFirst({
        where: { id: input.id, accountId },
      });
      if (!existing) throw new Error('工具不存在');

      const nextUrl =
        existing.kind === 'web' && input.url
          ? normalizeHttpUrl(input.url)
          : existing.url;

      return await prisma.workbenchTools.update({
        where: { id: existing.id },
        data: {
          title: input.title.trim(),
          url: nextUrl,
          ...(input.icon !== undefined ? { icon: input.icon.trim() } : {}),
        },
      });
    }),

  deleteTool: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.workbenchTools.delete({
        where: { id: input.id, accountId },
      });
      return { ok: true };
    }),

  reorder: authProcedure
    .input(z.object({ orderedIds: z.array(z.number()) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.$transaction(
        input.orderedIds.map((id, idx) =>
          prisma.workbenchTools.updateMany({
            where: { id, accountId },
            data: { sortOrder: idx },
          }),
        ),
      );
      return { ok: true };
    }),

  exchangeRates: authProcedure.input(z.void()).query(async () => {
    const CACHE_KEY = 'workbench:fx:USD:v1';
    const cached = await prisma.cache.findUnique({ where: { key: CACHE_KEY } });
    const now = Date.now();

    if (cached && cached.updatedAt && now - new Date(cached.updatedAt).getTime() < 24 * 3600 * 1000) {
      return cached.value as { base: string; rates: Record<string, number>; updatedAt: string; offlineFallback?: boolean };
    }

    try {
      const res = await fetchPublicUrl('https://open.er-api.com/v6/latest/USD', {
        timeoutMs: 6000,
        maxBytes: 512 * 1024,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as any;
      if (json?.rates && typeof json.rates === 'object') {
        const payload = {
          base: 'USD',
          rates: json.rates as Record<string, number>,
          updatedAt: new Date().toISOString(),
          offlineFallback: false,
        };
        await prisma.cache.upsert({
          where: { key: CACHE_KEY },
          update: { value: payload as any },
          create: { key: CACHE_KEY, value: payload as any },
        });
        return payload;
      }
    } catch {
      // Fallback to cached or built-in baseline rates
    }

    if (cached?.value) {
      return cached.value as any;
    }

    return {
      base: 'USD',
      rates: FALLBACK_USD_RATES,
      updatedAt: new Date().toISOString(),
      offlineFallback: true,
    };
  }),
});
