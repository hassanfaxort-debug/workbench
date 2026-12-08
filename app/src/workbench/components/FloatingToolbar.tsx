import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Tab,
  Tabs,
  Tooltip,
} from '@heroui/react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { eventBus } from '@/lib/event';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import { BUILTIN_TOOL_MAP, BUILTIN_TOOL_REGISTRY } from '../tools/registry';
import { SiteFavicon } from './SiteFavicon';
import {
  moveUnlockedItems,
  sanitizeWorkbenchPrefs,
  toggleIdInList,
} from '../../../../shared/workbench/prefs';

interface SortableToolItemProps {
  tool: any;
  isActive: boolean;
  isLocked: boolean;
  onActivate: (tool: any) => void;
  onToggleLock: (toolId: string) => void;
  onOpenMenu: (tool: any, x: number, y: number) => void;
}

const SortableToolItem: React.FC<SortableToolItemProps> = ({
  tool,
  isActive,
  isLocked,
  onActivate,
  onToggleLock,
  onOpenMenu,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tool.id,
    disabled: isLocked,
  });
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { role: _dndRole, ...dndAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Transform.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="relative">
      <Tooltip
        content={
          isLocked
            ? `${tool.title}（已固定位置 · 右键可解除固定）`
            : `${tool.title}（右键固定/编辑/删除，拖拽排序）`
        }
        placement="left"
      >
        <button
          type="button"
          {...(!isLocked ? dndAttributes : {})}
          {...(!isLocked ? listeners : {})}
          onClick={() => onActivate(tool)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenMenu(tool, e.clientX, e.clientY);
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (!touch) return;
            const { clientX, clientY } = touch;
            longPressTimer.current = setTimeout(() => {
              onOpenMenu(tool, clientX, clientY);
            }, 520);
          }}
          onTouchEnd={() => {
            if (longPressTimer.current) clearTimeout(longPressTimer.current);
          }}
          onTouchMove={() => {
            if (longPressTimer.current) clearTimeout(longPressTimer.current);
          }}
          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer border ${
            isActive
              ? 'bg-primary text-primary-foreground border-primary shadow-md scale-105'
              : isLocked
                ? 'bg-amber-500/[0.06] border-amber-500/45 text-foreground hover:bg-default-100'
                : 'bg-background/90 hover:bg-default-100 border-default-200/70 text-foreground'
          }`}
        >
          <SiteFavicon
            icon={tool.icon}
            title={tool.title}
            url={tool.url}
            size={20}
          />
        </button>
      </Tooltip>
      {isLocked && (
        <button
          type="button"
          data-floating-tool-lock={String(tool.id)}
          title="已固定位置，点击解锁"
          aria-label={`解锁 ${tool.title} 位置`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleLock(String(tool.id));
          }}
          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-white shadow flex items-center justify-center cursor-pointer hover:bg-amber-600"
        >
          <Icon icon="solar:lock-keyhole-linear" width={10} height={10} />
        </button>
      )}
    </div>
  );
};

export const FloatingToolbar: React.FC = () => {
  const [tools, setTools] = useState<any[]>([]);
  const [lockedToolIds, setLockedToolIds] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768,
  );
  const [activeBuiltinKey, setActiveBuiltinKey] = useState<string | null>(null);

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{ tool: any; x: number; y: number } | null>(null);

  // Add modal state
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'web' | 'builtin'>('web');
  const [webUrl, setWebUrl] = useState('');
  const [webTitle, setWebTitle] = useState('');
  const [webIcon, setWebIcon] = useState('');
  const [fetchingWebMeta, setFetchingWebMeta] = useState(false);
  const [savingWeb, setSavingWeb] = useState(false);

  // Edit modal state
  const [editingTool, setEditingTool] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editIcon, setEditIcon] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

  const loadTools = useCallback(async () => {
    try {
      const [list, prefs] = await Promise.all([
        api.workbench.tools.list.query(),
        api.workbench.prefs.get.query().catch(() => null),
      ]);
      setTools(list || []);
      if (prefs) {
        setLockedToolIds(sanitizeWorkbenchPrefs(prefs).lockedFloatingToolIds);
      }
      // Share cached tool list for ⌘K GlobalSearch integration
      (window as any).__WORKBENCH_TOOLS__ = list || [];
    } catch (err) {
      console.error('Failed to load toolbar:', err);
    }
  }, []);

  const toggleToolLock = useCallback(
    async (toolId: string) => {
      const next = toggleIdInList(lockedToolIds, toolId);
      setLockedToolIds(next);
      setCtxMenu(null);
      try {
        const saved = await api.workbench.prefs.saveFloatingToolsLock.mutate({
          lockedFloatingToolIds: next,
        });
        setLockedToolIds(sanitizeWorkbenchPrefs(saved).lockedFloatingToolIds);
      } catch {
        // Keep optimistic state
      }
    },
    [lockedToolIds],
  );

  useEffect(() => {
    loadTools();
  }, [loadTools]);

  useEffect(() => {
    const handleOpenBuiltin = (key: string) => {
      if (BUILTIN_TOOL_MAP.has(key)) {
        setActiveBuiltinKey(key);
      }
    };
    eventBus.on('workbench:open-builtin-tool', handleOpenBuiltin);
    const closeCtx = () => setCtxMenu(null);
    window.addEventListener('click', closeCtx);
    return () => {
      eventBus.off('workbench:open-builtin-tool', handleOpenBuiltin);
      window.removeEventListener('click', closeCtx);
    };
  }, []);

  const handleActivateTool = (tool: any) => {
    if (tool.kind === 'builtin' && tool.builtinKey) {
      setActiveBuiltinKey((prev) => (prev === tool.builtinKey ? null : tool.builtinKey));
    } else if (tool.url) {
      window.open(tool.url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const reordered = moveUnlockedItems(
      tools,
      (t) => String(t.id),
      String(active.id),
      String(over.id),
      new Set(lockedToolIds),
    );
    if (reordered.every((t, idx) => t.id === tools[idx]?.id)) return;
    setTools(reordered);
    (window as any).__WORKBENCH_TOOLS__ = reordered;
    try {
      await api.workbench.tools.reorder.mutate({
        orderedIds: reordered.map((t) => t.id),
      });
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存排序失败');
      loadTools();
    }
  };

  const handleFetchWebMeta = async () => {
    const raw = webUrl.trim();
    if (!raw || fetchingWebMeta) return;
    setFetchingWebMeta(true);
    try {
      const meta = await api.workbench.tools.fetchUrlMeta.mutate({ url: raw });
      setWebUrl(meta.url);
      if (!webTitle.trim()) setWebTitle(meta.title);
      if (!webIcon.trim() && meta.icon) setWebIcon(meta.icon);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '自动抓取失败');
    } finally {
      setFetchingWebMeta(false);
    }
  };

  const handleAddWebTool = async () => {
    if (!webUrl.trim() || savingWeb) return;
    setSavingWeb(true);
    try {
      await api.workbench.tools.upsertWebTool.mutate({
        url: webUrl.trim(),
        title: webTitle.trim() || undefined,
        icon: webIcon.trim() || undefined,
      });
      setWebUrl('');
      setWebTitle('');
      setWebIcon('');
      setAddOpen(false);
      RootStore.Get(ToastPlugin).success('网页工具已添加至工具栏');
      await loadTools();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '添加失败');
    } finally {
      setSavingWeb(false);
    }
  };

  const handleToggleBuiltin = async (builtinKey: string, enabled: boolean) => {
    try {
      await api.workbench.tools.setBuiltinEnabled.mutate({ builtinKey, enabled });
      await loadTools();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '更新失败');
    }
  };

  const openEditTool = (tool: any) => {
    setCtxMenu(null);
    setEditingTool(tool);
    setEditTitle(tool.title || '');
    setEditUrl(tool.url || '');
    setEditIcon(tool.icon || '');
  };

  const handleSaveEdit = async () => {
    if (!editingTool || !editTitle.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await api.workbench.tools.updateTool.mutate({
        id: editingTool.id,
        title: editTitle.trim(),
        url: editingTool.kind === 'web' ? editUrl.trim() : undefined,
        icon: editIcon.trim(),
      });
      setEditingTool(null);
      RootStore.Get(ToastPlugin).success('工具已更新');
      await loadTools();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存失败');
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDeleteTool = (tool: any) => {
    setCtxMenu(null);
    showTipsDialog({
      size: 'sm',
      title: '确认删除工具',
      content: `确定从常用工具栏中移除「${tool.title}」吗？`,
      onConfirm: async () => {
        await api.workbench.tools.deleteTool.mutate({ id: tool.id });
        if (tool.kind === 'builtin' && activeBuiltinKey === tool.builtinKey) {
          setActiveBuiltinKey(null);
        }
        RootStore.Get(DialogStandaloneStore).close();
        RootStore.Get(ToastPlugin).success('工具已移除');
        await loadTools();
      },
    });
  };

  const activeBuiltinDef = activeBuiltinKey ? BUILTIN_TOOL_MAP.get(activeBuiltinKey) : null;
  const ActiveToolComponent = activeBuiltinDef?.component;
  const enabledBuiltinSet = new Set(
    tools.filter((t) => t.kind === 'builtin').map((t) => t.builtinKey),
  );

  return (
    <>
      {/* Right Floating Dock */}
      <div className="fixed right-2.5 top-1/2 -translate-y-1/2 z-40 flex items-center">
        {collapsed ? (
          <Tooltip content="展开常用工具栏" placement="left">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="w-7 h-14 rounded-l-xl border border-default-200 bg-background/90 backdrop-blur-md shadow-md flex items-center justify-center hover:bg-default-100 cursor-pointer"
            >
              <Icon icon="mdi:chevron-left" width={18} height={18} />
            </button>
          </Tooltip>
        ) : (
          <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-default-200/80 bg-background/85 backdrop-blur-xl p-1.5 shadow-lg max-h-[78vh]">
            <Tooltip content="搜索工具与全局命令 (⌘K)" placement="left">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={() => eventBus.emit('open-global-search')}
                className="min-w-9 w-9 h-7 text-default-500 hover:text-primary text-xs font-mono"
              >
                ⌘K
              </Button>
            </Tooltip>

            <div className="w-6 h-[1px] bg-default-200/70" />

            <div className="flex flex-col gap-1.5 overflow-y-auto hide-scrollbar py-0.5">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={tools.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {tools.map((tool) => (
                    <SortableToolItem
                      key={tool.id}
                      tool={tool}
                      isActive={tool.kind === 'builtin' && activeBuiltinKey === tool.builtinKey}
                      isLocked={lockedToolIds.includes(String(tool.id))}
                      onActivate={handleActivateTool}
                      onToggleLock={(id) => void toggleToolLock(id)}
                      onOpenMenu={(t, x, y) => setCtxMenu({ tool: t, x, y })}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </div>

            <div className="w-6 h-[1px] bg-default-200/70" />

            <Tooltip content="添加常用工具（网页工具 / 内置工具）" placement="left">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="w-9 h-9 rounded-xl bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground flex items-center justify-center transition-colors cursor-pointer font-bold text-lg"
              >
                +
              </button>
            </Tooltip>

            <Tooltip content="收起工具栏" placement="left">
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="w-9 h-6 rounded-lg flex items-center justify-center text-default-400 hover:bg-default-100 cursor-pointer"
              >
                <Icon icon="mdi:chevron-right" width={16} height={16} />
              </button>
            </Tooltip>
          </div>
        )}
      </div>

      {/* Right-Click / Long-Press Context Menu */}
      {ctxMenu && (
        <div
          style={{
            position: 'fixed',
            top: Math.min(ctxMenu.y, window.innerHeight - 135),
            left: Math.max(12, ctxMenu.x - 132),
            zIndex: 80,
          }}
          onClick={(e) => e.stopPropagation()}
          className="w-32 rounded-xl border border-default-200 bg-background shadow-xl p-1 flex flex-col text-xs"
        >
          <button
            type="button"
            onClick={() => void toggleToolLock(String(ctxMenu.tool.id))}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-default-100 text-left cursor-pointer"
          >
            <Icon
              icon={
                lockedToolIds.includes(String(ctxMenu.tool.id))
                  ? 'solar:lock-unlocked-linear'
                  : 'solar:lock-keyhole-linear'
              }
              width={14}
              height={14}
            />
            <span>
              {lockedToolIds.includes(String(ctxMenu.tool.id))
                ? '解除固定'
                : '固定位置'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openEditTool(ctxMenu.tool)}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-default-100 text-left cursor-pointer"
          >
            <Icon icon="hugeicons:edit-02" width={14} height={14} />
            <span>编辑工具</span>
          </button>
          <button
            type="button"
            onClick={() => confirmDeleteTool(ctxMenu.tool)}
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-danger/10 text-danger text-left cursor-pointer"
          >
            <Icon icon="hugeicons:delete-02" width={14} height={14} />
            <span>删除工具</span>
          </button>
        </div>
      )}

      {/* Side Drawer for Built-in Tools (Non-navigating) */}
      {activeBuiltinDef && ActiveToolComponent && (
        <div className="fixed inset-y-0 right-16 z-40 w-[calc(100vw-4.5rem)] max-w-[430px] p-2.5 pointer-events-none flex flex-col justify-center">
          <div className="pointer-events-auto max-h-[88vh] flex flex-col rounded-2xl border border-default-200 bg-background/95 backdrop-blur-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-default-200/70">
              <div className="flex items-center gap-2">
                <Icon icon={activeBuiltinDef.icon} width={20} height={20} className="text-primary" />
                <div>
                  <h3 className="text-sm font-bold leading-tight">{activeBuiltinDef.title}</h3>
                  <p className="text-[11px] text-default-400">{activeBuiltinDef.description}</p>
                </div>
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={() => setActiveBuiltinKey(null)}
              >
                <Icon icon="ph:x-bold" width={15} height={15} />
              </Button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <ActiveToolComponent />
            </div>
          </div>
        </div>
      )}

      {/* Add Tool Modal */}
      <Modal isOpen={addOpen} onOpenChange={setAddOpen} size="md">
        <ModalContent>
          <ModalHeader className="text-base font-bold">添加常用工具</ModalHeader>
          <ModalBody className="flex flex-col gap-3.5">
            <Tabs
              size="sm"
              color="primary"
              selectedKey={addTab}
              onSelectionChange={(k) => setAddTab(k as 'web' | 'builtin')}
            >
              <Tab key="web" title="添加网页工具" />
              <Tab key="builtin" title="添加内置工具" />
            </Tabs>

            {addTab === 'web' ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-end gap-2">
                  <Input
                    label="工具网址 URL"
                    placeholder="例如 https://translate.google.com"
                    value={webUrl}
                    onValueChange={setWebUrl}
                    onBlur={() => {
                      if (webUrl.trim() && !webTitle.trim()) handleFetchWebMeta();
                    }}
                    className="flex-1"
                  />
                  <Button
                    variant="flat"
                    isLoading={fetchingWebMeta}
                    isDisabled={!webUrl.trim()}
                    onPress={handleFetchWebMeta}
                  >
                    自动抓取
                  </Button>
                </div>
                <Input
                  label="工具名称（留空自动获取）"
                  placeholder="显示名称"
                  value={webTitle}
                  onValueChange={setWebTitle}
                />
                <Input
                  label="图标链接或 Iconify 名称（可选）"
                  placeholder="自动获取网站图标，也可手动修改"
                  value={webIcon}
                  onValueChange={setWebIcon}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-[340px] overflow-y-auto">
                {BUILTIN_TOOL_REGISTRY.map((item) => {
                  const checked = enabledBuiltinSet.has(item.key);
                  return (
                    <div
                      key={item.key}
                      onClick={() => handleToggleBuiltin(item.key, !checked)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-default-200/70 p-2.5 hover:bg-default-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-lg bg-primary/10 text-primary">
                          <Icon icon={item.icon} width={18} height={18} />
                        </div>
                        <div>
                          <div className="text-sm font-semibold">{item.title}</div>
                          <div className="text-xs text-default-400">{item.description}</div>
                        </div>
                      </div>
                      <Checkbox
                        isSelected={checked}
                        onValueChange={(v) => handleToggleBuiltin(item.key, v)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setAddOpen(false)}>
              关闭
            </Button>
            {addTab === 'web' && (
              <Button
                color="primary"
                isLoading={savingWeb}
                isDisabled={!webUrl.trim()}
                onPress={handleAddWebTool}
              >
                添加到工具栏
              </Button>
            )}
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Edit Tool Modal */}
      <Modal isOpen={!!editingTool} onOpenChange={(open) => !open && setEditingTool(null)} size="sm">
        <ModalContent>
          <ModalHeader className="text-base font-bold">编辑工具</ModalHeader>
          <ModalBody className="flex flex-col gap-3">
            <Input label="名称" value={editTitle} onValueChange={setEditTitle} />
            {editingTool?.kind === 'web' && (
              <Input label="网址 URL" value={editUrl} onValueChange={setEditUrl} />
            )}
            <Input
              label="图标地址或 Iconify 名称"
              value={editIcon}
              onValueChange={setEditIcon}
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setEditingTool(null)}>
              取消
            </Button>
            <Button color="primary" isLoading={savingEdit} onPress={handleSaveEdit}>
              保存
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
};
