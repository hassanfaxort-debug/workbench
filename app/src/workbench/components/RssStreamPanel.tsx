import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  Tab,
  Tabs,
  Textarea,
  Tooltip,
} from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import dayjs from '@/lib/dayjs';
import { SiteFavicon } from './SiteFavicon';
import { openNoteInObsidian } from '../obsidianClient';
import { useNavigate } from 'react-router-dom';

type RssFilter = 'unread' | 'all' | 'starred' | 'saved';

const PRESET_RSS_FEEDS = [
  {
    title: '阮一峰的网络日志',
    url: 'https://www.ruanyifeng.com/blog/atom.xml',
    category: '科技周刊',
  },
  {
    title: '少数派',
    url: 'https://sspai.com/feed',
    category: '效率数字生活',
  },
  {
    title: 'Hacker News 精选',
    url: 'https://hnrss.org/frontpage?points=150',
    category: '技术前沿',
  },
  {
    title: 'GitHub Blog',
    url: 'https://github.blog/feed/',
    category: '开发动态',
  },
  {
    title: 'V2EX 最热主题',
    url: 'https://www.v2ex.com/index.xml',
    category: '社区热议',
  },
  {
    title: 'BlockBeats 快讯',
    url: 'https://www.theblockbeats.info/newsflash',
    category: '财经快讯',
  },
];

export interface RssStreamPanelProps {
  fullPage?: boolean;
}

export const RssStreamPanel: React.FC<RssStreamPanelProps> = ({
  fullPage = false,
}) => {
  const navigate = useNavigate();
  const [feeds, setFeeds] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [filter, setFilter] = useState<RssFilter>('unread');
  const [selectedFeedId, setSelectedFeedId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [distillingId, setDistillingId] = useState<number | null>(null);
  const [savingRawId, setSavingRawId] = useState<number | null>(null);

  const [webUrl, setWebUrl] = useState('');
  const [distillingWeb, setDistillingWeb] = useState(false);
  const [webError, setWebError] = useState<string | null>(null);
  const [lastWebResult, setLastWebResult] = useState<{
    noteId?: number;
    title: string;
    useAi: boolean;
    distilled?: any;
  } | null>(null);

  const [manageOpen, setManageOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [newFeedTitle, setNewFeedTitle] = useState('');
  const [newFeedCategory, setNewFeedCategory] = useState('默认');
  const [addingFeed, setAddingFeed] = useState(false);
  const [addFeedError, setAddFeedError] = useState<string | null>(null);
  const [opmlText, setOpmlText] = useState('');
  const [importingOpml, setImportingOpml] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewItem, setPreviewItem] = useState<any | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const feedIdParam = selectedFeedId === 'all' ? null : Number(selectedFeedId);
      const [feedsRes, itemsRes] = await Promise.all([
        api.workbench.rss.listFeeds.query(),
        api.workbench.rss.listItems.query({
          filter,
          feedId: feedIdParam,
          limit: fullPage ? 80 : 40,
        }),
      ]);
      setFeeds(feedsRes || []);
      setItems(itemsRes || []);
    } catch (err) {
      console.error('Failed to load RSS:', err);
    } finally {
      setLoading(false);
    }
  }, [filter, selectedFeedId, fullPage]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const feedIdParam = selectedFeedId === 'all' ? undefined : Number(selectedFeedId);
      const res = await api.workbench.rss.refreshFeeds.mutate({ feedId: feedIdParam });
      RootStore.Get(ToastPlugin).success(
        `刷新完成（成功 ${res.successCount} 个${res.failCount ? `，失败 ${res.failCount} 个` : ''}）`,
      );
      await loadAll();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '刷新失败');
    } finally {
      setRefreshing(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const feedIdParam = selectedFeedId === 'all' ? null : Number(selectedFeedId);
      await api.workbench.rss.markAllRead.mutate({ feedId: feedIdParam });
      RootStore.Get(ToastPlugin).success('已全部标为已读');
      await loadAll();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '操作失败');
    }
  };

  const handleAddFeed = async (override?: {
    url: string;
    title?: string;
    category?: string;
  }) => {
    const targetUrl = (override?.url ?? newFeedUrl).trim();
    const targetTitle = (override?.title ?? newFeedTitle).trim();
    const targetCat = (override?.category ?? newFeedCategory).trim() || '默认';
    if (!targetUrl || addingFeed) return;

    setAddingFeed(true);
    setAddFeedError(null);
    try {
      const added: any = await api.workbench.rss.addFeed.mutate({
        feedUrl: targetUrl,
        title: targetTitle || undefined,
        category: targetCat,
      });
      if (!override) {
        setNewFeedUrl('');
        setNewFeedTitle('');
      }
      RootStore.Get(ToastPlugin).success(
        added?.sourceType === 'webpage'
          ? `已按网页消息流订阅「${added.title}」（抓取 ${added.syncedCount ?? 0} 条）`
          : added?.discoveredFromInput
            ? `已自动识别 RSS 源「${added.title}」（同步 ${added.syncedCount ?? 0} 篇）`
            : `订阅成功「${added.title || targetTitle || targetUrl}」（同步 ${added.syncedCount ?? 0} 篇）`,
      );
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || '添加订阅源失败';
      setAddFeedError(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setAddingFeed(false);
    }
  };

  const handleOpmlFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOpmlText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportOpml = async () => {
    if (!opmlText.trim() || importingOpml) return;
    setImportingOpml(true);
    try {
      const res = await api.workbench.rss.importOpml.mutate({ opmlContent: opmlText.trim() });
      setOpmlText('');
      RootStore.Get(ToastPlugin).success(`已导入 ${res.imported} 个订阅源，正在后台拉取最新文章`);
      await loadAll();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || 'OPML 导入失败');
    } finally {
      setImportingOpml(false);
    }
  };

  const handleDeleteFeed = (feed: any) => {
    showTipsDialog({
      size: 'sm',
      title: '删除订阅源',
      content: `确定要取消订阅「${feed.title}」吗？`,
      onConfirm: async () => {
        await api.workbench.rss.deleteFeed.mutate({ id: feed.id });
        if (selectedFeedId === String(feed.id)) setSelectedFeedId('all');
        RootStore.Get(DialogStandaloneStore).close();
        RootStore.Get(ToastPlugin).success('已取消订阅');
        await loadAll();
      },
    });
  };

  const handleSeedStarterFeeds = async () => {
    setRefreshing(true);
    try {
      await api.workbench.rss.seedStarterFeeds.mutate();
      RootStore.Get(ToastPlugin).success('已订阅示例科技源并抓取最新文章');
      await loadAll();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '初始化订阅失败');
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleItemState = async (item: any, patch: { isRead?: boolean; isStarred?: boolean }) => {
    try {
      await api.workbench.rss.updateItemState.mutate({ id: item.id, ...patch });
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, ...patch } : it)),
      );
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '状态更新失败');
    }
  };

  const handleDistillItem = async (item: any) => {
    if (distillingId) return;
    setDistillingId(item.id);
    try {
      const res = await api.workbench.rss.distillItemToBlinko.mutate({ id: item.id });
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success(
        res.distilled?.engine === 'local'
          ? `已使用本地智能摘要存入知识库（云端 AI 未生效：${res.distilled.fallbackReason || '请检查 AI 设置'}）`
          : 'AI 提纯完成，已打标存入知识库！',
      );
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? { ...it, isRead: true, savedNoteId: res.noteId, aiSummary: res.distilled }
            : it,
        ),
      );
      if (previewItem?.id === item.id) {
        setPreviewItem((prev: any) => ({
          ...prev,
          isRead: true,
          savedNoteId: res.noteId,
          aiSummary: res.distilled,
        }));
      }
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || 'AI 提纯失败');
    } finally {
      setDistillingId(null);
    }
  };

  const handleSaveRawItem = async (item: any) => {
    if (savingRawId) return;
    setSavingRawId(item.id);
    try {
      const res = await api.workbench.rss.saveRawItemToBlinko.mutate({ id: item.id });
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success('已直接收藏入 Blinko 知识库');
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, isRead: true, savedNoteId: res.noteId } : it,
        ),
      );
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '收藏失败');
    } finally {
      setSavingRawId(null);
    }
  };

  const handleDistillWebUrl = async (useAi: boolean) => {
    const raw = webUrl.trim();
    if (!raw || distillingWeb) return;
    setDistillingWeb(true);
    setWebError(null);
    try {
      const res = await api.workbench.rss.distillWebUrl.mutate({ url: raw, useAi });
      setWebUrl('');
      setLastWebResult({ noteId: res.noteId, title: res.title, useAi, distilled: res.distilled });
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success(
        !useAi
          ? `「${res.title}」已剪藏进知识库`
          : res.distilled?.engine === 'local'
            ? `「${res.title}」已用本地智能摘要存入知识库（云端 AI 未生效：${res.distilled.fallbackReason || '请检查 AI 设置'}）`
            : `「${res.title}」已完成 AI 提纯并存入知识库`,
      );
    } catch (err: any) {
      const msg = err?.message || '网页剪藏失败';
      setWebError(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setDistillingWeb(false);
    }
  };

  const totalUnread = feeds.reduce((sum, f) => sum + (f._count?.items || 0), 0);

  return (
    <div
      data-rss-stream-panel={fullPage ? 'full' : 'compact'}
      className={`rounded-2xl border border-default-200/70 bg-background/90 backdrop-blur-md shadow-sm flex flex-col gap-4 ${
        fullPage ? 'p-5 md:p-6' : 'p-4 md:p-5 gap-3.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-xl bg-warning/15 text-warning">
            <Icon icon="solar:feed-linear" width={20} height={20} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-bold leading-tight">RSS 与网页 AI 提纯</h2>
              {totalUnread > 0 && (
                <Chip size="sm" color="warning" variant="flat" className="h-5 text-[11px]">
                  {totalUnread} 未读
                </Chip>
              )}
            </div>
            <p className="text-xs text-default-400">订阅聚合 + 一键生成中文摘要、打标签存入知识库</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant={guideOpen ? 'flat' : 'light'}
            color={guideOpen ? 'primary' : 'default'}
            data-rss-guide-toggle="true"
            onPress={() => setGuideOpen((v) => !v)}
          >
            {guideOpen ? '收起说明' : '怎么用?'}
          </Button>
          <Tooltip content="刷新订阅源">
            <Button
              isIconOnly
              size="sm"
              variant="flat"
              isLoading={refreshing}
              onPress={handleRefresh}
            >
              <Icon icon="fluent:arrow-sync-12-filled" width={16} height={16} />
            </Button>
          </Tooltip>
          <Tooltip content="当前列表全部标为已读">
            <Button isIconOnly size="sm" variant="flat" onPress={handleMarkAllRead}>
              <Icon icon="solar:check-read-linear" width={17} height={17} />
            </Button>
          </Tooltip>
          <Button
            size="sm"
            variant="flat"
            color="warning"
            data-rss-manage-btn="true"
            onPress={() => {
              setAddFeedError(null);
              setManageOpen(true);
            }}
          >
            管理订阅 ({feeds.length})
          </Button>
        </div>
      </div>

      {(guideOpen || feeds.length === 0) && (
        <div
          data-rss-usage-guide="true"
          className="rounded-xl border border-warning/30 bg-warning/[0.06] px-3.5 py-2.5 text-xs text-default-700 dark:text-default-300 flex flex-col gap-1.5 leading-relaxed"
        >
          <div className="font-semibold text-foreground flex items-center gap-1.5">
            <Icon icon="solar:info-circle-linear" width={15} height={15} className="text-warning shrink-0" />
            <span>RSS 订阅使用说明</span>
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] sm:text-xs">
            <li>
              <strong>订阅网站 / 快讯页面</strong>：点右上角「管理订阅」→ 输入<strong>网站首页 / 资讯快讯网址</strong>（如 <code className="px-1 rounded bg-default-200/70">https://www.ruanyifeng.com/blog/</code> 或 <code className="px-1 rounded bg-default-200/70">https://www.theblockbeats.info/newsflash</code>），系统会自动探测 RSS，若无标准 RSS 则自动提取页面消息流。
            </li>
            <li>
              <strong>需要单篇正文深度总结怎么办</strong>：知乎、小红书、微信文章等不公开列表的站点，可将任意<strong>单篇文章网址</strong>直接粘贴到下方输入栏点击「纯剪藏」或「AI 提纯」，一样可以抓正文归纳存入笔记！
            </li>
          </ul>
        </div>
      )}

      {/* Arbitrary Webpage URL AI Distill Bar */}
      <div
        className={`flex flex-col gap-2 rounded-xl bg-default-50/70 p-2.5 border border-default-200/60 ${
          fullPage ? 'sm:flex-row sm:items-center' : ''
        }`}
      >
        <Input
          size="sm"
          variant="flat"
          value={webUrl}
          onValueChange={setWebUrl}
          placeholder="粘贴任意网页链接，抓取正文并 AI 提纯入库..."
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              handleDistillWebUrl(true);
            }
          }}
          className="w-full flex-1"
        />
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          <Tooltip content="不调 AI，直接剪藏网页正文进知识库">
            <Button
              size="sm"
              variant="flat"
              isDisabled={!webUrl.trim() || distillingWeb}
              onPress={() => handleDistillWebUrl(false)}
            >
              纯剪藏
            </Button>
          </Tooltip>
          <Button
            size="sm"
            color="secondary"
            data-rss-web-distill="true"
            isLoading={distillingWeb}
            isDisabled={!webUrl.trim()}
            onPress={() => handleDistillWebUrl(true)}
            startContent={!distillingWeb && <Icon icon="hugeicons:ai-beautify" width={14} height={14} />}
          >
            AI 提纯
          </Button>
        </div>
      </div>

      {webError && (
        <Alert
          color="danger"
          variant="faded"
          title={webError}
          onClose={() => setWebError(null)}
          className="text-xs py-2"
        />
      )}

      {lastWebResult && (
        <div
          data-rss-web-result="true"
          className="rounded-xl border border-success/30 bg-success/[0.06] px-3.5 py-2.5 text-xs flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-success">
              {lastWebResult.useAi
                ? lastWebResult.distilled?.engine === 'local'
                  ? `⚡ 已通过本地智能摘要入库：${lastWebResult.title}`
                  : `✨ 已完成 AI 提纯并入库：${lastWebResult.title}`
                : `📎 已剪藏入知识库：${lastWebResult.title}`}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {lastWebResult.noteId && (
                <button
                  type="button"
                  onClick={() =>
                    void openNoteInObsidian(lastWebResult.noteId!, () => navigate('/settings?tab=obsidian'))
                  }
                  className="text-secondary hover:underline text-[11px] font-medium cursor-pointer"
                >
                  在 Obsidian 打开
                </button>
              )}
              <button
                type="button"
                onClick={() => setLastWebResult(null)}
                className="text-default-400 hover:text-foreground text-[11px] cursor-pointer"
              >
                关闭
              </button>
            </div>
          </div>
          {lastWebResult.distilled?.summary && (
            <p className="text-default-700 leading-relaxed">{lastWebResult.distilled.summary}</p>
          )}
          {lastWebResult.distilled?.fallbackReason && (
            <p className="text-[11px] text-warning-600">
              云端 AI 提示：{lastWebResult.distilled.fallbackReason}
            </p>
          )}
        </div>
      )}

      {/* Filter & Feed Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          size="sm"
          variant="light"
          color="warning"
          selectedKey={filter}
          onSelectionChange={(k) => setFilter(k as RssFilter)}
        >
          <Tab key="unread" title="未读" />
          <Tab key="all" title="全部" />
          <Tab key="starred" title="星标" />
          <Tab key="saved" title="已入库" />
        </Tabs>

        {feeds.length > 0 && (
          <select
            value={selectedFeedId}
            onChange={(e) => setSelectedFeedId(e.target.value)}
            className="px-2.5 py-1 rounded-lg border border-default-200 bg-background text-xs max-w-[180px] truncate"
          >
            <option value="all">全部订阅源 ({feeds.length})</option>
            {feeds.map((f) => (
              <option key={f.id} value={String(f.id)}>
                {f.title} ({f._count?.items || 0})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Items Stream */}
      <div
        className={
          fullPage
            ? 'grid grid-cols-1 xl:grid-cols-2 gap-3'
            : 'flex flex-col gap-2 max-h-[600px] overflow-y-auto pr-0.5'
        }
      >
        {loading ? (
          <div className={`py-10 flex justify-center ${fullPage ? 'col-span-full' : ''}`}>
            <Spinner size="sm" />
          </div>
        ) : feeds.length === 0 ? (
          <div className={`py-10 flex flex-col items-center justify-center gap-3 text-center ${fullPage ? 'col-span-full' : ''}`}>
            <p className="text-sm text-default-400">尚未添加任何 RSS 订阅源</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                size="sm"
                variant="flat"
                color="warning"
                isLoading={refreshing}
                onPress={handleSeedStarterFeeds}
              >
                一键导入精选科技源
              </Button>
              <Button size="sm" color="primary" onPress={() => setManageOpen(true)}>
                添加订阅 / 导入 OPML
              </Button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className={`py-10 text-center text-sm text-default-400 ${fullPage ? 'col-span-full' : ''}`}>
            {filter === 'unread' ? '没有未读文章，可切换至「全部」或点击右上角刷新' : '暂无匹配条目'}
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border p-3 transition-all flex flex-col gap-2 ${
                item.isRead
                  ? 'border-default-100 bg-default-50/30 opacity-80'
                  : 'border-default-200/70 bg-background hover:border-warning/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-default-400">
                <div className="flex items-center gap-1.5 min-w-0">
                  {!item.isRead && <span className="w-2 h-2 rounded-full bg-warning shrink-0" />}
                  <SiteFavicon
                    icon={item.feed?.icon}
                    title={item.feed?.title || item.title}
                    url={item.link}
                    size={15}
                  />
                  <span className="truncate font-medium text-default-500">
                    {item.feed?.title || '网页剪藏'}
                  </span>
                </div>
                <span className="shrink-0">{dayjs(item.publishedAt).format('MM-DD HH:mm')}</span>
              </div>

              <div
                onClick={() => {
                  setPreviewItem(item);
                  if (!item.isRead) handleToggleItemState(item, { isRead: true });
                }}
                className="cursor-pointer group"
              >
                <h3 className="text-sm font-semibold leading-snug group-hover:text-primary transition-colors">
                  {item.title}
                </h3>
                {item.summary && (
                  <p className="text-xs text-default-500 line-clamp-2 mt-1 leading-relaxed">
                    {item.summary}
                  </p>
                )}
              </div>

              {item.aiSummary?.summary && (
                <div
                  data-rss-distill-summary="true"
                  className="rounded-lg bg-secondary/10 border border-secondary/20 p-2 text-xs text-default-700 flex flex-col gap-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-secondary">
                      {item.aiSummary.engine === 'local' ? '⚡ 本地智能提纯摘要' : '✨ AI 提纯摘要'}
                    </span>
                    {Array.isArray(item.aiSummary.tags) && item.aiSummary.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.aiSummary.tags.slice(0, 4).map((tag: string) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.2 rounded bg-secondary/15 text-secondary text-[10px]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="line-clamp-3">{item.aiSummary.summary}</p>
                  {item.aiSummary.fallbackReason && (
                    <div className="text-[11px] text-warning-600">
                      云端 AI 未生效（已自动降级为本地提取）：{item.aiSummary.fallbackReason}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    color={item.savedNoteId ? 'success' : 'secondary'}
                    variant="flat"
                    className="h-7 px-2.5 text-xs"
                    isLoading={distillingId === item.id}
                    onPress={() => handleDistillItem(item)}
                    startContent={
                      distillingId !== item.id && (
                        <Icon icon="hugeicons:ai-beautify" width={13} height={13} />
                      )
                    }
                  >
                    {item.savedNoteId ? '重新提纯' : 'AI 提纯入库'}
                  </Button>

                  {!item.savedNoteId && (
                    <Button
                      size="sm"
                      variant="light"
                      className="h-7 px-2 text-xs"
                      isLoading={savingRawId === item.id}
                      onPress={() => handleSaveRawItem(item)}
                    >
                      纯收藏
                    </Button>
                  )}

                  {item.savedNoteId && (
                    <Tooltip content="同步并在 Obsidian 中打开">
                      <Button
                        size="sm"
                        variant="light"
                        color="primary"
                        className="h-7 px-2 text-xs"
                        onPress={() =>
                          void openNoteInObsidian(item.savedNoteId, () => navigate('/settings?tab=obsidian'))
                        }
                        startContent={<Icon icon="hugeicons:file-link" width={13} height={13} />}
                      >
                        Obsidian
                      </Button>
                    </Tooltip>
                  )}
                </div>

                <div className="flex items-center gap-0.5">
                  <Tooltip content={item.isStarred ? '取消星标' : '加星标'}>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      className="min-w-7 w-7 h-7"
                      onPress={() => handleToggleItemState(item, { isStarred: !item.isStarred })}
                    >
                      <Icon
                        icon={item.isStarred ? 'solar:star-bold' : 'solar:star-linear'}
                        width={15}
                        height={15}
                        className={item.isStarred ? 'text-warning' : 'text-default-400'}
                      />
                    </Button>
                  </Tooltip>
                  <Tooltip content={item.isRead ? '标为未读' : '标为已读'}>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      className="min-w-7 w-7 h-7"
                      onPress={() => handleToggleItemState(item, { isRead: !item.isRead })}
                    >
                      <Icon icon="solar:eye-linear" width={15} height={15} className="text-default-400" />
                    </Button>
                  </Tooltip>
                  {item.link && (
                    <Tooltip content="新标签页打开原文">
                      <a href={item.link} target="_blank" rel="noopener noreferrer">
                        <Button isIconOnly as="span" size="sm" variant="light" className="min-w-7 w-7 h-7">
                          <Icon icon="hugeicons:share-05" width={14} height={14} className="text-default-400" />
                        </Button>
                      </a>
                    </Tooltip>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Article Reader Modal */}
      <Modal
        isOpen={!!previewItem}
        onOpenChange={(open) => !open && setPreviewItem(null)}
        size="2xl"
        scrollBehavior="inside"
      >
        <ModalContent>
          {previewItem && (
            <>
              <ModalHeader className="flex flex-col gap-1">
                <span className="text-xs font-normal text-default-400">
                  {previewItem.feed?.title} · {dayjs(previewItem.publishedAt).format('YYYY-MM-DD HH:mm')}
                </span>
                <span className="text-base font-bold">{previewItem.title}</span>
              </ModalHeader>
              <ModalBody className="flex flex-col gap-3 text-sm leading-relaxed">
                {previewItem.aiSummary?.summary && (
                  <div className="rounded-xl bg-secondary/10 border border-secondary/25 p-3.5 flex flex-col gap-2">
                    <div className="font-bold text-secondary text-xs">
                      {previewItem.aiSummary.engine === 'local' ? '⚡ 本地智能核心提纯' : '✨ AI 核心提纯'}
                    </div>
                    <p className="text-sm">{previewItem.aiSummary.summary}</p>
                    {previewItem.aiSummary.keyPoints?.length > 0 && (
                      <ul className="list-disc pl-5 text-xs space-y-1">
                        {previewItem.aiSummary.keyPoints.map((pt: string, idx: number) => (
                          <li key={idx}>{pt}</li>
                        ))}
                      </ul>
                    )}
                    {previewItem.aiSummary.fallbackReason && (
                      <div className="text-[11px] text-warning-600">
                        云端 AI 未生效（已使用本地摘要提取）：{previewItem.aiSummary.fallbackReason}
                      </div>
                    )}
                  </div>
                )}
                <div className="whitespace-pre-wrap text-default-700 text-sm">
                  {previewItem.content || previewItem.summary || '（无内嵌正文，请点击下方打开原文链接或直接运行 AI 提纯自动抓取网页）'}
                </div>
              </ModalBody>
              <ModalFooter className="justify-between">
                <div>
                  {previewItem.link && (
                    <a href={previewItem.link} target="_blank" rel="noopener noreferrer">
                      <Button size="sm" variant="flat">
                        打开原文网页
                      </Button>
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    size="sm"
                    color="secondary"
                    isLoading={distillingId === previewItem.id}
                    onPress={() => handleDistillItem(previewItem)}
                  >
                    ✨ 一键 AI 提纯入库
                  </Button>
                  <Button size="sm" variant="light" onPress={() => setPreviewItem(null)}>
                    关闭
                  </Button>
                </div>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Manage Subscriptions & OPML Modal */}
      <Modal
        isOpen={manageOpen}
        onOpenChange={(open) => {
          setManageOpen(open);
          if (!open) setAddFeedError(null);
        }}
        size="xl"
        scrollBehavior="inside"
      >
        <ModalContent>
          <ModalHeader className="text-base font-bold">管理 RSS 订阅源与 OPML 导入</ModalHeader>
          <ModalBody className="flex flex-col gap-5">
            <div className="flex flex-col gap-2.5 rounded-xl border border-default-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-default-600">
                  添加单个网站或 RSS / Atom 订阅
                </span>
                <span className="text-[11px] text-default-400">
                  自动探测 RSS，无 RSS 时自动抓取网页消息列表
                </span>
              </div>
              {addFeedError && (
                <Alert
                  color="danger"
                  variant="faded"
                  title={addFeedError}
                  className="text-xs py-2"
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  size="sm"
                  label="网站首页、快讯页或 Feed 地址"
                  placeholder="如 https://www.theblockbeats.info/newsflash 或 ruanyifeng.com/blog/"
                  value={newFeedUrl}
                  onValueChange={(v) => {
                    setNewFeedUrl(v);
                    if (addFeedError) setAddFeedError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleAddFeed();
                    }
                  }}
                  className="sm:col-span-2"
                />
                <Input
                  size="sm"
                  label="分类（可选）"
                  placeholder="默认"
                  value={newFeedCategory}
                  onValueChange={setNewFeedCategory}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Input
                  size="sm"
                  placeholder="自定义名称（留空自动读取网站/订阅标题）"
                  value={newFeedTitle}
                  onValueChange={setNewFeedTitle}
                  className="flex-1"
                />
                <Button
                  size="sm"
                  color="primary"
                  data-rss-add-submit="true"
                  isLoading={addingFeed}
                  isDisabled={!newFeedUrl.trim()}
                  onPress={() => void handleAddFeed()}
                >
                  添加订阅
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-default-100">
                <span className="text-[11px] text-default-400 mr-0.5">
                  快速试用精选源：
                </span>
                {PRESET_RSS_FEEDS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    disabled={addingFeed}
                    onClick={() => void handleAddFeed(preset)}
                    className="px-2 py-0.5 rounded-full border border-default-200 bg-default-50 hover:border-warning hover:text-warning text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    + {preset.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-default-200 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-default-600">批量导入 OPML</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".opml,.xml,text/xml"
                  className="hidden"
                  onChange={handleOpmlFileSelect}
                />
                <Button
                  size="sm"
                  variant="flat"
                  onPress={() => fileInputRef.current?.click()}
                >
                  选择 .opml 文件
                </Button>
              </div>
              <Textarea
                minRows={2}
                maxRows={4}
                placeholder="选择 OPML 文件或直接在此粘贴 OPML XML 内容..."
                value={opmlText}
                onValueChange={setOpmlText}
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  color="secondary"
                  isLoading={importingOpml}
                  isDisabled={!opmlText.trim()}
                  onPress={handleImportOpml}
                >
                  开始导入 OPML
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-xs font-bold text-default-600">
                已订阅源 ({feeds.length})
              </div>
              {feeds.length === 0 ? (
                <div className="text-xs text-default-400 py-3 text-center">暂无订阅源</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {feeds.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-default-200/70 px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <SiteFavicon icon={f.icon} title={f.title} url={f.siteUrl || f.feedUrl} size={18} />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">
                            {f.title}{' '}
                            <span className="text-xs text-default-400">· {f.category}</span>
                          </div>
                          <div className="text-[11px] text-default-400 truncate">{f.feedUrl}</div>
                          {f.lastError && (
                            <div className="text-[11px] text-danger truncate">
                              最近异常：{f.lastError}
                            </div>
                          )}
                        </div>
                      </div>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        color="danger"
                        onPress={() => handleDeleteFeed(f)}
                      >
                        <Icon icon="hugeicons:delete-02" width={15} height={15} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setManageOpen(false)}>
              完成
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
};
