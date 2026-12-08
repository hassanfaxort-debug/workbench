import React, { useState } from 'react';
import { Icon } from '@/components/Common/Iconify/icons';

interface SiteFaviconProps {
  icon?: string;
  title?: string;
  url?: string;
  size?: number;
  className?: string;
}

export const SiteFavicon: React.FC<SiteFaviconProps> = ({
  icon,
  title = '',
  url = '',
  size = 20,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (icon && !icon.startsWith('http://') && !icon.startsWith('https://') && icon.includes(':')) {
    return <Icon icon={icon} width={size} height={size} className={className} />;
  }

  let imgSrc = icon || '';
  if (!imgSrc && url) {
    try {
      const host = new URL(url).hostname;
      imgSrc = `https://icons.duckduckgo.com/ip3/${host}.ico`;
    } catch {
      imgSrc = '';
    }
  }

  if (imgSrc && !failed) {
    return (
      <img
        src={imgSrc}
        alt={title}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={`rounded object-contain shrink-0 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  const initial = (title.trim()[0] || url.replace(/^https?:\/\//, '')[0] || 'W').toUpperCase();
  return (
    <span
      style={{ width: size, height: size, fontSize: Math.max(10, Math.floor(size * 0.55)) }}
      className={`inline-flex items-center justify-center rounded bg-primary/15 text-primary font-bold shrink-0 select-none ${className}`}
    >
      {initial}
    </span>
  );
};
