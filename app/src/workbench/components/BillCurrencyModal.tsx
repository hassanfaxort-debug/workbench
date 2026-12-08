import React, { useState } from 'react';
import {
  Button,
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
  BillCurrencyItem,
  BillCurrencyPosition,
} from '../../../../shared/workbench/sheetFormula';

interface BillCurrencyModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  currencies: BillCurrencyItem[];
  activeCurrencyCode: string;
  onCurrenciesChange: (next: BillCurrencyItem[]) => void;
  onSelectCurrency: (cur: BillCurrencyItem) => void;
}

export const BillCurrencyModal: React.FC<BillCurrencyModalProps> = ({
  isOpen,
  onOpenChange,
  currencies,
  activeCurrencyCode,
  onCurrenciesChange,
  onSelectCurrency,
}) => {
  const toast = RootStore.Get(ToastPlugin);
  const [busy, setBusy] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [newPosition, setNewPosition] =
    useState<BillCurrencyPosition>('prefix');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editSymbol, setEditSymbol] = useState('');
  const [editPosition, setEditPosition] =
    useState<BillCurrencyPosition>('prefix');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const symbol = newSymbol.trim();
    const code = (newCode.trim() || symbol).toUpperCase();
    if (!name || !symbol || !code) {
      toast.error('请填写货币名称、符号和代码');
      return;
    }
    setBusy(true);
    try {
      const next = await api.workbench.bills.createCurrency.mutate({
        name,
        code,
        symbol,
        position: newPosition,
      });
      onCurrenciesChange(next);
      setNewName('');
      setNewCode('');
      setNewSymbol('');
      const created = next.find((c) => c.code === code);
      if (created) onSelectCurrency(created);
      toast.success(`已添加货币「${name} (${symbol})」并切换应用`);
    } catch (err: any) {
      toast.error(err?.message || '添加货币失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    const oldItem = currencies.find((c) => c.id === editingId);
    const name = editName.trim();
    const symbol = editSymbol.trim();
    const code = (editCode.trim() || symbol).toUpperCase();
    if (!name || !symbol || !code) {
      toast.error('货币名称、符号和代码不能为空');
      return;
    }
    setBusy(true);
    try {
      const next = await api.workbench.bills.updateCurrency.mutate({
        id: editingId,
        name,
        code,
        symbol,
        position: editPosition,
      });
      onCurrenciesChange(next);
      setEditingId(null);
      if (oldItem && oldItem.code === activeCurrencyCode) {
        const updated = next.find((c) => c.id === editingId);
        if (updated) onSelectCurrency(updated);
      }
      toast.success('货币设置已更新');
    } catch (err: any) {
      toast.error(err?.message || '修改货币失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cur: BillCurrencyItem) => {
    setBusy(true);
    try {
      const next = await api.workbench.bills.deleteCurrency.mutate({
        id: cur.id,
      });
      onCurrenciesChange(next);
      if (cur.code === activeCurrencyCode && next.length > 0) {
        onSelectCurrency(next[0]);
      }
      if (editingId === cur.id) setEditingId(null);
      toast.success(`已删除货币「${cur.name}」`);
    } catch (err: any) {
      toast.error(err?.message || '删除货币失败');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      const next = await api.workbench.bills.resetCurrencies.mutate();
      onCurrenciesChange(next);
      setEditingId(null);
      if (!next.some((c) => c.code === activeCurrencyCode) && next[0]) {
        onSelectCurrency(next[0]);
      }
      toast.success('已恢复默认货币（人民币 ¥、美元 $、USDT U）');
    } catch (err: any) {
      toast.error(err?.message || '恢复默认失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="lg"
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
              <span>账单货币管理（支持 ¥ / $ / U 及自定义币种）</span>
            </ModalHeader>
            <ModalBody className="gap-4">
              <form
                onSubmit={handleCreate}
                className="flex flex-col gap-2 bg-default-100/70 p-3 rounded-xl border border-default-200"
              >
                <div className="text-xs font-semibold text-foreground">
                  自由添加货币类型
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    size="sm"
                    placeholder="名称（如：欧元 / 港币 / BTC）"
                    value={newName}
                    onValueChange={setNewName}
                    className="flex-1 min-w-[130px]"
                  />
                  <Input
                    size="sm"
                    placeholder="符号（如：€ / HK$ / ₿）"
                    value={newSymbol}
                    onValueChange={setNewSymbol}
                    className="w-32"
                  />
                  <Input
                    size="sm"
                    placeholder="代码（如：EUR）"
                    value={newCode}
                    onValueChange={setNewCode}
                    className="w-28"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="新货币符号显示位置"
                    value={newPosition}
                    onChange={(e) =>
                      setNewPosition(e.target.value as BillCurrencyPosition)
                    }
                    className="h-8 px-2.5 rounded-lg border border-default-200 bg-background text-xs outline-none"
                  >
                    <option value="prefix">显示格式：符号在数字前（如 $100）</option>
                    <option value="suffix">显示格式：符号在数字后（如 100 U）</option>
                  </select>
                  <Button
                    size="sm"
                    color="primary"
                    type="submit"
                    isLoading={busy}
                  >
                    + 添加并应用货币
                  </Button>
                </div>
              </form>

              <div className="flex flex-col divide-y divide-default-100 border border-default-200/80 rounded-xl overflow-hidden">
                {currencies.map((cur) => {
                  const isAct = cur.code === activeCurrencyCode;
                  const isEd = editingId === cur.id;
                  return (
                    <div
                      key={cur.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-background hover:bg-default-50/60"
                    >
                      {isEd ? (
                        <div className="flex flex-wrap items-center gap-2 w-full">
                          <Input
                            size="sm"
                            aria-label="编辑货币名称"
                            value={editName}
                            onValueChange={setEditName}
                            className="w-28"
                          />
                          <Input
                            size="sm"
                            aria-label="编辑货币符号"
                            value={editSymbol}
                            onValueChange={setEditSymbol}
                            className="w-20"
                          />
                          <Input
                            size="sm"
                            aria-label="编辑货币代码"
                            value={editCode}
                            onValueChange={setEditCode}
                            className="w-20"
                          />
                          <select
                            aria-label="编辑货币显示位置"
                            value={editPosition}
                            onChange={(e) =>
                              setEditPosition(
                                e.target.value as BillCurrencyPosition,
                              )
                            }
                            className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                          >
                            <option value="prefix">数字前</option>
                            <option value="suffix">数字后</option>
                          </select>
                          <Button
                            size="sm"
                            color="primary"
                            isLoading={busy}
                            onPress={handleSaveEdit}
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
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-md bg-default-100 border border-default-200 font-mono text-xs font-bold text-foreground">
                              {cur.symbol}
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              {cur.name}
                            </span>
                            <span className="text-[11px] font-mono text-desc">
                              {cur.code} ·{' '}
                              {cur.position === 'suffix' ? '100 ' + cur.symbol : cur.symbol + '100'}
                            </span>
                            {isAct && (
                              <Chip
                                size="sm"
                                color="primary"
                                variant="flat"
                                className="h-5 text-[10px]"
                              >
                                当前表使用中
                              </Chip>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {!isAct && (
                              <Button
                                size="sm"
                                variant="flat"
                                color="primary"
                                onPress={() => onSelectCurrency(cur)}
                              >
                                切换使用
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="light"
                              startContent={
                                <Icon
                                  icon="solar:pen-linear"
                                  width="13"
                                  height="13"
                                />
                              }
                              onPress={() => {
                                setEditingId(cur.id);
                                setEditName(cur.name);
                                setEditCode(cur.code);
                                setEditSymbol(cur.symbol);
                                setEditPosition(cur.position);
                              }}
                            >
                              修改
                            </Button>
                            <Button
                              size="sm"
                              variant="light"
                              color="danger"
                              isDisabled={currencies.length <= 1 || busy}
                              startContent={
                                <Icon
                                  icon="solar:trash-bin-trash-linear"
                                  width="13"
                                  height="13"
                                />
                              }
                              onPress={() => handleDelete(cur)}
                            >
                              删除
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </ModalBody>
            <ModalFooter className="flex items-center justify-between">
              <Button
                size="sm"
                variant="light"
                isLoading={busy}
                startContent={
                  <Icon icon="solar:restart-linear" width="14" height="14" />
                }
                onPress={handleReset}
              >
                恢复默认货币
              </Button>
              <Button color="primary" onPress={onClose}>
                完成
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
