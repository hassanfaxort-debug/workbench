import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/Common/Iconify/icons';
import { PositionLockButton } from './PositionLockButton';
import type { CryptoModuleId } from '../../../../shared/workbench/prefs';

interface SortableCryptoModuleCardProps {
  id: CryptoModuleId;
  title: string;
  icon: string;
  isCollapsed: boolean;
  isLocked?: boolean;
  onToggleCollapse: (id: CryptoModuleId) => void;
  onToggleLock?: (id: CryptoModuleId) => void;
  summarySlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export const SortableCryptoModuleCard: React.FC<SortableCryptoModuleCardProps> = ({
  id,
  title,
  icon,
  isCollapsed,
  isLocked = false,
  onToggleCollapse,
  onToggleLock,
  summarySlot,
  rightSlot,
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
      data-crypto-module={id}
      data-crypto-collapsed={isCollapsed ? 'true' : 'false'}
      data-crypto-locked={isLocked ? 'true' : 'false'}
      className={`bg-background rounded-2xl border shadow-sm overflow-hidden transition-shadow ${
        isDragging
          ? 'ring-2 ring-primary/60 shadow-lg border-primary'
          : isLocked
            ? 'border-amber-500/35'
            : 'border-default-200/80'
      }`}
    >
      {/* Slim single-line module bar: drag grip + clickable collapse title + lock & right actions */}
      <div
        className={`px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs select-none transition-colors ${
          isLocked
            ? isCollapsed
              ? 'bg-amber-500/[0.06]'
              : 'border-b border-amber-500/30 bg-amber-500/[0.06]'
            : isCollapsed
              ? 'bg-default-50/80 hover:bg-default-100/80'
              : 'border-b border-default-200/80 bg-default-50/70'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {!isLocked && (
            <span
              {...safeAttributes}
              {...listeners}
              data-crypto-module-handle={id}
              title={`按住可上下拖动调整「${title}」位置`}
              className="inline-flex items-center justify-center p-1 -ml-1 rounded-md text-desc/75 hover:text-primary hover:bg-default-200/70 cursor-grab active:cursor-grabbing shrink-0 touch-none"
            >
              <Icon icon="mdi:drag-variant" width="14" height="14" />
            </span>
          )}

          <div
            role="button"
            tabIndex={0}
            aria-expanded={!isCollapsed}
            data-crypto-module-toggle={id}
            onClick={() => onToggleCollapse(id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggleCollapse(id);
              }
            }}
            title={isCollapsed ? `点击展开「${title}」` : `点击收起「${title}」成一条线`}
            className="flex items-center gap-2 min-w-0 flex-1 py-0.5 cursor-pointer"
          >
            <Icon icon={icon} width="15" height="15" className="text-primary shrink-0" />
            <span className="font-semibold text-foreground shrink-0">{title}</span>
            {summarySlot && (
              <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-[11px] text-desc truncate">
                {summarySlot}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isCollapsed && rightSlot}

          {onToggleLock && (
            <PositionLockButton
              isLocked={isLocked}
              onToggle={() => onToggleLock(id)}
              label={title}
              size="sm"
              data-crypto-module-lock={id}
            />
          )}

          <button
            type="button"
            aria-label={isCollapsed ? `展开${title}` : `收起${title}`}
            onClick={() => onToggleCollapse(id)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-default-200/80 bg-background/80 hover:border-primary/50 hover:text-primary text-[11px] text-desc cursor-pointer transition-colors"
          >
            <span className="hidden sm:inline">{isCollapsed ? '展开' : '收起'}</span>
            <Icon
              icon={isCollapsed ? 'solar:alt-arrow-down-linear' : 'solar:alt-arrow-up-linear'}
              width="13"
              height="13"
            />
          </button>
        </div>
      </div>

      {!isCollapsed && <div>{children}</div>}
    </div>
  );
};

interface SortableCryptoAddressCardProps {
  id: string;
  address: string;
  label?: string;
  isCollapsed: boolean;
  isLocked?: boolean;
  onToggleLock?: (id: string) => void;
  isSelectedFilter: boolean;
  children: (dragHandle: React.ReactNode) => React.ReactNode;
}

export const SortableCryptoAddressCard: React.FC<SortableCryptoAddressCardProps> = ({
  id,
  address,
  label,
  isCollapsed,
  isLocked = false,
  onToggleLock,
  isSelectedFilter,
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
    zIndex: isDragging ? 45 : undefined,
  };

  const dragHandle = (
    <div className="inline-flex items-center gap-0.5 shrink-0">
      {!isLocked && (
        <span
          {...safeAttributes}
          {...listeners}
          data-crypto-addr-handle={id}
          onClick={(e) => e.stopPropagation()}
          title="按住可拖动调整钱包地址排序（支持将不同币种地址自由拖到前后位置）"
          className="inline-flex items-center justify-center p-1 -ml-1 rounded-md text-desc/75 hover:text-primary hover:bg-default-200/70 cursor-grab active:cursor-grabbing shrink-0 touch-none"
        >
          <Icon icon="mdi:drag-variant" width="14" height="14" />
        </span>
      )}
      {onToggleLock && (
        <PositionLockButton
          isLocked={isLocked}
          onToggle={() => onToggleLock(id)}
          label={label || address}
          data-crypto-addr-lock={id}
        />
      )}
    </div>
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-crypto-tracked-address={address}
      data-crypto-address-id={id}
      data-crypto-addr-collapsed={isCollapsed ? 'true' : 'false'}
      data-crypto-addr-locked={isLocked ? 'true' : 'false'}
      className={`rounded-xl border transition-shadow ${
        isCollapsed
          ? 'px-3 py-2 bg-default-50/70 hover:bg-default-100/70'
          : 'p-3 bg-background'
      } ${
        isDragging
          ? 'ring-2 ring-primary/60 shadow-lg border-primary'
          : isLocked
            ? 'border-amber-500/40 bg-amber-500/[0.02]'
            : isSelectedFilter
              ? 'border-primary bg-primary/[0.03] shadow-xs'
              : 'border-default-200/80'
      }`}
    >
      {children(dragHandle)}
    </div>
  );
};

interface SortableCryptoSummaryRowGroupProps {
  id: string;
  symbol: string;
  isLocked?: boolean;
  onToggleLock?: (id: string) => void;
  children: (dragHandle: React.ReactNode) => React.ReactNode;
}

export const SortableCryptoSummaryRowGroup: React.FC<
  SortableCryptoSummaryRowGroupProps
> = ({ id, symbol, isLocked = false, onToggleLock, children }) => {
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
    opacity: isDragging ? 0.72 : 1,
    position: isDragging ? 'relative' : undefined,
    zIndex: isDragging ? 40 : undefined,
  };

  const dragHandle = (
    <div className="inline-flex items-center gap-0.5 shrink-0">
      {!isLocked && (
        <span
          {...safeAttributes}
          {...listeners}
          data-crypto-summary-handle={id}
          onClick={(e) => e.stopPropagation()}
          title={`按住可上下拖动调整「${symbol}」在汇总表中的显示顺序`}
          className="inline-flex items-center justify-center p-1 -ml-1 rounded-md text-desc/70 hover:text-primary hover:bg-default-200/70 cursor-grab active:cursor-grabbing shrink-0 touch-none"
        >
          <Icon icon="mdi:drag-variant" width="14" height="14" />
        </span>
      )}
      {onToggleLock && (
        <PositionLockButton
          isLocked={isLocked}
          onToggle={() => onToggleLock(id)}
          label={symbol}
          data-crypto-summary-lock={id}
        />
      )}
    </div>
  );

  return (
    <tbody
      ref={setNodeRef}
      style={style}
      data-crypto-summary-group={id}
      data-crypto-summary-locked={isLocked ? 'true' : 'false'}
      className={`border-b border-default-100 last:border-b-0 ${
        isDragging ? 'bg-primary/[0.06] shadow-md' : isLocked ? 'bg-amber-500/[0.03]' : ''
      }`}
    >
      {children(dragHandle)}
    </tbody>
  );
};
