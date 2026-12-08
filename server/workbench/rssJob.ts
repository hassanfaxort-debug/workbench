import { getPgBoss } from '../lib/pgBoss';
import { prisma } from '../prisma';
import { syncSingleRssFeed } from './rssService';

const JOB_NAME = 'workbench-rss-refresh';

export class WorkbenchRssJob {
  static async initialize() {
    try {
      const boss = await getPgBoss();
      await boss.createQueue(JOB_NAME);
      await boss.work(JOB_NAME, async () => {
        const feeds = await prisma.workbenchRssFeeds.findMany({
          where: { isEnabled: true },
          select: { id: true },
        });
        for (const feed of feeds) {
          await syncSingleRssFeed(feed.id).catch(() => {});
        }
      });
      await boss.schedule(JOB_NAME, '*/30 * * * *', {}, { tz: 'Asia/Shanghai' });
      console.log('[workbench-rss-refresh] Scheduled every 30 minutes');
    } catch (err) {
      console.warn('[workbench-rss-refresh] Failed to schedule:', err);
    }
  }
}
