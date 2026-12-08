import React from 'react';
import { Icon } from '@/components/Common/Iconify/icons';

export interface PositionLockButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  isLocked: boolean;
  onToggle: () => void;
  label?: string;
  size?: 'xs' | 'sm';
}

/**
 * Compact position-lock toggle button placed on draggable panels, cards, or bars.
 * Stops pointer/click propagation so toggling never triggers parent drag sensors or collapse toggles.
 */
export const PositionLockButton: React.FC<PositionLockButtonProps> = ({
  isLocked,
  onToggle,
  label,
  size = 'xs',
  className = '',
  onPointerDown,
  onMouseDown,
  title,
  ...rest
}) => {
  const iconSize = size === 'sm' ? 14 : 12;
  const resolvedTitle =
    title ??
    (isLocked
      ? `已固定${label ? `「${label}」` : ''}位置，点击解锁`
      : `固定${label ? `「${label}」` : ''}位置，禁止拖动`);
  const resolvedAriaLabel = isLocked
    ? `解锁${label ? ` ${label} ` : ''}位置`
    : `固定${label ? ` ${label} ` : ''}位置`;

  return (
    <button
      type="button"
      aria-pressed={isLocked}
      aria-label={resolvedAriaLabel}
      title={resolvedTitle}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPointerDown?.(e);
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        onMouseDown?.(e);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className={`inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0 select-none ${
        size === 'sm' ? 'p-1' : 'p-0.5 px-1'
      } ${
        isLocked
          ? 'bg-amber-500/15 border-amber-500/45 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25'
          : 'bg-background/85 border-default-200/80 text-desc hover:text-primary hover:border-primary/45'
      } ${className}`}
      {...rest}
    >
      <Icon
        icon={isLocked ? 'solar:lock-keyhole-linear' : 'solar:lock-unlocked-linear'}
        width={iconSize}
        height={iconSize}
      />
    </button>
  );
};
