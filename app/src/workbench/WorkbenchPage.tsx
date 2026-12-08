import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Chip,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from '@heroui/react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { QuickCaptureBar } from './components/QuickCaptureBar';
import { FocusTodoPanel } from './components/FocusTodoPanel';
import { BillOverviewCard } from './components/BillOverviewCard';
import { PositionLockButton } from './components/PositionLockButton';
import {
  DEFAULT_DASHBOARD_MODULES,
  moveUnlockedItems,
  sanitizeWorkbenchPrefs,
  type DashboardModuleId,
  type DashboardModulePref,
  type DashboardModuleSpan,
} from '../../../shared/workbench/prefs';

const MODULE_META: Record<
  DashboardModuleId,
  { title: string; icon: string }
> = {
  'quick-capture': {
    title: '快速闪念采集',
    icon: 'solar:bolt-circle-linear',
  },
  todo: {
    title: '聚焦待办清单',
    icon: 'solar:bill-check-linear',
  },
  bills: {
    title: '账单与公式概览',
    icon: 'solar:wallet-money-linear',
  },
};

const SPAN_CLASS: Record<DashboardModuleSpan, string> = {
  full: 'lg:col-span-12',
  wide: 'lg:col-span-7',
  half: 'lg:col-span-6',
  narrow: 'lg:col-span-5',
};

const SPAN_LABEL: Record<DashboardModuleSpan, string> = {
  full: '通栏',
  wide: '宽栏',
  half: '半宽',
  narrow: '窄栏',
};

const SPAN_CYCLE: DashboardModuleSpan[] = ['full', 'wide', 'half', 'narrow'];

interface SortableModuleCardProps {
  mod: DashboardModulePref;
  isLayoutMode: boolean;
  onCycleSpan: (id: DashboardModuleId) => void;
  onToggleLock: (id: DashboardModuleId) => void;
  onToggleVisible: (id: DashboardModuleId, visible: boolean) => void;
  children: React.ReactNode;
}

const SortableModuleCard: React.FC<SortableModuleCardProps> = ({
  mod,
  isLayoutMode,
  onCycleSpan,
  onToggleLock,
  onToggleVisible,
  children,
}) => {
  const isLocked = mod.locked === true;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: mod.id, disabled: isLocked });

  const { role: _ignoredRole, ...safeAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Translate.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 40 : undefined,
  };

  const meta = MODULE_META[mod.id];

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-workbench-module={mod.id}
      data-module-locked={isLocked ? 'true' : 'false'}
      className={`col-span-1 ${SPAN_CLASS[mod.span]} group/mod relative ${
        isDragging ? 'ring-2 ring-primary/60 rounded-2xl shadow-lg' : ''
      } ${
        isLayoutMode
          ? 'ring-1 ring-dashed ring-primary/35 rounded-2xl p-1 -m-1 bg-primary/[0.02]'
          : ''
      }`}
    >
      {/* Slim drag, lock & resize bar above/overlaying top of module */}
      <div
        {...(!isLocked ? safeAttributes : {})}
        {...(!isLocked ? listeners : {})}
        data-module-drag-handle={mod.id}
        title={
          isLocked
            ? `「${meta.title}」位置已固定，点击右侧小锁可解锁`
            : '按住此处可拖动模块位置'
        }
        className={`flex items-center justify-between gap-2 px-3 py-1 mb-1 rounded-xl border text-[11px] text-desc select-none transition-all ${
          isLocked
            ? 'border-amber-500/35 bg-amber-500/[0.05] cursor-default'
            : 'border-default-200/70 bg-default-100/70 cursor-grab active:cursor-grabbing'
        } ${
          isLayoutMode || isDragging || isLocked
            ? 'opacity-100'
            : 'opacity-70 hover:opacity-100'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {!isLocked && (
            <Icon icon="mdi:drag-variant" width="14" height="14" className="shrink-0" />
          )}
          <Icon icon={meta.icon} width="13" height="13" className="shrink-0" />
          <span className="font-medium text-foreground/80 truncate">
            {meta.title}
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <PositionLockButton
            isLocked={isLocked}
            onToggle={() => onToggleLock(mod.id)}
            label={meta.title}
            data-module-lock={mod.id}
          />
          <button
            type="button"
            onClick={() => onCycleSpan(mod.id)}
            title="点击切换模块宽度：通栏 / 宽栏 / 半宽 / 窄栏"
            className="px-1.5 py-0.5 rounded bg-background/90 border border-default-200/80 hover:border-primary/50 hover:text-primary text-[10px] font-medium transition-colors cursor-pointer"
          >
            {SPAN_LABEL[mod.span]}
          </button>
          {isLayoutMode && (
            <button
              type="button"
              onClick={() => onToggleVisible(mod.id, false)}
              title="隐藏此模块（可在布局设置中恢复）"
              className="p-0.5 rounded hover:bg-danger/15 hover:text-danger transition-colors cursor-pointer"
            >
              <Icon icon="solar:eye-closed-linear" width="13" height="13" />
            </button>
          )}
        </div>
      </div>

      {children}
    </div>
  );
};

export const WorkbenchPage: React.FC = () => {
  const toast = RootStore.Get(ToastPlugin);
  const [modules, setModules] = useState<DashboardModulePref[]>(
    DEFAULT_DASHBOARD_MODULES,
  );
  const [isLayoutMode, setIsLayoutMode] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const loadPrefs = useCallback(async () => {
    try {
      const prefs = await api.workbench.prefs.get.query();
      const sanitized = sanitizeWorkbenchPrefs(prefs);
      setModules(sanitized.dashboardModules);
    } catch {
      // Fallback to defaults if request fails
    }
  }, []);

  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);

  const persistModules = useCallback(
    async (next: DashboardModulePref[]) => {
      setModules(next);
      try {
        await api.workbench.prefs.saveDashboard.mutate({
          dashboardModules: next,
        });
      } catch (err: any) {
        toast.error(err?.message || '保存工作台布局失败');
      }
    },
    [toast],
  );

  const visibleModules = useMemo(
    () => modules.filter((m) => m.visible),
    [modules],
  );
  const visibleIds = useMemo(
    () => visibleModules.map((m) => m.id),
    [visibleModules],
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const lockedSet = new Set(
      visibleModules.filter((m) => m.locked).map((m) => m.id),
    );
    const reorderedVisible = moveUnlockedItems(
      visibleModules,
      (m) => m.id,
      String(active.id),
      String(over.id),
      lockedSet,
    );
    if (
      reorderedVisible.every((m, idx) => m.id === visibleModules[idx]?.id)
    ) {
      return;
    }
    const hiddenModules = modules.filter((m) => !m.visible);
    persistModules([...reorderedVisible, ...hiddenModules]);
  };

  const handleToggleLock = (id: DashboardModuleId) => {
    const next = modules.map((m) => {
      if (m.id !== id) return m;
      if (m.locked) {
        const { locked: _removed, ...rest } = m;
        return rest;
      }
      return { ...m, locked: true };
    });
    persistModules(next);
  };

  const handleCycleSpan = (id: DashboardModuleId) => {
    const next = modules.map((m) => {
      if (m.id !== id) return m;
      const idx = SPAN_CYCLE.indexOf(m.span);
      const nextSpan = SPAN_CYCLE[(idx + 1) % SPAN_CYCLE.length];
      return { ...m, span: nextSpan };
    });
    persistModules(next);
  };

  const handleToggleVisible = (id: DashboardModuleId, visible: boolean) => {
    const visibleCount = modules.filter((m) => m.visible).length;
    if (!visible && visibleCount <= 1) {
      toast.error('至少需要保留一个工作台模块');
      return;
    }
    const next = modules.map((m) => (m.id === id ? { ...m, visible } : m));
    persistModules(next);
  };

  const handleResetLayout = async () => {
    try {
      const reset = await api.workbench.prefs.resetDashboard.mutate();
      setModules(sanitizeWorkbenchPrefs(reset).dashboardModules);
      toast.success('已恢复默认工作台布局');
    } catch (err: any) {
      toast.error(err?.message || '恢复默认失败');
    }
  };

  const renderModuleBody = (id: DashboardModuleId) => {
    switch (id) {
      case 'quick-capture':
        return <QuickCaptureBar />;
      case 'todo':
        return <FocusTodoPanel compact />;
      case 'bills':
        return <BillOverviewCard />;
    }
  };

  const hiddenCount = modules.filter((m) => !m.visible).length;

  return (
    <div className="w-full max-w-[1440px] mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-1 flex flex-col gap-3 md:gap-4 z-[1]">
      {/* Compact Workspace Customization Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs text-desc">
          <Icon icon="solar:widget-4-linear" width="15" height="15" className="text-primary" />
          <span>按住模块顶部把手可自由拖动排序，点击「通栏 / 宽栏 / 半宽 / 窄栏」可调整尺寸</span>
          {hiddenCount > 0 && (
            <Chip size="sm" variant="flat" className="h-5 text-[11px]">
              已隐藏 {hiddenCount} 个模块
            </Chip>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={isLayoutMode ? 'flat' : 'light'}
            color={isLayoutMode ? 'primary' : 'default'}
            startContent={
              <Icon icon="solar:tuning-2-linear" width="15" height="15" />
            }
            onPress={() => setIsLayoutMode((v) => !v)}
          >
            {isLayoutMode ? '完成排版' : '调整排版'}
          </Button>

          <Popover placement="bottom-end">
            <PopoverTrigger>
              <Button
                size="sm"
                variant="flat"
                startContent={
                  <Icon icon="solar:eye-linear" width="15" height="15" />
                }
              >
                模块显示与重置
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-3">
              <div className="flex flex-col gap-2.5 w-full">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    工作台模块管理
                  </span>
                  <button
                    type="button"
                    onClick={handleResetLayout}
                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline cursor-pointer"
                  >
                    <Icon icon="solar:restart-linear" width="12" height="12" />
                    恢复默认
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  {modules.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 bg-default-100/70"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Icon
                          icon={MODULE_META[m.id].icon}
                          width="14"
                          height="14"
                          className="shrink-0 text-desc"
                        />
                        <span className="text-xs truncate">
                          {MODULE_META[m.id].title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <PositionLockButton
                          isLocked={m.locked === true}
                          onToggle={() => handleToggleLock(m.id)}
                          label={MODULE_META[m.id].title}
                        />
                        <button
                          type="button"
                          onClick={() => handleCycleSpan(m.id)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-background border border-default-200 hover:border-primary"
                        >
                          {SPAN_LABEL[m.span]}
                        </button>
                        <Switch
                          size="sm"
                          isSelected={m.visible}
                          onValueChange={(v) => handleToggleVisible(m.id, v)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Draggable 12-Column Responsive Workbench Grid */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 items-start">
            {visibleModules.map((mod) => (
              <SortableModuleCard
                key={mod.id}
                mod={mod}
                isLayoutMode={isLayoutMode}
                onCycleSpan={handleCycleSpan}
                onToggleLock={handleToggleLock}
                onToggleVisible={handleToggleVisible}
              >
                {renderModuleBody(mod.id)}
              </SortableModuleCard>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};

export default WorkbenchPage;
