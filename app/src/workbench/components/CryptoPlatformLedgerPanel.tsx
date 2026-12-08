import React, { useEffect, useMemo, useState } from 'react';
import { Button, Chip, Input } from '@heroui/react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Icon } from '@/components/Common/Iconify/icons';
import {
  buildExplorerAddressLink,
  buildExplorerTxLink,
  computeCryptoAddressEntrySummary,
  computeCryptoSummaryForEntries,
  formatCryptoAmount,
  formatTimeZoneDateTime,
  formatUsdAmount,
  getDateKeyInTimeZone,
  isClickableChainAddress,
  isStablecoinAsset,
  roundCryptoDecimal,
  type CryptoAssetColor,
  type CryptoAssetItem,
  type CryptoAssetSyncConfig,
  type CryptoTrackedAddress,
  type CryptoTransferEntry,
  type CryptoUsdQuote,
} from '../../../../shared/workbench/cryptoTracker';
import {
  DEFAULT_CRYPTO_MODULE_ORDER,
  moveUnlockedItems,
  toggleIdInList,
  type CryptoModuleId,
} from '../../../../shared/workbench/prefs';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { CryptoSyncSourceEditor } from './CryptoSyncSourceEditor';
import {
  SortableCryptoAddressCard,
  SortableCryptoModuleCard,
  SortableCryptoSummaryRowGroup,
} from './CryptoSortableWrappers';

const ASSET_BADGE_STYLE: Record<CryptoAssetColor, string> = {
  amber:
    'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
  indigo:
    'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  emerald:
    'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  teal: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30',
  yellow:
    'bg-yellow-500/12 text-yellow-700 dark:text-yellow-300 border-yellow-500/30',
  violet:
    'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30',
  blue: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
  rose: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
  slate: 'bg-default-100 text-foreground border-default-300',
};

function shortenMiddle(text: string, head = 8, tail = 6): string {
  if (text.length <= head + tail + 3) return text;
  return `${text.slice(0, head)}...${text.slice(-tail)}`;
}

interface CryptoPlatformLedgerPanelProps {
  platformName: string;
  assets: CryptoAssetItem[];
  trackedAssetIds: string[];
  addresses?: CryptoTrackedAddress[];
  entries: CryptoTransferEntry[];
  timezone: string;
  canEdit: boolean;
  usdPrices?: Record<string, CryptoUsdQuote>;
  refreshingPrices?: boolean;
  onRefreshUsdPrices?: () => Promise<void>;
  moduleOrder?: CryptoModuleId[];
  collapsedModules?: CryptoModuleId[];
  collapsedAddressIds?: string[];
  lockedModules?: CryptoModuleId[];
  lockedAddressIds?: string[];
  lockedSummaryAssetIds?: string[];
  onChangeModuleOrder?: (nextOrder: CryptoModuleId[]) => void;
  onToggleCollapseModule?: (id: CryptoModuleId) => void;
  onToggleCollapseAddress?: (addrId: string) => void;
  onToggleLockModule?: (id: CryptoModuleId) => void;
  onToggleLockAddress?: (addrId: string) => void;
  onToggleLockSummaryAsset?: (assetId: string) => void;
  onReorderAddresses?: (nextAddresses: CryptoTrackedAddress[]) => void;
  onChangeTrackedAssetIds?: (nextIds: string[]) => void;
  onChangeEntries?: (nextEntries: CryptoTransferEntry[]) => void;
  onAddAndSyncAddress?: (payload: {
    assetId: string;
    address: string;
    label?: string;
    syncConfigOverride?: CryptoAssetSyncConfig;
  }) => Promise<void>;
  onSyncAddress?: (addressId: string) => Promise<void>;
  onUpdateAddressSyncConfig?: (
    addressId: string,
    syncConfigOverride: CryptoAssetSyncConfig | null,
  ) => Promise<void>;
  onDeleteAddress?: (addressId: string, removeSyncedEntries?: boolean) => void;
  onOpenAssetManager?: (editAssetId?: string) => void;
  highlightedEntryIds?: Set<string>;
}

export const CryptoPlatformLedgerPanel: React.FC<CryptoPlatformLedgerPanelProps> = ({
  platformName,
  assets,
  trackedAssetIds,
  addresses = [],
  entries,
  timezone,
  canEdit,
  usdPrices = {},
  refreshingPrices = false,
  onRefreshUsdPrices,
  moduleOrder,
  collapsedModules,
  collapsedAddressIds,
  lockedModules,
  lockedAddressIds,
  lockedSummaryAssetIds,
  onChangeModuleOrder,
  onToggleCollapseModule,
  onToggleCollapseAddress,
  onToggleLockModule,
  onToggleLockAddress,
  onToggleLockSummaryAsset,
  onReorderAddresses,
  onChangeTrackedAssetIds,
  onChangeEntries,
  onAddAndSyncAddress,
  onSyncAddress,
  onUpdateAddressSyncConfig,
  onDeleteAddress,
  onOpenAssetManager,
  highlightedEntryIds,
}) => {
  const toast = RootStore.Get(ToastPlugin);
  const [selectedAssetFilter, setSelectedAssetFilter] = useState<string>('ALL');
  const [selectedAddressFilter, setSelectedAddressFilter] =
    useState<string>('ALL');
  const [todayOnly, setTodayOnly] = useState(false);

  // Local fallback layout state when parent doesn't supply controlled layout handlers
  const [localModuleOrder, setLocalModuleOrder] = useState<CryptoModuleId[]>(
    () => [...DEFAULT_CRYPTO_MODULE_ORDER],
  );
  const [localCollapsedModules, setLocalCollapsedModules] = useState<
    CryptoModuleId[]
  >([]);
  const [localCollapsedAddrIds, setLocalCollapsedAddrIds] = useState<string[]>(
    [],
  );
  const [localLockedModules, setLocalLockedModules] = useState<
    CryptoModuleId[]
  >([]);
  const [localLockedAddrIds, setLocalLockedAddrIds] = useState<string[]>([]);
  const [localLockedSummaryIds, setLocalLockedSummaryIds] = useState<string[]>(
    [],
  );
  const [localAddrOrderIds, setLocalAddrOrderIds] = useState<string[] | null>(
    null,
  );
  const [localSummaryOrderIds, setLocalSummaryOrderIds] = useState<
    string[] | null
  >(null);
  const [expandedSummaryAssetIds, setExpandedSummaryAssetIds] = useState<
    string[]
  >([]);

  const activeModuleOrder = moduleOrder ?? localModuleOrder;
  const activeCollapsedModules = collapsedModules ?? localCollapsedModules;
  const activeCollapsedAddrIds = collapsedAddressIds ?? localCollapsedAddrIds;
  const activeLockedModules = lockedModules ?? localLockedModules;
  const activeLockedAddrIds = lockedAddressIds ?? localLockedAddrIds;
  const activeLockedSummaryIds = lockedSummaryAssetIds ?? localLockedSummaryIds;

  const toggleModuleCollapse = (id: CryptoModuleId) => {
    if (onToggleCollapseModule) {
      onToggleCollapseModule(id);
      return;
    }
    setLocalCollapsedModules((prev) => toggleIdInList(prev, id));
  };

  const toggleAddressCollapse = (addrId: string) => {
    if (onToggleCollapseAddress) {
      onToggleCollapseAddress(addrId);
      return;
    }
    setLocalCollapsedAddrIds((prev) => toggleIdInList(prev, addrId));
  };

  const toggleModuleLock = (id: CryptoModuleId) => {
    if (onToggleLockModule) {
      onToggleLockModule(id);
      return;
    }
    setLocalLockedModules((prev) => toggleIdInList(prev, id));
  };

  const toggleAddressLock = (addrId: string) => {
    if (onToggleLockAddress) {
      onToggleLockAddress(addrId);
      return;
    }
    setLocalLockedAddrIds((prev) => toggleIdInList(prev, addrId));
  };

  const toggleSummaryAssetLock = (assetId: string) => {
    if (onToggleLockSummaryAsset) {
      onToggleLockSummaryAsset(assetId);
      return;
    }
    setLocalLockedSummaryIds((prev) => toggleIdInList(prev, assetId));
  };

  // Add concrete address state
  const [addrAssetId, setAddrAssetId] = useState(
    () => trackedAssetIds[0] || assets[0]?.id || 'coin_btc',
  );
  const [addrInput, setAddrInput] = useState('');
  const [addrLabel, setAddrLabel] = useState('');
  const [showAddSourceConfig, setShowAddSourceConfig] = useState(false);
  const [addAddrSourceConfig, setAddAddrSourceConfig] =
    useState<CryptoAssetSyncConfig>({ protocol: 'auto' });
  const [addingAddr, setAddingAddr] = useState(false);
  const [syncingAddrId, setSyncingAddrId] = useState<string | null>(null);
  const [configOpenAddrId, setConfigOpenAddrId] = useState<string | null>(null);
  const [addrSourceDraft, setAddrSourceDraft] =
    useState<CryptoAssetSyncConfig>({ protocol: 'auto' });
  const [savingAddrConfig, setSavingAddrConfig] = useState(false);

  useEffect(() => {
    if (!assets.some((a) => a.id === addrAssetId)) {
      setAddrAssetId(trackedAssetIds[0] || assets[0]?.id || '');
    }
  }, [assets, trackedAssetIds, addrAssetId]);

  useEffect(() => {
    if (
      selectedAddressFilter !== 'ALL' &&
      !addresses.some((a) => a.id === selectedAddressFilter)
    ) {
      setSelectedAddressFilter('ALL');
    }
  }, [addresses, selectedAddressFilter]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleModuleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const nextOrder = moveUnlockedItems(
      activeModuleOrder,
      (id) => id,
      String(active.id),
      String(over.id),
      new Set(activeLockedModules),
    );
    if (nextOrder.every((id, idx) => id === activeModuleOrder[idx])) return;
    if (onChangeModuleOrder) {
      onChangeModuleOrder(nextOrder);
    } else {
      setLocalModuleOrder(nextOrder);
    }
  };

  const orderedAddresses = useMemo(() => {
    if (onReorderAddresses || !localAddrOrderIds) {
      return addresses;
    }
    const byId = new Map(addresses.map((a) => [a.id, a]));
    const out: CryptoTrackedAddress[] = [];
    const seen = new Set<string>();
    for (const id of localAddrOrderIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        out.push(found);
      }
    }
    for (const a of addresses) {
      if (!seen.has(a.id)) out.push(a);
    }
    return out;
  }, [addresses, onReorderAddresses, localAddrOrderIds]);

  const handleAddressDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const nextAddresses = moveUnlockedItems(
      orderedAddresses,
      (a) => a.id,
      String(active.id),
      String(over.id),
      new Set(activeLockedAddrIds),
    );
    if (nextAddresses.every((a, idx) => a.id === orderedAddresses[idx]?.id)) {
      return;
    }
    if (onReorderAddresses) {
      onReorderAddresses(nextAddresses);
    } else {
      setLocalAddrOrderIds(nextAddresses.map((a) => a.id));
    }
  };

  const toggleSummaryAssetExpand = (assetId: string) => {
    setExpandedSummaryAssetIds((prev) =>
      prev.includes(assetId)
        ? prev.filter((id) => id !== assetId)
        : [...prev, assetId],
    );
  };

  const jumpToLedgerForScope = (assetId: string, addressId: string) => {
    setSelectedAssetFilter(assetId);
    setSelectedAddressFilter(addressId);
    setTodayOnly(false);
    if (activeCollapsedModules.includes('transfer-ledger')) {
      toggleModuleCollapse('transfer-ledger');
    }
    requestAnimationFrame(() => {
      document
        .querySelector('[data-crypto-module="transfer-ledger"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const jumpToAddAddressForAsset = (assetId: string) => {
    setAddrAssetId(assetId);
    if (activeCollapsedModules.includes('wallet-addresses')) {
      toggleModuleCollapse('wallet-addresses');
    }
    requestAnimationFrame(() => {
      document
        .querySelector('[data-crypto-module="wallet-addresses"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const assetMap = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );

  const addressMap = useMemo(
    () => new Map(addresses.map((a) => [a.id, a])),
    [addresses],
  );

  const getAssetQuote = useMemo(() => {
    return (assetId: string): { usdPrice: number; source: string } | null => {
      const q = usdPrices[assetId];
      if (q && Number.isFinite(q.usdPrice) && q.usdPrice > 0) {
        return { usdPrice: q.usdPrice, source: q.source };
      }
      const asset = assetMap.get(assetId);
      if (
        asset?.manualUsdPrice !== undefined &&
        Number.isFinite(asset.manualUsdPrice) &&
        asset.manualUsdPrice > 0
      ) {
        return { usdPrice: asset.manualUsdPrice, source: 'manual' };
      }
      if (asset && isStablecoinAsset(asset)) {
        return { usdPrice: 1, source: 'stablecoin' };
      }
      return null;
    };
  }, [usdPrices, assetMap]);

  const chainBalanceByAsset = useMemo(() => {
    const m = new Map<
      string,
      { balance: number; receive: number; send: number; count: number }
    >();
    for (const addr of addresses) {
      if (!addr.chainStats) continue;
      const cur = m.get(addr.assetId) ?? {
        balance: 0,
        receive: 0,
        send: 0,
        count: 0,
      };
      const st = addr.chainStats;
      m.set(addr.assetId, {
        balance: cur.balance + st.confirmedBalance + st.unconfirmedDelta,
        receive: cur.receive + st.confirmedReceive + st.unconfirmedReceive,
        send: cur.send + st.confirmedSend + st.unconfirmedSend,
        count: cur.count + 1,
      });
    }
    return m;
  }, [addresses]);

  const platformUsdValuation = useMemo(() => {
    let totalUsd = 0;
    let pricedAddresses = 0;
    for (const addr of addresses) {
      if (!addr.chainStats) continue;
      const quote = getAssetQuote(addr.assetId);
      if (!quote) continue;
      const bal = addr.chainStats.confirmedBalance + addr.chainStats.unconfirmedDelta;
      totalUsd += bal * quote.usdPrice;
      pricedAddresses += 1;
    }
    return {
      totalUsd,
      hasValuation: pricedAddresses > 0,
    };
  }, [addresses, getAssetQuote]);

  const rawSummaryRows = useMemo(
    () =>
      computeCryptoSummaryForEntries(
        trackedAssetIds,
        entries,
        assets,
        timezone,
      ),
    [trackedAssetIds, entries, assets, timezone],
  );

  const summaryRows = useMemo(() => {
    if (!localSummaryOrderIds) return rawSummaryRows;
    const byId = new Map(rawSummaryRows.map((r) => [r.assetId, r]));
    const out: typeof rawSummaryRows = [];
    const seen = new Set<string>();
    for (const id of localSummaryOrderIds) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        seen.add(id);
        out.push(found);
      }
    }
    for (const r of rawSummaryRows) {
      if (!seen.has(r.assetId)) out.push(r);
    }
    return out;
  }, [rawSummaryRows, localSummaryOrderIds]);

  const handleSummaryDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const reordered = moveUnlockedItems(
      summaryRows,
      (r) => r.assetId,
      String(active.id),
      String(over.id),
      new Set(activeLockedSummaryIds),
    );
    if (reordered.every((r, idx) => r.assetId === summaryRows[idx]?.assetId)) {
      return;
    }
    const nextIds = reordered.map((r) => r.assetId);
    if (canEdit && onChangeTrackedAssetIds) {
      const trackedSet = new Set(trackedAssetIds);
      const nextTracked = nextIds.filter((id) => trackedSet.has(id));
      onChangeTrackedAssetIds(nextTracked);
      if (nextTracked.length < nextIds.length) {
        setLocalSummaryOrderIds(nextIds);
      } else {
        setLocalSummaryOrderIds(null);
      }
    } else {
      setLocalSummaryOrderIds(nextIds);
    }
  };

  const todayKey = useMemo(
    () => getDateKeyInTimeZone(new Date(), timezone),
    [timezone],
  );

  const entriesInScopeAll = useMemo(() => {
    const sorted = [...entries].sort(
      (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
    );
    return sorted.filter((entry) => {
      if (
        selectedAssetFilter !== 'ALL' &&
        entry.assetId !== selectedAssetFilter
      ) {
        return false;
      }
      if (
        selectedAddressFilter !== 'ALL' &&
        entry.trackedAddressId !== selectedAddressFilter
      ) {
        return false;
      }
      return true;
    });
  }, [entries, selectedAssetFilter, selectedAddressFilter]);

  const entriesInScopeToday = useMemo(
    () =>
      entriesInScopeAll.filter(
        (entry) => getDateKeyInTimeZone(entry.occurredAt, timezone) === todayKey,
      ),
    [entriesInScopeAll, timezone, todayKey],
  );

  const visibleEntries = todayOnly ? entriesInScopeToday : entriesInScopeAll;

  const platformTotalTodayEntries = useMemo(
    () =>
      entries.filter(
        (e) => getDateKeyInTimeZone(e.occurredAt, timezone) === todayKey,
      ).length,
    [entries, timezone, todayKey],
  );

  const handleSubmitAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !onAddAndSyncAddress || addingAddr) return;
    const cleanAddr = addrInput.trim();
    if (!cleanAddr || !addrAssetId) return;
    setAddingAddr(true);
    try {
      await onAddAndSyncAddress({
        assetId: addrAssetId,
        address: cleanAddr,
        label: addrLabel.trim() || undefined,
        syncConfigOverride:
          showAddSourceConfig && addAddrSourceConfig.protocol !== 'auto'
            ? addAddrSourceConfig
            : undefined,
      });
      setAddrInput('');
      setAddrLabel('');
      setShowAddSourceConfig(false);
      setAddAddrSourceConfig({ protocol: 'auto' });
    } finally {
      setAddingAddr(false);
    }
  };

  const handleSaveAddrConfig = async (
    addrId: string,
    resetToDefault = false,
  ) => {
    if (!onUpdateAddressSyncConfig || savingAddrConfig) return;
    setSavingAddrConfig(true);
    try {
      const payload =
        resetToDefault ||
        (addrSourceDraft.protocol === 'auto' &&
          !addrSourceDraft.apiUrl &&
          !addrSourceDraft.contractAddress)
          ? null
          : addrSourceDraft;
      await onUpdateAddressSyncConfig(addrId, payload);
      setConfigOpenAddrId(null);
    } finally {
      setSavingAddrConfig(false);
    }
  };

  const handleTriggerSync = async (addressId: string) => {
    if (!onSyncAddress || syncingAddrId) return;
    setSyncingAddrId(addressId);
    try {
      await onSyncAddress(addressId);
    } finally {
      setSyncingAddrId(null);
    }
  };

  const handleCopyText = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(msg);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  const handleToggleTrackedCoin = (assetId: string) => {
    if (!canEdit || !onChangeTrackedAssetIds) return;
    const exists = trackedAssetIds.includes(assetId);
    const next = exists
      ? trackedAssetIds.filter((id) => id !== assetId)
      : [...trackedAssetIds, assetId];
    onChangeTrackedAssetIds(next);
  };

  const handleDeleteRow = (id: string) => {
    if (!canEdit || !onChangeEntries) return;
    onChangeEntries(entries.filter((e) => e.id !== id));
  };

  const renderModule = (modId: CryptoModuleId) => {
    const isCollapsed = activeCollapsedModules.includes(modId);

    if (modId === 'tracked-coins') {
      const trackedSymbols = trackedAssetIds
        .map((id) => assetMap.get(id)?.symbol)
        .filter(Boolean);
      return (
        <SortableCryptoModuleCard
          key={modId}
          id={modId}
          title={`「${platformName}」追踪币种`}
          icon="solar:layers-linear"
          isCollapsed={isCollapsed}
          isLocked={activeLockedModules.includes(modId)}
          onToggleCollapse={toggleModuleCollapse}
          onToggleLock={toggleModuleLock}
          summarySlot={
            <span>
              {trackedSymbols.length > 0
                ? `${trackedSymbols.length} 币 (${trackedSymbols.slice(0, 5).join(' · ')}${trackedSymbols.length > 5 ? ' ...' : ''})`
                : '暂未勾选追踪币种'}
            </span>
          }
          rightSlot={
            canEdit && onOpenAssetManager ? (
              <Button
                size="sm"
                variant="flat"
                color="primary"
                startContent={
                  <Icon icon="solar:add-circle-linear" width="14" height="14" />
                }
                onPress={() => onOpenAssetManager()}
              >
                + 自由添加币种 / 配来源
              </Button>
            ) : undefined
          }
        >
          <div className="px-4 py-3 flex flex-wrap items-center gap-1.5 text-xs">
            {assets.map((asset) => {
              const tracked = trackedAssetIds.includes(asset.id);
              const badgeCls =
                ASSET_BADGE_STYLE[asset.color] || ASSET_BADGE_STYLE.blue;
              const quote = getAssetQuote(asset.id);
              return (
                <button
                  key={asset.id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleToggleTrackedCoin(asset.id)}
                  title={
                    canEdit
                      ? tracked
                        ? `点击取消在本平台追踪 ${asset.symbol}`
                        : `点击在本平台追踪 ${asset.symbol}`
                      : asset.name
                  }
                  className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-all flex items-center gap-1.5 ${
                    canEdit ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    tracked
                      ? `${badgeCls} shadow-xs`
                      : 'bg-default-100/60 border-default-200 text-desc opacity-65 hover:opacity-100'
                  }`}
                >
                  <Icon
                    icon={
                      tracked
                        ? 'solar:check-circle-linear'
                        : 'solar:add-circle-linear'
                    }
                    width="13"
                    height="13"
                  />
                  <span>{asset.symbol}</span>
                  {quote && (
                    <span className="text-[10px] opacity-80 font-mono">
                      {formatUsdAmount(quote.usdPrice)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </SortableCryptoModuleCard>
      );
    }

    if (modId === 'wallet-addresses') {
      return (
        <SortableCryptoModuleCard
          key={modId}
          id={modId}
          title={`「${platformName}」追踪的具体钱包地址 (${addresses.length})`}
          icon="solar:wallet-linear"
          isCollapsed={isCollapsed}
          isLocked={activeLockedModules.includes(modId)}
          onToggleCollapse={toggleModuleCollapse}
          onToggleLock={toggleModuleLock}
          summarySlot={
            <>
              {platformUsdValuation.hasValuation && (
                <Chip
                  size="sm"
                  color="primary"
                  variant="flat"
                  className="h-5 text-[10px] font-mono"
                >
                  约合 {formatUsdAmount(platformUsdValuation.totalUsd)}
                </Chip>
              )}
              <span className="hidden sm:inline">
                支持多链余额、美元折算与收发流水追踪
              </span>
            </>
          }
          rightSlot={
            <span className="text-[11px] text-desc hidden md:inline">
              按住左侧抓手可跨币种拖动排序 · 点击顶部可单条折叠
            </span>
          }
        >
          {canEdit && onAddAndSyncAddress && (
            <form
              onSubmit={(e) => void handleSubmitAddress(e)}
              className="px-4 py-3 border-b border-default-200/70 flex flex-col gap-2 bg-default-50/40"
            >
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="地址所属币种"
                  value={addrAssetId}
                  onChange={(e) => setAddrAssetId(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-default-200 bg-background text-xs font-semibold text-foreground outline-none focus:border-primary cursor-pointer"
                >
                  {assets.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.symbol}
                    </option>
                  ))}
                </select>

                <Input
                  size="sm"
                  aria-label="具体钱包地址"
                  placeholder="输入具体钱包地址（如 BTC bc1q... / ETH 0x... / TRC20 T...）"
                  value={addrInput}
                  onValueChange={setAddrInput}
                  className="flex-1 min-w-[260px] font-mono"
                />

                <Input
                  size="sm"
                  aria-label="地址备注"
                  placeholder="地址备注（选填，如 主收款钱包）"
                  value={addrLabel}
                  onValueChange={setAddrLabel}
                  className="w-40"
                />

                <Button
                  size="sm"
                  variant={showAddSourceConfig ? 'flat' : 'light'}
                  onPress={() => setShowAddSourceConfig((v) => !v)}
                >
                  {showAddSourceConfig ? '收起追踪来源' : '自定义追踪来源'}
                </Button>

                <Button
                  size="sm"
                  color="primary"
                  type="submit"
                  isLoading={addingAddr}
                  isDisabled={!addrInput.trim()}
                >
                  + 添加地址并追踪
                </Button>
              </div>

              {showAddSourceConfig && (
                <CryptoSyncSourceEditor
                  compact
                  value={addAddrSourceConfig}
                  onChange={(cfg) => setAddAddrSourceConfig(cfg)}
                />
              )}
            </form>
          )}

          {orderedAddresses.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-desc">
              当前平台暂未绑定具体钱包地址 —— 添加任意具体地址（例如 BTC / ETH / USDC 地址）后，可实时拉取链上余额、折合美元价值及按当前时区计算的当日收发笔数。
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleAddressDragEnd}
            >
              <SortableContext
                items={orderedAddresses.map((a) => a.id)}
                strategy={rectSortingStrategy}
              >
                <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                  {orderedAddresses.map((addr) => {
                    const coin = assetMap.get(addr.assetId);
                    const badgeCls =
                      ASSET_BADGE_STYLE[coin?.color ?? 'blue'] ||
                      ASSET_BADGE_STYLE.blue;
                    const stats = addr.chainStats;
                    const decimals = coin?.decimals ?? 8;
                    const addrEntrySummary = computeCryptoAddressEntrySummary(
                      addr.id,
                      entries,
                      timezone,
                      decimals,
                    );
                    const totalBal = stats
                      ? roundCryptoDecimal(
                          stats.confirmedBalance + stats.unconfirmedDelta,
                          decimals,
                        )
                      : addrEntrySummary.syncedNet;
                    const totalChainIn = stats
                      ? roundCryptoDecimal(
                          stats.confirmedReceive + stats.unconfirmedReceive,
                          decimals,
                        )
                      : addrEntrySummary.syncedReceive;
                    const totalChainOut = stats
                      ? roundCryptoDecimal(
                          stats.confirmedSend + stats.unconfirmedSend,
                          decimals,
                        )
                      : addrEntrySummary.syncedSend;
                    const quote = getAssetQuote(addr.assetId);
                    const balanceUsd =
                      quote !== null ? totalBal * quote.usdPrice : null;

                    const isSelectedFilter = selectedAddressFilter === addr.id;
                    const isSyncing = syncingAddrId === addr.id;
                    const isAddrCollapsed = activeCollapsedAddrIds.includes(addr.id);

                    return (
                      <SortableCryptoAddressCard
                        key={addr.id}
                        id={addr.id}
                        address={addr.address}
                        label={addr.label || coin?.symbol}
                        isCollapsed={isAddrCollapsed}
                        isLocked={activeLockedAddrIds.includes(addr.id)}
                        onToggleLock={toggleAddressLock}
                        isSelectedFilter={isSelectedFilter}
                      >
                        {(addrDragHandle) =>
                          isAddrCollapsed ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs select-none">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {addrDragHandle}
                                <div
                                  role="button"
                                  tabIndex={0}
                                  data-crypto-addr-toggle={addr.id}
                                  onClick={() => toggleAddressCollapse(addr.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      toggleAddressCollapse(addr.id);
                                    }
                                  }}
                                  title="点击展开该钱包地址详情"
                                  className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                                >
                                  <span
                                    className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold shrink-0 ${badgeCls}`}
                                  >
                                    {coin?.symbol ?? addr.assetId}
                                  </span>
                                  {addr.label && (
                                    <span className="font-semibold text-foreground shrink-0">
                                      {addr.label}
                                    </span>
                                  )}
                                  <code className="font-mono text-[11px] text-desc truncate">
                                    {shortenMiddle(addr.address, 10, 6)}
                                  </code>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleAddressCollapse(addr.id)}
                                className="flex items-center gap-2 shrink-0 font-mono text-[11px] cursor-pointer"
                              >
                                <span className="font-bold text-foreground">
                                  {formatCryptoAmount(totalBal, decimals)}{' '}
                                  {coin?.symbol}
                                </span>
                                {balanceUsd !== null && (
                                  <span className="text-primary font-semibold">
                                    ≈ {formatUsdAmount(balanceUsd)}
                                  </span>
                                )}
                                <span className="text-[10px] text-desc hidden sm:inline">
                                  今日 {addrEntrySummary.todayCount} / 总{' '}
                                  {addrEntrySummary.syncedCount} 笔
                                </span>
                                <Icon
                                  icon="solar:alt-arrow-down-linear"
                                  width="13"
                                  height="13"
                                  className="text-desc"
                                />
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    {addrDragHandle}
                                    <div
                                      role="button"
                                      tabIndex={0}
                                      data-crypto-addr-toggle={addr.id}
                                      onClick={() => toggleAddressCollapse(addr.id)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          toggleAddressCollapse(addr.id);
                                        }
                                      }}
                                      title="点击收起该地址卡成一条线"
                                      className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 cursor-pointer select-none"
                                    >
                                      <span
                                        className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${badgeCls}`}
                                      >
                                        {coin?.symbol ?? addr.assetId}
                                      </span>
                                      {addr.label && (
                                        <span className="text-xs font-semibold text-foreground">
                                          {addr.label}
                                        </span>
                                      )}
                                      {stats && !stats.syncError && (
                                        <Chip
                                          size="sm"
                                          color="success"
                                          variant="flat"
                                          className="h-5 text-[10px]"
                                        >
                                          {stats.provider} ·{' '}
                                          {stats.totalTxCount.toLocaleString('zh-CN')} 笔
                                          {stats.unconfirmedTxCount > 0
                                            ? ` (Mempool ${stats.unconfirmedTxCount})`
                                            : ''}
                                        </Chip>
                                      )}
                                      {stats?.syncError && (
                                        <Chip
                                          size="sm"
                                          color="warning"
                                          variant="flat"
                                          className="h-5 text-[10px]"
                                        >
                                          同步异常
                                        </Chip>
                                      )}
                                    </div>
                                  </div>

                                  <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                                    <code className="font-mono text-[11px] text-foreground break-all bg-default-100/80 px-2 py-0.5 rounded">
                                      {addr.address}
                                    </code>
                                    <button
                                      type="button"
                                      title="复制地址"
                                      onClick={() =>
                                        void handleCopyText(
                                          addr.address,
                                          '已复制钱包地址',
                                        )
                                      }
                                      className="p-1 rounded hover:bg-default-100 text-desc hover:text-primary cursor-pointer shrink-0"
                                    >
                                      <Icon
                                        icon="solar:copy-linear"
                                        width="13"
                                        height="13"
                                      />
                                    </button>
                                    {stats?.explorerUrl && (
                                      <a
                                        href={stats.explorerUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="在区块浏览器查看"
                                        className="p-1 rounded hover:bg-default-100 text-desc hover:text-primary shrink-0"
                                      >
                                        <Icon
                                          icon="solar:link-circle-linear"
                                          width="13"
                                          height="13"
                                        />
                                      </a>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {onSyncAddress && (
                                    <Button
                                      size="sm"
                                      variant="flat"
                                      isLoading={isSyncing}
                                      onPress={() => void handleTriggerSync(addr.id)}
                                      startContent={
                                        !isSyncing ? (
                                          <Icon
                                            icon="solar:refresh-circle-linear"
                                            width="13"
                                            height="13"
                                          />
                                        ) : undefined
                                      }
                                    >
                                      同步链上
                                    </Button>
                                  )}
                                  {canEdit &&
                                    (onUpdateAddressSyncConfig ||
                                      onOpenAssetManager) && (
                                      <Button
                                        size="sm"
                                        variant={
                                          configOpenAddrId === addr.id
                                            ? 'flat'
                                            : 'light'
                                        }
                                        color={
                                          addr.syncConfigOverride
                                            ? 'primary'
                                            : 'default'
                                        }
                                        onPress={() => {
                                          if (configOpenAddrId === addr.id) {
                                            setConfigOpenAddrId(null);
                                          } else {
                                            setConfigOpenAddrId(addr.id);
                                            setAddrSourceDraft(
                                              addr.syncConfigOverride ??
                                                coin?.syncConfig ?? {
                                                  protocol: 'auto',
                                                },
                                            );
                                          }
                                        }}
                                      >
                                        追踪来源
                                      </Button>
                                    )}
                                  <Button
                                    size="sm"
                                    variant={isSelectedFilter ? 'solid' : 'light'}
                                    color={isSelectedFilter ? 'primary' : 'default'}
                                    onPress={() =>
                                      setSelectedAddressFilter(
                                        isSelectedFilter ? 'ALL' : addr.id,
                                      )
                                    }
                                  >
                                    {isSelectedFilter ? '取消筛选' : '只看流水'}
                                  </Button>
                                  {canEdit && onDeleteAddress && (
                                    <button
                                      type="button"
                                      title="删除追踪地址"
                                      onClick={() => onDeleteAddress(addr.id, true)}
                                      className="p-1.5 rounded-lg hover:bg-danger/10 text-desc hover:text-danger cursor-pointer"
                                    >
                                      <Icon
                                        icon="solar:trash-bin-trash-linear"
                                        width="14"
                                        height="14"
                                      />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="收起地址卡片"
                                    onClick={() => toggleAddressCollapse(addr.id)}
                                    className="p-1 rounded-lg hover:bg-default-100 text-desc hover:text-primary cursor-pointer"
                                  >
                                    <Icon
                                      icon="solar:alt-arrow-up-linear"
                                      width="13"
                                      height="13"
                                    />
                                  </button>
                                </div>
                              </div>

                              {configOpenAddrId === addr.id && (
                                <div className="rounded-xl border border-primary/30 bg-primary/[0.03] p-2.5 flex flex-col gap-2">
                                  <CryptoSyncSourceEditor
                                    compact
                                    value={addrSourceDraft}
                                    onChange={(cfg) => setAddrSourceDraft(cfg)}
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      {onOpenAssetManager && (
                                        <Button
                                          size="sm"
                                          variant="light"
                                          onPress={() => {
                                            setConfigOpenAddrId(null);
                                            onOpenAssetManager(addr.assetId);
                                          }}
                                        >
                                          修改「{coin?.symbol}」全局默认来源
                                        </Button>
                                      )}
                                      {addr.syncConfigOverride &&
                                        onUpdateAddressSyncConfig && (
                                          <Button
                                            size="sm"
                                            variant="light"
                                            color="warning"
                                            isLoading={savingAddrConfig}
                                            onPress={() =>
                                              void handleSaveAddrConfig(addr.id, true)
                                            }
                                          >
                                            恢复跟随币种设置
                                          </Button>
                                        )}
                                    </div>
                                    {onUpdateAddressSyncConfig && (
                                      <Button
                                        size="sm"
                                        color="primary"
                                        isLoading={savingAddrConfig}
                                        onPress={() =>
                                          void handleSaveAddrConfig(addr.id, false)
                                        }
                                      >
                                        保存此地址来源并立即同步
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              )}

                              {stats?.syncError && (
                                <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                                  <span>上次链上同步提示：{stats.syncError}</span>
                                  {canEdit &&
                                    (onUpdateAddressSyncConfig ||
                                      onOpenAssetManager) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (onUpdateAddressSyncConfig) {
                                            setConfigOpenAddrId(addr.id);
                                            setAddrSourceDraft(
                                              addr.syncConfigOverride ??
                                                coin?.syncConfig ?? {
                                                  protocol: 'auto',
                                                },
                                            );
                                          } else if (onOpenAssetManager) {
                                            onOpenAssetManager(addr.assetId);
                                          }
                                        }}
                                        className="underline font-semibold cursor-pointer"
                                      >
                                        设置追踪来源
                                      </button>
                                    )}
                                </div>
                              )}

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                <div className="rounded-lg bg-default-100/70 px-2.5 py-1.5">
                                  <div className="text-desc">当前链上余额</div>
                                  <div className="font-mono font-bold text-foreground mt-0.5">
                                    {formatCryptoAmount(totalBal, decimals)}{' '}
                                    {coin?.symbol}
                                  </div>
                                  <div
                                    data-addr-usd-balance={addr.address}
                                    className="text-[11px] font-mono font-semibold text-primary mt-0.5"
                                  >
                                    {balanceUsd !== null
                                      ? `≈ ${formatUsdAmount(balanceUsd)} USD`
                                      : '暂无美元报价'}
                                  </div>
                                  {quote && (
                                    <div className="text-[10px] font-mono text-desc">
                                      单价 {formatUsdAmount(quote.usdPrice)}
                                    </div>
                                  )}
                                  {stats && stats.unconfirmedDelta !== 0 && (
                                    <div className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                                      已确认{' '}
                                      {formatCryptoAmount(
                                        stats.confirmedBalance,
                                        decimals,
                                      )}
                                    </div>
                                  )}
                                </div>

                                <div className="rounded-lg bg-default-100/70 px-2.5 py-1.5">
                                  <div className="text-desc">
                                    链上累计入/出 (UTXO)
                                  </div>
                                  <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                    +{formatCryptoAmount(totalChainIn, decimals)}
                                  </div>
                                  <div className="font-mono text-rose-600 dark:text-rose-400 text-[10px]">
                                    -{formatCryptoAmount(totalChainOut, decimals)}
                                  </div>
                                </div>

                                <div className="rounded-lg bg-emerald-500/[0.06] border border-emerald-500/15 px-2.5 py-1.5">
                                  <div className="text-desc">
                                    当日收/发 ({todayKey})
                                  </div>
                                  <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                    +
                                    {formatCryptoAmount(
                                      addrEntrySummary.todayReceive,
                                      decimals,
                                    )}
                                  </div>
                                  <div className="font-mono font-semibold text-rose-600 dark:text-rose-400 text-[10px]">
                                    -
                                    {formatCryptoAmount(
                                      addrEntrySummary.todaySend,
                                      decimals,
                                    )}
                                  </div>
                                </div>

                                <div className="rounded-lg bg-default-100/70 px-2.5 py-1.5 flex flex-col justify-between gap-1">
                                  <div>
                                    <div className="text-desc">
                                      已同步流水 (今日 / 总)
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1 mt-1 font-mono text-[11px]">
                                      <button
                                        type="button"
                                        data-addr-today-filter={addr.id}
                                        onClick={() => {
                                          setSelectedAssetFilter('ALL');
                                          setSelectedAddressFilter(addr.id);
                                          setTodayOnly(true);
                                        }}
                                        title="点击仅看此地址今日流水"
                                        className="px-1.5 py-0.5 rounded bg-primary/12 text-primary font-bold hover:bg-primary/20 cursor-pointer"
                                      >
                                        今日 {addrEntrySummary.todayCount} 笔
                                      </button>
                                      <span className="text-desc">/</span>
                                      <button
                                        type="button"
                                        data-addr-total-filter={addr.id}
                                        onClick={() => {
                                          setSelectedAssetFilter('ALL');
                                          setSelectedAddressFilter(addr.id);
                                          setTodayOnly(false);
                                        }}
                                        title="点击查看此地址全部已同步流水"
                                        className="px-1.5 py-0.5 rounded bg-background border border-default-200 text-foreground font-semibold hover:border-primary/50 cursor-pointer"
                                      >
                                        总 {addrEntrySummary.syncedCount} 笔
                                      </button>
                                    </div>
                                  </div>
                                  <div className="text-[10px] text-desc truncate font-mono">
                                    {stats
                                      ? `链上总 ${stats.totalTxCount.toLocaleString('zh-CN')} 笔`
                                      : ''}
                                    {stats?.lastSyncedAt
                                      ? `${stats ? ' · ' : ''}同步于 ${formatTimeZoneDateTime(stats.lastSyncedAt, timezone).timeHM}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )
                        }
                      </SortableCryptoAddressCard>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </SortableCryptoModuleCard>
      );
    }

    if (modId === 'coin-summary') {
      return (
        <SortableCryptoModuleCard
          key={modId}
          id={modId}
          title={`「${platformName}」各币种收发汇总`}
          icon="solar:chart-square-linear"
          isCollapsed={isCollapsed}
          isLocked={activeLockedModules.includes(modId)}
          onToggleCollapse={toggleModuleCollapse}
          onToggleLock={toggleModuleLock}
          summarySlot={
            <>
              <span>
                口径：<strong className="font-mono text-foreground">{todayKey}</strong>{' '}
                ({timezone})
              </span>
              {platformUsdValuation.hasValuation && (
                <Chip
                  size="sm"
                  color="primary"
                  variant="flat"
                  data-platform-total-usd="true"
                  className="h-5 text-[10px] font-mono font-bold"
                >
                  链上总资产 ≈ {formatUsdAmount(platformUsdValuation.totalUsd)} USD
                </Chip>
              )}
            </>
          }
          rightSlot={
            onRefreshUsdPrices ? (
              <Button
                size="sm"
                variant="flat"
                isLoading={refreshingPrices}
                onPress={() => void onRefreshUsdPrices()}
                startContent={
                  !refreshingPrices ? (
                    <Icon
                      icon="solar:refresh-circle-linear"
                      width="13"
                      height="13"
                    />
                  ) : undefined
                }
              >
                刷新美元汇率
              </Button>
            ) : undefined
          }
        >
          {summaryRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-desc">
              请在「追踪币种」模块勾选本平台需要追踪的加密货币，即可查看链上余额、约合美元及当日/累计收发统计。
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleSummaryDragEnd}
            >
              <SortableContext
                items={summaryRows.map((r) => r.assetId)}
                strategy={verticalListSortingStrategy}
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-default-100/70 border-b border-default-200 text-desc text-[11px]">
                        <th className="text-left px-4 py-2 font-semibold">币种</th>
                        <th className="text-right px-3 py-2 font-semibold">
                          链上余额
                        </th>
                        <th className="text-right px-3 py-2 font-semibold text-primary">
                          约合美元 (USD)
                        </th>
                        <th className="text-right px-3 py-2 font-semibold">总接收</th>
                        <th className="text-right px-3 py-2 font-semibold">总发送</th>
                        <th className="text-right px-3 py-2 font-semibold">净结余</th>
                        <th className="text-right px-3 py-2 font-semibold text-emerald-600 dark:text-emerald-400">
                          当日接收
                        </th>
                        <th className="text-right px-3 py-2 font-semibold text-rose-600 dark:text-rose-400">
                          当日发送
                        </th>
                        <th className="text-right px-4 py-2 font-semibold">
                          笔数 (今日/总)
                        </th>
                      </tr>
                    </thead>
                    {summaryRows.map((row) => {
                      const isExpanded = expandedSummaryAssetIds.includes(
                        row.assetId,
                      );
                      const isFiltered = selectedAssetFilter === row.assetId;
                      const badgeCls =
                        ASSET_BADGE_STYLE[row.color] || ASSET_BADGE_STYLE.blue;
                      const chainAgg = chainBalanceByAsset.get(row.assetId);
                      const quote = getAssetQuote(row.assetId);
                      const chainUsd =
                        chainAgg && quote !== null
                          ? chainAgg.balance * quote.usdPrice
                          : null;
                      const coinAddresses = orderedAddresses.filter(
                        (a) => a.assetId === row.assetId,
                      );
                      const coinMeta = assetMap.get(row.assetId);

                      return (
                        <SortableCryptoSummaryRowGroup
                          key={row.assetId}
                          id={row.assetId}
                          symbol={row.symbol}
                          isLocked={activeLockedSummaryIds.includes(row.assetId)}
                          onToggleLock={toggleSummaryAssetLock}
                        >
                          {(rowDragHandle) => (
                            <>
                              <tr
                                data-crypto-summary-coin={row.symbol}
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  toggleSummaryAssetExpand(row.assetId)
                                }
                                title={
                                  isExpanded
                                    ? `点击收起 ${row.symbol} 下属具体地址明细`
                                    : `点击展开查看 ${row.symbol} 下属全部具体地址与详情`
                                }
                                className={`cursor-pointer transition-colors ${
                                  isExpanded
                                    ? 'bg-primary/[0.08]'
                                    : isFiltered
                                      ? 'bg-primary/[0.05]'
                                      : 'hover:bg-default-50/70'
                                }`}
                              >
                                <td className="px-4 py-2.5">
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1.5">
                                      {rowDragHandle}
                                      <Icon
                                        icon="solar:alt-arrow-down-linear"
                                        width="13"
                                        height="13"
                                        className={`text-desc transition-transform duration-200 shrink-0 ${
                                          isExpanded
                                            ? 'rotate-0 text-primary'
                                            : '-rotate-90'
                                        }`}
                                      />
                                      <span
                                        className={`px-2 py-0.5 rounded-md border font-mono text-[11px] font-semibold ${badgeCls}`}
                                      >
                                        {row.symbol}
                                      </span>
                                      <span className="text-desc text-[11px] hidden sm:inline">
                                        {row.name}
                                      </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-desc pl-9">
                                      {coinAddresses.length > 0
                                        ? `已绑 ${coinAddresses.length} 个地址 · ${
                                            isExpanded
                                              ? '点击收起明细'
                                              : '点击展开具体地址'
                                          }`
                                        : `未绑地址 · ${
                                            isExpanded ? '点击收起' : '点击展开'
                                          }`}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-foreground">
                                  {chainAgg ? (
                                    <>
                                      {formatCryptoAmount(
                                        chainAgg.balance,
                                        row.decimals,
                                      )}{' '}
                                      <span className="text-[10px] text-desc">
                                        {row.symbol}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-desc text-[11px]">
                                      —
                                    </span>
                                  )}
                                </td>
                                <td
                                  data-summary-field="usdBalance"
                                  className="px-3 py-2.5 text-right font-mono tabular-nums"
                                >
                                  {chainUsd !== null ? (
                                    <div className="flex flex-col items-end">
                                      <span className="font-bold text-primary">
                                        {formatUsdAmount(chainUsd)}
                                      </span>
                                      {quote && (
                                        <span className="text-[10px] text-desc">
                                          @{formatUsdAmount(quote.usdPrice)}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-desc text-[11px]">
                                      {quote
                                        ? `@${formatUsdAmount(quote.usdPrice)}`
                                        : '—'}
                                    </span>
                                  )}
                                </td>
                                <td
                                  data-summary-field="totalReceive"
                                  className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400"
                                >
                                  +{formatCryptoAmount(row.totalReceive, row.decimals)}
                                </td>
                                <td
                                  data-summary-field="totalSend"
                                  className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400"
                                >
                                  -{formatCryptoAmount(row.totalSend, row.decimals)}
                                </td>
                                <td
                                  data-summary-field="netBalance"
                                  className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${
                                    row.netBalance >= 0
                                      ? 'text-foreground'
                                      : 'text-danger'
                                  }`}
                                >
                                  {formatCryptoAmount(row.netBalance, row.decimals)}
                                </td>
                                <td
                                  data-summary-field="todayReceive"
                                  className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/[0.03]"
                                >
                                  +{formatCryptoAmount(row.todayReceive, row.decimals)}
                                </td>
                                <td
                                  data-summary-field="todaySend"
                                  className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 bg-rose-500/[0.03]"
                                >
                                  -{formatCryptoAmount(row.todaySend, row.decimals)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-desc">
                                  <span className="text-primary font-semibold">
                                    {row.todayCount}
                                  </span>{' '}
                                  / {row.totalCount}
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr data-crypto-summary-detail={row.assetId}>
                                  <td
                                    colSpan={9}
                                    className="p-0 bg-default-50/85 border-b border-primary/20"
                                  >
                                    <div className="border-l-[3px] border-l-primary px-4 py-3 flex flex-col gap-2.5 animate-in fade-in slide-in-from-top-1 duration-150">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-semibold text-foreground">
                                            「{row.symbol}」名下具体钱包地址明细（共{' '}
                                            {coinAddresses.length} 个）
                                          </span>
                                          {chainAgg && (
                                            <span className="font-mono text-[11px] text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                                              合计{' '}
                                              {formatCryptoAmount(
                                                chainAgg.balance,
                                                row.decimals,
                                              )}{' '}
                                              {row.symbol}
                                              {chainUsd !== null
                                                ? ` · ≈ ${formatUsdAmount(chainUsd)} USD`
                                                : ''}
                                            </span>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                          <Button
                                            size="sm"
                                            variant="flat"
                                            color="primary"
                                            onPress={() =>
                                              jumpToLedgerForScope(
                                                row.assetId,
                                                'ALL',
                                              )
                                            }
                                          >
                                            仅看 {row.symbol} 全部流水
                                          </Button>
                                          {canEdit && onAddAndSyncAddress && (
                                            <Button
                                              size="sm"
                                              variant="light"
                                              onPress={() =>
                                                jumpToAddAddressForAsset(
                                                  row.assetId,
                                                )
                                              }
                                            >
                                              + 绑定 {row.symbol} 地址
                                            </Button>
                                          )}
                                        </div>
                                      </div>

                                      {coinAddresses.length === 0 ? (
                                        <div className="rounded-xl border border-dashed border-default-300 bg-background/70 px-4 py-3 text-xs text-desc flex flex-wrap items-center justify-between gap-2">
                                          <span>
                                            当前平台尚未为 {row.symbol}{' '}
                                            添加具体钱包地址，添加后此处将展开展示每个地址的独立余额、美元估值与收发详情。
                                          </span>
                                          {canEdit && onAddAndSyncAddress && (
                                            <Button
                                              size="sm"
                                              color="primary"
                                              variant="flat"
                                              onPress={() =>
                                                jumpToAddAddressForAsset(
                                                  row.assetId,
                                                )
                                              }
                                            >
                                              去添加地址
                                            </Button>
                                          )}
                                        </div>
                                      ) : (
                                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                                          {coinAddresses.map((addr, idx) => {
                                            const st = addr.chainStats;
                                            const aSummary =
                                              computeCryptoAddressEntrySummary(
                                                addr.id,
                                                entries,
                                                timezone,
                                                row.decimals,
                                              );
                                            const aBal = st
                                              ? roundCryptoDecimal(
                                                  st.confirmedBalance +
                                                    st.unconfirmedDelta,
                                                  row.decimals,
                                                )
                                              : aSummary.syncedNet;
                                            const aIn = st
                                              ? roundCryptoDecimal(
                                                  st.confirmedReceive +
                                                    st.unconfirmedReceive,
                                                  row.decimals,
                                                )
                                              : aSummary.syncedReceive;
                                            const aOut = st
                                              ? roundCryptoDecimal(
                                                  st.confirmedSend +
                                                    st.unconfirmedSend,
                                                  row.decimals,
                                                )
                                              : aSummary.syncedSend;
                                            const aUsd =
                                              quote !== null
                                                ? aBal * quote.usdPrice
                                                : null;
                                            const addrUrl =
                                              st?.explorerUrl ||
                                              buildExplorerAddressLink(
                                                addr.address,
                                                coinMeta,
                                                addr.syncConfigOverride,
                                              );
                                            const isAddrSyncing =
                                              syncingAddrId === addr.id;

                                            return (
                                              <div
                                                key={addr.id}
                                                data-summary-detail-address={
                                                  addr.address
                                                }
                                                className="rounded-xl border border-default-200/90 bg-background p-3 flex flex-col gap-2 shadow-2xs"
                                              >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                                                    <span className="px-1.5 py-0.5 rounded bg-default-100 font-mono text-[10px] font-bold text-desc">
                                                      #{idx + 1}
                                                    </span>
                                                    {addr.label && (
                                                      <span className="text-xs font-semibold text-foreground">
                                                        {addr.label}
                                                      </span>
                                                    )}
                                                    {st && !st.syncError && (
                                                      <Chip
                                                        size="sm"
                                                        color="success"
                                                        variant="flat"
                                                        className="h-5 text-[10px]"
                                                      >
                                                        {st.provider} ·{' '}
                                                        {st.totalTxCount.toLocaleString(
                                                          'zh-CN',
                                                        )}{' '}
                                                        笔
                                                      </Chip>
                                                    )}
                                                  </div>

                                                  <div className="flex items-center gap-1 shrink-0">
                                                    {onSyncAddress && (
                                                      <Button
                                                        size="sm"
                                                        variant="flat"
                                                        isLoading={isAddrSyncing}
                                                        onPress={() =>
                                                          void handleTriggerSync(
                                                            addr.id,
                                                          )
                                                        }
                                                      >
                                                        同步链上
                                                      </Button>
                                                    )}
                                                    <Button
                                                      size="sm"
                                                      color="primary"
                                                      variant="light"
                                                      onPress={() =>
                                                        jumpToLedgerForScope(
                                                          row.assetId,
                                                          addr.id,
                                                        )
                                                      }
                                                    >
                                                      查看流水
                                                    </Button>
                                                  </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 text-xs">
                                                  <code className="font-mono text-[11px] text-foreground break-all bg-default-100/80 px-2 py-0.5 rounded">
                                                    {addr.address}
                                                  </code>
                                                  <button
                                                    type="button"
                                                    title="复制地址"
                                                    onClick={() =>
                                                      void handleCopyText(
                                                        addr.address,
                                                        '已复制钱包地址',
                                                      )
                                                    }
                                                    className="p-1 rounded hover:bg-default-100 text-desc hover:text-primary cursor-pointer shrink-0"
                                                  >
                                                    <Icon
                                                      icon="solar:copy-linear"
                                                      width="13"
                                                      height="13"
                                                    />
                                                  </button>
                                                  {addrUrl && (
                                                    <a
                                                      href={addrUrl}
                                                      target="_blank"
                                                      rel="noreferrer"
                                                      title="在区块浏览器查看"
                                                      className="p-1 rounded hover:bg-default-100 text-desc hover:text-primary shrink-0"
                                                    >
                                                      <Icon
                                                        icon="solar:link-circle-linear"
                                                        width="13"
                                                        height="13"
                                                      />
                                                    </a>
                                                  )}
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                                                  <div className="rounded-lg bg-default-100/70 px-2 py-1.5">
                                                    <div className="text-[10px] text-desc">
                                                      链上余额 / USD
                                                    </div>
                                                    <div className="font-mono font-bold text-foreground">
                                                      {formatCryptoAmount(
                                                        aBal,
                                                        row.decimals,
                                                      )}{' '}
                                                      {row.symbol}
                                                    </div>
                                                    <div className="font-mono text-[10px] font-semibold text-primary">
                                                      {aUsd !== null
                                                        ? `≈ ${formatUsdAmount(aUsd)}`
                                                        : '—'}
                                                    </div>
                                                  </div>

                                                  <div className="rounded-lg bg-default-100/70 px-2 py-1.5">
                                                    <div className="text-[10px] text-desc">
                                                      链上累计入/出
                                                    </div>
                                                    <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                                      +
                                                      {formatCryptoAmount(
                                                        aIn,
                                                        row.decimals,
                                                      )}
                                                    </div>
                                                    <div className="font-mono text-[10px] text-rose-600 dark:text-rose-400">
                                                      -
                                                      {formatCryptoAmount(
                                                        aOut,
                                                        row.decimals,
                                                      )}
                                                    </div>
                                                  </div>

                                                  <div className="rounded-lg bg-emerald-500/[0.06] border border-emerald-500/15 px-2 py-1.5">
                                                    <div className="text-[10px] text-desc">
                                                      当日收/发
                                                    </div>
                                                    <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                                      +
                                                      {formatCryptoAmount(
                                                        aSummary.todayReceive,
                                                        row.decimals,
                                                      )}
                                                    </div>
                                                    <div className="font-mono text-[10px] text-rose-600 dark:text-rose-400">
                                                      -
                                                      {formatCryptoAmount(
                                                        aSummary.todaySend,
                                                        row.decimals,
                                                      )}
                                                    </div>
                                                  </div>

                                                  <div className="rounded-lg bg-default-100/70 px-2 py-1.5">
                                                    <div className="text-[10px] text-desc">
                                                      同步流水 (今日/总)
                                                    </div>
                                                    <div className="font-mono font-semibold text-foreground">
                                                      {aSummary.todayCount} /{' '}
                                                      {aSummary.syncedCount} 笔
                                                    </div>
                                                    {st?.lastSyncedAt && (
                                                      <div className="text-[10px] text-desc truncate font-mono">
                                                        同步于{' '}
                                                        {
                                                          formatTimeZoneDateTime(
                                                            st.lastSyncedAt,
                                                            timezone,
                                                          ).timeHM
                                                        }
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </>
                          )}
                        </SortableCryptoSummaryRowGroup>
                      );
                    })}
                  </table>
                </div>
              </SortableContext>
            </DndContext>
          )}
        </SortableCryptoModuleCard>
      );
    }

    // transfer-ledger
    return (
      <SortableCryptoModuleCard
        key={modId}
        id={modId}
        title="流水分录明细"
        icon="solar:bill-list-linear"
        isCollapsed={isCollapsed}
        isLocked={activeLockedModules.includes(modId)}
        onToggleCollapse={toggleModuleCollapse}
        onToggleLock={toggleModuleLock}
        summarySlot={
          <span className="font-mono">
            今日{' '}
            <strong className="text-primary">{entriesInScopeToday.length}</strong>{' '}
            笔 / 总{' '}
            <strong className="text-foreground">
              {entriesInScopeAll.length}
            </strong>{' '}
            笔
            {selectedAddressFilter !== 'ALL' || selectedAssetFilter !== 'ALL'
              ? `（平台全量 今日 ${platformTotalTodayEntries} / 总 ${entries.length} 笔）`
              : ''}
          </span>
        }
        rightSlot={
          <div className="inline-flex items-center rounded-lg border border-default-200 bg-background p-0.5 gap-0.5 text-[11px]">
            <button
              type="button"
              data-ledger-scope="all"
              onClick={() => setTodayOnly(false)}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                !todayOnly
                  ? 'bg-primary text-primary-foreground font-semibold'
                  : 'text-desc hover:text-foreground'
              }`}
            >
              全部流水 (总 {entriesInScopeAll.length} 笔)
            </button>
            <button
              type="button"
              data-ledger-scope="today"
              onClick={() => setTodayOnly(true)}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                todayOnly
                  ? 'bg-primary text-primary-foreground font-semibold'
                  : 'text-desc hover:text-foreground'
              }`}
            >
              今日流水 ({entriesInScopeToday.length} 笔)
            </button>
          </div>
        }
      >
        <div className="px-4 py-2 border-b border-default-200/70 bg-default-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedAssetFilter('ALL')}
              className={`px-2 py-0.5 rounded-md border text-[11px] cursor-pointer ${
                selectedAssetFilter === 'ALL'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background border-default-200 text-desc hover:text-foreground'
              }`}
            >
              全部币种
            </button>
            {summaryRows.map((row) => (
              <button
                key={row.assetId}
                type="button"
                onClick={() => setSelectedAssetFilter(row.assetId)}
                className={`px-2 py-0.5 rounded-md border text-[11px] cursor-pointer ${
                  selectedAssetFilter === row.assetId
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background border-default-200 text-desc hover:text-foreground'
                }`}
              >
                {row.symbol}
              </button>
            ))}
            {orderedAddresses.length > 0 && (
              <>
                <span className="text-default-300 mx-0.5">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedAddressFilter('ALL')}
                  className={`px-2 py-0.5 rounded-md border text-[11px] cursor-pointer ${
                    selectedAddressFilter === 'ALL'
                      ? 'bg-default-200 text-foreground border-default-300 font-medium'
                      : 'bg-background border-default-200 text-desc hover:text-foreground'
                  }`}
                >
                  全部地址
                </button>
                {orderedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => setSelectedAddressFilter(addr.id)}
                    className={`px-2 py-0.5 rounded-md border font-mono text-[11px] cursor-pointer ${
                      selectedAddressFilter === addr.id
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background border-default-200 text-desc hover:text-foreground'
                    }`}
                  >
                    {addr.label || shortenMiddle(addr.address, 6, 4)}
                  </button>
                ))}
              </>
            )}
          </div>

          <span className="text-[11px] text-desc font-mono">
            当前显示 {visibleEntries.length} 笔（口径 {todayKey}）
          </span>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-desc">
            当前筛选条件下暂无已同步流水记录。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-default-100/70 border-b border-default-200 text-desc text-[11px]">
                  <th className="text-left px-4 py-2 font-semibold">币种</th>
                  <th className="text-left px-3 py-2 font-semibold">方向</th>
                  <th className="text-right px-3 py-2 font-semibold">数量</th>
                  <th className="text-left px-3 py-2 font-semibold">
                    时间 ({timezone})
                  </th>
                  <th className="text-left px-3 py-2 font-semibold">
                    对手方 / 链上地址 & 交易
                  </th>
                  <th className="text-left px-3 py-2 font-semibold">备注</th>
                  {canEdit && (
                    <th className="text-right px-4 py-2 font-semibold">操作</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-default-100">
                {visibleEntries.map((entry) => {
                  const asset = assetMap.get(entry.assetId);
                  const trackedAddr = entry.trackedAddressId
                    ? addressMap.get(entry.trackedAddressId)
                    : undefined;
                  const dt = formatTimeZoneDateTime(entry.occurredAt, timezone);
                  const isToday = dt.dateKey === todayKey;
                  const isHighlighted = highlightedEntryIds?.has(entry.id);

                  const cpRaw = entry.counterParty?.trim();
                  const cpIsAddress = isClickableChainAddress(cpRaw);
                  const cpExplorerUrl =
                    cpIsAddress && cpRaw
                      ? buildExplorerAddressLink(
                          cpRaw,
                          asset,
                          trackedAddr?.syncConfigOverride,
                        )
                      : undefined;
                  const txExplorerUrl = entry.txHash
                    ? buildExplorerTxLink(
                        entry.txHash,
                        asset,
                        trackedAddr?.syncConfigOverride,
                      )
                    : undefined;

                  return (
                    <tr
                      key={entry.id}
                      data-crypto-entry-id={entry.id}
                      className={`${
                        isHighlighted
                          ? 'bg-amber-500/12'
                          : 'hover:bg-default-50/70'
                      }`}
                    >
                      <td className="px-4 py-2">
                        <span
                          className={`px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${
                            ASSET_BADGE_STYLE[asset?.color ?? 'blue']
                          }`}
                        >
                          {asset?.symbol ?? entry.assetId}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <Chip
                            size="sm"
                            variant="flat"
                            color={
                              entry.direction === 'receive'
                                ? 'success'
                                : 'danger'
                            }
                            className="h-5 text-[11px]"
                          >
                            {entry.direction === 'receive' ? '接收' : '发送'}
                          </Chip>
                          {entry.source === 'chain' && (
                            <Chip
                              size="sm"
                              variant="bordered"
                              color={
                                entry.confirmationsStatus === 'mempool'
                                  ? 'warning'
                                  : 'default'
                              }
                              className="h-5 text-[10px]"
                            >
                              {entry.confirmationsStatus === 'mempool'
                                ? 'Mempool'
                                : '链上'}
                            </Chip>
                          )}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                          entry.direction === 'receive'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {entry.direction === 'receive' ? '+' : '-'}
                        {formatCryptoAmount(
                          Number(entry.amount) || 0,
                          asset?.decimals ?? 4,
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-foreground/90 whitespace-nowrap">
                        <span>{dt.display}</span>
                        {isToday && (
                          <span className="ml-1.5 px-1 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-sans font-medium">
                            当日
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 max-w-[260px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cpIsAddress && cpRaw ? (
                            <span className="inline-flex items-center gap-1 min-w-0">
                              {cpExplorerUrl ? (
                                <a
                                  href={cpExplorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  data-crypto-counterparty-link="true"
                                  title={`点击跳转到区块浏览器查看对手地址: ${cpRaw}`}
                                  className="inline-flex items-center gap-0.5 font-mono text-[11px] text-primary hover:underline font-medium"
                                >
                                  <span>{shortenMiddle(cpRaw, 7, 5)}</span>
                                  <Icon
                                    icon="solar:arrow-right-up-linear"
                                    width="12"
                                    height="12"
                                    className="shrink-0"
                                  />
                                </a>
                              ) : (
                                <span
                                  title={cpRaw}
                                  className="font-mono text-[11px] text-foreground/85"
                                >
                                  {shortenMiddle(cpRaw, 7, 5)}
                                </span>
                              )}
                              <button
                                type="button"
                                title="复制对手地址"
                                onClick={() =>
                                  void handleCopyText(cpRaw, '已复制对手地址')
                                }
                                className="p-0.5 rounded hover:bg-default-100 text-desc hover:text-primary cursor-pointer"
                              >
                                <Icon
                                  icon="solar:copy-linear"
                                  width="11"
                                  height="11"
                                />
                              </button>
                            </span>
                          ) : cpRaw ? (
                            <span className="text-[11px] text-desc truncate">
                              {cpRaw}
                            </span>
                          ) : null}

                          {entry.txHash &&
                            (txExplorerUrl ? (
                              <a
                                href={txExplorerUrl}
                                target="_blank"
                                rel="noreferrer"
                                data-crypto-tx-link="true"
                                title={`点击查看链上交易详情: ${entry.txHash}`}
                                className="inline-flex items-center gap-0.5 font-mono text-[10px] text-desc hover:text-primary hover:underline"
                              >
                                <span>tx {entry.txHash.slice(0, 8)}...</span>
                                <Icon
                                  icon="solar:arrow-right-up-linear"
                                  width="10"
                                  height="10"
                                />
                              </a>
                            ) : (
                              <span
                                title={entry.txHash}
                                className="font-mono text-[10px] text-desc"
                              >
                                tx {entry.txHash.slice(0, 8)}...
                              </span>
                            ))}

                          {!cpRaw && !entry.txHash && (
                            <span className="text-desc">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-desc max-w-[180px] truncate">
                        {entry.note || '—'}
                      </td>
                      {canEdit && (
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            title="删除本条流水"
                            onClick={() => handleDeleteRow(entry.id)}
                            className="p-1 rounded hover:bg-danger/10 text-desc hover:text-danger cursor-pointer"
                          >
                            <Icon
                              icon="solar:trash-bin-trash-linear"
                              width="13"
                              height="13"
                            />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SortableCryptoModuleCard>
    );
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleModuleDragEnd}
    >
      <SortableContext
        items={activeModuleOrder}
        strategy={verticalListSortingStrategy}
      >
        <div className="flex flex-col gap-3">
          {activeModuleOrder.map((modId) => renderModule(modId))}
        </div>
      </SortableContext>
    </DndContext>
  );
};
