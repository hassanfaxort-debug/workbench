import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Chip, Input, Select, SelectItem, Spinner } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import {
  colIndexToLetter,
  DEFAULT_BILL_CATEGORIES,
  DEFAULT_BILL_CURRENCIES,
  DEFAULT_BILL_FLOW_TYPES,
  formatCurrencyAmount,
  insertBillRowSmart,
  normalizeFlowType,
  resolveSheetCurrency,
  type BillCategoryItem,
  type BillCurrencyItem,
  type BillFlowTypeItem,
  type BillRecentEntry,
  type BillRow,
} from '../../../../shared/workbench/sheetFormula';
import type { VaultPublicMeta } from '../../../../shared/workbench/vaultCrypto';
import {
  clearBillSession,
  decryptServerSheet,
  deriveUnlockCredentials,
  encryptSheetForServer,
  getBillSession,
  getFlowBadgeStyle,
  setBillSession,
  subscribeBillSession,
  touchBillSession,
  type ServerBillSheetItem,
} from '../billSession';

interface BillSummaryData {
  lockEnabled?: boolean;
  locked?: boolean;
  sheetId: number | null;
  title: string;
  monthKey: string | null;
  currencyCode?: string;
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  entryCount: number;
  byFlowType: Record<string, number>;
  recentEntries: BillRecentEntry[];
  sheetCount: number;
}

export const BillOverviewCard: React.FC = () => {
  const navigate = useNavigate();
  const toast = RootStore.Get(ToastPlugin);
  const [summary, setSummary] = useState<BillSummaryData | null>(null);
  const [lockEnabled, setLockEnabled] = useState(false);
  const [lockMeta, setLockMeta] = useState<VaultPublicMeta | null>(null);
  const [sessionTick, setSessionTick] = useState(0);

  const [flowTypes, setFlowTypes] = useState<BillFlowTypeItem[]>(
    DEFAULT_BILL_FLOW_TYPES,
  );
  const [categories, setCategories] = useState<BillCategoryItem[]>(
    DEFAULT_BILL_CATEGORIES,
  );
  const [currencies, setCurrencies] = useState<BillCurrencyItem[]>(
    DEFAULT_BILL_CURRENCIES,
  );
  const [activeCurrencyCode, setActiveCurrencyCode] = useState('CNY');
  const [loading, setLoading] = useState(true);
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  // Unlock UI inside dashboard card
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Quick bookkeeping form
  const [flow, setFlow] = useState('支出');
  const [category, setCategory] = useState('餐饮');
  const [item, setItem] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [submitting, setSubmitting] = useState(false);

  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  useEffect(() => {
    return subscribeBillSession(() => setSessionTick((n) => n + 1));
  }, []);

  const session = getBillSession();

  const loadData = useCallback(async () => {
    try {
      const currentSess = getBillSession();
      const [lockRes, flows, cats, curs] = await Promise.all([
        api.workbench.bills.lockStatus.query(),
        api.workbench.bills.listFlowTypes.query(),
        api.workbench.bills.listCategories.query(),
        api.workbench.bills.listCurrencies.query(),
      ]);

      const cleanCurs =
        Array.isArray(curs) && curs.length > 0 ? curs : DEFAULT_BILL_CURRENCIES;
      setCurrencies(cleanCurs);

      setLockEnabled(Boolean(lockRes.enabled));
      setLockMeta((lockRes.meta as VaultPublicMeta | null) ?? null);

      const cleanFlows =
        Array.isArray(flows) && flows.length > 0 ? flows : DEFAULT_BILL_FLOW_TYPES;
      setFlowTypes(cleanFlows);
      setFlow((prev) =>
        cleanFlows.some((f) => f.name === prev) ? prev : cleanFlows[0].name,
      );

      if (Array.isArray(cats) && cats.length > 0) {
        setCategories(cats);
        setCategory((prev) =>
          cats.some((c) => c.name === prev) ? prev : cats[0].name,
        );
      }

      if (lockRes.enabled) {
        if (!currentSess) {
          setSummary({
            lockEnabled: true,
            locked: true,
            sheetId: null,
            title: '🔒 已加密锁定',
            monthKey: null,
            totalIncome: 0,
            totalExpense: 0,
            netBalance: 0,
            entryCount: 0,
            byFlowType: {},
            recentEntries: [],
            sheetCount: 0,
          });
          return;
        }
        const sheets = (await api.workbench.bills.listSheets.query({
          clientVerifier: currentSess.clientVerifier,
        })) as ServerBillSheetItem[];
        if (sheets.length === 0) {
          setSummary({
            lockEnabled: true,
            locked: false,
            sheetId: null,
            title: '暂无账单',
            monthKey: null,
            totalIncome: 0,
            totalExpense: 0,
            netBalance: 0,
            entryCount: 0,
            byFlowType: {},
            recentEntries: [],
            sheetCount: 0,
          });
          return;
        }
        const firstDec = await decryptServerSheet(
          sheets[0],
          currentSess.dekKey,
          cleanFlows,
        );
        const resolvedCur = resolveSheetCurrency(firstDec.columns, cleanCurs);
        setActiveCurrencyCode(resolvedCur.code);
        setSummary({
          lockEnabled: true,
          locked: false,
          sheetId: firstDec.id,
          title: firstDec.title,
          monthKey: firstDec.monthKey,
          currencyCode: resolvedCur.code,
          ...firstDec.summary,
          sheetCount: sheets.length,
        });
      } else {
        const data = await api.workbench.bills.summary.query();
        setActiveCurrencyCode((data as BillSummaryData).currencyCode || 'CNY');
        setSummary(data);
      }
    } catch {
      // Silent retryable load error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, sessionTick]);

  const activeCurrency = useMemo(
    () =>
      currencies.find((c) => c.code === activeCurrencyCode) ??
      currencies[0] ??
      DEFAULT_BILL_CURRENCIES[0],
    [currencies, activeCurrencyCode],
  );

  const formatMoney = useCallback(
    (n: number) => formatCurrencyAmount(n, activeCurrency),
    [activeCurrency],
  );

  const orderedCategories = useMemo(() => {
    return [...categories].sort((a, b) => {
      const aMatch = a.flow === flow || a.flow === '通用' ? 0 : 1;
      const bMatch = b.flow === flow || b.flow === '通用' ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [categories, flow]);

  const handleFlowSwitch = (nextFlow: string) => {
    setFlow(nextFlow);
    const preferred = categories.find((c) => c.flow === nextFlow);
    if (preferred) {
      setCategory(preferred.name);
    }
  };

  const handleUnlockInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockMeta || !unlockPassword) {
      toast.error('请输入账单密码');
      return;
    }
    setUnlocking(true);
    try {
      const creds = await deriveUnlockCredentials(unlockPassword, lockMeta);
      const res = await api.workbench.bills.unlock.mutate({
        clientVerifier: creds.clientVerifier,
      });
      setBillSession({
        dekKey: creds.dekKey,
        clientVerifier: creds.clientVerifier,
        autoLockMinutes: res.autoLockMinutes ?? 5,
      });
      setUnlockPassword('');
      toast.success('账单已解锁');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || '密码错误或解锁失败');
    } finally {
      setUnlocking(false);
    }
  };

  const handleQuickCreateCategory = async () => {
    const clean = newCatName.trim();
    if (!clean) {
      toast.error('请输入类型名称');
      return;
    }
    try {
      const updated = await api.workbench.bills.createCategory.mutate({
        name: clean,
        flow,
      });
      setCategories(updated);
      setCategory(clean);
      setNewCatName('');
      setShowNewCat(false);
      toast.success(`已添加分类「${clean}」`);
    } catch (err: any) {
      toast.error(err?.message || '添加分类失败');
    }
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanItem = item.trim();
    const priceNum = Number(unitPrice);
    const qtyNum = Math.max(1, Number(qty) || 1);
    if (!cleanItem) {
      toast.error('请填写项目说明');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      toast.error('请输入有效的金额或单价');
      return;
    }
    setSubmitting(true);
    try {
      const currSess = getBillSession();
      if (lockEnabled) {
        if (!currSess) {
          toast.error('账单已锁定，请先解锁');
          return;
        }
        touchBillSession();
        const sheets = (await api.workbench.bills.listSheets.query({
          clientVerifier: currSess.clientVerifier,
        })) as ServerBillSheetItem[];
        const targetRaw =
          (summary?.sheetId ? sheets.find((s) => s.id === summary.sheetId) : null) ??
          sheets[0];
        if (!targetRaw) {
          toast.error('未找到可写入的加密账单表，请先在账单页新建');
          return;
        }
        const dec = await decryptServerSheet(targetRaw, currSess.dekKey, flowTypes);
        const unitIdx = dec.columns.findIndex(
          (c) => c.key === 'unitPrice' || c.title === '单价',
        );
        const qtyIdx = dec.columns.findIndex(
          (c) => c.key === 'qty' || c.title === '数量',
        );
        const amountCell =
          unitIdx >= 0 && qtyIdx >= 0
            ? `=${colIndexToLetter(unitIdx)}{ROW}*${colIndexToLetter(qtyIdx)}{ROW}`
            : String(priceNum * qtyNum);

        const newRow: BillRow = {
          id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          cells: {
            date: new Date().toISOString().slice(0, 10),
            flow,
            category,
            item: cleanItem,
            unitPrice: String(priceNum),
            qty: String(qtyNum),
            amount: amountCell,
            note: '',
          },
        };
        const nextRows = insertBillRowSmart(dec.columns, dec.rows, newRow);
        const packed = await encryptSheetForServer(currSess.dekKey, {
          title: dec.title,
          monthKey: dec.monthKey,
          columns: dec.columns,
          rows: nextRows,
        });
        await api.workbench.bills.saveSheetData.mutate({
          id: dec.id,
          title: packed.title,
          columns: packed.columns,
          rows: packed.rows,
          clientVerifier: currSess.clientVerifier,
        });
      } else {
        await api.workbench.bills.appendQuickEntry.mutate({
          sheetId: summary?.sheetId ?? undefined,
          flow,
          category,
          item: cleanItem,
          unitPrice: priceNum,
          qty: qtyNum,
        });
      }

      setItem('');
      setUnitPrice('');
      setQty('1');
      setShowQuickAdd(false);
      toast.success('已记入 Excel 账单表');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || '记账失败');
    } finally {
      setSubmitting(false);
    }
  };

  const previewAmount =
    (Number(unitPrice) || 0) * Math.max(1, Number(qty) || 1);

  const isLocked = lockEnabled && !session;

  const extraFlowBreakdown = useMemo(() => {
    const map = summary?.byFlowType ?? {};
    return Object.entries(map).filter(([k, v]) => k !== '支出' && k !== '收入' && v > 0);
  }, [summary?.byFlowType]);

  return (
    <div className="bg-background rounded-2xl border border-default-200/80 p-4 shadow-sm flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Icon
              icon={
                isLocked
                  ? 'solar:lock-keyhole-linear'
                  : 'solar:wallet-money-linear'
              }
              width="18"
              height="18"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-sm text-foreground truncate">
                账单与公式记账
              </h3>
              {!isLocked && summary?.title && (
                <Chip size="sm" variant="flat" className="text-[11px] h-5">
                  {summary.title}
                </Chip>
              )}
              {lockEnabled && (
                <Chip
                  size="sm"
                  variant="flat"
                  color={isLocked ? 'warning' : 'success'}
                  className="text-[10px] h-5"
                >
                  {isLocked ? '密码器已锁定' : '密码器已解锁'}
                </Chip>
              )}
            </div>
            <p className="text-[11px] text-desc">
              {isLocked
                ? '已开启端到端密码保护 · 未解锁时不展示任何金额与流水'
                : `支持 Excel 公式自动计算 · ${summary?.entryCount ?? 0} 笔有效流水`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {!isLocked && lockEnabled && (
            <Button
              size="sm"
              variant="flat"
              color="warning"
              startContent={
                <Icon icon="solar:lock-keyhole-linear" width="14" height="14" />
              }
              onPress={() => {
                clearBillSession();
                toast.success('账单已立即锁定');
              }}
            >
              立即锁定
            </Button>
          )}
          {!isLocked && (
            <Button
              size="sm"
              variant="flat"
              color="primary"
              startContent={
                <Icon icon="solar:add-circle-linear" width="15" height="15" />
              }
              onPress={() => setShowQuickAdd((v) => !v)}
            >
              {showQuickAdd ? '收起' : '记一笔'}
            </Button>
          )}
          <Button
            size="sm"
            variant="light"
            endContent={
              <Icon icon="solar:calculator-linear" width="15" height="15" />
            }
            onPress={() => navigate('/bills')}
          >
            Excel 账单表
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center">
          <Spinner size="sm" />
        </div>
      ) : isLocked ? (
        <form
          onSubmit={handleUnlockInline}
          className="rounded-xl bg-amber-500/[0.06] border border-amber-500/20 p-4 flex flex-col gap-3"
        >
          <div className="flex items-start gap-2.5">
            <Icon
              icon="solar:shield-keyhole-linear"
              width="20"
              height="20"
              className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
            />
            <div className="text-xs text-desc leading-relaxed">
              <div className="font-semibold text-foreground mb-0.5">
                账单内容已加密隐藏
              </div>
              仅输入你的独立账单密码后才可在本地解密查看，刷新或锁定后即刻隐藏全部财务数据。
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Input
              size="sm"
              type="password"
              placeholder="输入账单密码解锁查看"
              value={unlockPassword}
              onValueChange={setUnlockPassword}
              className="flex-1"
            />
            <Button
              size="sm"
              color="primary"
              type="submit"
              isLoading={unlocking}
            >
              解锁
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/15 px-3 py-2">
              <div className="text-[11px] text-desc">总流入 (收入/卖出)</div>
              <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {formatMoney(summary?.totalIncome ?? 0)}
              </div>
            </div>
            <div className="rounded-xl bg-rose-500/8 border border-rose-500/15 px-3 py-2">
              <div className="text-[11px] text-desc">总流出 (支出/买进)</div>
              <div className="text-sm font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                {formatMoney(summary?.totalExpense ?? 0)}
              </div>
            </div>
            <div className="rounded-xl bg-primary/8 border border-primary/15 px-3 py-2">
              <div className="text-[11px] text-desc">净结余</div>
              <div
                className={`text-sm font-bold tabular-nums mt-0.5 ${
                  (summary?.netBalance ?? 0) >= 0
                    ? 'text-primary'
                    : 'text-danger'
                }`}
              >
                {formatMoney(summary?.netBalance ?? 0)}
              </div>
            </div>
          </div>

          {extraFlowBreakdown.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {extraFlowBreakdown.map(([name, val]) => (
                <span
                  key={name}
                  className={`px-2 py-0.5 rounded-md border font-medium tabular-nums ${getFlowBadgeStyle(name, flowTypes)}`}
                >
                  {name} {formatMoney(val)}
                </span>
              ))}
            </div>
          )}

          {showQuickAdd && (
            <form
              onSubmit={handleQuickSubmit}
              className="rounded-xl bg-default-100/70 border border-default-200 p-3 flex flex-col gap-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {flowTypes.map((ft) => (
                  <button
                    key={ft.id}
                    type="button"
                    onClick={() => handleFlowSwitch(ft.name)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${getFlowBadgeStyle(
                      ft.name,
                      flowTypes,
                      flow === ft.name,
                    )}`}
                  >
                    {ft.name}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  size="sm"
                  aria-label="类型"
                  selectedKeys={
                    orderedCategories.some((c) => c.name === category)
                      ? [category]
                      : []
                  }
                  onSelectionChange={(keys) => {
                    const val = Array.from(keys)[0] as string | undefined;
                    if (val) setCategory(val);
                  }}
                  className="w-28"
                >
                  {orderedCategories.map((cat) => (
                    <SelectItem key={cat.name}>{cat.name}</SelectItem>
                  ))}
                </Select>

                <button
                  type="button"
                  title="新建账单分类"
                  onClick={() => setShowNewCat((v) => !v)}
                  className="px-2 h-8 rounded-lg border border-default-200 bg-background text-[11px] text-primary hover:border-primary/60 cursor-pointer shrink-0"
                >
                  + 分类
                </button>

                <Input
                  size="sm"
                  placeholder="项目说明（如：团队午餐 / 基金定投）"
                  value={item}
                  onValueChange={setItem}
                  className="flex-1 min-w-[140px]"
                />
              </div>

              {showNewCat && (
                <div className="flex items-center gap-2 bg-background/80 rounded-lg px-2.5 py-1.5 border border-primary/25">
                  <Input
                    size="sm"
                    placeholder={`新「${flow}」分类名称`}
                    value={newCatName}
                    onValueChange={setNewCatName}
                    className="flex-1"
                  />
                  <Button
                    size="sm"
                    color="primary"
                    variant="flat"
                    onPress={handleQuickCreateCategory}
                  >
                    创建并选中
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Input
                  size="sm"
                  type="number"
                  step="0.01"
                  placeholder="单价/金额"
                  value={unitPrice}
                  onValueChange={setUnitPrice}
                  className="w-28"
                />
                <span className="text-xs text-desc">×</span>
                <Input
                  size="sm"
                  type="number"
                  step="1"
                  min="1"
                  placeholder="数量"
                  value={qty}
                  onValueChange={setQty}
                  className="w-20"
                />
                <div className="text-xs text-desc ml-1 tabular-nums">
                  自动公式：
                  <span className="font-semibold text-foreground ml-1">
                    {formatMoney(previewAmount)}
                  </span>
                </div>
                <Button
                  size="sm"
                  color="primary"
                  type="submit"
                  isLoading={submitting}
                  className="ml-auto"
                >
                  入账
                </Button>
              </div>
            </form>
          )}

          <div className="flex flex-col divide-y divide-default-100">
            {summary?.recentEntries && summary.recentEntries.length > 0 ? (
              summary.recentEntries.slice(0, 4).map((entry) => {
                const eff = normalizeFlowType(entry.flow, flowTypes);
                return (
                  <div
                    key={entry.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] text-desc shrink-0 tabular-nums">
                        {entry.date || '—'}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0 ${getFlowBadgeStyle(
                          entry.flow,
                          flowTypes,
                        )}`}
                      >
                        {entry.flow}
                      </span>
                      <Chip
                        size="sm"
                        variant="flat"
                        className="text-[10px] h-4 px-1 shrink-0"
                      >
                        {entry.category || '其他'}
                      </Chip>
                      <span className="truncate text-foreground font-medium">
                        {entry.item || '未命名项目'}
                      </span>
                    </div>
                    <span
                      className={`font-semibold tabular-nums shrink-0 ${
                        eff === 'income'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : eff === 'expense'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-foreground'
                      }`}
                    >
                      {eff === 'income' ? '+' : eff === 'expense' ? '-' : ''}
                      {formatMoney(Math.abs(entry.amount))}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="py-4 text-center text-xs text-desc">
                暂无流水记录，点击「记一笔」或打开{' '}
                <button
                  type="button"
                  onClick={() => navigate('/bills')}
                  className="text-primary hover:underline"
                >
                  Excel 账单表
                </button>{' '}
                开始记账
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
