import React, { useMemo } from 'react';
import { Icon } from '@/components/Common/Iconify/icons';
import { eventBus } from '@/lib/event';
import { BUILTIN_TOOL_REGISTRY } from '../tools/registry';
import { SiteFavicon } from './SiteFavicon';

interface ToolSearchSectionProps {
  query: string;
  onChosen: () => void;
}

export const WorkbenchToolSearchSection: React.FC<ToolSearchSectionProps> = ({
  query,
  onChosen,
}) => {
  const q = query.trim().toLowerCase();

  const matches = useMemo(() => {
    const userWebTools: any[] = ((window as any).__WORKBENCH_TOOLS__ || []).filter(
      (t: any) => t.kind === 'web',
    );

    const matchedBuiltins = BUILTIN_TOOL_REGISTRY.filter((b) => {
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });

    const matchedWeb = userWebTools.filter((w) => {
      if (!q) return true;
      return (
        (w.title || '').toLowerCase().includes(q) ||
        (w.url || '').toLowerCase().includes(q)
      );
    });

    return { matchedBuiltins, matchedWeb };
  }, [q]);

  if (q.startsWith('@') || q.startsWith('#')) return null;
  if (matches.matchedBuiltins.length === 0 && matches.matchedWeb.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 pb-1">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-default-500 px-1">
        <Icon icon="solar:widget-5-linear" width={14} height={14} className="text-primary" />
        <span>常用工具快速启动</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {matches.matchedBuiltins.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => {
              onChosen();
              eventBus.emit('workbench:open-builtin-tool', b.key);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-default-200/80 bg-default-50/70 hover:bg-primary/10 hover:border-primary/50 px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
          >
            <Icon icon={b.icon} width={15} height={15} className="text-primary" />
            <span>{b.title}</span>
          </button>
        ))}

        {matches.matchedWeb.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => {
              onChosen();
              window.open(w.url, '_blank', 'noopener,noreferrer');
            }}
            className="flex items-center gap-1.5 rounded-lg border border-default-200/80 bg-default-50/70 hover:bg-secondary/10 hover:border-secondary/50 px-2.5 py-1.5 text-xs transition-colors cursor-pointer"
          >
            <SiteFavicon icon={w.icon} title={w.title} url={w.url} size={14} />
            <span>{w.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
