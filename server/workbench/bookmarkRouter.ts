import { z } from 'zod';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import { fetchUrlMetadata, normalizeHttpUrl, fallbackFavicon } from './urlMeta';

export const workbenchBookmarkRouter = router({
  listGroups: authProcedure.input(z.void()).query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const groups = await prisma.workbenchBookmarkGroups.findMany({
      where: { accountId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      include: {
        bookmarks: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        },
      },
    });
    return groups;
  }),

  fetchMeta: authProcedure
    .input(z.object({ url: z.string().min(1) }))
    .mutation(async ({ input }) => {
      return await fetchUrlMetadata(input.url, false);
    }),

  upsertGroup: authProcedure
    .input(
      z.object({
        id: z.number().optional(),
        name: z.string().min(1).max(100),
        icon: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      if (input.id) {
        return await prisma.workbenchBookmarkGroups.update({
          where: { id: input.id, accountId },
          data: {
            name: input.name.trim(),
            ...(input.icon && { icon: input.icon }),
          },
        });
      }
      const count = await prisma.workbenchBookmarkGroups.count({ where: { accountId } });
      return await prisma.workbenchBookmarkGroups.create({
        data: {
          accountId,
          name: input.name.trim(),
          icon: input.icon || 'solar:folder-with-files-linear',
          sortOrder: count,
        },
      });
    }),

  deleteGroup: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.workbenchBookmarkGroups.delete({
        where: { id: input.id, accountId },
      });
      return { ok: true };
    }),

  upsertBookmark: authProcedure
    .input(
      z.object({
        id: z.number().optional(),
        groupId: z.number(),
        url: z.string().min(1),
        title: z.string().optional(),
        description: z.string().optional(),
        icon: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const group = await prisma.workbenchBookmarkGroups.findFirst({
        where: { id: input.groupId, accountId },
      });
      if (!group) throw new Error('书签分组不存在');

      const normalizedUrl = normalizeHttpUrl(input.url);
      let title = input.title?.trim() || '';
      let description = input.description?.trim() || '';
      let icon = input.icon?.trim() || '';

      if (!title || !icon) {
        const meta = await fetchUrlMetadata(normalizedUrl, false);
        if (!title) title = meta.title;
        if (!description && meta.description) description = meta.description;
        if (!icon) icon = meta.icon || fallbackFavicon(normalizedUrl);
      }

      if (input.id) {
        return await prisma.workbenchBookmarks.update({
          where: { id: input.id, accountId },
          data: {
            groupId: input.groupId,
            url: normalizedUrl,
            title: title.slice(0, 255),
            description: description.slice(0, 500),
            icon: icon.slice(0, 1000),
          },
        });
      }

      const count = await prisma.workbenchBookmarks.count({
        where: { accountId, groupId: input.groupId },
      });
      return await prisma.workbenchBookmarks.create({
        data: {
          accountId,
          groupId: input.groupId,
          url: normalizedUrl,
          title: title.slice(0, 255),
          description: description.slice(0, 500),
          icon: icon.slice(0, 1000),
          sortOrder: count,
        },
      });
    }),

  deleteBookmark: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.workbenchBookmarks.delete({
        where: { id: input.id, accountId },
      });
      return { ok: true };
    }),

  seedDefaults: authProcedure.input(z.void()).mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const existing = await prisma.workbenchBookmarkGroups.count({ where: { accountId } });
    if (existing > 0) return { seeded: false };

    const defaults = [
      {
        name: '常用工作流',
        icon: 'solar:bolt-circle-linear',
        items: [
          { title: 'GitHub', url: 'https://github.com', description: '代码托管与开源项目' },
          { title: 'Gmail', url: 'https://mail.google.com', description: '个人邮箱' },
          { title: 'Google Calendar', url: 'https://calendar.google.com', description: '日程日历' },
        ],
      },
      {
        name: 'AI 与检索',
        icon: 'solar:magic-stick-3-linear',
        items: [
          { title: 'ChatGPT', url: 'https://chatgpt.com', description: '通用对话助手' },
          { title: 'Gemini', url: 'https://gemini.google.com', description: 'Google AI 助手' },
          { title: 'Hacker News', url: 'https://news.ycombinator.com', description: '技术社区精选' },
        ],
      },
    ];

    for (let gi = 0; gi < defaults.length; gi++) {
      const g = defaults[gi];
      const group = await prisma.workbenchBookmarkGroups.create({
        data: { accountId, name: g.name, icon: g.icon, sortOrder: gi },
      });
      for (let bi = 0; bi < g.items.length; bi++) {
        const b = g.items[bi];
        await prisma.workbenchBookmarks.create({
          data: {
            accountId,
            groupId: group.id,
            title: b.title,
            url: b.url,
            description: b.description,
            icon: fallbackFavicon(b.url),
            sortOrder: bi,
          },
        });
      }
    }

    return { seeded: true };
  }),
});
