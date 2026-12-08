import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/Common/Iconify/icons';
import { PositionLockButton } from './PositionLockButton';
import type { BillColumn } from '../../../../shared/workbench/sheetFormula';
import type {
  BillGridElementId,
  BillSectionId,
  BillToolbarGroupId,
} from '../../../../shared/workbench/prefs';

export interface ColResizeHandleProps {
  col: BillColumn;
  origColIdx: number;
  isResizing: boolean;
  onStartResize: (
    colIdx: number,
    col: BillColumn,
    e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
  ) => void;
  onAutoFit: (
    colIdx: number,
    col: BillColumn,
    e: React.MouseEvent<HTMLElement>,
  ) => void;
}

export const ColResizeHandle: React.FC<ColResizeHandleProps> = ({
  col,
  origColIdx,
  isResizing,
  onStartResize,
  onAutoFit,
}) => (
  <div
    role="separator"
    aria-orientation="vertical"
    aria-label={`拖动调整「${col.title}」列宽`}
    data-col-resize-handle={col.id}
    title="按住左右拖动调整列宽 · 双击自动适配最宽内容"
    onPointerDown={(e) => onStartResize(origColIdx, col, e)}
    onMouseDown={(e) => e.stopPropagation()}
    onClick={(e) => e.stopPropagation()}
    onDoubleClick={(e) => onAutoFit(origColIdx, col, e)}
    className="absolute top-0 right-0 bottom-0 w-2.5 cursor-col-resize z-30 flex items-center justify-end group/colresize select-none touch-none"
  >
    <span
      className={`w-[2px] h-full transition-colors ${
        isResizing
          ? 'bg-primary'
          : 'bg-transparent group-hover/colresize:bg-primary/70'
      }`}
    />
  </div>
);

interface SortableBillSectionCardProps {
  id: BillSectionId;
  title: string;
  icon: string;
  isLayoutMode: boolean;
  isLocked?: boolean;
  canHide: boolean;
  rightSlot?: React.ReactNode;
  onToggleLock?: (id: BillSectionId) => void;
  onHide?: (id: BillSectionId) => void;
  children: React.ReactNode;
}

export const SortableBillSectionCard: React.FC<SortableBillSectionCardProps> = ({
  id,
  title,
  icon,
  isLayoutMode,
  isLocked = false,
  canHide,
  rightSlot,
  onToggleLock,
  onHide,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: isLocked });
  const { role: _ignoredRole, ...safeAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Translate.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 40 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-bill-section={id}
      data-bill-section-locked={isLocked ? 'true' : 'false'}
      className={`relative group/billsec ${
        isDragging ? 'ring-2 ring-primary/60 rounded-2xl shadow-lg' : ''
      } ${
        isLayoutMode
          ? 'ring-1 ring-dashed ring-primary/35 rounded-2xl p-1 -m-1 bg-primary/[0.02]'
          : ''
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 px-2.5 py-0.5 mb-1 rounded-xl border text-[11px] text-desc transition-all ${
          isLocked
            ? 'border-amber-500/35 bg-amber-500/[0.05]'
            : 'border-default-200/70 bg-default-100/70'
        } ${
          isLayoutMode || isDragging || isLocked
            ? 'opacity-100'
            : 'opacity-70 hover:opacity-100'
        }`}
      >
        <div
          {...(!isLocked ? safeAttributes : {})}
          {...(!isLocked ? listeners : {})}
          data-bill-section-handle={id}
          title={
            isLocked
              ? `「${title}」位置已固定，点击右侧小锁可解锁`
              : '按住可上下拖动调整功能区顺序'
          }
          className={`flex items-center gap-1.5 min-w-0 flex-1 py-0.5 select-none ${
            isLocked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {!isLocked && (
            <Icon icon="mdi:drag-variant" width="13" height="13" className="shrink-0" />
          )}
          <Icon icon={icon} width="12" height="12" className="shrink-0" />
          <span className="font-medium text-foreground/80 truncate">{title}</span>
        </div>

        <div
          className="flex items-center gap-1.5 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {rightSlot}
          {onToggleLock && (
            <PositionLockButton
              isLocked={isLocked}
              onToggle={() => onToggleLock(id)}
              label={title}
              data-bill-section-lock={id}
            />
          )}
          {isLayoutMode && canHide && onHide && (
            <button
              type="button"
              onClick={() => onHide(id)}
              title="暂时隐藏该功能区（可在「版面布局」中恢复）"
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

interface SortableToolbarGroupProps {
  id: BillToolbarGroupId;
  label: string;
  isLayoutMode?: boolean;
  isLocked?: boolean;
  onToggleLock?: (id: BillToolbarGroupId) => void;
  children: React.ReactNode;
}

export const SortableToolbarGroup: React.FC<SortableToolbarGroupProps> = ({
  id,
  label,
  isLayoutMode = false,
  isLocked = false,
  onToggleLock,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: isLocked });
  const { role: _ignoredRole, ...safeAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Translate.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 35 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-toolbar-group={id}
      data-toolbar-group-locked={isLocked ? 'true' : 'false'}
      className={`group/tbgroup inline-flex items-center gap-1 rounded-xl px-1 py-0.5 transition-colors ${
        isDragging
          ? 'bg-primary/10 ring-1 ring-primary shadow-sm'
          : isLocked
            ? 'bg-amber-500/[0.06] ring-1 ring-amber-500/35'
            : isLayoutMode
              ? 'bg-background/80 ring-1 ring-dashed ring-primary/35'
              : 'hover:bg-default-200/40'
      }`}
    >
      {!isLocked && (
        <span
          {...safeAttributes}
          {...listeners}
          data-toolbar-group-handle={id}
          title={`按住可左右拖动「${label}」功能组位置`}
          className="inline-flex items-center justify-center px-0.5 py-1 text-desc/70 hover:text-primary cursor-grab active:cursor-grabbing select-none rounded shrink-0"
        >
          <Icon icon="mdi:drag-vertical" width="12" height="12" />
        </span>
      )}
      {onToggleLock && (
        <PositionLockButton
          isLocked={isLocked}
          onToggle={() => onToggleLock(id)}
          label={label}
          data-toolbar-group-lock={id}
          className={
            isLocked || isLayoutMode
              ? 'opacity-100'
              : 'opacity-45 group-hover/tbgroup:opacity-100'
          }
        />
      )}
      {children}
    </div>
  );
};

interface SortableGridChromeBarProps {
  id: BillGridElementId;
  label?: string;
  showHandle?: boolean;
  isLayoutMode?: boolean;
  isLocked?: boolean;
  onToggleLock?: (id: BillGridElementId) => void;
  children: React.ReactNode;
}

export const SortableGridChromeBar: React.FC<SortableGridChromeBarProps> = ({
  id,
  label,
  showHandle = true,
  isLayoutMode = false,
  isLocked = false,
  onToggleLock,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: isLocked });
  const { role: _ignoredRole, ...safeAttributes } = attributes;

  const style: React.CSSProperties = {
    transform: isLocked ? undefined : CSS.Translate.toString(transform),
    transition: isLocked ? undefined : transition,
    opacity: isDragging ? 0.7 : 1,
    zIndex: isDragging ? 35 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-grid-element={id}
      data-grid-element-locked={isLocked ? 'true' : 'false'}
      className={`group/gridchrome relative ${
        isDragging ? 'ring-1 ring-primary bg-primary/[0.04]' : ''
      }`}
    >
      {showHandle && (
        <div
          className={`hidden sm:inline-flex items-center gap-0.5 absolute left-1 top-1/2 -translate-y-1/2 z-10 transition-opacity ${
            isLayoutMode || isLocked
              ? 'opacity-100'
              : 'opacity-70 group-hover/gridchrome:opacity-100'
          }`}
        >
          {!isLocked && (
            <span
              {...safeAttributes}
              {...listeners}
              data-grid-element-handle={id}
              title={`按住可上下拖动调整「${label || id}」在表格内位置（可放到表头上方或表尾下方）`}
              className={`inline-flex items-center justify-center w-4 h-6 rounded text-desc/70 hover:text-primary hover:bg-default-200/70 cursor-grab active:cursor-grabbing select-none ${
                isLayoutMode ? 'bg-primary/10 text-primary' : ''
              }`}
            >
              <Icon icon="mdi:drag-variant" width="12" height="12" />
            </span>
          )}
          {onToggleLock && (
            <PositionLockButton
              isLocked={isLocked}
              onToggle={() => onToggleLock(id)}
              label={label || id}
              data-grid-element-lock={id}
            />
          )}
        </div>
      )}
      {children}
    </div>
  );
};
