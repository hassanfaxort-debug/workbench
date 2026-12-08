import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Spinner,
  Tab,
  Tabs,
  Tooltip,
} from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { SiteFavicon } from './SiteFavicon';

export interface BookmarkHubProps {
  fullPage?: boolean;
}

export const BookmarkHub: React.FC<BookmarkHubProps> = ({ fullPage = false }) => {
  const [groups, setGroups] = useState<any[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Bookmark modal
  const [bmModalOpen, setBmModalOpen] = useState(false);
  const [editingBm, setEditingBm] = useState<any | null>(null);
  const [bmGroupId, setBmGroupId] = useState<string>('');
  const [bmUrl, setBmUrl] = useState('');
  const [bmTitle, setBmTitle] = useState('');
  const [bmDesc, setBmDesc] = useState('');
  const [bmIcon, setBmIcon] = useState('');
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [savingBm, setSavingBm] = useState(false);

  // Group modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any | null>(null);
  const [groupName, setGroupName] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.workbench.bookmarks.listGroups.query();
      setGroups(res || []);
    } catch (err) {
      console.error('Failed to load bookmarks:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  const openAddBookmark = (defaultGroupId?: number) => {
    if (groups.length === 0) {
      openAddGroup();
      return;
    }
    setEditingBm(null);
    const gid = defaultGroupId || (selectedGroupId !== 'all' ? Number(selectedGroupId) : groups[0]?.id);
    setBmGroupId(String(gid));
    setBmUrl('');
    setBmTitle('');
    setBmDesc('');
    setBmIcon('');
    setBmModalOpen(true);
  };

  const openEditBookmark = (bm: any) => {
    setEditingBm(bm);
    setBmGroupId(String(bm.groupId));
    setBmUrl(bm.url);
    setBmTitle(bm.title);
    setBmDesc(bm.description || '');
    setBmIcon(bm.icon || '');
    setBmModalOpen(true);
  };

  const handleAutoFetchUrl = async () => {
    const raw = bmUrl.trim();
    if (!raw || fetchingMeta) return;
    setFetchingMeta(true);
    try {
      const meta = await api.workbench.bookmarks.fetchMeta.mutate({ url: raw });
      setBmUrl(meta.url);
      if (!bmTitle.trim()) setBmTitle(meta.title);
      if (!bmDesc.trim() && meta.description) setBmDesc(meta.description);
      if (!bmIcon.trim() && meta.icon) setBmIcon(meta.icon);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '自动抓取网页信息失败');
    } finally {
      setFetchingMeta(false);
    }
  };

  const handleSaveBookmark = async () => {
    if (!bmUrl.trim() || !bmGroupId || savingBm) return;
    setSavingBm(true);
    try {
      await api.workbench.bookmarks.upsertBookmark.mutate({
        id: editingBm?.id,
        groupId: Number(bmGroupId),
        url: bmUrl.trim(),
        title: bmTitle.trim() || undefined,
        description: bmDesc.trim() || undefined,
        icon: bmIcon.trim() || undefined,
      });
      setBmModalOpen(false);
      RootStore.Get(ToastPlugin).success(editingBm ? '书签已更新' : '书签已添加');
      await loadGroups();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存书签失败');
    } finally {
      setSavingBm(false);
    }
  };

  const handleDeleteBookmark = (bm: any) => {
    showTipsDialog({
      size: 'sm',
      title: '确认删除书签',
      content: `确定要删除「${bm.title}」吗？`,
      onConfirm: async () => {
        await api.workbench.bookmarks.deleteBookmark.mutate({ id: bm.id });
        RootStore.Get(DialogStandaloneStore).close();
        RootStore.Get(ToastPlugin).success('已删除书签');
        await loadGroups();
      },
    });
  };

  const openAddGroup = () => {
    setEditingGroup(null);
    setGroupName('');
    setGroupModalOpen(true);
  };

  const openEditGroup = (group: any) => {
    setEditingGroup(group);
    setGroupName(group.name);
    setGroupModalOpen(true);
  };

  const handleSaveGroup = async () => {
    if (!groupName.trim() || savingGroup) return;
    setSavingGroup(true);
    try {
      await api.workbench.bookmarks.upsertGroup.mutate({
        id: editingGroup?.id,
        name: groupName.trim(),
      });
      setGroupModalOpen(false);
      RootStore.Get(ToastPlugin).success(editingGroup ? '分组已重命名' : '分组已创建');
      await loadGroups();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存分组失败');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteGroup = (group: any) => {
    showTipsDialog({
      size: 'sm',
      title: '确认删除分组',
      content: `删除分组「${group.name}」会同时移除其下 ${group.bookmarks?.length || 0} 个书签，确认继续？`,
      onConfirm: async () => {
        await api.workbench.bookmarks.deleteGroup.mutate({ id: group.id });
        if (selectedGroupId === String(group.id)) setSelectedGroupId('all');
        RootStore.Get(DialogStandaloneStore).close();
        RootStore.Get(ToastPlugin).success('分组已删除');
        await loadGroups();
      },
    });
  };

  const handleSeedDefaults = async () => {
    try {
      await api.workbench.bookmarks.seedDefaults.mutate();
      await loadGroups();
      RootStore.Get(ToastPlugin).success('已生成示例书签分组');
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '初始化失败');
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = (
    selectedGroupId === 'all'
      ? groups
      : groups.filter((g) => String(g.id) === selectedGroupId)
  ).map((g) => {
    if (!normalizedQuery) return g;
    const filtered = (g.bookmarks || []).filter((bm: any) =>
      `${bm.title || ''} ${bm.url || ''} ${bm.description || ''}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
    return { ...g, bookmarks: filtered };
  }).filter((g) => !normalizedQuery || (g.bookmarks?.length || 0) > 0);

  return (
    <div
      data-bookmarks-hub={fullPage ? 'full' : 'compact'}
      className={`rounded-2xl border border-default-200/70 bg-background/90 backdrop-blur-md shadow-sm flex flex-col gap-4 ${
        fullPage ? 'p-5 md:p-6' : 'p-4 md:p-5 gap-3.5'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-xl bg-secondary/10 text-secondary">
            <Icon icon="solar:bookmark-square-minimalistic-linear" width={20} height={20} />
          </div>
          <div>
            <h2 className="text-base font-bold leading-tight">常用书签与快捷导航</h2>
            <p className="text-xs text-default-400">高频工作网站分组导航，填网址自动抓取图标与标题</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="flat" onPress={openAddGroup}>
            + 新建分组
          </Button>
          <Button size="sm" color="primary" onPress={() => openAddBookmark()}>
            + 添加书签
          </Button>
        </div>
      </div>

      {/* Group Tabs & Quick Filter Search */}
      {groups.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="overflow-x-auto max-w-full">
            <Tabs
              size="sm"
              variant="light"
              color="secondary"
              selectedKey={selectedGroupId}
              onSelectionChange={(k) => setSelectedGroupId(String(k))}
            >
              <Tab key="all" title="全部分组" />
              {groups.map((g) => (
                <Tab key={String(g.id)} title={`${g.name} (${g.bookmarks?.length || 0})`} />
              ))}
            </Tabs>
          </div>
          {fullPage && (
            <Input
              size="sm"
              isClearable
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="搜索书签名称、网址或备注..."
              startContent={
                <Icon icon="hugeicons:search-01" width={14} height={14} className="text-desc" />
              }
              className="w-full sm:w-64"
            />
          )}
        </div>
      )}

      {/* Bookmarks Content */}
      {loading ? (
        <div className="py-8 flex justify-center">
          <Spinner size="sm" />
        </div>
      ) : groups.length === 0 ? (
        <div className="py-8 flex flex-col items-center justify-center gap-3 text-center">
          <p className="text-sm text-default-400">还没有书签分组，可以先一键导入常用示例或新建分组</p>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="flat" color="secondary" onPress={handleSeedDefaults}>
              一键生成示例导航
            </Button>
            <Button size="sm" color="primary" onPress={openAddGroup}>
              新建第一个分组
            </Button>
          </div>
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="py-10 text-center text-sm text-default-400">
          未找到匹配「{searchQuery}」的书签
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {visibleGroups.map((group) => (
            <div key={group.id} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-default-500">
                  <Icon icon={group.icon || 'solar:folder-with-files-linear'} width={15} height={15} />
                  <span>{group.name}</span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="light"
                    className="h-6 px-2 text-xs min-w-0"
                    onPress={() => openAddBookmark(group.id)}
                  >
                    + 添加
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    className="h-6 w-6 min-w-6"
                    onPress={() => openEditGroup(group)}
                  >
                    <Icon icon="hugeicons:edit-02" width={13} height={13} className="text-default-400" />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    color="danger"
                    className="h-6 w-6 min-w-6"
                    onPress={() => handleDeleteGroup(group)}
                  >
                    <Icon icon="hugeicons:delete-02" width={13} height={13} />
                  </Button>
                </div>
              </div>

              {(!group.bookmarks || group.bookmarks.length === 0) ? (
                <div className="text-xs text-default-400 py-2 px-3 rounded-xl border border-dashed border-default-200">
                  此分组暂无书签，点击右上角「+ 添加」放入常用网址
                </div>
              ) : (
                <div
                  className={
                    fullPage
                      ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'
                      : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2'
                  }
                >
                  {group.bookmarks.map((bm: any) => (
                    <div
                      key={bm.id}
                      className="group relative flex items-center gap-2.5 rounded-xl border border-default-200/60 bg-default-50/40 hover:bg-default-100/70 hover:border-secondary/50 px-3 py-2.5 transition-all"
                    >
                      <a
                        href={bm.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 min-w-0 flex-1"
                      >
                        <SiteFavicon icon={bm.icon} title={bm.title} url={bm.url} size={22} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate text-foreground">{bm.title}</div>
                          <div className="text-[11px] text-default-400 truncate">
                            {bm.description || bm.url.replace(/^https?:\/\//, '')}
                          </div>
                        </div>
                      </a>

                      <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                        <Tooltip content="编辑">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="light"
                            className="min-w-6 w-6 h-6"
                            onPress={() => openEditBookmark(bm)}
                          >
                            <Icon icon="hugeicons:edit-02" width={13} height={13} className="text-default-500" />
                          </Button>
                        </Tooltip>
                        <Tooltip content="删除">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="light"
                            color="danger"
                            className="min-w-6 w-6 h-6"
                            onPress={() => handleDeleteBookmark(bm)}
                          >
                            <Icon icon="hugeicons:delete-02" width={13} height={13} />
                          </Button>
                        </Tooltip>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Bookmark Modal */}
      <Modal isOpen={bmModalOpen} onOpenChange={setBmModalOpen} size="md">
        <ModalContent>
          <ModalHeader className="text-base font-bold">
            {editingBm ? '编辑书签' : '添加书签'}
          </ModalHeader>
          <ModalBody className="flex flex-col gap-3">
            <Select
              label="所属分组"
              selectedKeys={bmGroupId ? [bmGroupId] : []}
              onSelectionChange={(keys) => {
                const v = Array.from(keys)[0];
                if (v) setBmGroupId(String(v));
              }}
            >
              {groups.map((g) => (
                <SelectItem key={String(g.id)}>{g.name}</SelectItem>
              ))}
            </Select>

            <div className="flex items-end gap-2">
              <Input
                label="网址 URL"
                placeholder="例如 https://github.com"
                value={bmUrl}
                onValueChange={setBmUrl}
                onBlur={() => {
                  if (bmUrl.trim() && !bmTitle.trim()) {
                    handleAutoFetchUrl();
                  }
                }}
                className="flex-1"
              />
              <Button
                size="md"
                variant="flat"
                isLoading={fetchingMeta}
                isDisabled={!bmUrl.trim()}
                onPress={handleAutoFetchUrl}
              >
                抓取信息
              </Button>
            </div>

            <Input
              label="名称（留空保存时也会自动抓取）"
              placeholder="网站标题"
              value={bmTitle}
              onValueChange={setBmTitle}
            />

            <Input
              label="简短备注（可选）"
              placeholder="用途说明"
              value={bmDesc}
              onValueChange={setBmDesc}
            />

            <Input
              label="图标地址或 Iconify 名称（可选）"
              placeholder="自动获取，也可手动修改"
              value={bmIcon}
              onValueChange={setBmIcon}
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setBmModalOpen(false)}>
              取消
            </Button>
            <Button
              color="primary"
              isLoading={savingBm}
              isDisabled={!bmUrl.trim() || !bmGroupId}
              onPress={handleSaveBookmark}
            >
              保存
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Add / Edit Group Modal */}
      <Modal isOpen={groupModalOpen} onOpenChange={setGroupModalOpen} size="sm">
        <ModalContent>
          <ModalHeader className="text-base font-bold">
            {editingGroup ? '编辑分组名称' : '新建书签分组'}
          </ModalHeader>
          <ModalBody>
            <Input
              label="分组名称"
              placeholder="例如：日常办公、开发文档、设计灵感"
              value={groupName}
              onValueChange={setGroupName}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSaveGroup();
                }
              }}
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setGroupModalOpen(false)}>
              取消
            </Button>
            <Button
              color="primary"
              isLoading={savingGroup}
              isDisabled={!groupName.trim()}
              onPress={handleSaveGroup}
            >
              保存
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
};
