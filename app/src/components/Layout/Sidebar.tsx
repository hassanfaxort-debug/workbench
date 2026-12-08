import { Icon } from '@/components/Common/Iconify/icons';
import { observer } from 'mobx-react-lite';
import { Button, ScrollShadow } from '@heroui/react';
import { RootStore } from '@/store';
import { BaseStore } from '@/store/baseStore';
import { SideBarItem } from './index';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';
import { UserAvatarDropdown } from '../Common/UserAvatarDropdown';
import { TagListPanel } from '../Common/TagListPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BlinkoStore } from '@/store/blinkoStore';
import { useLocation, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { eventBus } from '@/lib/event';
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { PositionLockButton } from '@/workbench/components/PositionLockButton';
import { moveUnlockedItems } from '../../../../shared/workbench/prefs';

interface SidebarProps {
  onItemClick?: () => void;
}

interface SortableSidebarRowProps {
  item: {
    title: string;
    href: string;
    icon: string;
    shallow?: boolean;
  };
  displayLabel: string;
  isActive: boolean;
  collapsed: boolean;
  isLocked: boolean;
  isEditing: boolean;
  draftLabel: string;
  defaultLabel: string;
  onDraftChange: (v: string) => void;
  onStartEdit: (key: string, currentLabel: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onToggleLock: (key: string) => void;
  onNavigateItem: (e: React.MouseEvent) => void;
}

const SortableSidebarRow = ({
  item,
  displayLabel,
  isActive,
  collapsed,
  isLocked,
  isEditing,
  draftLabel,
  defaultLabel,
  onDraftChange,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onToggleLock,
  onNavigateItem,
}: SortableSidebarRowProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.title,
    disabled: isEditing || isLocked,
  });

  const { role: _ignoredRole, ...safeAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Transform.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(!isLocked ? safeAttributes : {})}
      {...(isEditing || isLocked ? {} : listeners)}
      data-sidebar-item={item.title}
      data-sidebar-locked={isLocked ? 'true' : 'false'}
      className={`group/navrow flex items-center gap-1 ${SideBarItem} ${
        isActive ? '!bg-primary !text-primary-foreground' : ''
      } ${isDragging ? 'ring-2 ring-primary/50 bg-default-100 shadow-md' : ''}`}
    >
      {isEditing && !collapsed ? (
        <div
          className="flex items-center gap-1.5 w-full"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Icon icon={item.icon} width="18" height="18" className="shrink-0" />
          <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={draftLabel}
            maxLength={40}
            placeholder={defaultLabel}
            aria-label={`自定义 ${defaultLabel} 名称`}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onCommitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancelEdit();
              }
            }}
            onBlur={onCommitEdit}
            className="flex-1 min-w-0 bg-background/95 text-foreground text-xs font-medium px-1.5 py-0.5 rounded border border-primary/50 outline-none"
          />
        </div>
      ) : (
        <>
          {!collapsed && !isLocked && (
            <Icon
              icon="mdi:drag-vertical"
              width="14"
              height="14"
              className={`shrink-0 -ml-1 cursor-grab transition-opacity ${
                isActive
                  ? 'opacity-65 group-hover/navrow:opacity-100'
                  : 'opacity-0 group-hover/navrow:opacity-60'
              }`}
            />
          )}
          <Link
            to={item.href}
            onClick={onNavigateItem}
            className={`flex-1 min-w-0 flex items-center gap-2 ${
              isDragging ? 'pointer-events-none' : ''
            } ${collapsed ? 'justify-center py-0.5' : 'py-0.5'}`}
          >
            <Icon
              className={collapsed ? 'mx-auto' : 'shrink-0'}
              icon={item.icon}
              width="20"
              height="20"
            />
            {!collapsed && (
              <span
                className="truncate !transition-all select-none"
                title={`${displayLabel}（双击可修改名称）`}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onStartEdit(item.title, displayLabel);
                }}
              >
                {displayLabel}
              </span>
            )}
          </Link>
          {!collapsed && (
            <div
              className="flex items-center gap-0.5 shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <PositionLockButton
                isLocked={isLocked}
                onToggle={() => onToggleLock(item.title)}
                label={displayLabel}
                data-sidebar-lock={item.title}
                className={`${
                  isLocked
                    ? isActive
                      ? 'opacity-100 !bg-amber-400/25 !border-amber-200/70 !text-primary-foreground'
                      : 'opacity-100'
                    : isActive
                      ? 'opacity-0 group-hover/navrow:opacity-85 hover:!opacity-100 !bg-transparent !border-transparent !text-primary-foreground hover:!bg-primary-foreground/15'
                      : 'opacity-0 group-hover/navrow:opacity-75 hover:!opacity-100 !bg-transparent !border-transparent hover:!bg-foreground/10'
                }`}
              />
              <button
                type="button"
                aria-label={`编辑 ${displayLabel} 名称`}
                title="修改栏目名称"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onStartEdit(item.title, displayLabel);
                }}
                className={`shrink-0 p-1 rounded transition-opacity ${
                  isActive
                    ? 'opacity-0 group-hover/navrow:opacity-85 hover:!opacity-100 hover:bg-primary-foreground/15'
                    : 'opacity-0 group-hover/navrow:opacity-75 hover:!opacity-100 hover:bg-foreground/10 text-desc hover:text-foreground'
                }`}
              >
                <Icon icon="solar:pen-linear" width="13" height="13" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const Sidebar = observer(({ onItemClick }: SidebarProps) => {
  const isPc = useMediaQuery('(min-width: 768px)');
  const { t } = useTranslation();
  const base = RootStore.Get(BaseStore);
  const navigate = useNavigate();
  const blinkoStore = RootStore.Get(BlinkoStore);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [isHovering, setIsHovering] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const suppressNavClickRef = useRef(false);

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

  const routerInfo = {
    pathname: location.pathname,
    searchParams,
  };

  useEffect(() => {
    if (!isPc) {
      base.collapseSidebar();
    }
  }, [isPc]);

  useEffect(() => {
    base.loadSidebarPrefs();
  }, []);

  const visibleItems = base.orderedVisibleSidebarList;
  const visibleIds = useMemo(
    () => visibleItems.map((i) => i.title),
    [visibleItems],
  );

  const handleDragStart = () => {
    suppressNavClickRef.current = true;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setTimeout(() => {
      suppressNavClickRef.current = false;
    }, 150);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const nextOrder = moveUnlockedItems(
      visibleIds,
      (id) => id,
      String(active.id),
      String(over.id),
      new Set(base.lockedSidebarItems),
    );
    if (nextOrder.every((id, idx) => id === visibleIds[idx])) return;
    base.saveSidebarOrder(nextOrder);
  };

  const handleDragCancel = () => {
    setTimeout(() => {
      suppressNavClickRef.current = false;
    }, 150);
  };

  const handleStartEdit = (key: string, currentLabel: string) => {
    setEditingKey(key);
    setDraftLabel(currentLabel);
  };

  const handleCommitEdit = () => {
    if (!editingKey) return;
    const key = editingKey;
    const defaultText = t(key);
    const trimmed = draftLabel.trim();
    setEditingKey(null);
    if (!trimmed || trimmed === defaultText) {
      base.saveSidebarLabel(key, '');
    } else {
      base.saveSidebarLabel(key, trimmed);
    }
  };

  const handleCancelEdit = () => {
    setEditingKey(null);
    setDraftLabel('');
  };

  return (
    <div
      style={{ width: isPc ? `${base.sideBarWidth}px` : '100%' }}
      className={`flex h-full flex-1 flex-col p-4 relative bg-background 
        ${!base.isDragging ? '!transition-all duration-300' : 'transition-none'} 
        group/sidebar`}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      {!base.isSidebarCollapsed && (
        <div
          className={`absolute right-0 top-0 h-full w-2 cursor-col-resize z-49
            ${base.isResizing ? 'bg-primary/40' : ''}`}
          onMouseDown={base.startResizing}
          onClick={(e) => e.stopPropagation()}
          style={{ touchAction: 'none' }}
        />
      )}

      <div
        className={`flex items-center ${base.isSidebarCollapsed ? 'justify-center' : 'justify-between'}`}
      >
        <div
          className={`flex w-full ${base.isSidebarCollapsed ? 'flex-col-reverse gap-2 justify-center items-center mr-2 mb-2' : 'items-center '}`}
        >
          {/* Mobile: Display avatar dropdown at the top */}
          <div
            className={`${base.isSidebarCollapsed ? 'w-full flex justify-center' : ''}`}
          >
            <UserAvatarDropdown
              onItemClick={onItemClick}
              collapsed={base.isSidebarCollapsed}
              showOverlay={isHovering}
            />
          </div>

          {/* Toggle sidebar button for PC */}
          {isPc ? (
            <Button
              isIconOnly
              variant="light"
              className={`opacity-0 group-hover/sidebar:opacity-100 ml-auto ${!base.isSidebarCollapsed ? 'group-hover/sidebar:-translate-x-1 ' : 'opacity-100 translate-x-0'}`}
              onPress={base.toggleSidebar}
            >
              <Icon
                icon={
                  base.isSidebarCollapsed
                    ? 'mdi:chevron-right'
                    : 'mdi:chevron-left'
                }
                width="20"
                height="20"
              />
            </Button>
          ) : (
            <Button
              isIconOnly
              variant="light"
              className="ml-auto"
              onPress={() => {
                navigate('/settings');
                eventBus.emit('close-sidebar');
              }}
            >
              <Icon icon="hugeicons:settings-01" width="20" height="20" />
            </Button>
          )}
        </div>
      </div>

      <ScrollShadow className="-mr-[16px] mt-[-5px] h-full max-h-full pr-6 hide-scrollbar">
        <div
          className={`flex flex-col gap-1 mt-4 font-semibold ${base.isSidebarCollapsed ? 'items-center gap-4' : ''}`}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext
              items={visibleIds}
              strategy={verticalListSortingStrategy}
            >
              {visibleItems.map((i) => (
                <SortableSidebarRow
                  key={i.title}
                  item={i}
                  displayLabel={base.getRouteLabel(i.title, t)}
                  isActive={base.isSideBarActive(routerInfo, i)}
                  collapsed={base.isSidebarCollapsed}
                  isLocked={base.lockedSidebarItems.includes(i.title)}
                  isEditing={editingKey === i.title}
                  draftLabel={draftLabel}
                  defaultLabel={t(i.title)}
                  onDraftChange={setDraftLabel}
                  onStartEdit={handleStartEdit}
                  onCommitEdit={handleCommitEdit}
                  onCancelEdit={handleCancelEdit}
                  onToggleLock={(k) => void base.toggleSidebarItemLock(k)}
                  onNavigateItem={(e) => {
                    if (suppressNavClickRef.current) {
                      e.preventDefault();
                      return;
                    }
                    base.currentRouter = i;
                    onItemClick?.();
                  }}
                />
              ))}
            </SortableContext>
          </DndContext>

          {!base.isSidebarCollapsed && (
            <div
              className={`px-2 pt-1.5 flex items-center justify-between text-[11px] font-normal text-desc transition-opacity ${
                isHovering || base.hasCustomSidebarPrefs
                  ? 'opacity-85'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <span>拖动排序 · 双击改名</span>
              {base.hasCustomSidebarPrefs && (
                <button
                  type="button"
                  onClick={() => base.resetSidebarPrefs()}
                  className="inline-flex items-center gap-0.5 text-primary hover:underline cursor-pointer"
                >
                  <Icon icon="solar:restart-linear" width="12" height="12" />
                  恢复默认
                </button>
              )}
            </div>
          )}

          {!base.isSidebarCollapsed &&
            blinkoStore.tagList.value?.listTags.length != 0 &&
            blinkoStore.tagList.value?.listTags && <TagListPanel />}
        </div>
      </ScrollShadow>

      {/* ***** background *****  */}
      <div className="halation absolute inset-0 h-[250px] w-[250px] overflow-hidden blur-3xl z-[0] pointer-events-none">
        <div
          className="w-full h-[100%] bg-[#ffc65c] opacity-20"
          style={{ clipPath: 'circle(35% at 50% 50%)' }}
        />
      </div>
    </div>
  );
});
