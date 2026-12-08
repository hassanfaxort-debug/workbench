import { z } from 'zod';
import dayjs from 'dayjs';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import { NoteType } from '../../shared/lib/types';
import { userCaller } from '../routerTrpc/_app';
import {
  fetchAndParseFeed,
  parseOpmlFeeds,
  runAiDistillation,
  saveParsedItemsForFeed,
  syncSingleRssFeed,
} from './rssService';
import { fetchUrlMetadata, normalizeHttpUrl } from './urlMeta';

function safeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

export const workbenchRssRouter = router({
  listFeeds: authProcedure.input(z.void()).query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const feeds = await prisma.workbenchRssFeeds.findMany({
      where: { accountId },
      orderBy: [{ category: 'asc' }, { id: 'asc' }],
      include: {
        _count: {
          select: {
            items: { where: { isRead: false } },
          },
        },
      },
    });
    return feeds;
  }),

  listItems: authProcedure
    .input(
      z.object({
        filter: z.enum(['unread', 'all', 'starred', 'saved']).default('unread'),
        feedId: z.number().nullable().optional(),
        limit: z.number().min(5).max(100).default(40),
      }),
    )
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const where: Record<string, any> = { accountId };
      if (input.feedId) where.feedId = input.feedId;
      if (input.filter === 'unread') where.isRead = false;
      if (input.filter === 'starred') where.isStarred = true;
      if (input.filter === 'saved') where.savedNoteId = { not: null };

      return await prisma.workbenchRssItems.findMany({
        where,
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take: input.limit,
        include: {
          feed: {
            select: { id: true, title: true, icon: true, category: true },
          },
        },
      });
    }),

  addFeed: authProcedure
    .input(
      z.object({
        feedUrl: z.string().min(1),
        title: z.string().optional(),
        category: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const parsed = await fetchAndParseFeed(input.feedUrl);
      const resolvedFeedUrl = normalizeHttpUrl(parsed.resolvedFeedUrl);

      const feed = await prisma.workbenchRssFeeds.upsert({
        where: {
          accountId_feedUrl: {
            accountId,
            feedUrl: resolvedFeedUrl,
          },
        },
        update: {
          title: input.title?.trim() || parsed.title,
          category: input.category?.trim() || '默认',
          siteUrl: parsed.siteUrl,
          icon: parsed.icon,
          isEnabled: true,
        },
        create: {
          accountId,
          feedUrl: resolvedFeedUrl,
          title: input.title?.trim() || parsed.title,
          category: input.category?.trim() || '默认',
          siteUrl: parsed.siteUrl,
          icon: parsed.icon,
        },
      });

      const { added } = await saveParsedItemsForFeed(feed.id, accountId, parsed);
      return {
        ...feed,
        syncedCount: added,
        resolvedFeedUrl,
        discoveredFromInput: resolvedFeedUrl !== normalizeHttpUrl(input.feedUrl),
        sourceType: parsed.sourceType || 'feed',
      };
    }),

  importOpml: authProcedure
    .input(z.object({ opmlContent: z.string().min(10) }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const entries = parseOpmlFeeds(input.opmlContent);
      let imported = 0;

      for (const entry of entries.slice(0, 50)) {
        try {
          const normalizedUrl = normalizeHttpUrl(entry.feedUrl);
          const feed = await prisma.workbenchRssFeeds.upsert({
            where: {
              accountId_feedUrl: {
                accountId,
                feedUrl: normalizedUrl,
              },
            },
            update: {
              title: entry.title,
              category: entry.category || '默认',
            },
            create: {
              accountId,
              feedUrl: normalizedUrl,
              title: entry.title,
              siteUrl: entry.siteUrl || '',
              category: entry.category || '默认',
            },
          });
          imported++;
          // Fire-and-forget initial sync so OPML import returns promptly
          syncSingleRssFeed(feed.id).catch(() => {});
        } catch {
          // Skip invalid entries
        }
      }

      return { imported, total: entries.length };
    }),

  deleteFeed: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.workbenchRssFeeds.delete({
        where: { id: input.id, accountId },
      });
      return { ok: true };
    }),

  refreshFeeds: authProcedure
    .input(z.object({ feedId: z.number().optional() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const feeds = await prisma.workbenchRssFeeds.findMany({
        where: {
          accountId,
          isEnabled: true,
          ...(input.feedId ? { id: input.feedId } : {}),
        },
      });

      let successCount = 0;
      let failCount = 0;
      for (const f of feeds) {
        try {
          await syncSingleRssFeed(f.id);
          successCount++;
        } catch {
          failCount++;
        }
      }
      return { successCount, failCount };
    }),

  seedStarterFeeds: authProcedure.input(z.void()).mutation(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const starters = [
      {
        title: '阮一峰的网络日志',
        feedUrl: 'https://www.ruanyifeng.com/blog/atom.xml',
        category: '科技周刊',
      },
      {
        title: 'Hacker News 精选',
        feedUrl: 'https://hnrss.org/frontpage?points=150',
        category: '技术前沿',
      },
    ];

    for (const s of starters) {
      const feed = await prisma.workbenchRssFeeds.upsert({
        where: { accountId_feedUrl: { accountId, feedUrl: s.feedUrl } },
        update: {},
        create: {
          accountId,
          title: s.title,
          feedUrl: s.feedUrl,
          category: s.category,
        },
      });
      await syncSingleRssFeed(feed.id).catch(() => {});
    }
    return { ok: true };
  }),

  updateItemState: authProcedure
    .input(
      z.object({
        id: z.number(),
        isRead: z.boolean().optional(),
        isStarred: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      return await prisma.workbenchRssItems.update({
        where: { id: input.id, accountId },
        data: {
          ...(input.isRead !== undefined ? { isRead: input.isRead } : {}),
          ...(input.isStarred !== undefined ? { isStarred: input.isStarred } : {}),
        },
      });
    }),

  markAllRead: authProcedure
    .input(z.object({ feedId: z.number().nullable().optional() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      await prisma.workbenchRssItems.updateMany({
        where: {
          accountId,
          isRead: false,
          ...(input.feedId ? { feedId: input.feedId } : {}),
        },
        data: { isRead: true },
      });
      return { ok: true };
    }),

  saveRawItemToBlinko: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const item = await prisma.workbenchRssItems.findFirst({
        where: { id: input.id, accountId },
        include: { feed: true },
      });
      if (!item) throw new Error('条目不存在');

      const md = [
        `# ${item.title}`,
        '',
        item.link ? `> 来源：[${item.feed?.title || item.link}](${item.link})` : '',
        `> 收藏时间：${dayjs().format('YYYY-MM-DD HH:mm')}`,
        '',
        item.summary || item.content.slice(0, 2000),
        '',
        '#RSS收藏',
      ]
        .filter((l) => l !== undefined)
        .join('\n');

      const caller = userCaller(ctx);
      const note = await caller.notes.upsert({
        content: md,
        type: NoteType.NOTE,
      });

      await prisma.workbenchRssItems.update({
        where: { id: item.id },
        data: { savedNoteId: note.id, isRead: true },
      });

      return { noteId: note.id };
    }),

  distillItemToBlinko: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const item = await prisma.workbenchRssItems.findFirst({
        where: { id: input.id, accountId },
        include: { feed: true },
      });
      if (!item) throw new Error('条目不存在');

      const existingTags = await prisma.tag.findMany({
        where: { accountId },
        select: { name: true },
        take: 40,
      });

      const distilled = await runAiDistillation({
        title: item.title,
        url: item.link,
        rawContent: item.content || item.summary,
        existingTags: existingTags.map((t) => t.name),
      });

      const modeTag = distilled.engine === 'local' ? '本地提纯' : 'AI提纯';
      const hashTags = [modeTag, ...distilled.tags]
        .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
        .map((t) => `#${t}`)
        .join(' ');

      const mdLines = [
        `# ${item.title}`,
        '',
        item.link ? `> 原文链接：[${item.feed?.title || safeHostname(item.link)}](${item.link})` : '',
        `> 提纯时间：${dayjs().format('YYYY-MM-DD HH:mm')}`,
        distilled.engine === 'local' && distilled.fallbackReason
          ? `> 提纯模式：本地智能摘要（云端 AI 未生效：${distilled.fallbackReason}）`
          : undefined,
        '',
        '## 核心摘要',
        distilled.summary,
        '',
      ];

      if (distilled.keyPoints.length > 0) {
        mdLines.push('## 关键要点');
        for (const pt of distilled.keyPoints) {
          mdLines.push(`- ${pt}`);
        }
        mdLines.push('');
      }

      mdLines.push(hashTags);

      const caller = userCaller(ctx);
      const note = await caller.notes.upsert({
        content: mdLines.filter((l): l is string => l !== undefined).join('\n'),
        type: NoteType.NOTE,
      });

      await prisma.workbenchRssItems.update({
        where: { id: item.id },
        data: {
          savedNoteId: note.id,
          isRead: true,
          aiSummary: distilled as any,
        },
      });

      return { noteId: note.id, distilled };
    }),

  distillWebUrl: authProcedure
    .input(
      z.object({
        url: z.string().min(1),
        useAi: z.boolean().default(true),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const meta = await fetchUrlMetadata(input.url, true);

      if (!input.useAi) {
        const md = [
          `# ${meta.title}`,
          '',
          `> 原文链接：[${meta.siteName}](${meta.url})`,
          `> 剪藏时间：${dayjs().format('YYYY-MM-DD HH:mm')}`,
          '',
          meta.description ? `**简介**：${meta.description}\n` : '',
          meta.contentText.slice(0, 4000) || '（正文为空）',
          '',
          '#网页剪藏',
        ].join('\n');

        const caller = userCaller(ctx);
        const note = await caller.notes.upsert({ content: md, type: NoteType.NOTE });
        return { noteId: note.id, title: meta.title, distilled: null };
      }

      const existingTags = await prisma.tag.findMany({
        where: { accountId },
        select: { name: true },
        take: 40,
      });

      const distilled = await runAiDistillation({
        title: meta.title,
        url: meta.url,
        rawContent: meta.contentText || meta.description,
        existingTags: existingTags.map((t) => t.name),
      });

      const modeTag = distilled.engine === 'local' ? '本地提纯' : 'AI提纯';
      const hashTags = [modeTag, '网页剪藏', ...distilled.tags]
        .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
        .map((t) => `#${t}`)
        .join(' ');

      const mdLines = [
        `# ${meta.title}`,
        '',
        `> 原文链接：[${meta.siteName}](${meta.url})`,
        `> 提纯时间：${dayjs().format('YYYY-MM-DD HH:mm')}`,
        distilled.engine === 'local' && distilled.fallbackReason
          ? `> 提纯模式：本地智能摘要（云端 AI 未生效：${distilled.fallbackReason}）`
          : undefined,
        '',
        '## 核心摘要',
        distilled.summary,
        '',
      ];
      if (distilled.keyPoints.length > 0) {
        mdLines.push('## 关键要点');
        for (const pt of distilled.keyPoints) {
          mdLines.push(`- ${pt}`);
        }
        mdLines.push('');
      }
      mdLines.push(hashTags);

      const caller = userCaller(ctx);
      const note = await caller.notes.upsert({
        content: mdLines.filter((l): l is string => l !== undefined).join('\n'),
        type: NoteType.NOTE,
      });

      return { noteId: note.id, title: meta.title, distilled };
    }),
});
