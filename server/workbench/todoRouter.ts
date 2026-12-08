import { z } from 'zod';
import dayjs from 'dayjs';
import { prisma } from '../prisma';
import { authProcedure, router } from '../middleware';
import { NoteType } from '../../shared/lib/types';
import { userCaller } from '../routerTrpc/_app';

export const RecurrenceEnum = z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']);
export type RecurrenceValue = z.infer<typeof RecurrenceEnum>;

export function computeNextDueDate(baseDate: Date | null, recurrence: string | null | undefined): Date | null {
  if (!recurrence || recurrence === 'none') return null;
  const start = dayjs(baseDate && baseDate > new Date() ? baseDate : new Date());
  switch (recurrence) {
    case 'daily':
      return start.add(1, 'day').toDate();
    case 'weekdays': {
      let next = start.add(1, 'day');
      while (next.day() === 0 || next.day() === 6) {
        next = next.add(1, 'day');
      }
      return next.toDate();
    }
    case 'weekly':
      return start.add(1, 'week').toDate();
    case 'monthly':
      return start.add(1, 'month').toDate();
    default:
      return null;
  }
}

export const workbenchTodoRouter = router({
  list: authProcedure
    .input(
      z.object({
        filter: z.enum(['focus', 'upcoming', 'high', 'all', 'completed']).default('focus'),
      }),
    )
    .query(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const now = dayjs();
      const endOfToday = now.endOf('day').toDate();
      const endOfNext7Days = now.add(7, 'day').endOf('day').toDate();

      if (input.filter === 'completed') {
        return await prisma.notes.findMany({
          where: {
            accountId,
            type: NoteType.TODO,
            isRecycle: false,
            isArchived: true,
          },
          orderBy: [{ updatedAt: 'desc' }],
          take: 80,
          include: { tags: { include: { tag: true } } },
        });
      }

      const baseWhere = {
        accountId,
        type: NoteType.TODO,
        isRecycle: false,
        isArchived: false,
      };

      const items = await prisma.notes.findMany({
        where:
          input.filter === 'focus'
            ? {
                ...baseWhere,
                OR: [
                  { isTop: true },
                  { priority: { gte: 2 } },
                  { dueDate: { lte: endOfToday } },
                ],
              }
            : input.filter === 'upcoming'
              ? {
                  ...baseWhere,
                  dueDate: { not: null, lte: endOfNext7Days },
                }
              : input.filter === 'high'
                ? {
                    ...baseWhere,
                    priority: { gte: 2 },
                  }
                : baseWhere,
        orderBy: [
          { isTop: 'desc' },
          { priority: 'desc' },
          { dueDate: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'desc' },
        ],
        take: 150,
        include: { tags: { include: { tag: true } } },
      });

      return items;
    }),

  stats: authProcedure.input(z.void()).query(async ({ ctx }) => {
    const accountId = Number(ctx.id);
    const endOfToday = dayjs().endOf('day').toDate();
    const startOfToday = dayjs().startOf('day').toDate();

    const [activeCount, focusCount, overdueCount, completedTodayCount] = await Promise.all([
      prisma.notes.count({
        where: { accountId, type: NoteType.TODO, isRecycle: false, isArchived: false },
      }),
      prisma.notes.count({
        where: {
          accountId,
          type: NoteType.TODO,
          isRecycle: false,
          isArchived: false,
          OR: [{ isTop: true }, { priority: { gte: 2 } }, { dueDate: { lte: endOfToday } }],
        },
      }),
      prisma.notes.count({
        where: {
          accountId,
          type: NoteType.TODO,
          isRecycle: false,
          isArchived: false,
          dueDate: { lt: startOfToday },
        },
      }),
      prisma.notes.count({
        where: {
          accountId,
          type: NoteType.TODO,
          isRecycle: false,
          isArchived: true,
          updatedAt: { gte: startOfToday },
        },
      }),
    ]);

    return { activeCount, focusCount, overdueCount, completedTodayCount };
  }),

  upsert: authProcedure
    .input(
      z.object({
        id: z.number().optional(),
        content: z.string().min(1, '待办内容不能为空'),
        priority: z.number().int().min(0).max(3).default(0),
        dueDate: z.union([z.string(), z.date(), z.null()]).optional(),
        recurrence: RecurrenceEnum.nullable().optional(),
        isTop: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const parsedDueDate =
        input.dueDate === null || input.dueDate === undefined || input.dueDate === ''
          ? null
          : dayjs(input.dueDate).endOf('day').toDate();
      const recurrenceVal =
        !input.recurrence || input.recurrence === 'none' ? null : input.recurrence;

      // Delegate note creation/tag extraction to Blinko's native notes.upsert first
      const caller = userCaller(ctx);
      const note = await caller.notes.upsert({
        id: input.id,
        content: input.content,
        type: NoteType.TODO,
        isTop: input.isTop ?? null,
      });

      return await prisma.notes.update({
        where: { id: note.id, accountId },
        data: {
          priority: input.priority,
          dueDate: parsedDueDate,
          recurrence: recurrenceVal,
        },
      });
    }),

  updateMeta: authProcedure
    .input(
      z.object({
        id: z.number(),
        priority: z.number().int().min(0).max(3).optional(),
        dueDate: z.union([z.string(), z.date(), z.null()]).optional(),
        recurrence: RecurrenceEnum.nullable().optional(),
        isTop: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const data: Record<string, any> = {};
      if (input.priority !== undefined) data.priority = input.priority;
      if (input.isTop !== undefined) data.isTop = input.isTop;
      if (input.dueDate !== undefined) {
        data.dueDate =
          input.dueDate === null || input.dueDate === ''
            ? null
            : dayjs(input.dueDate).endOf('day').toDate();
      }
      if (input.recurrence !== undefined) {
        data.recurrence = !input.recurrence || input.recurrence === 'none' ? null : input.recurrence;
      }

      return await prisma.notes.update({
        where: { id: input.id, accountId },
        data,
      });
    }),

  toggleComplete: authProcedure
    .input(
      z.object({
        id: z.number(),
        completed: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const accountId = Number(ctx.id);
      const existing = await prisma.notes.findFirst({
        where: { id: input.id, accountId, type: NoteType.TODO },
      });
      if (!existing) {
        throw new Error('待办不存在');
      }

      const updated = await prisma.notes.update({
        where: { id: existing.id },
        data: { isArchived: input.completed },
      });

      let spawnedNextId: number | null = null;
      if (input.completed && existing.recurrence && !existing.isArchived) {
        const nextDue = computeNextDueDate(existing.dueDate, existing.recurrence);
        if (nextDue) {
          const caller = userCaller(ctx);
          const nextNote = await caller.notes.upsert({
            content: existing.content,
            type: NoteType.TODO,
            isTop: existing.isTop,
          });
          await prisma.notes.update({
            where: { id: nextNote.id },
            data: {
              priority: existing.priority,
              dueDate: nextDue,
              recurrence: existing.recurrence,
            },
          });
          spawnedNextId = nextNote.id;
        }
      }

      return { updated, spawnedNextId };
    }),

  remove: authProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const caller = userCaller(ctx);
      return await caller.notes.trashMany({ ids: [input.id] });
    }),
});
