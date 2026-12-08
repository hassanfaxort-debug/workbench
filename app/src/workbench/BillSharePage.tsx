import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  clampBillColumnWidth,
  colIndexToLetter,
  computeBillSummary,
  computeSheetDiffSummary,
  DEFAULT_BILL_CURRENCIES,
  DEFAULT_BILL_FLOW_TYPES,
  evaluateSheet,
  formatCurrencyAmount,
  getDefaultBillViewPrefs,
  insertBillRowSmart,
  makeHiddenCellKey,
  resolveSheetCurrency,
  sanitizeBillViewPrefs,
  type BillColumn,
  type BillCurrencyItem,
  type BillFlowTypeItem,
  type BillRow,
  type BillRowDisplayLimit,
  type BillShareMode,
  type BillViewPrefs,
} from '../../../shared/workbench/sheetFormula';
import { getFlowBadgeStyle } from './billSession';
import { ColResizeHandle } from './components/BillsSortableWrappers';
import { useBillGridClipboard } from './hooks/useBillGridClipboard';
import {
  useBillColumnResize,
  useBillTableWidthResize,
} from './hooks/useBillTableResize';

interface CellCoord {
  r: number;
  c: number;
}

const MODE_BADGE: Record<
  BillShareMode,
  { text: string; color: 'default' | 'warning' | 'success'; hint: string }
> = {
  view: {
    text: '只能查看（只读）',
    color: 'default',
    hint: '创建者设置为仅查看权限，你可以浏览账单、切换显示行数或选中区域查看求和统计，无法修改表格。',
  },
  approval: {
    text: '审批编辑（需创建者同意）',
    color: 'warning',
    hint: '参考 Google 表格建议模式：你可以在表格上直接修改内容与公式，点击「提交修改申请」后须由创建者同意才会生效。',
  },
  edit: {
    text: '随意编辑（实时协作）',
    color: 'success',
    hint: '创建者已开放直接编辑权限，你可以自由编辑单元格、公式与新增行，修改会同步保存。',
  },
};

export const BillSharePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const toast = RootStore.Get(ToastPlugin);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [mode, setMode] = useState<BillShareMode>('view');
  const [ownerName, setOwnerName] = useState('');
  const [revision, setRevision] = useState(1);

  const [baseTitle, setBaseTitle] = useState('');
  const [baseCols, setBaseCols] = useState<BillColumn[]>([]);
  const [baseRows, setBaseRows] = useState<BillRow[]>([]);

  const [title, setTitle] = useState('');
  const [columns, setColumns] = useState<BillColumn[]>([]);
  const [rows, setRows] = useState<BillRow[]>([]);
  const [viewPrefs, setViewPrefs] = useState<BillViewPrefs>(
    getDefaultBillViewPrefs,
  );
  const [rowLimitOverride, setRowLimitOverride] =
    useState<BillRowDisplayLimit | null>(null);

  const [flowTypes, setFlowTypes] = useState<BillFlowTypeItem[]>(
    DEFAULT_BILL_FLOW_TYPES,
  );
  const [currencies, setCurrencies] = useState<BillCurrencyItem[]>(
    DEFAULT_BILL_CURRENCIES,
  );
  const [currencyCode, setCurrencyCode] = useState('CNY');

  // Guest editing & approval state
  const [guestName, setGuestName] = useState(
    () => sessionStorage.getItem('wb_bill_guest_name') || '协作访客',
  );
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [approvalNote, setApprovalNote] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState('');
  const [saving, setSaving] = useState(false);

  // Grid selection
  const [activeCell, setActiveCell] = useState<CellCoord>({ r: 0, c: 0 });
  const [anchorCell, setAnchorCell] = useState<CellCoord>({ r: 0, c: 0 });
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [formulaBarDraft, setFormulaBarDraft] = useState('');
  const isSelectingRef = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const outerContainerRef = useRef<HTMLDivElement | null>(null);
  const [shareTableWidthPx, setShareTableWidthPx] = useState<number | null>(
    null,
  );

  const canEdit = mode === 'edit' || mode === 'approval';

  useEffect(() => {
    const onMouseUp = () => {
      isSelectingRef.current = false;
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, []);

  const loadShare = useCallback(async () => {
    if (!token) {
      setErrorMsg('缺少分享链接标识');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.workbench.billShare.getPublicShare.query({ token });
      setMode(res.mode);
      setOwnerName(res.ownerName);
      setRevision(res.revision);
      setBaseTitle(res.title);
      setBaseCols(res.columns);
      setBaseRows(res.rows);
      setTitle(res.title);
      setColumns(res.columns);
      setRows(res.rows);
      const vp = sanitizeBillViewPrefs(res.viewPrefs);
      setViewPrefs(vp);
      setFlowTypes(
        res.flowTypes?.length ? res.flowTypes : DEFAULT_BILL_FLOW_TYPES,
      );
      setCurrencies(
        res.currencies?.length ? res.currencies : DEFAULT_BILL_CURRENCIES,
      );
      setCurrencyCode(res.currencyCode || 'CNY');
      setSubmittedNotice('');
    } catch (err: any) {
      setErrorMsg(err?.message || '无法加载该分享账单');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadShare();
  }, [loadShare]);

  useEffect(() => {
    sessionStorage.setItem('wb_bill_guest_name', guestName);
  }, [guestName]);

  const activeCurrency = useMemo(
    () => resolveSheetCurrency(columns, currencies, currencyCode),
    [columns, currencies, currencyCode],
  );

  const formatMoney = useCallback(
    (n: number) => formatCurrencyAmount(n, activeCurrency),
    [activeCurrency],
  );

  const evaluated = useMemo(
    () => evaluateSheet(columns, rows, currencies, activeCurrency.code),
    [columns, rows, currencies, activeCurrency.code],
  );

  const summary = useMemo(
    () => computeBillSummary(columns, rows, evaluated, flowTypes),
    [columns, rows, evaluated, flowTypes],
  );

  const pendingDiffs = useMemo(() => {
    if (mode !== 'approval') return [];
    return computeSheetDiffSummary(
      baseCols,
      baseRows,
      columns,
      rows,
      baseTitle,
      title,
    );
  }, [mode, baseCols, baseRows, columns, rows, baseTitle, title]);

  const diffCoordSet = useMemo(() => {
    const s = new Set<string>();
    for (const d of pendingDiffs) {
      if (d.coord) s.add(d.coord);
    }
    return s;
  }, [pendingDiffs]);

  useEffect(() => {
    const col = columns[activeCell.c];
    const row = rows[activeCell.r];
    if (!col || !row) {
      setFormulaBarDraft('');
      return;
    }
    const raw = row.cells?.[col.key];
    setFormulaBarDraft(raw === null || raw === undefined ? '' : String(raw));
  }, [activeCell, columns, rows]);

  const updateCellRawValue = (r: number, c: number, value: string) => {
    if (!canEdit) return;
    const col = columns[c];
    const row = rows[r];
    if (!col || !row) return;
    setRows((prev) =>
      prev.map((item, idx) =>
        idx === r
          ? {
              ...item,
              cells: {
                ...item.cells,
                [col.key]: value,
              },
            }
          : item,
      ),
    );
  };

  const handleSaveDirectEdit = async () => {
    if (!token || mode !== 'edit') return;
    setSaving(true);
    try {
      const res = await api.workbench.billShare.savePublicEdit.mutate({
        token,
        expectedRevision: revision,
        title,
        columns,
        rows,
      });
      setRevision(res.revision);
      setBaseTitle(title);
      setBaseCols(columns);
      setBaseRows(rows);
      toast.success('修改已保存并同步到协作账单');
    } catch (err: any) {
      toast.error(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitApproval = async () => {
    if (!token || mode !== 'approval') return;
    if (pendingDiffs.length === 0) {
      toast.error('当前尚未修改任何内容');
      return;
    }
    setSaving(true);
    try {
      const res =
        await api.workbench.billShare.submitPublicApprovalRequest.mutate({
          token,
          guestName: guestName.trim() || '协作访客',
          note: approvalNote.trim(),
          proposedTitle: title,
          proposedColumns: columns,
          proposedRows: rows,
        });
      setSubmitModalOpen(false);
      setApprovalNote('');
      setSubmittedNotice(
        `已成功提交修改申请（#${res.requestId}，包含 ${res.diffCount} 处修改），正在等待 ${ownerName} 同意生效。`,
      );
      toast.success('修改申请已发送给创建者审批');
    } catch (err: any) {
      toast.error(err?.message || '提交申请失败');
    } finally {
      setSaving(false);
    }
  };

  const handleAddRow = () => {
    if (!canEdit) return;
    const newRow: BillRow = {
      id: `guest_row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cells: Object.fromEntries(
        columns.map((c) => {
          if (c.key === 'date' || c.type === 'date')
            return [c.key, new Date().toISOString().slice(0, 10)];
          return [c.key, ''];
        }),
      ),
    };
    const nextRows = insertBillRowSmart(columns, rows, newRow);
    setRows(nextRows);
  };

  const selectionBounds = useMemo(() => {
    const minR = Math.max(0, Math.min(anchorCell.r, activeCell.r));
    const maxR = Math.min(
      rows.length - 1,
      Math.max(anchorCell.r, activeCell.r),
    );
    const minC = Math.max(0, Math.min(anchorCell.c, activeCell.c));
    const maxC = Math.min(
      columns.length - 1,
      Math.max(anchorCell.c, activeCell.c),
    );
    return { minR, maxR, minC, maxC };
  }, [anchorCell, activeCell, rows.length, columns.length]);

  const selectionStats = useMemo(() => {
    const { minR, maxR, minC, maxC } = selectionBounds;
    const nums: number[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const res = evaluated.matrix[r]?.[c];
        if (res && !res.error && res.numValue !== null) {
          nums.push(res.numValue);
        }
      }
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      label:
        minR === maxR && minC === maxC
          ? `${colIndexToLetter(minC)}${minR + 1}`
          : `${colIndexToLetter(minC)}${minR + 1}:${colIndexToLetter(maxC)}${maxR + 1}`,
      numericCount: nums.length,
      sum,
      avg: nums.length > 0 ? sum / nums.length : 0,
    };
  }, [selectionBounds, evaluated.matrix]);

  const {
    clipboardMarquee,
    copySelection,
    cutSelection,
    pasteAtSelection,
    isCellInClipboardMarquee,
  } = useBillGridClipboard({
    gridRef,
    columns,
    rows,
    evaluated,
    selectionBounds,
    viewPrefs,
    currentSheetId: token ? `share:${token}` : 'share',
    canEdit,
    editingCell,
    isDisabled: loading || Boolean(errorMsg) || submitModalOpen,
    maskHiddenCellsOnCopy: true,
    skipMaskedTargetsOnPaste: true,
    onSelectAll: () => {
      if (rows.length === 0 || columns.length === 0) return;
      setAnchorCell({ r: 0, c: 0 });
      setActiveCell({
        r: Math.max(0, rows.length - 1),
        c: Math.max(0, columns.length - 1),
      });
    },
    onCommitPaste: (result) => {
      setRows(result.rows);
      setAnchorCell({
        r: result.newSelection.minR,
        c: result.newSelection.minC,
      });
      setActiveCell({
        r: result.newSelection.maxR,
        c: result.newSelection.maxC,
      });
    },
  });

  const {
    resizingCol,
    getColumnWidth,
    startColumnResize,
    autoFitColumn,
  } = useBillColumnResize({
    columns,
    rows,
    evaluated,
    onCommitColumnWidth: (colIdx, nextW) => {
      setColumns((prev) =>
        prev.map((c, idx) =>
          idx === colIdx ? { ...c, width: clampBillColumnWidth(nextW) } : c,
        ),
      );
    },
  });

  const {
    isDraggingWidth: isDraggingShareWidth,
    liveTableWidthPx: liveShareWidthPx,
    startTableWidthResize,
  } = useBillTableWidthResize({
    containerRef: outerContainerRef,
    onCommitTableWidth: (px) => setShareTableWidthPx(px),
  });

  const handleShareGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCell) return;
    if (
      document.activeElement &&
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    const maxR = Math.max(0, rows.length - 1);
    const maxC = Math.max(0, columns.length - 1);
    const moveSelection = (
      nextR: number,
      nextC: number,
      keepAnchor = false,
    ) => {
      const clamped = {
        r: Math.max(0, Math.min(maxR, nextR)),
        c: Math.max(0, Math.min(maxC, nextC)),
      };
      setActiveCell(clamped);
      if (!keepAnchor) setAnchorCell(clamped);
    };

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(activeCell.r - 1, activeCell.c, e.shiftKey);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(activeCell.r + 1, activeCell.c, e.shiftKey);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveSelection(activeCell.r, activeCell.c - 1, e.shiftKey);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveSelection(activeCell.r, activeCell.c + 1, e.shiftKey);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        if (activeCell.c > 0) moveSelection(activeCell.r, activeCell.c - 1);
        else if (activeCell.r > 0) moveSelection(activeCell.r - 1, maxC);
      } else {
        if (activeCell.c < maxC) moveSelection(activeCell.r, activeCell.c + 1);
        else if (activeCell.r < maxR) moveSelection(activeCell.r + 1, 0);
      }
    } else if (canEdit && (e.key === 'Enter' || e.key === 'F2')) {
      const targetRow = rows[activeCell.r];
      const targetCol = columns[activeCell.c];
      if (!targetRow || !targetCol) return;
      const masked = viewPrefs.hiddenCellKeys.includes(
        makeHiddenCellKey(targetRow.id, targetCol.key),
      );
      if (masked) return;
      e.preventDefault();
      const raw = targetRow.cells?.[targetCol.key];
      setEditingCell({ r: activeCell.r, c: activeCell.c });
      setEditDraft(raw === null || raw === undefined ? '' : String(raw));
    } else if (canEdit && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      const hiddenCellSet = new Set(viewPrefs.hiddenCellKeys);
      const { minR, maxR: sMaxR, minC, maxC: sMaxC } = selectionBounds;
      setRows((prev) =>
        prev.map((row, rIdx) => {
          if (rIdx < minR || rIdx > sMaxR) return row;
          const nextCells = { ...row.cells };
          for (let cIdx = minC; cIdx <= sMaxC; cIdx++) {
            const col = columns[cIdx];
            if (!col) continue;
            if (hiddenCellSet.has(makeHiddenCellKey(row.id, col.key))) continue;
            nextCells[col.key] = '';
          }
          return { ...row, cells: nextCells };
        }),
      );
    } else if (
      canEdit &&
      e.key.length === 1 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      const targetRow = rows[activeCell.r];
      const targetCol = columns[activeCell.c];
      if (!targetRow || !targetCol) return;
      const masked = viewPrefs.hiddenCellKeys.includes(
        makeHiddenCellKey(targetRow.id, targetCol.key),
      );
      if (masked) return;
      e.preventDefault();
      setEditingCell({ r: activeCell.r, c: activeCell.c });
      setEditDraft(e.key);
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
            请联系账单创建者确认分享链接是否开启，或刷新页面重试。
          </p>
        </div>
      </div>
    );
  }

  const effectiveRowLimit = rowLimitOverride ?? viewPrefs.rowLimit;
  const hiddenRowSet = new Set(viewPrefs.hiddenRowIds);
  const hiddenColSet = new Set(viewPrefs.hiddenColIds);
  const hiddenCellSet = new Set(viewPrefs.hiddenCellKeys);

  const visibleColEntries = columns
    .map((col, origColIdx) => ({ col, origColIdx }))
    .filter(({ col }) => !hiddenColSet.has(col.id));
  const safeColEntries =
    visibleColEntries.length > 0
      ? visibleColEntries
      : columns.slice(0, 1).map((col, origColIdx) => ({ col, origColIdx }));

  const unhiddenRowEntries = rows
    .map((row, origRowIdx) => ({ row, origRowIdx }))
    .filter(({ row }) => !hiddenRowSet.has(row.id));
  const visibleRowEntries =
    effectiveRowLimit > 0
      ? unhiddenRowEntries.slice(0, effectiveRowLimit)
      : unhiddenRowEntries;
  const foldedCount = unhiddenRowEntries.length - visibleRowEntries.length;

  const badge = MODE_BADGE[mode];
  const activeColDef = columns[activeCell.c];
  const displayedShareWidth = liveShareWidthPx ?? shareTableWidthPx;
  const totalShareTableWidthPx = safeColEntries.reduce(
    (sum, { col }) => sum + getColumnWidth(col),
    48,
  );

  return (
    <div className="min-h-screen bg-default-50/70 py-5 px-3 md:px-6">
      <div
        ref={outerContainerRef}
        style={
          displayedShareWidth !== null
            ? { maxWidth: `${displayedShareWidth}px` }
            : { maxWidth: '1440px' }
        }
        className="w-full mx-auto flex flex-col gap-3"
      >
        {/* Shared Header Banner */}
        <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                <Icon
                  icon="solar:wallet-money-linear"
                  width="18"
                  height="18"
                />
              </div>
              <h1 className="text-base font-bold text-foreground truncate">
                {title}
              </h1>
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

            <div className="inline-flex items-center gap-1 bg-default-100/80 border border-default-200 rounded-xl px-2.5 py-1.5 text-xs">
              <span className="text-desc">显示行数:</span>
              <select
                aria-label="共享表格显示行数"
                value={String(effectiveRowLimit)}
                onChange={(e) =>
                  setRowLimitOverride(
                    Number(e.target.value) as BillRowDisplayLimit,
                  )
                }
                className="bg-transparent font-medium text-foreground outline-none cursor-pointer"
              >
                <option value="15">15 行（默认）</option>
                <option value="50">50 行</option>
                <option value="100">100 行</option>
                <option value="300">300 行</option>
                <option value="0">全部 ({rows.length} 行)</option>
              </select>
            </div>

            <Button size="sm" variant="flat" onPress={loadShare}>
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
                onPress={handleSaveDirectEdit}
              >
                保存协作成效
              </Button>
            )}
          </div>
        </div>

        {submittedNotice && (
          <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>{submittedNotice}</span>
            <button
              type="button"
              onClick={loadShare}
              className="underline font-medium cursor-pointer"
            >
              刷新查看最新状态
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
            <div className="text-xs text-desc">总流入 (收入 / 卖出)</div>
            <div className="text-lg font-bold text-emerald-600 tabular-nums mt-0.5">
              {formatMoney(summary.totalIncome)}
            </div>
          </div>
          <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
            <div className="text-xs text-desc">总流出 (支出 / 买进)</div>
            <div className="text-lg font-bold text-rose-600 tabular-nums mt-0.5">
              {formatMoney(summary.totalExpense)}
            </div>
          </div>
          <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
            <div className="text-xs text-desc">净结余</div>
            <div className="text-lg font-bold text-primary tabular-nums mt-0.5">
              {formatMoney(summary.netBalance)}
            </div>
          </div>
        </div>

        {/* Formula Bar & Guest Spreadsheet */}
        <div className="relative bg-background rounded-2xl border border-default-200/80 shadow-sm flex flex-col">
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整共享表格宽度"
            data-table-width-handle="true"
            title="按住左右拖动调整表格整体宽度 · 双击恢复默认"
            onPointerDown={startTableWidthResize}
            onDoubleClick={() => setShareTableWidthPx(null)}
            className="hidden md:flex items-center justify-center absolute top-3 bottom-3 -right-2 w-3.5 cursor-ew-resize z-30 group/twidth select-none touch-none"
          >
            <div
              className={`w-1 rounded-full transition-all ${
                isDraggingShareWidth
                  ? 'bg-primary h-full'
                  : 'h-12 bg-default-300/80 group-hover/twidth:bg-primary group-hover/twidth:h-20'
              }`}
            />
            {isDraggingShareWidth && liveShareWidthPx !== null && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-primary text-primary-foreground font-mono text-[11px] font-semibold shadow-md whitespace-nowrap pointer-events-none">
                {liveShareWidthPx} px
              </div>
            )}
          </div>
          <div className="rounded-2xl overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-default-200/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center flex-1 min-w-[200px] gap-2">
              <span className="px-2 py-1 rounded bg-default-100 border border-default-200 font-mono text-xs font-bold">
                {colIndexToLetter(activeCell.c)}
                {activeCell.r + 1}
                {activeColDef ? ` · ${activeColDef.title}` : ''}
              </span>
              <span className="font-serif italic font-bold text-primary text-sm">
                fx
              </span>
              <input
                aria-label="共享公式编辑栏"
                readOnly={!canEdit}
                value={
                  hiddenCellSet.has(
                    makeHiddenCellKey(
                      rows[activeCell.r]?.id ?? '',
                      activeColDef?.key ?? '',
                    ),
                  )
                    ? '•••• (已隐藏)'
                    : formulaBarDraft
                }
                onChange={(e) => {
                  if (!canEdit) return;
                  setFormulaBarDraft(e.target.value);
                  updateCellRawValue(activeCell.r, activeCell.c, e.target.value);
                }}
                placeholder={canEdit ? '可输入数值或 = 公式' : '只读模式不可编辑'}
                className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-default-200 bg-default-50/70 text-xs font-mono outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-default-200 bg-background p-0.5 gap-0.5">
                <button
                  type="button"
                  title="复制选中单元格 (⌘+C / Ctrl+C)"
                  aria-label="复制单元格"
                  onClick={copySelection}
                  className="px-2 py-1 rounded hover:bg-default-100 text-[11px] font-medium text-foreground inline-flex items-center gap-1 cursor-pointer"
                >
                  <Icon icon="solar:copy-linear" width="13" height="13" />
                  <span>复制</span>
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      title="剪切选中单元格 (⌘+X / Ctrl+X)"
                      aria-label="剪切单元格"
                      onClick={cutSelection}
                      className="px-2 py-1 rounded hover:bg-default-100 text-[11px] font-medium text-foreground inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Icon
                        icon="solar:scissors-linear"
                        width="13"
                        height="13"
                      />
                      <span>剪切</span>
                    </button>
                    <button
                      type="button"
                      title="粘贴到当前选区 (⌘+V / Ctrl+V)"
                      aria-label="粘贴单元格"
                      onClick={() => void pasteAtSelection()}
                      className="px-2 py-1 rounded hover:bg-default-100 text-[11px] font-medium text-foreground inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Icon
                        icon="solar:clipboard-text-linear"
                        width="13"
                        height="13"
                      />
                      <span>粘贴</span>
                    </button>
                  </>
                )}
              </div>

              {canEdit && (
                <Button
                  size="sm"
                  variant="flat"
                  startContent={
                    <Icon icon="solar:add-circle-linear" width="14" height="14" />
                  }
                  onPress={handleAddRow}
                >
                  + 添加一行
                </Button>
              )}
            </div>
          </div>

          <div
            ref={gridRef}
            tabIndex={0}
            onKeyDown={handleShareGridKeyDown}
            className="overflow-x-auto outline-none select-none"
          >
            <table
              style={{
                tableLayout: 'fixed',
                width: `${totalShareTableWidthPx}px`,
              }}
              className="border-collapse text-xs"
            >
              <colgroup>
                <col style={{ width: '48px' }} />
                {safeColEntries.map(({ col }) => (
                  <col
                    key={`${col.id}_col`}
                    style={{ width: `${getColumnWidth(col)}px` }}
                  />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-default-100/90 text-desc border-b border-default-200">
                  <th className="w-12 min-w-[48px] sticky left-0 z-20 bg-default-100 border-r border-default-200 py-1 text-center font-mono text-[11px]">
                    #
                  </th>
                  {safeColEntries.map(({ col, origColIdx }) => (
                    <th
                      key={`${col.id}_let`}
                      onClick={() => {
                        setAnchorCell({ r: 0, c: origColIdx });
                        setActiveCell({
                          r: Math.max(0, rows.length - 1),
                          c: origColIdx,
                        });
                      }}
                      className="relative border-r border-default-200 py-1 px-2 text-center font-mono text-[11px] cursor-pointer hover:bg-default-200/60"
                    >
                      {colIndexToLetter(origColIdx)}
                      <ColResizeHandle
                        col={col}
                        origColIdx={origColIdx}
                        isResizing={resizingCol?.colId === col.id}
                        onStartResize={startColumnResize}
                        onAutoFit={autoFitColumn}
                      />
                    </th>
                  ))}
                </tr>
                <tr className="bg-default-50 border-b border-default-200">
                  <th className="w-12 min-w-[48px] sticky left-0 z-20 bg-default-50 border-r border-default-200 py-1.5 text-[11px] text-desc font-medium">
                    行号
                  </th>
                  {safeColEntries.map(({ col, origColIdx }) => (
                    <th
                      key={col.id}
                      className="relative border-r border-default-200 px-2 py-1.5 text-left font-semibold text-foreground"
                    >
                      <span className="block truncate">{col.title}</span>
                      <ColResizeHandle
                        col={col}
                        origColIdx={origColIdx}
                        isResizing={resizingCol?.colId === col.id}
                        onStartResize={startColumnResize}
                        onAutoFit={autoFitColumn}
                      />
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {visibleRowEntries.map(({ row, origRowIdx }) => (
                  <tr
                    key={row.id}
                    className="border-b border-default-100 hover:bg-default-50/50"
                  >
                    <td className="sticky left-0 z-10 bg-default-50 border-r border-default-200 px-1.5 py-1.5 text-center font-mono text-[11px] text-desc">
                      {origRowIdx + 1}
                    </td>

                    {safeColEntries.map(({ col, origColIdx }) => {
                      const coord = `${colIndexToLetter(origColIdx)}${origRowIdx + 1}`;
                      const isEditing =
                        canEdit &&
                        editingCell?.r === origRowIdx &&
                        editingCell?.c === origColIdx;
                      const isActive =
                        activeCell.r === origRowIdx &&
                        activeCell.c === origColIdx;
                      const isInSelection =
                        origRowIdx >= selectionBounds.minR &&
                        origRowIdx <= selectionBounds.maxR &&
                        origColIdx >= selectionBounds.minC &&
                        origColIdx <= selectionBounds.maxC;
                      const isMasked = hiddenCellSet.has(
                        makeHiddenCellKey(row.id, col.key),
                      );
                      const evalRes = evaluated.matrix[origRowIdx]?.[origColIdx];
                      const isNum =
                        col.type === 'currency' || col.type === 'number';
                      const isModified = diffCoordSet.has(coord);
                      const marquee = isCellInClipboardMarquee(
                        origRowIdx,
                        origColIdx,
                      );

                      return (
                        <td
                          key={`${row.id}_${col.key}`}
                          data-share-coord={coord}
                          onMouseDown={(e) => {
                            if (isEditing) return;
                            gridRef.current?.focus({ preventScroll: true });
                            if (e.shiftKey) {
                              setActiveCell({ r: origRowIdx, c: origColIdx });
                            } else {
                              setAnchorCell({ r: origRowIdx, c: origColIdx });
                              setActiveCell({ r: origRowIdx, c: origColIdx });
                              isSelectingRef.current = true;
                            }
                          }}
                          onMouseEnter={() => {
                            if (isSelectingRef.current) {
                              setActiveCell({ r: origRowIdx, c: origColIdx });
                            }
                          }}
                          onDoubleClick={() => {
                            if (!canEdit || isMasked) return;
                            const raw = row.cells?.[col.key];
                            setEditingCell({ r: origRowIdx, c: origColIdx });
                            setEditDraft(
                              raw === null || raw === undefined ? '' : String(raw),
                            );
                          }}
                          className={`border-r border-default-200/70 p-0 relative ${
                            isActive
                              ? 'ring-2 ring-inset ring-primary bg-primary/[0.06] z-[5]'
                              : isInSelection
                                ? 'bg-primary/[0.08]'
                                : isModified
                                  ? 'bg-amber-500/15 ring-1 ring-inset ring-amber-500/50'
                                  : ''
                          }`}
                        >
                          {marquee.active && (
                            <span
                              aria-hidden
                              className={`pointer-events-none absolute inset-0 border-2 border-dashed z-[6] ${
                                marquee.isCut
                                  ? 'border-amber-500'
                                  : 'border-primary/80'
                              }`}
                            />
                          )}
                          {isEditing ? (
                            <input
                              autoFocus
                              value={editDraft}
                              onChange={(e) => {
                                setEditDraft(e.target.value);
                                setFormulaBarDraft(e.target.value);
                              }}
                              onBlur={() => {
                                updateCellRawValue(
                                  origRowIdx,
                                  origColIdx,
                                  editDraft,
                                );
                                setEditingCell(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  updateCellRawValue(
                                    origRowIdx,
                                    origColIdx,
                                    editDraft,
                                  );
                                  setEditingCell(null);
                                } else if (e.key === 'Escape') {
                                  setEditingCell(null);
                                }
                              }}
                              className="w-full h-full px-2 py-1.5 bg-background text-xs font-mono outline-none"
                            />
                          ) : (
                            <div
                              className={`px-2 py-1.5 min-h-[30px] flex items-center gap-1 text-xs ${
                                isNum
                                  ? 'justify-end font-mono tabular-nums'
                                  : 'justify-start'
                              }`}
                            >
                              {isMasked ? (
                                <span className="text-desc italic text-[11px]">
                                  已隐藏
                                </span>
                              ) : (
                                <>
                                  {evalRes?.isFormula && (
                                    <span className="text-[10px] font-serif italic text-primary/80 shrink-0 mr-auto">
                                      fx
                                    </span>
                                  )}
                                  {col.type === 'flow' && evalRes?.display ? (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[11px] font-medium ${getFlowBadgeStyle(
                                        evalRes.display,
                                        flowTypes,
                                      )}`}
                                    >
                                      {evalRes.display}
                                    </span>
                                  ) : (
                                    <span className="truncate">
                                      {evalRes?.display ?? ''}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {foldedCount > 0 && (
                  <tr className="bg-amber-500/[0.06] border-b border-default-200 text-xs">
                    <td
                      colSpan={safeColEntries.length + 1}
                      className="px-4 py-2 text-center text-desc"
                    >
                      当前默认仅显示前 {effectiveRowLimit} 行，已折叠其余{' '}
                      {foldedCount} 行 ·{' '}
                      {([50, 100, 300] as BillRowDisplayLimit[]).map((lim) => (
                        <button
                          key={lim}
                          type="button"
                          onClick={() => setRowLimitOverride(lim)}
                          className="mx-1 px-2 py-0.5 rounded bg-background border border-default-200 hover:border-primary text-[11px] cursor-pointer"
                        >
                          显示 {lim} 行
                        </button>
                      ))}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2 border-t border-default-200/80 bg-default-50 flex flex-wrap items-center justify-between gap-2 text-xs text-desc">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                选中区域：<strong className="font-mono">{selectionStats.label}</strong>
              </span>
              {clipboardMarquee ? (
                <span className="text-[11px] text-primary font-medium">
                  {clipboardMarquee.isCut ? '已剪切选区' : '已复制选区'}，按 ⌘/Ctrl+V 粘贴（Esc 取消）
                </span>
              ) : (
                <span className="text-[11px] hidden sm:inline">
                  {canEdit
                    ? '快捷键：⌘/Ctrl+C 复制 · ⌘/Ctrl+X 剪切 · ⌘/Ctrl+V 粘贴 · ⌘/Ctrl+A 全选'
                    : '快捷键：⌘/Ctrl+C 复制选区 · ⌘/Ctrl+A 全选'}
                </span>
              )}
            </div>
            {selectionStats.numericCount > 0 && (
              <span className="font-mono tabular-nums">
                求和: <strong>{selectionStats.sum}</strong> · 平均值:{' '}
                <strong>
                  {selectionStats.avg.toLocaleString('zh-CN', {
                    maximumFractionDigits: 2,
                  })}
                </strong>
              </span>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* Mode B Submit Approval Request Modal */}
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
                提交修改申请（共 {pendingDiffs.length} 处改动待审批）
              </ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  size="sm"
                  label="修改备注说明（选填）"
                  placeholder="例如：补充今日采购单价、更正第 3 行项目名"
                  value={approvalNote}
                  onValueChange={setApprovalNote}
                />
                <div className="flex flex-col gap-1 max-h-60 overflow-y-auto bg-default-100/70 rounded-xl p-3 border border-default-200">
                  {pendingDiffs.map((d, idx) => (
                    <div
                      key={idx}
                      className="text-xs flex flex-wrap items-center gap-1.5"
                    >
                      {d.coord && (
                        <span className="font-mono text-[11px] px-1 rounded bg-background border border-default-200">
                          {d.coord}
                        </span>
                      )}
                      <span className="font-medium">{d.label}:</span>
                      {d.before !== undefined && (
                        <span className="line-through text-rose-500">
                          {d.before}
                        </span>
                      )}
                      {d.before !== undefined && d.after !== undefined && (
                        <span className="text-desc">→</span>
                      )}
                      {d.after !== undefined && (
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

export default BillSharePage;
