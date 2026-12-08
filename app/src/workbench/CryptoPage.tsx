import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
} from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import {
  CRYPTO_TIMEZONE_PRESETS,
  DEFAULT_CRYPTO_ASSETS,
  DEFAULT_CRYPTO_TIMEZONE,
  formatTimeZoneDateTime,
  type CryptoAssetItem,
  type CryptoAssetSyncConfig,
  type CryptoPlatformRecord,
  type CryptoTrackedAddress,
  type CryptoTransferEntry,
  type CryptoUsdQuote,
} from '../../../shared/workbench/cryptoTracker';
import {
  getDefaultCryptoLayoutPref,
  sanitizeCryptoLayoutPref,
  toggleIdInList,
  type CryptoLayoutPref,
  type CryptoModuleId,
} from '../../../shared/workbench/prefs';
import { CryptoAssetManagerModal } from './components/CryptoAssetManagerModal';
import { CryptoPlatformLedgerPanel } from './components/CryptoPlatformLedgerPanel';
import { CryptoShareModal } from './components/CryptoShareModal';

interface ShareSummaryInfo {
  isActive: boolean;
  mode: string;
  shareToken: string;
  revision: number;
  ownerSyncedRev: number;
  hasUnsyncedUpdates: boolean;
  pendingCount: number;
}

const MODE_SHORT_LABEL: Record<string, string> = {
  view: '仅查看',
  approval: '审批模式',
  edit: '自由编辑',
};

export const CryptoPage: React.FC = () => {
  const toast = RootStore.Get(ToastPlugin);

  const [loading, setLoading] = useState(true);
  const [timezone, setTimezone] = useState<string>(DEFAULT_CRYPTO_TIMEZONE);
  const [assets, setAssets] = useState<CryptoAssetItem[]>(DEFAULT_CRYPTO_ASSETS);
  const [platforms, setPlatforms] = useState<CryptoPlatformRecord[]>([]);
  const [shareSummaries, setShareSummaries] = useState<
    Record<number, ShareSummaryInfo>
  >({});
  const [usdPrices, setUsdPrices] = useState<Record<string, CryptoUsdQuote>>(
    {},
  );
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [cryptoLayout, setCryptoLayout] = useState<CryptoLayoutPref>(() =>
    getDefaultCryptoLayoutPref(),
  );

  // Active tab: number (platformId) | null (cross-platform global summary removed)
  const [activePlatformId, setActivePlatformId] = useState<number | null>(null);
  const [clockTick, setClockTick] = useState(0);

  // Modals
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [assetEditTargetId, setAssetEditTargetId] = useState<string | null>(
    null,
  );
  const [addPlatOpen, setAddPlatOpen] = useState(false);
  const [newPlatName, setNewPlatName] = useState('');
  const [newPlatNotes, setNewPlatNotes] = useState('');
  const [newPlatCoins, setNewPlatCoins] = useState<string[]>([]);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameNotesDraft, setRenameNotesDraft] = useState('');

  const [shareModalPlatformId, setShareModalPlatformId] = useState<
    number | null
  >(null);

  const loadState = useCallback(
    async (preferPlatformId?: number) => {
      try {
        const [res, prefsRes] = await Promise.all([
          api.workbench.crypto.getState.query(),
          api.workbench.prefs.get.query().catch(() => null),
        ]);
        setTimezone(res.timezone);
        setAssets(res.assets);
        setPlatforms(res.platforms);
        setShareSummaries(res.shareSummaries ?? {});
        setUsdPrices(res.usdPrices ?? {});
        if (prefsRes?.cryptoLayout) {
          setCryptoLayout(sanitizeCryptoLayoutPref(prefsRes.cryptoLayout));
        }
        setActivePlatformId((curr) => {
          if (preferPlatformId !== undefined) return preferPlatformId;
          if (
            curr !== null &&
            res.platforms.some((p: CryptoPlatformRecord) => p.id === curr)
          ) {
            return curr;
          }
          return res.platforms[0]?.id ?? null;
        });
      } catch (err: any) {
        toast.error(err?.message || '加载加密货币追踪数据失败');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  const updateCryptoLayout = useCallback(
    (updater: (prev: CryptoLayoutPref) => CryptoLayoutPref) => {
      setCryptoLayout((prev) => {
        const next = updater(prev);
        api.workbench.prefs.saveCryptoLayout
          .mutate({
            moduleOrder: next.moduleOrder,
            collapsedModules: next.collapsedModules,
            collapsedAddressIds: next.collapsedAddressIds,
            lockedModules: next.lockedModules,
            lockedAddressIds: next.lockedAddressIds,
            lockedSummaryAssetIds: next.lockedSummaryAssetIds,
          })
          .catch(() => {
            // Non-blocking prefs save
          });
        return next;
      });
    },
    [],
  );

  const handleChangeModuleOrder = useCallback(
    (nextOrder: CryptoModuleId[]) => {
      updateCryptoLayout((prev) => ({
        ...prev,
        moduleOrder: nextOrder,
      }));
    },
    [updateCryptoLayout],
  );

  const handleToggleCollapseModule = useCallback(
    (id: CryptoModuleId) => {
      updateCryptoLayout((prev) => {
        const exists = prev.collapsedModules.includes(id);
        return {
          ...prev,
          collapsedModules: exists
            ? prev.collapsedModules.filter((x) => x !== id)
            : [...prev.collapsedModules, id],
        };
      });
    },
    [updateCryptoLayout],
  );

  const handleToggleCollapseAddress = useCallback(
    (addrId: string) => {
      updateCryptoLayout((prev) => ({
        ...prev,
        collapsedAddressIds: toggleIdInList(prev.collapsedAddressIds, addrId),
      }));
    },
    [updateCryptoLayout],
  );

  const handleToggleLockModule = useCallback(
    (id: CryptoModuleId) => {
      updateCryptoLayout((prev) => ({
        ...prev,
        lockedModules: toggleIdInList(prev.lockedModules, id),
      }));
    },
    [updateCryptoLayout],
  );

  const handleToggleLockAddress = useCallback(
    (addrId: string) => {
      updateCryptoLayout((prev) => ({
        ...prev,
        lockedAddressIds: toggleIdInList(prev.lockedAddressIds, addrId),
      }));
    },
    [updateCryptoLayout],
  );

  const handleToggleLockSummaryAsset = useCallback(
    (assetId: string) => {
      updateCryptoLayout((prev) => ({
        ...prev,
        lockedSummaryAssetIds: toggleIdInList(
          prev.lockedSummaryAssetIds,
          assetId,
        ),
      }));
    },
    [updateCryptoLayout],
  );

  const handleToggleCollapseAllModules = useCallback(() => {
    updateCryptoLayout((prev) => {
      const allCollapsed =
        prev.collapsedModules.length === prev.moduleOrder.length;
      return {
        ...prev,
        collapsedModules: allCollapsed ? [] : [...prev.moduleOrder],
      };
    });
  }, [updateCryptoLayout]);

  const handleResetCryptoLayout = useCallback(async () => {
    try {
      const res = await api.workbench.prefs.resetCryptoLayout.mutate();
      setCryptoLayout(sanitizeCryptoLayoutPref(res.cryptoLayout));
      toast.success('已恢复默认模块排序与展开状态');
    } catch (err: any) {
      toast.error(err?.message || '重置模块布局失败');
    }
  }, [toast]);

  const handleRefreshUsdPrices = useCallback(async () => {
    if (refreshingPrices) return;
    setRefreshingPrices(true);
    try {
      const res = await api.workbench.crypto.refreshUsdPrices.mutate();
      setUsdPrices(res.usdPrices ?? {});
      toast.success('已刷新最新美元汇率报价');
    } catch (err: any) {
      toast.error(err?.message || '刷新美元汇率失败');
    } finally {
      setRefreshingPrices(false);
    }
  }, [refreshingPrices, toast]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    const t = setInterval(() => setClockTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const currentTzClock = useMemo(() => {
    void clockTick;
    return formatTimeZoneDateTime(new Date(), timezone);
  }, [timezone, clockTick]);

  const activePlatform = useMemo(
    () =>
      activePlatformId !== null
        ? (platforms.find((p) => p.id === activePlatformId) ?? platforms[0] ?? null)
        : (platforms[0] ?? null),
    [activePlatformId, platforms],
  );

  const handleChangeTimezone = async (nextTz: string) => {
    setTimezone(nextTz);
    try {
      await api.workbench.crypto.setTimeZone.mutate({ timezone: nextTz });
      toast.success(`已切换时区为：${nextTz}`);
    } catch (err: any) {
      toast.error(err?.message || '切换时区失败');
      void loadState();
    }
  };

  const handleOpenCreatePlatform = () => {
    const nextLetter = String.fromCharCode(
      65 + Math.min(25, platforms.length),
    );
    setNewPlatName(`${nextLetter} 平台`);
    setNewPlatNotes('');
    setNewPlatCoins(assets.slice(0, 4).map((a) => a.id));
    setAddPlatOpen(true);
  };

  const handleCreatePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPlatName.trim();
    if (!cleanName) {
      toast.error('请输入平台名称（例如 C 平台）');
      return;
    }
    try {
      const created = await api.workbench.crypto.createPlatform.mutate({
        name: cleanName,
        notes: newPlatNotes.trim(),
        trackedAssetIds:
          newPlatCoins.length > 0 ? newPlatCoins : assets.map((a) => a.id),
      });
      setAddPlatOpen(false);
      await loadState(created.id);
      toast.success(`已创建「${created.name}」`);
    } catch (err: any) {
      toast.error(err?.message || '添加平台失败');
    }
  };

  const handleRenamePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlatform) return;
    const clean = renameDraft.trim();
    if (!clean) {
      toast.error('平台名称不能为空');
      return;
    }
    try {
      await api.workbench.crypto.renamePlatform.mutate({
        id: activePlatform.id,
        name: clean,
        notes: renameNotesDraft.trim(),
      });
      setRenameOpen(false);
      await loadState(activePlatform.id);
      toast.success(`已改名为「${clean}」`);
    } catch (err: any) {
      toast.error(err?.message || '修改平台名称失败');
    }
  };

  const handleDeletePlatform = async (plat: CryptoPlatformRecord) => {
    if (platforms.length <= 1) {
      toast.error('至少需要保留一个追踪平台');
      return;
    }
    try {
      await api.workbench.crypto.deletePlatform.mutate({ id: plat.id });
      const fallback = platforms.find((p) => p.id !== plat.id)?.id;
      await loadState(fallback);
      toast.success(`已删除「${plat.name}」`);
    } catch (err: any) {
      toast.error(err?.message || '删除平台失败');
    }
  };

  const handleSavePlatformTrackedCoins = async (
    platformId: number,
    nextIds: string[],
  ) => {
    setPlatforms((prev) =>
      prev.map((p) =>
        p.id === platformId ? { ...p, trackedAssetIds: nextIds } : p,
      ),
    );
    try {
      await api.workbench.crypto.savePlatformData.mutate({
        id: platformId,
        trackedAssetIds: nextIds,
      });
    } catch (err: any) {
      toast.error(err?.message || '更新追踪币种失败');
      void loadState();
    }
  };

  const handleSavePlatformEntries = async (
    platformId: number,
    nextEntries: CryptoTransferEntry[],
  ) => {
    setPlatforms((prev) =>
      prev.map((p) =>
        p.id === platformId ? { ...p, entries: nextEntries } : p,
      ),
    );
    try {
      await api.workbench.crypto.savePlatformData.mutate({
        id: platformId,
        entries: nextEntries,
      });
    } catch (err: any) {
      toast.error(err?.message || '保存流水记录失败');
      void loadState();
    }
  };

  const handleAddAndSyncAddress = async (
    platformId: number,
    payload: {
      assetId: string;
      address: string;
      label?: string;
      syncConfigOverride?: CryptoAssetSyncConfig;
    },
  ) => {
    try {
      const res = await api.workbench.crypto.addAddressAndSync.mutate({
        platformId,
        assetId: payload.assetId,
        address: payload.address,
        label: payload.label,
        syncConfigOverride: payload.syncConfigOverride,
        syncNow: true,
      });
      setPlatforms((prev) =>
        prev.map((p) => (p.id === platformId ? res.platform : p)),
      );
      if (res.syncError) {
        toast.error(`地址已添加，但链上同步提示：${res.syncError}`);
      } else {
        toast.success(`已添加地址并同步 ${res.addedAddress.chainStats?.syncedTxCount ?? 0} 笔最新链上交易`);
      }
    } catch (err: any) {
      toast.error(err?.message || '添加追踪地址失败');
      throw err;
    }
  };

  const handleUpdateAddressSyncConfig = async (
    platformId: number,
    addressId: string,
    syncConfigOverride: CryptoAssetSyncConfig | null,
  ) => {
    try {
      const res = await api.workbench.crypto.updateAddressSyncConfig.mutate({
        platformId,
        addressId,
        syncConfigOverride,
        syncNow: true,
      });
      setPlatforms((prev) =>
        prev.map((p) => (p.id === platformId ? res.platform : p)),
      );
      if (res.syncError) {
        toast.error(`已保存配置，同步提示：${res.syncError}`);
      } else {
        toast.success('已保存自定义追踪来源并完成链上同步');
      }
    } catch (err: any) {
      toast.error(err?.message || '保存追踪来源失败');
    }
  };

  const handleSyncPlatformAddress = async (
    platformId: number,
    addressId: string,
  ) => {
    try {
      const res = await api.workbench.crypto.syncPlatformAddress.mutate({
        platformId,
        addressId,
      });
      setPlatforms((prev) =>
        prev.map((p) => (p.id === platformId ? res.platform : p)),
      );
      if (res.syncError) {
        toast.error(`链上同步失败：${res.syncError}`);
      } else {
        toast.success(
          `同步成功：共 ${res.syncedAddress.chainStats?.totalTxCount ?? 0} 笔链上交易`,
        );
      }
    } catch (err: any) {
      toast.error(err?.message || '链上同步失败');
    }
  };

  const handleSavePlatformAddresses = async (
    platformId: number,
    nextAddresses: CryptoTrackedAddress[],
    nextEntries?: CryptoTransferEntry[],
  ) => {
    setPlatforms((prev) =>
      prev.map((p) =>
        p.id === platformId
          ? {
              ...p,
              addresses: nextAddresses,
              entries: nextEntries ?? p.entries,
            }
          : p,
      ),
    );
    try {
      await api.workbench.crypto.savePlatformData.mutate({
        id: platformId,
        addresses: nextAddresses,
        entries: nextEntries,
      });
    } catch (err: any) {
      toast.error(err?.message || '更新追踪地址失败');
      void loadState();
    }
  };

  if (loading) {
    return (
      <div className="w-full py-20 flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1480px] mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-2 flex flex-col gap-3 z-[1]">
      {/* Header & Global Timezone + Coin Catalog + Add Platform Controls */}
      <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Icon icon="solar:chart-square-linear" width="20" height="20" />
          </div>
          <div>
            <h1 className="text-base font-bold text-foreground">
              加密货币追踪
            </h1>
            <p className="text-[11px] text-desc">
              每个平台可自由追踪钱包地址与链上流水 · 按时区实时计算当日收发 · 自动折算美元资产 · 模块支持拖拽排序与点击折叠
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timezone Switcher with Instant China / US Eastern / US Pacific Presets */}
          <div className="flex flex-wrap items-center gap-1.5 bg-default-100/80 border border-default-200 rounded-xl px-2.5 py-1.5 text-xs">
            <Icon
              icon="solar:global-linear"
              width="15"
              height="15"
              className="text-primary shrink-0"
            />
            <span className="text-desc">时区:</span>
            <select
              aria-label="选择统计时区"
              value={timezone}
              onChange={(e) => void handleChangeTimezone(e.target.value)}
              className="bg-transparent font-semibold text-foreground outline-none cursor-pointer"
            >
              {CRYPTO_TIMEZONE_PRESETS.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.label}
                </option>
              ))}
              {!CRYPTO_TIMEZONE_PRESETS.some((p) => p.id === timezone) && (
                <option value={timezone}>{timezone}</option>
              )}
            </select>

            <div className="inline-flex items-center gap-1 ml-1 border-l border-default-300 pl-2">
              {[
                { id: 'Asia/Shanghai', label: '中国' },
                { id: 'America/New_York', label: '美东' },
                { id: 'America/Los_Angeles', label: '美西' },
              ].map((quick) => (
                <button
                  key={quick.id}
                  type="button"
                  onClick={() => void handleChangeTimezone(quick.id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                    timezone === quick.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background border border-default-200 hover:border-primary/50 text-desc hover:text-foreground'
                  }`}
                >
                  {quick.label}
                </button>
              ))}
            </div>

            <span className="font-mono text-[11px] text-primary ml-1 hidden sm:inline">
              当日 {currentTzClock.display}
            </span>
          </div>

          <Button
            size="sm"
            variant="flat"
            startContent={
              <Icon
                icon="solar:dollar-minimalistic-linear"
                width="15"
                height="15"
              />
            }
            onPress={() => setAssetModalOpen(true)}
          >
            币种管理 ({assets.length})
          </Button>

          <Button
            size="sm"
            color="primary"
            startContent={
              <Icon icon="solar:add-circle-linear" width="15" height="15" />
            }
            onPress={handleOpenCreatePlatform}
          >
            + 添加平台
          </Button>
        </div>
      </div>

      {/* Platform Switcher Tabs (No Cross-Platform Global Summary Tab) */}
      <div className="bg-background rounded-2xl border border-default-200/80 px-3 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {platforms.map((plat) => {
            const isAct = activePlatform?.id === plat.id;
            const shareInfo = shareSummaries[plat.id];
            return (
              <button
                key={plat.id}
                type="button"
                data-crypto-tab={`platform_${plat.id}`}
                onClick={() => setActivePlatformId(plat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                  isAct
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-default-100/70 text-foreground border-default-200 hover:border-primary/40'
                }`}
              >
                <Icon
                  icon="solar:server-minimalistic-linear"
                  width="14"
                  height="14"
                />
                <span>{plat.name}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    isAct
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-default-200/80 text-desc'
                  }`}
                >
                  {plat.trackedAssetIds.length} 币
                  {(plat.addresses?.length ?? 0) > 0
                    ? ` · ${plat.addresses.length} 地址`
                    : ''}
                </span>
                {shareInfo?.isActive && (
                  <span
                    title="已开启外部分享"
                    className={`w-1.5 h-1.5 rounded-full ${
                      shareInfo.pendingCount > 0
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadState()}
          title="刷新最新平台与协作数据"
          className="px-2.5 py-1 rounded-lg text-xs text-desc hover:text-foreground hover:bg-default-100 inline-flex items-center gap-1 cursor-pointer"
        >
          <Icon icon="solar:refresh-circle-linear" width="14" height="14" />
          <span>刷新</span>
        </button>
      </div>

      {/* Active Platform View */}
      {activePlatform ? (
        <div className="flex flex-col gap-3">
          {/* Active Platform Action Header */}
          <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-base font-bold text-foreground">
                {activePlatform.name}
              </h2>
              {activePlatform.notes && (
                <span className="text-xs text-desc truncate">
                  · {activePlatform.notes}
                </span>
              )}
              <Button
                size="sm"
                variant="light"
                startContent={
                  <Icon icon="solar:pen-linear" width="13" height="13" />
                }
                onPress={() => {
                  setRenameDraft(activePlatform.name);
                  setRenameNotesDraft(activePlatform.notes);
                  setRenameOpen(true);
                }}
              >
                改平台名
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="light"
                onPress={handleToggleCollapseAllModules}
                startContent={
                  <Icon
                    icon={
                      cryptoLayout.collapsedModules.length ===
                      cryptoLayout.moduleOrder.length
                        ? 'solar:alt-arrow-down-linear'
                        : 'solar:alt-arrow-up-linear'
                    }
                    width="13"
                    height="13"
                  />
                }
              >
                {cryptoLayout.collapsedModules.length ===
                cryptoLayout.moduleOrder.length
                  ? '全部展开'
                  : '全部收起'}
              </Button>

              <Button
                size="sm"
                variant="light"
                onPress={() => void handleResetCryptoLayout()}
                startContent={
                  <Icon icon="solar:restart-linear" width="13" height="13" />
                }
              >
                重置布局
              </Button>

              <Button
                size="sm"
                variant="flat"
                color={
                  shareSummaries[activePlatform.id]?.pendingCount > 0
                    ? 'warning'
                    : shareSummaries[activePlatform.id]?.isActive
                      ? 'success'
                      : 'default'
                }
                startContent={
                  <Icon icon="solar:share-linear" width="14" height="14" />
                }
                onPress={() => setShareModalPlatformId(activePlatform.id)}
              >
                {shareSummaries[activePlatform.id]?.pendingCount > 0
                  ? `分享平台 (${shareSummaries[activePlatform.id].pendingCount} 待审批)`
                  : shareSummaries[activePlatform.id]?.isActive
                    ? `已分享 · ${MODE_SHORT_LABEL[shareSummaries[activePlatform.id].mode] ?? ''}`
                    : '分享此平台'}
              </Button>

              {platforms.length > 1 && (
                <Button
                  size="sm"
                  variant="light"
                  color="danger"
                  startContent={
                    <Icon
                      icon="solar:trash-bin-trash-linear"
                      width="14"
                      height="14"
                    />
                  }
                  onPress={() => void handleDeletePlatform(activePlatform)}
                >
                  删除平台
                </Button>
              )}
            </div>
          </div>

          <CryptoPlatformLedgerPanel
            platformName={activePlatform.name}
            assets={assets}
            trackedAssetIds={activePlatform.trackedAssetIds}
            addresses={activePlatform.addresses ?? []}
            entries={activePlatform.entries}
            timezone={timezone}
            canEdit={true}
            usdPrices={usdPrices}
            refreshingPrices={refreshingPrices}
            onRefreshUsdPrices={handleRefreshUsdPrices}
            moduleOrder={cryptoLayout.moduleOrder}
            collapsedModules={cryptoLayout.collapsedModules}
            collapsedAddressIds={cryptoLayout.collapsedAddressIds}
            lockedModules={cryptoLayout.lockedModules}
            lockedAddressIds={cryptoLayout.lockedAddressIds}
            lockedSummaryAssetIds={cryptoLayout.lockedSummaryAssetIds}
            onChangeModuleOrder={handleChangeModuleOrder}
            onToggleCollapseModule={handleToggleCollapseModule}
            onToggleCollapseAddress={handleToggleCollapseAddress}
            onToggleLockModule={handleToggleLockModule}
            onToggleLockAddress={handleToggleLockAddress}
            onToggleLockSummaryAsset={handleToggleLockSummaryAsset}
            onReorderAddresses={(nextAddresses) =>
              void handleSavePlatformAddresses(activePlatform.id, nextAddresses)
            }
            onChangeTrackedAssetIds={(nextIds) =>
              void handleSavePlatformTrackedCoins(activePlatform.id, nextIds)
            }
            onChangeEntries={(nextEntries) =>
              void handleSavePlatformEntries(activePlatform.id, nextEntries)
            }
            onAddAndSyncAddress={(payload) =>
              handleAddAndSyncAddress(activePlatform.id, payload)
            }
            onSyncAddress={(addressId) =>
              handleSyncPlatformAddress(activePlatform.id, addressId)
            }
            onUpdateAddressSyncConfig={(addressId, syncConfigOverride) =>
              handleUpdateAddressSyncConfig(
                activePlatform.id,
                addressId,
                syncConfigOverride,
              )
            }
            onDeleteAddress={(addressId, removeSyncedEntries) => {
              const nextAddrs = (activePlatform.addresses ?? []).filter(
                (a) => a.id !== addressId,
              );
              const nextEntries = removeSyncedEntries
                ? activePlatform.entries.filter(
                    (e) => e.trackedAddressId !== addressId,
                  )
                : activePlatform.entries;
              void handleSavePlatformAddresses(
                activePlatform.id,
                nextAddrs,
                nextEntries,
              );
            }}
            onOpenAssetManager={(editAssetId) => {
              setAssetEditTargetId(editAssetId ?? null);
              setAssetModalOpen(true);
            }}
          />
        </div>
      ) : null}

      {/* Add Platform Modal (C 平台, D 平台, 自定义名称) */}
      <Modal isOpen={addPlatOpen} onOpenChange={setAddPlatOpen} size="md">
        <ModalContent>
          {(onClose) => (
            <form onSubmit={handleCreatePlatform}>
              <ModalHeader className="text-base">
                添加追踪平台（可自定义名称）
              </ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  autoFocus
                  label="平台名称"
                  placeholder="例如：C 平台 / OKX 主账户 / Binance 冷钱包"
                  value={newPlatName}
                  onValueChange={setNewPlatName}
                />
                <Input
                  label="备注说明（选填）"
                  placeholder="例如：主收款地址、OTC 备付地址"
                  value={newPlatNotes}
                  onValueChange={setNewPlatNotes}
                />
                <div className="flex flex-col gap-1.5">
                  <div className="text-xs font-medium text-foreground">
                    初始追踪的加密货币：
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {assets.map((coin) => {
                      const picked = newPlatCoins.includes(coin.id);
                      return (
                        <button
                          key={coin.id}
                          type="button"
                          onClick={() =>
                            setNewPlatCoins((prev) =>
                              prev.includes(coin.id)
                                ? prev.filter((x) => x !== coin.id)
                                : [...prev, coin.id],
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${
                            picked
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-default-100 border-default-200 text-desc'
                          }`}
                        >
                          {coin.symbol}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button color="primary" type="submit">
                  创建平台
                </Button>
              </ModalFooter>
            </form>
          )}
        </ModalContent>
      </Modal>

      {/* Rename Platform Modal */}
      <Modal isOpen={renameOpen} onOpenChange={setRenameOpen} size="sm">
        <ModalContent>
          {(onClose) => (
            <form onSubmit={handleRenamePlatform}>
              <ModalHeader className="text-base">修改平台名称与备注</ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  autoFocus
                  label="平台名称"
                  value={renameDraft}
                  onValueChange={setRenameDraft}
                />
                <Input
                  label="备注说明"
                  value={renameNotesDraft}
                  onValueChange={setRenameNotesDraft}
                />
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button color="primary" type="submit">
                  保存
                </Button>
              </ModalFooter>
            </form>
          )}
        </ModalContent>
      </Modal>

      {/* Custom Coin Manager Modal */}
      <CryptoAssetManagerModal
        isOpen={assetModalOpen}
        onOpenChange={(open) => {
          setAssetModalOpen(open);
          if (!open) setAssetEditTargetId(null);
        }}
        assets={assets}
        platforms={platforms}
        activePlatformId={activePlatform?.id ?? null}
        initialEditAssetId={assetEditTargetId}
        onChanged={() => loadState()}
      />

      {/* Per-Platform 3-Mode Share Modal */}
      <CryptoShareModal
        isOpen={shareModalPlatformId !== null}
        onOpenChange={(open) => {
          if (!open) setShareModalPlatformId(null);
        }}
        platformId={shareModalPlatformId}
        platformName={
          platforms.find((p) => p.id === shareModalPlatformId)?.name ?? ''
        }
        onUpdated={() => loadState()}
      />
    </div>
  );
};

export default CryptoPage;
