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
import { useParams } from 'react-router-dom';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import {
  computeCryptoPlatformDiffSummary,
  CRYPTO_TIMEZONE_PRESETS,
  DEFAULT_CRYPTO_ASSETS,
  DEFAULT_CRYPTO_TIMEZONE,
  formatTimeZoneDateTime,
  type CryptoAssetItem,
  type CryptoShareMode,
  type CryptoTrackedAddress,
  type CryptoTransferEntry,
  type CryptoUsdQuote,
} from '../../../shared/workbench/cryptoTracker';
import {
  getDefaultCryptoLayoutPref,
  sanitizeCryptoLayoutPref,
  type CryptoLayoutPref,
  type CryptoModuleId,
} from '../../../shared/workbench/prefs';
import { CryptoPlatformLedgerPanel } from './components/CryptoPlatformLedgerPanel';

const MODE_BADGE: Record<
  CryptoShareMode,
  { text: string; color: 'default' | 'warning' | 'success'; hint: string }
> = {
  view: {
    text: '只能查看（只读）',
    color: 'default',
    hint: '创建者设置为仅查看权限，你可以切换时区与币种查看总收发与当日汇总，无法新增或修改记录。',
  },
  approval: {
    text: '审批编辑（需创建者同意）',
    color: 'warning',
    hint: '参考谷歌表格建议模式：你可以在本平台调整追踪币种、添加或同步钱包地址及清理流水，提交审批后须创建者同意才会生效。',
  },
  edit: {
    text: '随意添加与修改（实时协作）',
    color: 'success',
    hint: '创建者已开放自由编辑权限，你的追踪币种、钱包地址及链上同步变动会自动即时保存到该平台账本。',
  },
};

export const CryptoSharePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const toast = RootStore.Get(ToastPlugin);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [mode, setMode] = useState<CryptoShareMode>('view');
  const [ownerName, setOwnerName] = useState('');
  const [revision, setRevision] = useState(1);

  const [assets, setAssets] = useState<CryptoAssetItem[]>(DEFAULT_CRYPTO_ASSETS);
  const [timezone, setTimezone] = useState(DEFAULT_CRYPTO_TIMEZONE);
  const [usdPrices, setUsdPrices] = useState<Record<string, CryptoUsdQuote>>(
    {},
  );
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [shareLayout, setShareLayout] = useState<CryptoLayoutPref>(() => {
    try {
      const saved = sessionStorage.getItem(`wb_crypto_share_layout_${token}`);
      if (saved) return sanitizeCryptoLayoutPref(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
    return getDefaultCryptoLayoutPref();
  });

  const [baseName, setBaseName] = useState('');
  const [baseTrackedIds, setBaseTrackedIds] = useState<string[]>([]);
  const [baseAddresses, setBaseAddresses] = useState<CryptoTrackedAddress[]>([]);
  const [baseEntries, setBaseEntries] = useState<CryptoTransferEntry[]>([]);

  const [name, setName] = useState('');
  const [trackedIds, setTrackedIds] = useState<string[]>([]);
  const [addresses, setAddresses] = useState<CryptoTrackedAddress[]>([]);
  const [entries, setEntries] = useState<CryptoTransferEntry[]>([]);

  const [guestName, setGuestName] = useState(
    () => sessionStorage.getItem('wb_crypto_guest_name') || '协作访客',
  );
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [approvalNote, setApprovalNote] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const canEdit = mode === 'edit' || mode === 'approval';

  const loadShare = useCallback(async () => {
    if (!token) {
      setErrorMsg('缺少平台分享链接标识');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.workbench.crypto.getPublicShare.query({ token });
      setMode(res.mode);
      setOwnerName(res.ownerName);
      setRevision(res.revision);
      setAssets(res.assets);
      setTimezone(res.timezone);
      setUsdPrices(res.usdPrices ?? {});
      setBaseName(res.name);
      setBaseTrackedIds(res.trackedAssetIds);
      setBaseAddresses(res.addresses ?? []);
      setBaseEntries(res.entries);
      setName(res.name);
      setTrackedIds(res.trackedAssetIds);
      setAddresses(res.addresses ?? []);
      setEntries(res.entries);
      setSubmittedNotice('');
    } catch (err: any) {
      setErrorMsg(err?.message || '无法加载该平台分享链接');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadShare();
  }, [loadShare]);

  useEffect(() => {
    sessionStorage.setItem('wb_crypto_guest_name', guestName);
  }, [guestName]);

  const persistShareLayout = useCallback(
    (next: CryptoLayoutPref) => {
      setShareLayout(next);
      try {
        sessionStorage.setItem(
          `wb_crypto_share_layout_${token}`,
          JSON.stringify(next),
        );
      } catch {
        // ignore storage errors
      }
    },
    [token],
  );

  const handleRefreshUsdPrices = useCallback(async () => {
    if (!token || refreshingPrices) return;
    setRefreshingPrices(true);
    try {
      const res = await api.workbench.crypto.refreshPublicUsdPrices.mutate({
        token,
      });
      setUsdPrices(res.usdPrices ?? {});
      toast.success('已刷新最新美元汇率报价');
    } catch (err: any) {
      toast.error(err?.message || '刷新美元汇率失败');
    } finally {
      setRefreshingPrices(false);
    }
  }, [token, refreshingPrices, toast]);

  const pendingDiffs = useMemo(() => {
    if (mode !== 'approval') return [];
    return computeCryptoPlatformDiffSummary(
      baseName,
      baseTrackedIds,
      baseEntries,
      name,
      trackedIds,
      entries,
      assets,
      timezone,
      baseAddresses,
      addresses,
    );
  }, [
    mode,
    baseName,
    baseTrackedIds,
    baseAddresses,
    baseEntries,
    name,
    trackedIds,
    addresses,
    entries,
    assets,
    timezone,
  ]);

  const highlightedEntryIds = useMemo(() => {
    const oldById = new Map(baseEntries.map((e) => [e.id, e]));
    const changed = new Set<string>();
    for (const e of entries) {
      const prev = oldById.get(e.id);
      if (
        !prev ||
        prev.assetId !== e.assetId ||
        prev.direction !== e.direction ||
        prev.amount !== e.amount ||
        prev.occurredAt !== e.occurredAt ||
        (prev.counterParty || '') !== (e.counterParty || '') ||
        (prev.note || '') !== (e.note || '')
      ) {
        changed.add(e.id);
      }
    }
    return changed;
  }, [baseEntries, entries]);

  const persistDirectEdit = async (
    nextName: string,
    nextTracked: string[],
    nextAddresses: CryptoTrackedAddress[],
    nextEntries: CryptoTransferEntry[],
  ) => {
    if (!token || mode !== 'edit') return;
    setSaving(true);
    try {
      const res = await api.workbench.crypto.savePublicEdit.mutate({
        token,
        expectedRevision: revision,
        name: nextName,
        trackedAssetIds: nextTracked,
        addresses: nextAddresses,
        entries: nextEntries,
      });
      setRevision(res.revision);
      setBaseName(nextName);
      setBaseTrackedIds(nextTracked);
      setBaseAddresses(nextAddresses);
      setBaseEntries(nextEntries);
      toast.success('更改已同步保存');
    } catch (err: any) {
      toast.error(err?.message || '同步保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitApproval = async () => {
    if (!token || mode !== 'approval') return;
    setSaving(true);
    try {
      const res = await api.workbench.crypto.submitPublicApprovalRequest.mutate(
        {
          token,
          guestName: guestName.trim() || '协作访客',
          note: approvalNote.trim(),
          proposedName: name,
          proposedTrackedAssetIds: trackedIds,
          proposedAddresses: addresses,
          proposedEntries: entries,
        },
      );
      setSubmitModalOpen(false);
      setApprovalNote('');
      setSubmittedNotice(
        `已提交修改申请（共 ${res.diffCount} 处改动），等待创建者 ${ownerName} 审批合并。`,
      );
      toast.success('已发送修改审批申请');
    } catch (err: any) {
      toast.error(err?.message || '提交申请失败');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-default-50">
        <Spinner />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-default-50 px-4">
        <div className="max-w-md w-full bg-background rounded-2xl border border-default-200 p-6 text-center shadow-sm flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-danger/10 text-danger flex items-center justify-center">
            <Icon icon="solar:shield-warning-linear" width="26" height="26" />
          </div>
          <h1 className="text-base font-bold text-foreground">{errorMsg}</h1>
          <p className="text-xs text-desc">
            请联系平台创建者确认分享链接是否开启，或稍后重试。
          </p>
        </div>
      </div>
    );
  }

  const badge = MODE_BADGE[mode];
  const tzClock = formatTimeZoneDateTime(new Date(), timezone);

  return (
    <div className="min-h-screen bg-default-50/70 py-5 px-3 md:px-6">
      <div className="max-w-[1380px] mx-auto flex flex-col gap-3">
        {/* Shared Header */}
        <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                <Icon
                  icon="solar:chart-square-linear"
                  width="18"
                  height="18"
                />
              </div>
              <h1 className="text-base font-bold text-foreground">{name}</h1>
              <Chip size="sm" color={badge.color} variant="flat">
                {badge.text}
              </Chip>
              <span className="text-xs text-desc">来自 {ownerName} 的分享</span>
            </div>
            <p className="text-xs text-desc">{badge.hint}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Input
                size="sm"
                label="你的称呼"
                value={guestName}
                onValueChange={setGuestName}
                className="w-32"
              />
            )}

            <div className="inline-flex items-center gap-1.5 bg-default-100/80 border border-default-200 rounded-xl px-2.5 py-1.5 text-xs">
              <Icon
                icon="solar:global-linear"
                width="14"
                height="14"
                className="text-primary"
              />
              <select
                aria-label="共享页面统计时区"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="bg-transparent font-semibold text-foreground outline-none cursor-pointer"
              >
                {CRYPTO_TIMEZONE_PRESETS.map((tz) => (
                  <option key={tz.id} value={tz.id}>
                    {tz.label}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[10px] text-desc hidden sm:inline">
                {tzClock.dateKey}
              </span>
            </div>

            <Button size="sm" variant="flat" onPress={() => void loadShare()}>
              刷新同步
            </Button>

            {mode === 'approval' && (
              <Button
                size="sm"
                color="warning"
                isDisabled={pendingDiffs.length === 0}
                onPress={() => setSubmitModalOpen(true)}
              >
                提交修改申请
                {pendingDiffs.length > 0 ? ` (${pendingDiffs.length} 处改动)` : ''}
              </Button>
            )}

            {mode === 'edit' && (
              <Button
                size="sm"
                color="primary"
                isLoading={saving}
                onPress={() =>
                  void persistDirectEdit(name, trackedIds, addresses, entries)
                }
              >
                保存协作同步
              </Button>
            )}
          </div>
        </div>

        {submittedNotice && (
          <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>{submittedNotice}</span>
            <button
              type="button"
              onClick={() => setSubmittedNotice('')}
              className="text-xs underline cursor-pointer"
            >
              知道了
            </button>
          </div>
        )}

        <CryptoPlatformLedgerPanel
          platformName={name}
          assets={assets}
          trackedAssetIds={trackedIds}
          addresses={addresses}
          entries={entries}
          timezone={timezone}
          canEdit={canEdit}
          usdPrices={usdPrices}
          refreshingPrices={refreshingPrices}
          onRefreshUsdPrices={handleRefreshUsdPrices}
          moduleOrder={shareLayout.moduleOrder}
          collapsedModules={shareLayout.collapsedModules}
          collapsedAddressIds={shareLayout.collapsedAddressIds}
          onChangeModuleOrder={(nextOrder: CryptoModuleId[]) =>
            persistShareLayout({ ...shareLayout, moduleOrder: nextOrder })
          }
          onToggleCollapseModule={(id: CryptoModuleId) => {
            const exists = shareLayout.collapsedModules.includes(id);
            persistShareLayout({
              ...shareLayout,
              collapsedModules: exists
                ? shareLayout.collapsedModules.filter((x) => x !== id)
                : [...shareLayout.collapsedModules, id],
            });
          }}
          onToggleCollapseAddress={(addrId: string) => {
            const exists = shareLayout.collapsedAddressIds.includes(addrId);
            persistShareLayout({
              ...shareLayout,
              collapsedAddressIds: exists
                ? shareLayout.collapsedAddressIds.filter((x) => x !== addrId)
                : [...shareLayout.collapsedAddressIds, addrId],
            });
          }}
          onReorderAddresses={
            canEdit
              ? (nextAddrs: CryptoTrackedAddress[]) => {
                  setAddresses(nextAddrs);
                  if (mode === 'edit') {
                    void persistDirectEdit(name, trackedIds, nextAddrs, entries);
                  }
                }
              : undefined
          }
          highlightedEntryIds={
            mode === 'approval' ? highlightedEntryIds : undefined
          }
          onChangeTrackedAssetIds={(nextIds) => {
            setTrackedIds(nextIds);
            if (mode === 'edit') {
              void persistDirectEdit(name, nextIds, addresses, entries);
            }
          }}
          onChangeEntries={(nextEntries) => {
            setEntries(nextEntries);
            if (mode === 'edit') {
              void persistDirectEdit(name, trackedIds, addresses, nextEntries);
            }
          }}
          onAddAndSyncAddress={async (payload) => {
            if (!token) return;
            const res = await api.workbench.crypto.syncPublicShareAddress.mutate(
              {
                token,
                assetId: payload.assetId,
                address: payload.address,
                label: payload.label,
                syncConfigOverride: payload.syncConfigOverride,
                currentAddresses: addresses,
                currentEntries: entries,
              },
            );
            setTrackedIds(res.trackedAssetIds);
            setAddresses(res.addresses);
            setEntries(res.entries);
            if (res.persisted) {
              setRevision(res.revision);
              setBaseTrackedIds(res.trackedAssetIds);
              setBaseAddresses(res.addresses);
              setBaseEntries(res.entries);
            }
            if (res.syncError) {
              toast.error(`地址已添加，但链上同步提示：${res.syncError}`);
            } else {
              toast.success('已同步最新链上交易数据');
            }
          }}
          onSyncAddress={async (addressId) => {
            if (!token) return;
            const target = addresses.find((a) => a.id === addressId);
            if (!target) return;
            const res = await api.workbench.crypto.syncPublicShareAddress.mutate(
              {
                token,
                assetId: target.assetId,
                address: target.address,
                addressId: target.id,
                currentAddresses: addresses,
                currentEntries: entries,
              },
            );
            setTrackedIds(res.trackedAssetIds);
            setAddresses(res.addresses);
            setEntries(res.entries);
            if (res.persisted) {
              setRevision(res.revision);
              setBaseTrackedIds(res.trackedAssetIds);
              setBaseAddresses(res.addresses);
              setBaseEntries(res.entries);
            }
          }}
          onDeleteAddress={(addressId, removeSyncedEntries) => {
            const nextAddrs = addresses.filter((a) => a.id !== addressId);
            const nextEntries = removeSyncedEntries
              ? entries.filter((e) => e.trackedAddressId !== addressId)
              : entries;
            setAddresses(nextAddrs);
            setEntries(nextEntries);
            if (mode === 'edit') {
              void persistDirectEdit(name, trackedIds, nextAddrs, nextEntries);
            }
          }}
        />
      </div>

      {/* Mode B Submit Approval Modal */}
      <Modal
        isOpen={submitModalOpen}
        onOpenChange={setSubmitModalOpen}
        size="lg"
        scrollBehavior="inside"
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base">
                提交平台修改申请（共 {pendingDiffs.length} 处改动）
              </ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  size="sm"
                  label="修改备注说明（选填）"
                  placeholder="例如：核对并补录今日 BTC 收发流水"
                  value={approvalNote}
                  onValueChange={setApprovalNote}
                />
                <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto bg-default-100/70 rounded-xl p-3 border border-default-200">
                  {pendingDiffs.map((d, idx) => (
                    <div
                      key={idx}
                      className="text-xs flex flex-wrap items-center gap-1.5"
                    >
                      <span className="font-semibold text-foreground">
                        {d.label}:
                      </span>
                      {d.before && (
                        <span className="line-through text-rose-500">
                          {d.before}
                        </span>
                      )}
                      {d.before && d.after && (
                        <span className="text-desc">→</span>
                      )}
                      {d.after && (
                        <span className="text-emerald-600 font-semibold">
                          {d.after}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button
                  color="warning"
                  isLoading={saving}
                  onPress={handleSubmitApproval}
                >
                  发送给 {ownerName} 审批
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </div>
  );
};

export default CryptoSharePage;
