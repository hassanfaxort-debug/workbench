import React, { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import type {
  CryptoAssetColor,
  CryptoAssetItem,
  CryptoAssetSyncConfig,
  CryptoPlatformRecord,
} from '../../../../shared/workbench/cryptoTracker';
import { CryptoSyncSourceEditor } from './CryptoSyncSourceEditor';

interface CryptoAssetManagerModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  assets: CryptoAssetItem[];
  platforms: CryptoPlatformRecord[];
  activePlatformId: number | null;
  initialEditAssetId?: string | null;
  onChanged: () => Promise<void> | void;
}

const COLOR_OPTIONS: Array<{ value: CryptoAssetColor; label: string }> = [
  { value: 'amber', label: '琥珀金' },
  { value: 'indigo', label: '靛蓝' },
  { value: 'emerald', label: '翠绿' },
  { value: 'teal', label: '青碧' },
  { value: 'yellow', label: '亮黄' },
  { value: 'violet', label: '紫罗兰' },
  { value: 'blue', label: '晴空蓝' },
  { value: 'rose', label: '玫瑰红' },
  { value: 'slate', label: '中性灰' },
];

export const CryptoAssetManagerModal: React.FC<CryptoAssetManagerModalProps> = ({
  isOpen,
  onOpenChange,
  assets,
  activePlatformId,
  initialEditAssetId,
  onChanged,
}) => {
  const toast = RootStore.Get(ToastPlugin);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [network, setNetwork] = useState('');
  const [decimals, setDecimals] = useState('4');
  const [color, setColor] = useState<CryptoAssetColor>('blue');
  const [syncConfig, setSyncConfig] = useState<CryptoAssetSyncConfig>({
    protocol: 'auto',
  });
  const [coingeckoId, setCoingeckoId] = useState('');
  const [manualUsdPrice, setManualUsdPrice] = useState('');
  const [attachCurrent, setAttachCurrent] = useState(true);
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSymbol, setEditSymbol] = useState('');
  const [editName, setEditName] = useState('');
  const [editNetwork, setEditNetwork] = useState('');
  const [editDecimals, setEditDecimals] = useState('6');
  const [editCoingeckoId, setEditCoingeckoId] = useState('');
  const [editManualUsdPrice, setEditManualUsdPrice] = useState('');
  const [editSyncConfig, setEditSyncConfig] = useState<CryptoAssetSyncConfig>({
    protocol: 'auto',
  });

  useEffect(() => {
    if (!isOpen) {
      setEditingId(null);
      return;
    }
    if (initialEditAssetId) {
      const target = assets.find((a) => a.id === initialEditAssetId);
      if (target) {
        setEditingId(target.id);
        setEditSymbol(target.symbol);
        setEditName(target.name);
        setEditNetwork(target.network ?? '');
        setEditDecimals(String(target.decimals ?? 6));
        setEditCoingeckoId(target.coingeckoId ?? '');
        setEditManualUsdPrice(
          target.manualUsdPrice !== undefined ? String(target.manualUsdPrice) : '',
        );
        setEditSyncConfig(target.syncConfig ?? { protocol: 'auto' });
      }
    }
  }, [isOpen, initialEditAssetId, assets]);

  const handleAddCoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSym = symbol.trim().toUpperCase();
    if (!cleanSym) {
      toast.error('请输入币种代号（例如 USDC、TON、XRP）');
      return;
    }
    setBusy(true);
    try {
      const dec = Math.max(0, Math.min(8, Number(decimals) || 4));
      const parsedManualUsd = Number(manualUsdPrice);
      await api.workbench.crypto.addAsset.mutate({
        symbol: cleanSym,
        name: name.trim() || cleanSym,
        network: network.trim() || undefined,
        color,
        decimals: dec,
        syncConfig,
        coingeckoId: coingeckoId.trim() || undefined,
        manualUsdPrice:
          Number.isFinite(parsedManualUsd) && parsedManualUsd > 0
            ? parsedManualUsd
            : undefined,
        attachToPlatformIds:
          attachCurrent && activePlatformId ? [activePlatformId] : undefined,
      });
      setSymbol('');
      setName('');
      setNetwork('');
      setCoingeckoId('');
      setManualUsdPrice('');
      setSyncConfig({ protocol: 'auto' });
      await onChanged();
      toast.success(`已添加加密货币「${cleanSym}」`);
    } catch (err: any) {
      toast.error(err?.message || '添加币种失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (item: CryptoAssetItem) => {
    const cleanSym = editSymbol.trim().toUpperCase();
    if (!cleanSym) {
      toast.error('币种代号不能为空');
      return;
    }
    setBusy(true);
    try {
      const dec = Math.max(0, Math.min(8, Number(editDecimals) || item.decimals));
      const trimmedManual = editManualUsdPrice.trim();
      const parsedManualUsd = Number(trimmedManual);
      await api.workbench.crypto.updateAsset.mutate({
        id: item.id,
        symbol: cleanSym,
        name: editName.trim() || cleanSym,
        network: editNetwork.trim() || undefined,
        color: item.color,
        decimals: dec,
        coingeckoId: editCoingeckoId.trim() || null,
        manualUsdPrice:
          trimmedManual && Number.isFinite(parsedManualUsd) && parsedManualUsd > 0
            ? parsedManualUsd
            : null,
        syncConfig:
          editSyncConfig.protocol === 'auto' &&
          !editSyncConfig.apiUrl &&
          !editSyncConfig.contractAddress &&
          !editSyncConfig.explorerBaseUrl &&
          !editSyncConfig.apiKey
            ? null
            : editSyncConfig,
      });
      setEditingId(null);
      await onChanged();
      toast.success('币种与追踪来源已更新（可在平台卡片点“同步链上”生效）');
    } catch (err: any) {
      toast.error(err?.message || '修改币种失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: CryptoAssetItem) => {
    setBusy(true);
    try {
      await api.workbench.crypto.deleteAsset.mutate({ id: item.id });
      await onChanged();
      toast.success(`已移除币种「${item.symbol}」`);
    } catch (err: any) {
      toast.error(err?.message || '删除币种失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="2xl"
      scrollBehavior="inside"
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="text-base flex items-center gap-2">
              <Icon
                icon="solar:dollar-minimalistic-linear"
                width="18"
                height="18"
                className="text-primary"
              />
              <span>加密货币库管理（共 {assets.length} 种）</span>
            </ModalHeader>

            <ModalBody className="gap-4">
              <form
                onSubmit={handleAddCoin}
                className="rounded-xl border border-default-200 bg-default-50/70 p-3 flex flex-col gap-2.5"
              >
                <div className="text-xs font-semibold text-foreground">
                  自由添加新加密货币
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <Input
                    size="sm"
                    label="币种代号 *"
                    placeholder="例如 TON / XRP"
                    value={symbol}
                    onValueChange={setSymbol}
                  />
                  <Input
                    size="sm"
                    label="名称"
                    placeholder="例如 Toncoin"
                    value={name}
                    onValueChange={setName}
                  />
                  <Input
                    size="sm"
                    label="网络 / 链（选填）"
                    placeholder="例如 TRC20 / ARB"
                    value={network}
                    onValueChange={setNetwork}
                  />
                  <div className="flex gap-1.5">
                    <div className="flex-1 flex flex-col justify-center bg-default-100/80 rounded-lg px-2 py-1 border border-default-200">
                      <span className="text-[10px] text-desc">精度</span>
                      <select
                        value={decimals}
                        onChange={(e) => setDecimals(e.target.value)}
                        className="text-xs bg-transparent outline-none cursor-pointer"
                      >
                        <option value="2">2 位</option>
                        <option value="4">4 位</option>
                        <option value="6">6 位</option>
                        <option value="8">8 位</option>
                      </select>
                    </div>
                    <div className="flex-1 flex flex-col justify-center bg-default-100/80 rounded-lg px-2 py-1 border border-default-200">
                      <span className="text-[10px] text-desc">颜色</span>
                      <select
                        value={color}
                        onChange={(e) =>
                          setColor(e.target.value as CryptoAssetColor)
                        }
                        className="text-xs bg-transparent outline-none cursor-pointer"
                      >
                        {COLOR_OPTIONS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <CryptoSyncSourceEditor
                  compact
                  value={syncConfig}
                  onChange={(nextCfg, preset) => {
                    setSyncConfig(nextCfg);
                    if (preset?.network && !network.trim()) {
                      setNetwork(preset.network);
                    }
                    if (preset?.decimals !== undefined) {
                      setDecimals(String(preset.decimals));
                    }
                  }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    size="sm"
                    label="CoinGecko ID（选填，用于自动抓美元价）"
                    placeholder="常见币自动识别；小众币可填如 pepe"
                    value={coingeckoId}
                    onValueChange={setCoingeckoId}
                    className="font-mono"
                  />
                  <Input
                    size="sm"
                    type="number"
                    step="any"
                    min="0"
                    label="手动美元单价 USD（选填，覆盖/兜底）"
                    placeholder="留空则自动联网获取实时市价"
                    value={manualUsdPrice}
                    onValueChange={setManualUsdPrice}
                    className="font-mono"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  {activePlatformId ? (
                    <Checkbox
                      size="sm"
                      isSelected={attachCurrent}
                      onValueChange={setAttachCurrent}
                    >
                      <span className="text-xs text-desc">
                        添加后自动加入当前正在查看的平台追踪列表
                      </span>
                    </Checkbox>
                  ) : (
                    <span />
                  )}
                  <Button
                    size="sm"
                    color="primary"
                    type="submit"
                    isLoading={busy}
                    startContent={
                      <Icon
                        icon="solar:add-circle-linear"
                        width="14"
                        height="14"
                      />
                    }
                  >
                    + 添加加密货币
                  </Button>
                </div>
              </form>

              <div className="flex flex-col gap-1.5">
                <div className="text-xs font-semibold text-foreground">
                  已收录币种列表
                </div>
                <div className="divide-y divide-default-200 border border-default-200 rounded-xl overflow-hidden">
                  {assets.map((item) => {
                    const isEditing = editingId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 bg-background flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        {isEditing ? (
                          <div className="flex flex-col gap-2 w-full">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={editSymbol}
                                onChange={(e) => setEditSymbol(e.target.value)}
                                className="w-28 px-2 py-1 rounded border border-primary text-xs font-mono"
                                placeholder="代号"
                              />
                              <input
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-32 px-2 py-1 rounded border border-default-200 text-xs"
                                placeholder="名称"
                              />
                              <input
                                value={editNetwork}
                                onChange={(e) => setEditNetwork(e.target.value)}
                                className="w-28 px-2 py-1 rounded border border-default-200 text-xs"
                                placeholder="网络"
                              />
                              <select
                                aria-label="编辑精度"
                                value={editDecimals}
                                onChange={(e) => setEditDecimals(e.target.value)}
                                className="px-2 py-1 rounded border border-default-200 text-xs bg-background"
                              >
                                <option value="2">2 位小数</option>
                                <option value="4">4 位小数</option>
                                <option value="6">6 位小数</option>
                                <option value="8">8 位小数</option>
                              </select>
                              <div className="flex items-center gap-1 ml-auto">
                                <Button
                                  size="sm"
                                  color="primary"
                                  onPress={() => void handleSaveEdit(item)}
                                  isLoading={busy}
                                >
                                  保存
                                </Button>
                                <Button
                                  size="sm"
                                  variant="light"
                                  onPress={() => setEditingId(null)}
                                >
                                  取消
                                </Button>
                              </div>
                            </div>
                            <CryptoSyncSourceEditor
                              compact
                              value={editSyncConfig}
                              onChange={(nextCfg, preset) => {
                                setEditSyncConfig(nextCfg);
                                if (preset?.decimals !== undefined) {
                                  setEditDecimals(String(preset.decimals));
                                }
                              }}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                value={editCoingeckoId}
                                onChange={(e) => setEditCoingeckoId(e.target.value)}
                                placeholder="CoinGecko ID（选填，如 bitcoin / usd-coin）"
                                className="px-2 py-1 rounded border border-default-200 text-xs font-mono bg-background"
                              />
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={editManualUsdPrice}
                                onChange={(e) => setEditManualUsdPrice(e.target.value)}
                                placeholder="手动美元单价 USD（留空自动联网获取）"
                                className="px-2 py-1 rounded border border-default-200 text-xs font-mono bg-background"
                              />
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <Chip size="sm" variant="flat" color="primary">
                                {item.symbol}
                              </Chip>
                              <span className="font-medium text-foreground">
                                {item.name}
                              </span>
                              {item.network && (
                                <span className="text-[11px] px-1.5 py-0.5 rounded bg-default-100 text-desc">
                                  {item.network}
                                </span>
                              )}
                              {item.syncConfig && item.syncConfig.protocol !== 'auto' && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono">
                                  {item.syncConfig.protocol}
                                  {item.syncConfig.contractAddress
                                    ? ` · ${item.syncConfig.contractAddress.slice(0, 8)}...`
                                    : ''}
                                </span>
                              )}
                              <span className="text-[10px] text-desc">
                                ({item.decimals} 位小数)
                              </span>
                              {item.manualUsdPrice !== undefined && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono">
                                  固定 ${item.manualUsdPrice}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="light"
                                isIconOnly
                                title="修改币种与追踪来源"
                                onPress={() => {
                                  setEditingId(item.id);
                                  setEditSymbol(item.symbol);
                                  setEditName(item.name);
                                  setEditNetwork(item.network ?? '');
                                  setEditDecimals(String(item.decimals ?? 6));
                                  setEditCoingeckoId(item.coingeckoId ?? '');
                                  setEditManualUsdPrice(
                                    item.manualUsdPrice !== undefined
                                      ? String(item.manualUsdPrice)
                                      : '',
                                  );
                                  setEditSyncConfig(
                                    item.syncConfig ?? { protocol: 'auto' },
                                  );
                                }}
                              >
                                <Icon
                                  icon="solar:pen-linear"
                                  width="14"
                                  height="14"
                                />
                              </Button>
                              {assets.length > 1 && (
                                <Button
                                  size="sm"
                                  variant="light"
                                  color="danger"
                                  isIconOnly
                                  title="删除币种"
                                  onPress={() => void handleDelete(item)}
                                >
                                  <Icon
                                    icon="solar:trash-bin-trash-linear"
                                    width="14"
                                    height="14"
                                  />
                                </Button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </ModalBody>

            <ModalFooter>
              <Button variant="flat" onPress={onClose}>
                完成
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
