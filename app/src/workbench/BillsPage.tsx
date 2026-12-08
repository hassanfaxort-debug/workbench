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
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectItem,
  Spinner,
  Switch,
  Tab,
  Tabs,
} from '@heroui/react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  horizontalListSortingStrategy,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import copy from 'copy-to-clipboard';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { BillCurrencyModal } from './components/BillCurrencyModal';
import {
  BillShareModal,
  type ApprovedSnapshotPayload,
} from './components/BillShareModal';
import {
  ColResizeHandle,
  SortableBillSectionCard,
  SortableGridChromeBar,
  SortableToolbarGroup,
} from './components/BillsSortableWrappers';
import { useBillGridClipboard } from './hooks/useBillGridClipboard';
import {
  useBillColumnResize,
  useBillTableWidthResize,
} from './hooks/useBillTableResize';
import {
  clampBillColumnWidth,
  colIndexToLetter,
  computeBillSummary,
  createStarterBillSheetData,
  DEFAULT_BILL_CATEGORIES,
  DEFAULT_BILL_CURRENCIES,
  DEFAULT_BILL_FLOW_TYPES,
  evaluateSheet,
  exportSheetToCsv,
  formatCurrencyAmount,
  getDefaultBillViewPrefs,
  insertBillRowSmart,
  makeHiddenCellKey,
  parseCsvToSheet,
  reorderBillColumnsWithFormulas,
  reorderBillRowsWithFormulas,
  resolveSheetCurrency,
  sanitizeBillViewPrefs,
  type BillCategoryItem,
  type BillColumn,
  type BillColumnType,
  type BillCurrencyItem,
  type BillFlowEffect,
  type BillFlowTypeColor,
  type BillFlowTypeItem,
  type BillRow,
  type BillRowDisplayLimit,
  type BillViewPrefs,
  type SheetEvalResult,
} from '../../../shared/workbench/sheetFormula';
import {
  DEFAULT_BILL_GRID_ELEMENT_ORDER,
  DEFAULT_BILL_SECTION_ORDER,
  DEFAULT_BILL_TOOLBAR_GROUP_ORDER,
  getDefaultBillsLayoutPref,
  moveUnlockedItems,
  sanitizeBillsLayoutPref,
  toggleIdInList,
  type BillGridElementId,
  type BillSectionId,
  type BillsLayoutPref,
  type BillToolbarGroupId,
} from '../../../shared/workbench/prefs';
import {
  changeMasterPasswordWithOld,
  createVaultBundle,
  evaluatePasswordStrength,
  resetMasterWithRecoveryKey,
  type VaultPublicMeta,
} from '../../../shared/workbench/vaultCrypto';
import {
  clearBillSession,
  decryptServerSheet,
  deriveUnlockCredentials,
  encryptSheetForServer,
  getBillSession,
  getFlowBadgeStyle,
  getFlowEffectLabel,
  setBillSession,
  subscribeBillSession,
  touchBillSession,
  updateBillSessionAutoLock,
  type DecryptedBillSheet,
  type ServerBillSheetItem,
} from './billSession';

interface CellCoord {
  r: number;
  c: number;
}

const COLUMN_TYPE_LABELS: Record<BillColumnType, string> = {
  text: '文本',
  currency: '金额 (¥)',
  number: '数值',
  date: '日期',
  flow: '收支/交易类型',
  category: '分类',
};

const FLOW_COLOR_OPTIONS: Array<{ value: BillFlowTypeColor; label: string }> = [
  { value: 'rose', label: '玫瑰红' },
  { value: 'emerald', label: '翠绿' },
  { value: 'amber', label: '琥珀橙' },
  { value: 'blue', label: '晴空蓝' },
  { value: 'violet', label: '紫罗兰' },
  { value: 'slate', label: '中性灰' },
];

const AUTO_LOCK_OPTIONS = [
  { value: '0', label: '切出账单页立即自动锁定' },
  { value: '1', label: '无操作 1 分钟后锁定' },
  { value: '5', label: '无操作 5 分钟后锁定（默认）' },
  { value: '15', label: '无操作 15 分钟后锁定' },
  { value: '30', label: '无操作 30 分钟后锁定' },
];

const BILL_SECTION_META: Record<BillSectionId, { title: string; icon: string }> = {
  'sheets-header': { title: '账单切换与设置功能区', icon: 'solar:settings-linear' },
  'kpi-cards': { title: '收支盈余统计区', icon: 'solar:calculator-linear' },
  'quick-entry': { title: '快速记一笔功能区', icon: 'solar:add-circle-linear' },
  'sheet-grid': { title: 'Excel 账单表格主体区', icon: 'solar:bill-list-linear' },
};

const TOOLBAR_GROUP_LABELS: Record<BillToolbarGroupId, string> = {
  'row-col-ops': '行列增删',
  'clipboard-ops': '复制粘贴',
  'move-ops': '行列移动',
  'view-ops': '显示与隐藏',
  'currency-ops': '货币切换',
  'col-props-ops': '列数据类型',
};

const smartLayoutCollision: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCenter(args);
};

interface SortableColLetterThProps {
  col: BillColumn;
  colId: string;
  colIndex: number;
  isSelected: boolean;
  isResizing: boolean;
  onSelectColumn: () => void;
  onStartResize: (
    colIdx: number,
    col: BillColumn,
    e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
  ) => void;
  onAutoFit: (
    colIdx: number,
    col: BillColumn,
    e: React.MouseEvent<HTMLElement>,
  ) => void;
}

const SortableColLetterTh: React.FC<SortableColLetterThProps> = ({
  col,
  colId,
  colIndex,
  isSelected,
  isResizing,
  onSelectColumn,
  onStartResize,
  onAutoFit,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: `col::${colId}` });
  const { role: _ignoredRole, ...safeAttributes } = attributes;
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <th
      ref={setNodeRef}
      style={style}
      {...safeAttributes}
      {...listeners}
      data-col-drag-handle={colIndexToLetter(colIndex)}
      onClick={onSelectColumn}
      title="按住可左右拖动移动纵列 · 拖动右边距可调整列宽"
      className={`relative border-r border-default-200 py-1 px-2 text-center font-mono text-[11px] cursor-grab active:cursor-grabbing transition-colors select-none ${
        isSelected
          ? 'bg-primary/15 text-primary font-bold'
          : 'hover:bg-default-200/70'
      }`}
    >
      <div className="inline-flex items-center justify-center gap-0.5 pointer-events-none">
        <Icon
          icon="mdi:drag-horizontal"
          width="12"
          height="12"
          className="opacity-50"
        />
        <span>{colIndexToLetter(colIndex)}</span>
      </div>
      <ColResizeHandle
        col={col}
        origColIdx={colIndex}
        isResizing={isResizing}
        onStartResize={onStartResize}
        onAutoFit={onAutoFit}
      />
    </th>
  );
};

interface SortableBillRowTrProps {
  rowId: string;
  rIdx: number;
  isRowActive: boolean;
  onSelectRow: () => void;
  onDeleteRow: () => void;
  children: React.ReactNode;
}

const SortableBillRowTr: React.FC<SortableBillRowTrProps> = ({
  rowId,
  rIdx,
  isRowActive,
  onSelectRow,
  onDeleteRow,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: `row::${rowId}` });
  const { role: _ignoredRole, ...safeAttributes } = attributes;
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
    position: isDragging ? 'relative' : undefined,
    zIndex: isDragging ? 25 : undefined,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      data-row-index={rIdx + 1}
      className={`group/row border-b border-default-100 hover:bg-default-50/50 ${
        isDragging ? 'bg-primary/5 shadow-md' : ''
      }`}
    >
      <td
        {...safeAttributes}
        {...listeners}
        data-row-drag-handle={rIdx + 1}
        onClick={onSelectRow}
        title="按住行号可上下拖动移动横行 · 点击选中整行"
        className={`sticky left-0 z-10 border-r border-default-200 px-1 py-1.5 text-center font-mono text-[11px] cursor-grab active:cursor-grabbing relative ${
          isRowActive
            ? 'bg-primary/15 text-primary font-bold'
            : 'bg-default-50 text-desc'
        }`}
      >
        <div className="inline-flex items-center justify-center gap-0.5 pr-1">
          <Icon
            icon="mdi:drag-vertical"
            width="11"
            height="11"
            className="opacity-45 group-hover/row:opacity-85 shrink-0"
          />
          <span>{rIdx + 1}</span>
        </div>
        <button
          type="button"
          aria-label={`删除第 ${rIdx + 1} 行`}
          title="删除此行"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDeleteRow();
          }}
          className="opacity-0 group-hover/row:opacity-100 absolute right-0.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded bg-danger/15 text-danger text-[10px] leading-none flex items-center justify-center hover:bg-danger hover:text-white cursor-pointer"
        >
          ×
        </button>
      </td>
      {children}
    </tr>
  );
};

export const BillsPage: React.FC = () => {
  const toast = RootStore.Get(ToastPlugin);

  // Security & E2E Bill Lock state
  const [lockEnabled, setLockEnabled] = useState(false);
  const [lockMeta, setLockMeta] = useState<VaultPublicMeta | null>(null);
  const [autoLockMinutes, setAutoLockMinutes] = useState(5);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [sessionTick, setSessionTick] = useState(0);

  const [unlockPw, setUnlockPw] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [showRecoveryReset, setShowRecoveryReset] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryNewPw, setRecoveryNewPw] = useState('');

  // Setup Lock modal state
  const [setupLockOpen, setSetupLockOpen] = useState(false);
  const [setupPw, setSetupPw] = useState('');
  const [setupConfirmPw, setSetupConfirmPw] = useState('');
  const [setupAutoLock, setSetupAutoLock] = useState('5');
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState<string | null>(
    null,
  );
  const [lockBusy, setLockBusy] = useState(false);

  // Lock Settings modal state (when lock already enabled & unlocked)
  const [lockSettingsOpen, setLockSettingsOpen] = useState(false);
  const [oldPwInput, setOldPwInput] = useState('');
  const [newPwInput, setNewPwInput] = useState('');
  const [newPwConfirm, setNewPwConfirm] = useState('');
  const [disablePwInput, setDisablePwInput] = useState('');

  // Sheets state
  const [sheets, setSheets] = useState<DecryptedBillSheet[]>([]);
  const [activeSheetId, setActiveSheetId] = useState<number | null>(null);
  const [columns, setColumns] = useState<BillColumn[]>([]);
  const [rows, setRows] = useState<BillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');

  // Grid selection & editing state
  const [activeCell, setActiveCell] = useState<CellCoord>({ r: 0, c: 0 });
  const [anchorCell, setAnchorCell] = useState<CellCoord>({ r: 0, c: 0 });
  const [editingCell, setEditingCell] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [formulaBarDraft, setFormulaBarDraft] = useState('');

  const isSelectingRef = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Quick bookkeeping form
  const [qDate, setQDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [qFlow, setQFlow] = useState('支出');
  const [qCategory, setQCategory] = useState('餐饮');
  const [qItem, setQItem] = useState('');
  const [qUnitPrice, setQUnitPrice] = useState('');
  const [qQty, setQQty] = useState('1');
  const [qNote, setQNote] = useState('');

  // Sheet & column modals
  const [createOpen, setCreateOpen] = useState(false);
  const [newSheetTitle, setNewSheetTitle] = useState('');
  const [newSheetTemplate, setNewSheetTemplate] = useState(true);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');

  const [addColOpen, setAddColOpen] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [newColType, setNewColType] = useState<BillColumnType>('currency');

  const [editingColIdx, setEditingColIdx] = useState<number | null>(null);
  const [editingColDraft, setEditingColDraft] = useState('');

  // Custom transaction flow types & bill categories management
  const [flowTypes, setFlowTypes] = useState<BillFlowTypeItem[]>(
    DEFAULT_BILL_FLOW_TYPES,
  );
  const [categories, setCategories] = useState<BillCategoryItem[]>(
    DEFAULT_BILL_CATEGORIES,
  );
  const [typeManagerOpen, setTypeManagerOpen] = useState(false);
  const [typeManagerTab, setTypeManagerTab] = useState<'flow' | 'category'>(
    'flow',
  );
  const [syncExistingRows, setSyncExistingRows] = useState(true);
  const [typeBusy, setTypeBusy] = useState(false);

  // Flow type CRUD drafts
  const [newFlowName, setNewFlowName] = useState('');
  const [newFlowEffect, setNewFlowEffect] = useState<BillFlowEffect>('outflow');
  const [newFlowColor, setNewFlowColor] = useState<BillFlowTypeColor>('violet');
  const [editingFlowId, setEditingFlowId] = useState<string | null>(null);
  const [editFlowName, setEditFlowName] = useState('');
  const [editFlowEffect, setEditFlowEffect] =
    useState<BillFlowEffect>('outflow');
  const [editFlowColor, setEditFlowColor] =
    useState<BillFlowTypeColor>('rose');

  // Category CRUD drafts
  const [newCatName, setNewCatName] = useState('');
  const [newCatFlow, setNewCatFlow] = useState('支出');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatFlow, setEditCatFlow] = useState('支出');

  // Custom currencies state
  const [currencies, setCurrencies] = useState<BillCurrencyItem[]>(
    DEFAULT_BILL_CURRENCIES,
  );
  const [currencyModalOpen, setCurrencyModalOpen] = useState(false);

  // View display limit (15 / 50 / 100 / 300 / all) & partial hide prefs
  const [viewPrefs, setViewPrefs] = useState<BillViewPrefs>(
    getDefaultBillViewPrefs,
  );

  // Draggable bills workspace layout & table width
  const [billsLayout, setBillsLayout] = useState<BillsLayoutPref>(
    getDefaultBillsLayoutPref,
  );
  const [isLayoutMode, setIsLayoutMode] = useState(false);
  const outerWorkspaceRef = useRef<HTMLDivElement | null>(null);

  // Google-Sheets-style share & pending approval counts
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareSummaries, setShareSummaries] = useState<
    Record<
      number,
      {
        isActive: boolean;
        mode: string;
        shareToken: string;
        pendingCount: number;
        hasUnsyncedUpdates: boolean;
      }
    >
  >({});

  const suppressHeaderClickRef = useRef(false);
  const layoutSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
  );
  const tableSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  useEffect(() => {
    return subscribeBillSession(() => setSessionTick((n) => n + 1));
  }, []);

  // Poll idle lock timeout & lock-on-leave if autoLockMinutes === 0
  useEffect(() => {
    const timer = setInterval(() => {
      getBillSession();
    }, 5000);
    return () => {
      clearInterval(timer);
      const sess = getBillSession();
      if (sess && sess.autoLockMinutes === 0) {
        clearBillSession();
      }
    };
  }, []);

  const session = getBillSession();

  const activeSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) ?? null,
    [sheets, activeSheetId],
  );

  const loadAll = useCallback(
    async (preferId?: number) => {
      try {
        const currSess = getBillSession();
        const [lockRes, flows, cats, curs, shareSumList, prefsRes] =
          await Promise.all([
            api.workbench.bills.lockStatus.query(),
            api.workbench.bills.listFlowTypes.query(),
            api.workbench.bills.listCategories.query(),
            api.workbench.bills.listCurrencies.query(),
            api.workbench.billShare.listShareSummaries.query(),
            api.workbench.prefs.get.query().catch(() => null),
          ]);

        if (prefsRes?.billsLayout) {
          setBillsLayout(sanitizeBillsLayoutPref(prefsRes.billsLayout));
        }

        const sumMap: Record<number, any> = {};
        if (Array.isArray(shareSumList)) {
          for (const s of shareSumList) sumMap[s.sheetId] = s;
        }
        setShareSummaries(sumMap);

        if (Array.isArray(curs) && curs.length > 0) {
          setCurrencies(curs);
        }

        setLockEnabled(Boolean(lockRes.enabled));
        setLockMeta((lockRes.meta as VaultPublicMeta | null) ?? null);
        setAutoLockMinutes(lockRes.autoLockMinutes ?? 5);
        setLockedUntil(lockRes.lockedUntil ?? null);

        const cleanFlows =
          Array.isArray(flows) && flows.length > 0
            ? flows
            : DEFAULT_BILL_FLOW_TYPES;
        setFlowTypes(cleanFlows);
        setQFlow((prev) =>
          cleanFlows.some((f) => f.name === prev) ? prev : cleanFlows[0].name,
        );

        if (Array.isArray(cats) && cats.length > 0) {
          setCategories(cats);
          setQCategory((prev) =>
            cats.some((c) => c.name === prev) ? prev : cats[0].name,
          );
        }

        if (lockRes.enabled && !currSess) {
          setSheets([]);
          setColumns([]);
          setRows([]);
          setActiveSheetId(null);
          return;
        }

        const serverList = (await api.workbench.bills.listSheets.query(
          currSess ? { clientVerifier: currSess.clientVerifier } : undefined,
        )) as ServerBillSheetItem[];

        const decList: DecryptedBillSheet[] = [];
        for (const item of serverList) {
          decList.push(
            await decryptServerSheet(
              item,
              currSess?.dekKey ?? null,
              cleanFlows,
            ),
          );
        }

        setSheets(decList);
        const target =
          (preferId ? decList.find((s) => s.id === preferId) : null) ??
          decList[0] ??
          null;
        if (target) {
          setActiveSheetId(target.id);
          setColumns(target.columns);
          setRows(target.rows);
          setViewPrefs(sanitizeBillViewPrefs(target.viewPrefs));
          setDirty(false);
          setActiveCell({
            r: 0,
            c: Math.min(6, Math.max(0, target.columns.length - 1)),
          });
          setAnchorCell({
            r: 0,
            c: Math.min(6, Math.max(0, target.columns.length - 1)),
          });
        } else {
          setActiveSheetId(null);
          setColumns([]);
          setRows([]);
        }
      } catch (err: any) {
        toast.error(err?.message || '加载账单表失败');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll, sessionTick]);

  useEffect(() => {
    const handleMouseUp = () => {
      isSelectingRef.current = false;
    };
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const activeCurrency = useMemo(
    () => resolveSheetCurrency(columns, currencies),
    [columns, currencies],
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

  const extraFlowBreakdown = useMemo(
    () =>
      Object.entries(summary.byFlowType).filter(
        ([k, v]) => k !== '支出' && k !== '收入' && v > 0,
      ),
    [summary.byFlowType],
  );

  const persistSheet = useCallback(
    async (
      sheetId: number,
      colsToSave: BillColumn[],
      rowsToSave: BillRow[],
      titleOverride?: string,
      viewPrefsOverride?: BillViewPrefs,
    ) => {
      const targetSheet = sheets.find((s) => s.id === sheetId);
      const effectiveTitle = titleOverride || targetSheet?.title || '账单表';
      const effectiveViewPrefs = sanitizeBillViewPrefs(
        viewPrefsOverride ?? viewPrefs,
      );
      setSaveState('saving');
      try {
        const currSess = getBillSession();
        if (lockEnabled) {
          if (!currSess) {
            setSaveState('error');
            toast.error('账单已锁定，请先解锁后再保存');
            return;
          }
          touchBillSession();
          const packed = await encryptSheetForServer(currSess.dekKey, {
            title: effectiveTitle,
            monthKey: targetSheet?.monthKey ?? null,
            columns: colsToSave,
            rows: rowsToSave,
            viewPrefs: effectiveViewPrefs,
          });
          const updated = (await api.workbench.bills.saveSheetData.mutate({
            id: sheetId,
            title: packed.title,
            columns: packed.columns,
            rows: packed.rows,
            viewPrefs: effectiveViewPrefs,
            clientVerifier: currSess.clientVerifier,
          })) as ServerBillSheetItem;
          // If shared while encrypted, sync owner updates to active collaborative share
          if (shareSummaries[sheetId]?.isActive) {
            const resolved = resolveSheetCurrency(colsToSave, currencies);
            await api.workbench.billShare.syncOwnerToShare.mutate({
              sheetId,
              title: effectiveTitle,
              columns: colsToSave,
              rows: rowsToSave,
              viewPrefs: effectiveViewPrefs,
              currencyCode: resolved.code,
            });
          }
          const nextDec: DecryptedBillSheet = {
            id: updated.id,
            title: effectiveTitle,
            monthKey: targetSheet?.monthKey ?? null,
            columns: colsToSave,
            rows: rowsToSave,
            viewPrefs: effectiveViewPrefs,
            sortOrder: updated.sortOrder,
            updatedAt: updated.updatedAt,
            summary: computeBillSummary(
              colsToSave,
              rowsToSave,
              undefined,
              flowTypes,
            ),
          };
          setSheets((prev) =>
            prev.map((s) => (s.id === sheetId ? nextDec : s)),
          );
        } else {
          const updated = (await api.workbench.bills.saveSheetData.mutate({
            id: sheetId,
            ...(titleOverride ? { title: titleOverride } : {}),
            columns: colsToSave,
            rows: rowsToSave,
            viewPrefs: effectiveViewPrefs,
          })) as ServerBillSheetItem;
          const dec = await decryptServerSheet(updated, null, flowTypes);
          setSheets((prev) => prev.map((s) => (s.id === sheetId ? dec : s)));
        }
        setDirty(false);
        setSaveState('saved');
      } catch (err: any) {
        setSaveState('error');
        toast.error(err?.message || '保存失败');
      }
    },
    [sheets, lockEnabled, flowTypes, viewPrefs, shareSummaries, currencies, toast],
  );

  // Debounced auto-save
  useEffect(() => {
    if (!dirty || !activeSheetId || (lockEnabled && !session)) return;
    const timer = setTimeout(() => {
      persistSheet(activeSheetId, columns, rows);
    }, 750);
    return () => clearTimeout(timer);
  }, [dirty, activeSheetId, columns, rows, lockEnabled, session, persistSheet]);

  // Ctrl+S / Cmd+S immediate save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeSheetId && (!lockEnabled || getBillSession())) {
          persistSheet(activeSheetId, columns, rows);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSheetId, columns, rows, lockEnabled, persistSheet]);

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
    if (rows.length === 0 || columns.length === 0) {
      return {
        label: 'A1',
        cellCount: 0,
        numericCount: 0,
        sum: 0,
        avg: 0,
        min: 0,
        max: 0,
      };
    }
    const { minR, maxR, minC, maxC } = selectionBounds;
    const startLabel = `${colIndexToLetter(minC)}${minR + 1}`;
    const endLabel = `${colIndexToLetter(maxC)}${maxR + 1}`;
    const label =
      startLabel === endLabel ? startLabel : `${startLabel}:${endLabel}`;
    let cellCount = 0;
    const nums: number[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        cellCount++;
        const cellEval = evaluated.matrix[r]?.[c];
        if (cellEval && !cellEval.error && cellEval.numValue !== null) {
          nums.push(cellEval.numValue);
        }
      }
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      label,
      cellCount,
      numericCount: nums.length,
      sum,
      avg: nums.length > 0 ? sum / nums.length : 0,
      min: nums.length > 0 ? Math.min(...nums) : 0,
      max: nums.length > 0 ? Math.max(...nums) : 0,
    };
  }, [selectionBounds, evaluated.matrix, rows.length, columns.length]);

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
    currentSheetId: activeSheetId ? String(activeSheetId) : null,
    canEdit: !lockEnabled || Boolean(session),
    editingCell,
    isDisabled:
      loading ||
      (lockEnabled && !session) ||
      setupLockOpen ||
      lockSettingsOpen ||
      createOpen ||
      renameOpen ||
      addColOpen ||
      typeManagerOpen ||
      currencyModalOpen ||
      shareModalOpen ||
      editingColIdx !== null,
    maskHiddenCellsOnCopy: false,
    skipMaskedTargetsOnPaste: false,
    onUserActivity: touchBillSession,
    onSelectAll: () => {
      if (rows.length === 0 || columns.length === 0) return;
      setAnchorCell({ r: 0, c: 0 });
      setActiveCell({
        r: Math.max(0, rows.length - 1),
        c: Math.max(0, columns.length - 1),
      });
    },
    onCommitPaste: (result, isCut, sourceBuffer) => {
      touchBillSession();
      setRows(result.rows);
      setDirty(true);
      setSaveState('idle');
      setAnchorCell({
        r: result.newSelection.minR,
        c: result.newSelection.minC,
      });
      setActiveCell({
        r: result.newSelection.maxR,
        c: result.newSelection.maxC,
      });

      // Handle cross-sheet cut cleanup if cut source belongs to another sheet
      if (
        isCut &&
        !result.clearedSourceInSameSheet &&
        sourceBuffer?.sourceSheetId &&
        sourceBuffer.sourceSheetId !== (activeSheetId ? String(activeSheetId) : null)
      ) {
        const srcId = Number(sourceBuffer.sourceSheetId);
        const srcSheet = sheets.find((s) => s.id === srcId);
        if (srcSheet) {
          const clearedRows = srcSheet.rows.map((r) => ({
            ...r,
            cells: { ...r.cells },
          }));
          for (const pRow of sourceBuffer.rows) {
            for (const srcCell of pRow) {
              const targetRow = clearedRows[srcCell.sourceR];
              const targetCol = srcSheet.columns[srcCell.sourceC];
              if (targetRow && targetCol) {
                targetRow.cells[targetCol.key] = '';
              }
            }
          }
          void persistSheet(
            srcId,
            srcSheet.columns,
            clearedRows,
            srcSheet.title,
            srcSheet.viewPrefs,
          );
        }
      }
    },
  });

  const updateBillsLayout = useCallback(
    (updater: (prev: BillsLayoutPref) => BillsLayoutPref) => {
      setBillsLayout((prev) => {
        const next = updater(prev);
        api.workbench.prefs.saveBillsLayout.mutate(next).catch(() => {
          toast.error('保存账单版面布局失败');
        });
        return next;
      });
    },
    [toast],
  );

  const persistBillsLayout = useCallback(
    (nextLayout: BillsLayoutPref) => {
      updateBillsLayout(() => nextLayout);
    },
    [updateBillsLayout],
  );

  const handleCommitColumnWidth = useCallback(
    (colIdx: number, widthPx: number) => {
      touchBillSession();
      setColumns((prev) =>
        prev.map((col, idx) =>
          idx === colIdx ? { ...col, width: clampBillColumnWidth(widthPx) } : col,
        ),
      );
      setDirty(true);
      setSaveState('idle');
    },
    [],
  );

  const {
    resizingCol,
    getColumnWidth,
    startColumnResize,
    autoFitColumn,
  } = useBillColumnResize({
    columns,
    rows,
    evaluated,
    onCommitColumnWidth: handleCommitColumnWidth,
  });

  const {
    isDraggingWidth: isDraggingTableWidth,
    liveTableWidthPx,
    startTableWidthResize,
  } = useBillTableWidthResize({
    containerRef: outerWorkspaceRef,
    onCommitTableWidth: (nextPx) => {
      updateBillsLayout((prev) => ({
        ...prev,
        tableWidthPx: nextPx,
      }));
    },
  });

  // --- Password Lock Actions ---
  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockMeta || !unlockPw) {
      setUnlockError('请输入账单密码');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const creds = await deriveUnlockCredentials(unlockPw, lockMeta);
      const res = await api.workbench.bills.unlock.mutate({
        clientVerifier: creds.clientVerifier,
      });
      setBillSession({
        dekKey: creds.dekKey,
        clientVerifier: creds.clientVerifier,
        autoLockMinutes: res.autoLockMinutes ?? 5,
      });
      setUnlockPw('');
      toast.success('账单密码器已解锁');
      await loadAll();
    } catch (err: any) {
      const msg = String(err?.message || '');
      setUnlockError(
        msg.includes('主密码') ? '账单密码错误，无法解密账单密钥' : msg || '账单密码错误',
      );
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleRecoveryResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockMeta) return;
    if (recoveryNewPw.length < 8) {
      toast.error('新账单密码至少需要 8 个字符');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const resReset = await resetMasterWithRecoveryKey(
        recoveryInput,
        recoveryNewPw,
        lockMeta,
      );
      await api.workbench.bills.resetLockWithRecovery.mutate({
        newVerifier: resReset.newMasterClientVerifier,
        newMasterSalt: resReset.newMasterSalt,
        newWrappedDekByMaster: resReset.newWrappedDekByMaster,
      });
      setBillSession({
        dekKey: resReset.dekKey,
        clientVerifier: resReset.newMasterClientVerifier,
        autoLockMinutes,
      });
      setRecoveryInput('');
      setRecoveryNewPw('');
      setShowRecoveryReset(false);
      toast.success('已通过恢复密钥重置账单密码并解锁');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || '恢复密钥无效或重置失败');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleEnableBillLock = async () => {
    if (setupPw.length < 8) {
      toast.error('请设置至少 8 位的账单密码');
      return;
    }
    if (setupPw !== setupConfirmPw) {
      toast.error('两次输入的密码不一致');
      return;
    }
    if (dirty && activeSheetId) {
      await persistSheet(activeSheetId, columns, rows);
    }
    setLockBusy(true);
    try {
      const bundle = await createVaultBundle(setupPw);
      const latestSheets = sheets.map((s) =>
        s.id === activeSheetId ? { ...s, columns, rows } : s,
      );
      const encryptedSheets = await Promise.all(
        latestSheets.map(async (s) => {
          const packed = await encryptSheetForServer(bundle.dekKey, {
            title: s.title,
            monthKey: s.monthKey,
            columns: s.columns,
            rows: s.rows,
          });
          return {
            id: s.id,
            title: packed.title,
            columns: packed.columns,
            rows: packed.rows,
          };
        }),
      );
      const mins = Number(setupAutoLock) || 0;
      await api.workbench.bills.enableLock.mutate({
        kdfParams: bundle.serverPayload.kdfParams,
        masterSalt: bundle.serverPayload.masterSalt,
        wrappedDekByMaster: bundle.serverPayload.wrappedDekByMaster,
        recoverySalt: bundle.serverPayload.recoverySalt,
        wrappedDekByRecovery: bundle.serverPayload.wrappedDekByRecovery,
        masterClientVerifier: bundle.serverPayload.masterClientVerifier,
        autoLockMinutes: mins,
        encryptedSheets,
      });

      setBillSession({
        dekKey: bundle.dekKey,
        clientVerifier: bundle.serverPayload.masterClientVerifier,
        autoLockMinutes: mins,
      });
      setGeneratedRecoveryKey(bundle.recoveryKeyFormatted);
      setSetupPw('');
      setSetupConfirmPw('');
      toast.success('账单密码器已开启，所有账单已采用端到端加密保护');
      await loadAll(activeSheetId ?? undefined);
    } catch (err: any) {
      toast.error(err?.message || '开启密码器失败');
    } finally {
      setLockBusy(false);
    }
  };

  const handleChangeLockAutoMinutes = async (val: string) => {
    const sess = getBillSession();
    if (!sess) return;
    const mins = Number(val);
    try {
      await api.workbench.bills.setAutoLockMinutes.mutate({
        clientVerifier: sess.clientVerifier,
        autoLockMinutes: mins,
      });
      setAutoLockMinutes(mins);
      updateBillSessionAutoLock(mins);
      toast.success('已更新自动锁定时间');
    } catch (err: any) {
      toast.error(err?.message || '更新失败');
    }
  };

  const handleChangeBillPassword = async () => {
    if (!lockMeta) return;
    if (!oldPwInput || newPwInput.length < 8) {
      toast.error('请填写旧密码且新密码不少于 8 位');
      return;
    }
    if (newPwInput !== newPwConfirm) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setLockBusy(true);
    try {
      const changed = await changeMasterPasswordWithOld(
        oldPwInput,
        newPwInput,
        lockMeta,
      );
      await api.workbench.bills.changeLockPassword.mutate({
        oldVerifier: changed.oldMasterClientVerifier,
        newVerifier: changed.newMasterClientVerifier,
        newMasterSalt: changed.newMasterSalt,
        newWrappedDekByMaster: changed.newWrappedDekByMaster,
      });
      setBillSession({
        dekKey: changed.dekKey,
        clientVerifier: changed.newMasterClientVerifier,
        autoLockMinutes,
      });
      setOldPwInput('');
      setNewPwInput('');
      setNewPwConfirm('');
      toast.success('账单密码已修改');
      await loadAll(activeSheetId ?? undefined);
    } catch (err: any) {
      toast.error(err?.message || '修改密码失败，请确认旧密码正确');
    } finally {
      setLockBusy(false);
    }
  };

  const handleDisableBillLock = async () => {
    if (!lockMeta || !disablePwInput) {
      toast.error('请输入当前账单密码确认关闭密码器');
      return;
    }
    if (dirty && activeSheetId) {
      await persistSheet(activeSheetId, columns, rows);
    }
    setLockBusy(true);
    try {
      const creds = await deriveUnlockCredentials(disablePwInput, lockMeta);
      const latest = sheets.map((s) =>
        s.id === activeSheetId ? { ...s, columns, rows } : s,
      );
      await api.workbench.bills.disableLock.mutate({
        clientVerifier: creds.clientVerifier,
        decryptedSheets: latest.map((s) => ({
          id: s.id,
          title: s.title,
          monthKey: s.monthKey,
          columns: s.columns,
          rows: s.rows,
        })),
      });
      clearBillSession();
      setDisablePwInput('');
      setLockSettingsOpen(false);
      toast.success('已关闭账单密码器并解密还原账单');
      await loadAll(activeSheetId ?? undefined);
    } catch (err: any) {
      toast.error(err?.message || '密码验证失败，无法关闭密码器');
    } finally {
      setLockBusy(false);
    }
  };

  // --- Sheet & Cell Operations ---
  const updateCellRawValue = useCallback(
    (r: number, c: number, value: string) => {
      const col = columns[c];
      const row = rows[r];
      if (!col || !row) return;
      touchBillSession();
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
      setDirty(true);
      setSaveState('idle');
    },
    [columns, rows],
  );

  const startEditingCell = (r: number, c: number, initialValue?: string) => {
    const col = columns[c];
    const row = rows[r];
    if (!col || !row) return;
    touchBillSession();
    const raw = row.cells?.[col.key];
    const str = raw === null || raw === undefined ? '' : String(raw);
    setEditingCell({ r, c });
    setEditDraft(initialValue !== undefined ? initialValue : str);
  };

  const commitInlineEdit = (moveDown = false) => {
    if (!editingCell) return;
    const { r, c } = editingCell;
    updateCellRawValue(r, c, editDraft);
    setEditingCell(null);
    if (moveDown && r + 1 < rows.length) {
      const next = { r: r + 1, c };
      setActiveCell(next);
      setAnchorCell(next);
    }
  };

  const handleSelectSheet = async (sheet: DecryptedBillSheet) => {
    if (sheet.id === activeSheetId) return;
    if (dirty && activeSheetId) {
      await persistSheet(activeSheetId, columns, rows);
    }
    setActiveSheetId(sheet.id);
    setColumns(sheet.columns);
    setRows(sheet.rows);
    setViewPrefs(sanitizeBillViewPrefs(sheet.viewPrefs));
    setDirty(false);
    setEditingCell(null);
    setActiveCell({
      r: 0,
      c: Math.min(6, Math.max(0, sheet.columns.length - 1)),
    });
    setAnchorCell({
      r: 0,
      c: Math.min(6, Math.max(0, sheet.columns.length - 1)),
    });
  };

  const handleCreateSheet = async () => {
    const title = newSheetTitle.trim();
    if (!title) {
      toast.error('请输入账单名称');
      return;
    }
    if (dirty && activeSheetId) {
      await persistSheet(activeSheetId, columns, rows);
    }
    try {
      const currSess = getBillSession();
      if (lockEnabled) {
        if (!currSess) {
          toast.error('账单已锁定，请先解锁');
          return;
        }
        const starter = createStarterBillSheetData();
        const cols = starter.columns;
        const nextRows = newSheetTemplate
          ? starter.rows
          : Array.from({ length: 5 }, (_, idx) => ({
              id: `row_${Date.now()}_${idx}`,
              cells: Object.fromEntries(cols.map((c) => [c.key, ''])),
            }));
        const packed = await encryptSheetForServer(currSess.dekKey, {
          title,
          monthKey: starter.monthKey,
          columns: cols,
          rows: nextRows,
        });
        const created = (await api.workbench.bills.createSheet.mutate({
          title: packed.title,
          fromTemplate: false,
          columns: packed.columns,
          rows: packed.rows,
          clientVerifier: currSess.clientVerifier,
        })) as ServerBillSheetItem;
        const dec: DecryptedBillSheet = {
          id: created.id,
          title,
          monthKey: starter.monthKey,
          columns: cols,
          rows: nextRows,
          sortOrder: created.sortOrder,
          updatedAt: created.updatedAt,
          summary: computeBillSummary(cols, nextRows, undefined, flowTypes),
        };
        setSheets((prev) => [...prev, dec]);
        setActiveSheetId(dec.id);
        setColumns(dec.columns);
        setRows(dec.rows);
      } else {
        const created = (await api.workbench.bills.createSheet.mutate({
          title,
          fromTemplate: newSheetTemplate,
        })) as ServerBillSheetItem;
        const dec = await decryptServerSheet(created, null, flowTypes);
        setSheets((prev) => [...prev, dec]);
        setActiveSheetId(dec.id);
        setColumns(dec.columns);
        setRows(dec.rows);
      }
      setDirty(false);
      setCreateOpen(false);
      setNewSheetTitle('');
      toast.success('账单表已创建');
    } catch (err: any) {
      toast.error(err?.message || '创建失败');
    }
  };

  const handleRenameSheet = async () => {
    if (!activeSheet) return;
    const title = renameTitle.trim();
    if (!title) {
      toast.error('账单名称不能为空');
      return;
    }
    try {
      if (lockEnabled) {
        await persistSheet(activeSheet.id, columns, rows, title);
      } else {
        const updated = (await api.workbench.bills.renameSheet.mutate({
          id: activeSheet.id,
          title,
        })) as ServerBillSheetItem;
        const dec = await decryptServerSheet(updated, null, flowTypes);
        setSheets((prev) => prev.map((s) => (s.id === dec.id ? dec : s)));
      }
      setRenameOpen(false);
      toast.success('重命名成功');
    } catch (err: any) {
      toast.error(err?.message || '重命名失败');
    }
  };

  const handleDeleteSheet = async () => {
    if (!activeSheet || sheets.length <= 1) {
      toast.error('至少保留一个账单表');
      return;
    }
    try {
      const currSess = getBillSession();
      await api.workbench.bills.deleteSheet.mutate({
        id: activeSheet.id,
        ...(lockEnabled && currSess
          ? { clientVerifier: currSess.clientVerifier }
          : {}),
      });
      const remaining = sheets.filter((s) => s.id !== activeSheet.id);
      setSheets(remaining);
      const next = remaining[0];
      if (next) {
        setActiveSheetId(next.id);
        setColumns(next.columns);
        setRows(next.rows);
        setDirty(false);
      }
      toast.success('已删除账单表');
    } catch (err: any) {
      toast.error(err?.message || '删除失败');
    }
  };

  const handleQuickBookkeep = (e: React.FormEvent) => {
    e.preventDefault();
    touchBillSession();
    const item = qItem.trim();
    const price = Number(qUnitPrice);
    const qty = Math.max(1, Number(qQty) || 1);
    if (!item) {
      toast.error('请输入消费或交易项目说明');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      toast.error('请输入有效的单价或金额');
      return;
    }

    const unitColIdx = columns.findIndex(
      (c) => c.key === 'unitPrice' || c.title === '单价',
    );
    const qtyColIdx = columns.findIndex(
      (c) => c.key === 'qty' || c.title === '数量',
    );
    const amountColIdx = columns.findIndex(
      (c) => c.key === 'amount' || c.type === 'currency',
    );

    const amountFormula =
      unitColIdx >= 0 && qtyColIdx >= 0
        ? `=${colIndexToLetter(unitColIdx)}{ROW}*${colIndexToLetter(qtyColIdx)}{ROW}`
        : String(price * qty);

    const newRow: BillRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cells: Object.fromEntries(
        columns.map((col) => {
          if (col.key === 'date' || col.type === 'date') return [col.key, qDate];
          if (col.key === 'flow' || col.type === 'flow') return [col.key, qFlow];
          if (col.key === 'category' || col.type === 'category')
            return [col.key, qCategory];
          if (col.key === 'item') return [col.key, item];
          if (col.key === 'unitPrice') return [col.key, String(price)];
          if (col.key === 'qty') return [col.key, String(qty)];
          if (col.key === 'amount') return [col.key, amountFormula];
          if (col.key === 'note') return [col.key, qNote.trim()];
          return [col.key, ''];
        }),
      ),
    };

    const nextRows = insertBillRowSmart(columns, rows, newRow);
    setRows(nextRows);
    setDirty(true);
    setQItem('');
    setQUnitPrice('');
    setQQty('1');
    setQNote('');
    if (amountColIdx >= 0) {
      const insertedIdx = Math.max(
        0,
        nextRows.findIndex((r) => r.id === newRow.id),
      );
      setActiveCell({ r: insertedIdx, c: amountColIdx });
      setAnchorCell({ r: insertedIdx, c: amountColIdx });
    }
    toast.success(`已记入「${qFlow}」账单并更新汇总公式`);
  };

  const handleAddRow = (smartAboveSummary = false) => {
    touchBillSession();
    const newRow: BillRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cells: Object.fromEntries(
        columns.map((col) => {
          if (col.key === 'date' || col.type === 'date')
            return [col.key, new Date().toISOString().slice(0, 10)];
          return [col.key, ''];
        }),
      ),
    };
    setRows((prev) =>
      smartAboveSummary ? insertBillRowSmart(columns, prev, newRow) : [...prev, newRow],
    );
    setDirty(true);
  };

  const handleAppendSummaryRow = () => {
    touchBillSession();
    const firstNonNumericIdx = Math.max(0, rows.length);
    const row1 = firstNonNumericIdx + 1;
    const prevEnd = Math.max(1, firstNonNumericIdx);
    const newCells: Record<string, string> = {};
    columns.forEach((col, cIdx) => {
      const colLet = colIndexToLetter(cIdx);
      if (col.key === 'flow' || col.type === 'flow') {
        newCells[col.key] = '统计';
      } else if (col.key === 'category' || col.type === 'category') {
        newCells[col.key] = '公式';
      } else if (col.key === 'item') {
        newCells[col.key] = `小计 (${prevEnd}行)`;
      } else if (col.type === 'currency' || col.type === 'number') {
        newCells[col.key] = `=SUM(${colLet}1:${colLet}${prevEnd})`;
      } else {
        newCells[col.key] = '';
      }
    });
    const nextRow: BillRow = {
      id: `sum_${Date.now()}`,
      cells: newCells,
    };
    setRows((prev) => [...prev, nextRow]);
    setDirty(true);
    setActiveCell({
      r: row1 - 1,
      c: Math.max(
        0,
        columns.findIndex((c) => c.type === 'currency'),
      ),
    });
    toast.success('已添加 SUM 求和汇总行');
  };

  const handleDeleteRow = (rowIndex: number) => {
    touchBillSession();
    if (rows.length <= 1) {
      setRows([
        {
          id: `row_${Date.now()}`,
          cells: Object.fromEntries(columns.map((c) => [c.key, ''])),
        },
      ]);
    } else {
      setRows((prev) => prev.filter((_, idx) => idx !== rowIndex));
      setActiveCell((prev) => ({
        r: Math.min(Math.max(0, prev.r), rows.length - 2),
        c: prev.c,
      }));
    }
    setEditingCell(null);
    setDirty(true);
  };

  const handleAddColumn = () => {
    touchBillSession();
    const title =
      newColTitle.trim() || `新列 ${colIndexToLetter(columns.length)}`;
    const key = `col_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const nextCol: BillColumn = {
      id: key,
      key,
      title,
      type: newColType,
      width: newColType === 'text' ? 140 : 100,
    };
    setColumns((prev) => [...prev, nextCol]);
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        cells: { ...row.cells, [key]: '' },
      })),
    );
    setDirty(true);
    setAddColOpen(false);
    setNewColTitle('');
  };

  const handleDeleteActiveColumn = () => {
    if (columns.length <= 1) {
      toast.error('至少需要保留一列');
      return;
    }
    const targetCol = columns[activeCell.c];
    if (!targetCol) return;
    setColumns((prev) => prev.filter((_, idx) => idx !== activeCell.c));
    setRows((prev) =>
      prev.map((row) => {
        const nextCells = { ...row.cells };
        delete nextCells[targetCol.key];
        return { ...row, cells: nextCells };
      }),
    );
    setActiveCell((prev) => ({ r: prev.r, c: Math.max(0, prev.c - 1) }));
    setAnchorCell((prev) => ({ r: prev.r, c: Math.max(0, prev.c - 1) }));
    setDirty(true);
  };

  const handleChangeActiveColType = (nextType: BillColumnType) => {
    const colIdx = activeCell.c;
    setColumns((prev) =>
      prev.map((col, idx) =>
        idx === colIdx ? { ...col, type: nextType } : col,
      ),
    );
    setDirty(true);
  };

  const handleCommitColTitle = () => {
    if (editingColIdx === null) return;
    const clean = editingColDraft.trim();
    if (clean) {
      setColumns((prev) =>
        prev.map((col, idx) =>
          idx === editingColIdx ? { ...col, title: clean } : col,
        ),
      );
      setDirty(true);
    }
    setEditingColIdx(null);
  };

  const handleSelectSheetCurrency = (cur: BillCurrencyItem) => {
    touchBillSession();
    setColumns((prev) =>
      prev.map((col) =>
        col.type === 'currency' || col.key === 'amount'
          ? { ...col, currencyCode: cur.code }
          : col,
      ),
    );
    setDirty(true);
    toast.success(`已将当前账单切换为「${cur.name} (${cur.symbol})」`);
  };

  const handleMoveColumn = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= columns.length ||
      toIdx >= columns.length
    ) {
      return;
    }
    touchBillSession();
    const res = reorderBillColumnsWithFormulas(columns, rows, fromIdx, toIdx);
    setColumns(res.columns);
    setRows(res.rows);
    if (activeCell.c === fromIdx) {
      setActiveCell((p) => ({ ...p, c: toIdx }));
      setAnchorCell((p) => ({ ...p, c: toIdx }));
    }
    setEditingCell(null);
    setDirty(true);
    toast.success('已移动纵列并自动重映射公式引用');
  };

  const handleMoveRow = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= rows.length ||
      toIdx >= rows.length
    ) {
      return;
    }
    touchBillSession();
    const nextRows = reorderBillRowsWithFormulas(rows, fromIdx, toIdx);
    setRows(nextRows);
    if (activeCell.r === fromIdx) {
      setActiveCell((p) => ({ ...p, r: toIdx }));
      setAnchorCell((p) => ({ ...p, r: toIdx }));
    }
    setEditingCell(null);
    setDirty(true);
    toast.success('已移动横行并自动更新引用公式');
  };

  const handleTableDragStart = () => {
    suppressHeaderClickRef.current = true;
  };

  const handleTableDragEnd = (event: DragEndEvent) => {
    setTimeout(() => {
      suppressHeaderClickRef.current = false;
    }, 150);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith('col::') && overId.startsWith('col::')) {
      const aKey = activeId.slice(5);
      const oKey = overId.slice(5);
      const fromIdx = columns.findIndex((c) => c.id === aKey);
      const toIdx = columns.findIndex((c) => c.id === oKey);
      handleMoveColumn(fromIdx, toIdx);
    } else if (activeId.startsWith('row::') && overId.startsWith('row::')) {
      const aKey = activeId.slice(5);
      const oKey = overId.slice(5);
      const fromIdx = rows.findIndex((r) => r.id === aKey);
      const toIdx = rows.findIndex((r) => r.id === oKey);
      handleMoveRow(fromIdx, toIdx);
    }
  };

  // --- Draggable Sections, Toolbar Feature Groups, Grid Bars & Width Controls ---
  const handleBillSectionDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    updateBillsLayout((prev) => {
      const visible = prev.sectionOrder.filter(
        (id) => !prev.hiddenSections.includes(id),
      );
      const lockedSet = new Set(prev.lockedSections);
      const reorderedVisible = moveUnlockedItems(
        visible,
        (x) => x,
        String(active.id),
        String(over.id),
        lockedSet,
      );
      if (reorderedVisible.every((id, idx) => id === visible[idx])) {
        return prev;
      }
      const hidden = prev.sectionOrder.filter((id) =>
        prev.hiddenSections.includes(id),
      );
      return {
        ...prev,
        sectionOrder: [...reorderedVisible, ...hidden],
      };
    });
  };

  const handleToolbarGroupDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    updateBillsLayout((prev) => {
      const nextOrder = moveUnlockedItems(
        prev.toolbarGroupOrder,
        (x) => x,
        String(active.id),
        String(over.id),
        new Set(prev.lockedToolbarGroups),
      );
      if (nextOrder.every((id, idx) => id === prev.toolbarGroupOrder[idx])) {
        return prev;
      }
      return {
        ...prev,
        toolbarGroupOrder: nextOrder,
      };
    });
  };

  const handleGridElementDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    updateBillsLayout((prev) => {
      const nextOrder = moveUnlockedItems(
        prev.gridElementOrder,
        (x) => x,
        String(active.id),
        String(over.id),
        new Set(prev.lockedGridElements),
      );
      if (nextOrder.every((id, idx) => id === prev.gridElementOrder[idx])) {
        return prev;
      }
      return {
        ...prev,
        gridElementOrder: nextOrder,
      };
    });
  };

  const handleToggleBillSectionLock = (id: BillSectionId) => {
    updateBillsLayout((prev) => ({
      ...prev,
      lockedSections: toggleIdInList(prev.lockedSections, id),
    }));
  };

  const handleToggleToolbarGroupLock = (id: BillToolbarGroupId) => {
    updateBillsLayout((prev) => ({
      ...prev,
      lockedToolbarGroups: toggleIdInList(prev.lockedToolbarGroups, id),
    }));
  };

  const handleToggleGridElementLock = (id: BillGridElementId) => {
    updateBillsLayout((prev) => ({
      ...prev,
      lockedGridElements: toggleIdInList(prev.lockedGridElements, id),
    }));
  };

  const handleToggleBillSectionVisible = (id: BillSectionId, show: boolean) => {
    if (id !== 'kpi-cards' && id !== 'quick-entry') return;
    updateBillsLayout((prev) => ({
      ...prev,
      hiddenSections: show
        ? prev.hiddenSections.filter((x) => x !== id)
        : Array.from(new Set([...prev.hiddenSections, id])),
    }));
  };

  const handleSetTableWidthPreset = (widthPx: number | null) => {
    updateBillsLayout((prev) => ({
      ...prev,
      tableWidthPx: widthPx,
    }));
  };

  const handleResetBillsLayout = async () => {
    const defaults = getDefaultBillsLayoutPref();
    setBillsLayout(defaults);
    try {
      await api.workbench.prefs.resetBillsLayout.mutate();
      toast.success('已恢复账单默认布局与宽度');
    } catch {
      toast.error('恢复默认布局失败');
    }
  };

  // --- Display Limit & Partial Hide Actions ---
  const handleSetRowLimit = (limit: BillRowDisplayLimit) => {
    const nextPrefs: BillViewPrefs = { ...viewPrefs, rowLimit: limit };
    setViewPrefs(nextPrefs);
    setDirty(true);
  };

  const handleHideSelectedRows = () => {
    const { minR, maxR } = selectionBounds;
    const idsToHide = rows
      .slice(minR, maxR + 1)
      .map((r) => r.id);
    if (idsToHide.length === 0) return;
    const unhiddenRemaining = rows.filter(
      (r) =>
        !viewPrefs.hiddenRowIds.includes(r.id) && !idsToHide.includes(r.id),
    ).length;
    if (unhiddenRemaining === 0) {
      toast.error('至少保留一行可见数据');
      return;
    }
    const nextPrefs: BillViewPrefs = {
      ...viewPrefs,
      hiddenRowIds: Array.from(new Set([...viewPrefs.hiddenRowIds, ...idsToHide])),
    };
    setViewPrefs(nextPrefs);
    setDirty(true);
    toast.success(`已隐藏选中的 ${idsToHide.length} 行（仍参与公式运算）`);
  };

  const handleHideSelectedCols = () => {
    const { minC, maxC } = selectionBounds;
    const idsToHide = columns
      .slice(minC, maxC + 1)
      .map((c) => c.id);
    if (idsToHide.length === 0) return;
    const visibleAfter = columns.filter(
      (c) =>
        !viewPrefs.hiddenColIds.includes(c.id) && !idsToHide.includes(c.id),
    ).length;
    if (visibleAfter === 0) {
      toast.error('至少需要保留一列可见');
      return;
    }
    const nextPrefs: BillViewPrefs = {
      ...viewPrefs,
      hiddenColIds: Array.from(new Set([...viewPrefs.hiddenColIds, ...idsToHide])),
    };
    setViewPrefs(nextPrefs);
    setDirty(true);
    toast.success(`已隐藏选中的 ${idsToHide.length} 列`);
  };

  const handleHideSelectedCells = () => {
    const { minR, maxR, minC, maxC } = selectionBounds;
    const keys: string[] = [];
    for (let r = minR; r <= maxR; r++) {
      const row = rows[r];
      if (!row) continue;
      for (let c = minC; c <= maxC; c++) {
        const col = columns[c];
        if (!col) continue;
        keys.push(makeHiddenCellKey(row.id, col.key));
      }
    }
    if (keys.length === 0) return;
    const nextPrefs: BillViewPrefs = {
      ...viewPrefs,
      hiddenCellKeys: Array.from(
        new Set([...viewPrefs.hiddenCellKeys, ...keys]),
      ),
    };
    setViewPrefs(nextPrefs);
    setDirty(true);
    toast.success(`已遮罩隐藏选中的 ${keys.length} 个单元格内容`);
  };

  const handleRestoreAllHidden = () => {
    const nextPrefs: BillViewPrefs = {
      ...viewPrefs,
      hiddenRowIds: [],
      hiddenColIds: [],
      hiddenCellKeys: [],
    };
    setViewPrefs(nextPrefs);
    setDirty(true);
    toast.success('已恢复显示全部隐藏的行列与单元格');
  };

  const handleRefreshShareSummaries = useCallback(async () => {
    try {
      const list = await api.workbench.billShare.listShareSummaries.query();
      const map: Record<number, any> = {};
      for (const s of list) map[s.sheetId] = s;
      setShareSummaries(map);
    } catch {
      // Ignore refresh failure
    }
  }, []);

  const handleApprovedSnapshotApply = async (
    snapshot: ApprovedSnapshotPayload,
  ) => {
    if (snapshot.sheetId === activeSheetId) {
      setColumns(snapshot.columns);
      setRows(snapshot.rows);
      await persistSheet(
        snapshot.sheetId,
        snapshot.columns,
        snapshot.rows,
        snapshot.title,
        snapshot.viewPrefs,
      );
    } else {
      await loadAll(activeSheetId ?? undefined);
    }
    await handleRefreshShareSummaries();
  };

  const handlePullShareUpdates = async (sheetId: number) => {
    try {
      const pulled = await api.workbench.billShare.pullShareSnapshot.mutate({
        sheetId,
      });
      if (sheetId === activeSheetId) {
        setColumns(pulled.columns);
        setRows(pulled.rows);
        setViewPrefs(pulled.viewPrefs);
      }
      await persistSheet(
        sheetId,
        pulled.columns,
        pulled.rows,
        pulled.title,
        pulled.viewPrefs,
      );
      await handleRefreshShareSummaries();
      toast.success('已从协作共享版同步最新数据并加密保存');
    } catch (err: any) {
      toast.error(err?.message || '同步失败');
    }
  };

  const handleTableDragCancel = () => {
    setTimeout(() => {
      suppressHeaderClickRef.current = false;
    }, 150);
  };

  const handleInsertFormulaPreset = (fnName: 'SUM' | 'AVERAGE' | 'SUMIF') => {
    const hasMultiRange =
      selectionBounds.maxR > selectionBounds.minR ||
      selectionBounds.maxC > selectionBounds.minC;
    const rangeStr = `${colIndexToLetter(selectionBounds.minC)}${selectionBounds.minR + 1}:${colIndexToLetter(selectionBounds.maxC)}${selectionBounds.maxR + 1}`;
    let expr = `=${fnName}(${hasMultiRange ? rangeStr : 'G1:G5'})`;
    if (fnName === 'SUMIF') {
      const endRow = Math.max(5, rows.length);
      expr = `=SUMIF(B1:B${endRow},"${qFlow}",G1:G${endRow})`;
    }
    updateCellRawValue(activeCell.r, activeCell.c, expr);
    setFormulaBarDraft(expr);
  };

  const handleExportCsv = () => {
    const csv = exportSheetToCsv(columns, rows, evaluated);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSheet?.title || '账单'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出兼容 Excel 的 CSV 文件');
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsvToSheet(text);
      if (parsed.rows.length === 0) {
        toast.error('CSV 文件为空或格式无法识别');
        return;
      }
      const importTitle = file.name.replace(/\.csv$/i, '') || '导入账单';
      const currSess = getBillSession();
      if (lockEnabled) {
        if (!currSess) {
          toast.error('账单已锁定，请先解锁');
          return;
        }
        const packed = await encryptSheetForServer(currSess.dekKey, {
          title: importTitle,
          monthKey: null,
          columns: parsed.columns,
          rows: parsed.rows,
        });
        const created = (await api.workbench.bills.createSheet.mutate({
          title: packed.title,
          fromTemplate: false,
          columns: packed.columns,
          rows: packed.rows,
          clientVerifier: currSess.clientVerifier,
        })) as ServerBillSheetItem;
        const dec: DecryptedBillSheet = {
          id: created.id,
          title: importTitle,
          monthKey: null,
          columns: parsed.columns,
          rows: parsed.rows,
          sortOrder: created.sortOrder,
          updatedAt: created.updatedAt,
          summary: computeBillSummary(
            parsed.columns,
            parsed.rows,
            undefined,
            flowTypes,
          ),
        };
        setSheets((prev) => [...prev, dec]);
        setActiveSheetId(dec.id);
        setColumns(dec.columns);
        setRows(dec.rows);
      } else {
        const created = (await api.workbench.bills.createSheet.mutate({
          title: importTitle,
          fromTemplate: false,
          columns: parsed.columns,
          rows: parsed.rows,
        })) as ServerBillSheetItem;
        const dec = await decryptServerSheet(created, null, flowTypes);
        setSheets((prev) => [...prev, dec]);
        setActiveSheetId(dec.id);
        setColumns(dec.columns);
        setRows(dec.rows);
      }
      setDirty(false);
      toast.success(`已导入 ${parsed.rows.length} 行数据到新账单表`);
    } catch (err: any) {
      toast.error(err?.message || '导入 CSV 失败');
    }
  };

  // --- Type & Category CRUD Handlers (supports encrypted & plaintext modes) ---
  const orderedCategories = useMemo(() => {
    return [...categories].sort((a, b) => {
      const aMatch = a.flow === qFlow || a.flow === '通用' ? 0 : 1;
      const bMatch = b.flow === qFlow || b.flow === '通用' ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [categories, qFlow]);

  const handleQuickFlowChange = (nextFlow: string) => {
    setQFlow(nextFlow);
    const preferred = categories.find((c) => c.flow === nextFlow);
    if (preferred) {
      setQCategory(preferred.name);
    }
  };

  const handleOpenTypeManager = async (tab: 'flow' | 'category' = 'flow') => {
    if (dirty && activeSheetId) {
      await persistSheet(activeSheetId, columns, rows);
    }
    setEditingFlowId(null);
    setEditingCatId(null);
    setTypeManagerTab(tab);
    setTypeManagerOpen(true);
  };

  // Sync renamed flow/category inside decrypted in-memory encrypted sheets if E2E lock active
  const syncColumnValueAcrossEncryptedSheets = async (
    colType: 'flow' | 'category',
    oldName: string,
    newName: string,
  ): Promise<number> => {
    const currSess = getBillSession();
    if (!lockEnabled || !currSess || oldName === newName) return 0;

    let count = 0;
    const updatedSheets: DecryptedBillSheet[] = [];
    for (const s of sheets) {
      const targetKeys = s.columns
        .filter((c) => c.type === colType || c.key === colType)
        .map((c) => c.key);
      if (targetKeys.length === 0) {
        updatedSheets.push(s);
        continue;
      }
      let sheetChanged = false;
      const nextRows = s.rows.map((r) => {
        let rowChanged = false;
        const nextCells = { ...r.cells };
        for (const key of targetKeys) {
          if (typeof nextCells[key] === 'string' && nextCells[key]!.trim() === oldName) {
            nextCells[key] = newName;
            rowChanged = true;
          }
        }
        if (rowChanged) {
          sheetChanged = true;
          count++;
          return { ...r, cells: nextCells };
        }
        return r;
      });
      if (sheetChanged) {
        const packed = await encryptSheetForServer(currSess.dekKey, {
          title: s.title,
          monthKey: s.monthKey,
          columns: s.columns,
          rows: nextRows,
        });
        await api.workbench.bills.saveSheetData.mutate({
          id: s.id,
          title: packed.title,
          columns: packed.columns,
          rows: packed.rows,
          clientVerifier: currSess.clientVerifier,
        });
        updatedSheets.push({ ...s, rows: nextRows });
        if (s.id === activeSheetId) {
          setRows(nextRows);
        }
      } else {
        updatedSheets.push(s);
      }
    }
    setSheets(updatedSheets);
    return count;
  };

  const handleCreateFlowType = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = newFlowName.trim();
    if (!name) {
      toast.error('请输入交易类型名称');
      return;
    }
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.createFlowType.mutate({
        name,
        effect: newFlowEffect,
        color: newFlowColor,
      });
      setFlowTypes(next);
      setQFlow(name);
      setNewFlowName('');
      toast.success(`已新增交易类型「${name}」`);
    } catch (err: any) {
      toast.error(err?.message || '新增交易类型失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleSaveFlowEdit = async () => {
    if (!editingFlowId) return;
    const oldItem = flowTypes.find((f) => f.id === editingFlowId);
    const cleanName = editFlowName.trim();
    if (!cleanName) {
      toast.error('交易类型名称不能为空');
      return;
    }
    setTypeBusy(true);
    try {
      if (dirty && activeSheetId) {
        await persistSheet(activeSheetId, columns, rows);
      }
      const res = await api.workbench.bills.updateFlowType.mutate({
        id: editingFlowId,
        name: cleanName,
        effect: editFlowEffect,
        color: editFlowColor,
        syncExistingRows,
      });
      setFlowTypes(res.flowTypes);
      if (oldItem && qFlow === oldItem.name) {
        setQFlow(cleanName);
      }
      let updatedCount = res.updatedRowsCount;
      if (syncExistingRows && oldItem && lockEnabled) {
        updatedCount += await syncColumnValueAcrossEncryptedSheets(
          'flow',
          oldItem.name,
          cleanName,
        );
      } else if (res.updatedRowsCount > 0 && activeSheetId) {
        await loadAll(activeSheetId);
      }
      setEditingFlowId(null);
      toast.success(
        updatedCount > 0
          ? `交易类型已修改，同步更新了 ${updatedCount} 条账单记录`
          : '交易类型已修改',
      );
    } catch (err: any) {
      toast.error(err?.message || '修改交易类型失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleDeleteFlowType = async (ft: BillFlowTypeItem) => {
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.deleteFlowType.mutate({
        id: ft.id,
      });
      setFlowTypes(next);
      if (qFlow === ft.name && next.length > 0) {
        setQFlow(next[0].name);
      }
      if (editingFlowId === ft.id) setEditingFlowId(null);
      toast.success(`已删除交易类型「${ft.name}」`);
    } catch (err: any) {
      toast.error(err?.message || '删除失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleResetFlowTypes = async () => {
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.resetFlowTypes.mutate();
      setFlowTypes(next);
      setEditingFlowId(null);
      toast.success('已恢复默认交易类型（支出、收入、买进、卖出）');
    } catch (err: any) {
      toast.error(err?.message || '恢复默认失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleCreateCategory = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = newCatName.trim();
    if (!name) {
      toast.error('请输入分类名称');
      return;
    }
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.createCategory.mutate({
        name,
        flow: newCatFlow,
      });
      setCategories(next);
      setQCategory(name);
      setNewCatName('');
      toast.success(`已创建明细分类「${name}」`);
    } catch (err: any) {
      toast.error(err?.message || '创建分类失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleSaveCategoryEdit = async () => {
    if (!editingCatId) return;
    const oldItem = categories.find((c) => c.id === editingCatId);
    const cleanName = editCatName.trim();
    if (!cleanName) {
      toast.error('分类名称不能为空');
      return;
    }
    setTypeBusy(true);
    try {
      if (dirty && activeSheetId) {
        await persistSheet(activeSheetId, columns, rows);
      }
      const res = await api.workbench.bills.updateCategory.mutate({
        id: editingCatId,
        name: cleanName,
        flow: editCatFlow,
        syncExistingRows,
      });
      setCategories(res.categories);
      if (oldItem && qCategory === oldItem.name) {
        setQCategory(cleanName);
      }
      let updatedCount = res.updatedRowsCount;
      if (syncExistingRows && oldItem && lockEnabled) {
        updatedCount += await syncColumnValueAcrossEncryptedSheets(
          'category',
          oldItem.name,
          cleanName,
        );
      } else if (res.updatedRowsCount > 0 && activeSheetId) {
        await loadAll(activeSheetId);
      }
      setEditingCatId(null);
      toast.success(
        updatedCount > 0
          ? `分类已修改，同步更新了 ${updatedCount} 条账单记录`
          : '分类已修改',
      );
    } catch (err: any) {
      toast.error(err?.message || '修改分类失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: BillCategoryItem) => {
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.deleteCategory.mutate({
        id: cat.id,
      });
      setCategories(next);
      if (qCategory === cat.name && next.length > 0) {
        setQCategory(next[0].name);
      }
      if (editingCatId === cat.id) setEditingCatId(null);
      toast.success(`已删除分类「${cat.name}」`);
    } catch (err: any) {
      toast.error(err?.message || '删除分类失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleResetCategories = async () => {
    setTypeBusy(true);
    try {
      const next = await api.workbench.bills.resetCategories.mutate();
      setCategories(next);
      setEditingCatId(null);
      toast.success('已恢复默认明细分类');
    } catch (err: any) {
      toast.error(err?.message || '恢复默认失败');
    } finally {
      setTypeBusy(false);
    }
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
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
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditingCell(activeCell.r, activeCell.c);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      const { minR, maxR: sMaxR, minC, maxC: sMaxC } = selectionBounds;
      setRows((prev) =>
        prev.map((row, rIdx) => {
          if (rIdx < minR || rIdx > sMaxR) return row;
          const nextCells = { ...row.cells };
          for (let cIdx = minC; cIdx <= sMaxC; cIdx++) {
            const col = columns[cIdx];
            if (col) nextCells[col.key] = '';
          }
          return { ...row, cells: nextCells };
        }),
      );
      setDirty(true);
    } else if (
      e.key.length === 1 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      startEditingCell(activeCell.r, activeCell.c, e.key);
    }
  };

  const activeColDef = columns[activeCell.c];
  const activeCoordLabel = `${colIndexToLetter(activeCell.c)}${activeCell.r + 1}`;
  const activeEval = evaluated.matrix[activeCell.r]?.[activeCell.c];
  const setupStrength = evaluatePasswordStrength(setupPw);

  if (loading) {
    return (
      <div className="w-full py-20 flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  // --- LOCK SCREEN (ZERO DATA EXPOSED UNTIL UNLOCKED) ---
  if (lockEnabled && !session) {
    return (
      <div className="w-full max-w-[540px] mx-auto px-4 py-14 flex flex-col gap-4 z-[1]">
        <div className="bg-background rounded-2xl border border-default-200/80 p-6 shadow-md flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Icon icon="solar:lock-keyhole-linear" width="26" height="26" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground">
                账单已由密码器加密锁定
              </h1>
              <p className="text-xs text-desc mt-0.5">
                所有账单内容均使用端到端 AES-256-GCM 加密保存，仅本人输入独立密码后可见
              </p>
            </div>
          </div>

          {lockedUntil && new Date(lockedUntil) > new Date() && (
            <div className="rounded-xl bg-danger/10 border border-danger/25 px-3 py-2 text-xs text-danger">
              连续输入错误次数过多，账单密码器已暂时锁定，请稍后再试。
            </div>
          )}

          {!showRecoveryReset ? (
            <form onSubmit={handleUnlockSubmit} className="flex flex-col gap-3">
              <Input
                autoFocus
                type="password"
                label="账单密码"
                placeholder="请输入你的独立账单解锁密码"
                value={unlockPw}
                onValueChange={(v) => {
                  setUnlockPw(v);
                  setUnlockError('');
                }}
              />

              {unlockError && (
                <div className="text-xs text-danger bg-danger/10 rounded-lg px-3 py-2">
                  {unlockError}
                </div>
              )}

              <Button
                color="primary"
                size="md"
                type="submit"
                isLoading={unlockBusy}
                startContent={
                  <Icon
                    icon="solar:lock-unlocked-linear"
                    width="18"
                    height="18"
                  />
                }
              >
                解锁我的账单
              </Button>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowRecoveryReset(true)}
                  className="text-xs text-desc hover:text-primary hover:underline cursor-pointer"
                >
                  忘记账单密码？使用 24 位恢复密钥重置
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={handleRecoveryResetSubmit}
              className="flex flex-col gap-3"
            >
              <Input
                label="24 位恢复密钥"
                placeholder="例如：ABCD-EFGH-2345-6789-JKLM-NPQR"
                value={recoveryInput}
                onValueChange={setRecoveryInput}
              />
              <Input
                type="password"
                label="设置新的账单密码"
                placeholder="至少 8 位字符"
                value={recoveryNewPw}
                onValueChange={setRecoveryNewPw}
              />
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  variant="light"
                  onPress={() => setShowRecoveryReset(false)}
                >
                  返回密码解锁
                </Button>
                <Button
                  color="primary"
                  type="submit"
                  isLoading={unlockBusy}
                >
                  验证密钥并重设密码
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const displayedTableWidthPx = liveTableWidthPx ?? billsLayout.tableWidthPx;
  const workspaceWidthStyle: React.CSSProperties =
    displayedTableWidthPx === 0
      ? { maxWidth: '100%' }
      : displayedTableWidthPx !== null
        ? { maxWidth: `${displayedTableWidthPx}px` }
        : { maxWidth: '1520px' };

  const visibleBillSections = billsLayout.sectionOrder.filter(
    (id) => !billsLayout.hiddenSections.includes(id),
  );
  const gridSecIdx = visibleBillSections.indexOf('sheet-grid');
  const beforeGridSections =
    gridSecIdx >= 0
      ? visibleBillSections.slice(0, gridSecIdx)
      : visibleBillSections;
  const afterGridSections =
    gridSecIdx >= 0 ? visibleBillSections.slice(gridSecIdx + 1) : [];

  const gridElOrder = billsLayout.gridElementOrder;
  const gridIdxInCard = gridElOrder.indexOf('grid');
  const beforeGridChrome =
    gridIdxInCard >= 0
      ? gridElOrder.slice(0, gridIdxInCard)
      : (['toolbar', 'formula'] as BillGridElementId[]);
  const afterGridChrome =
    gridIdxInCard >= 0 ? gridElOrder.slice(gridIdxInCard + 1) : [];

  const layoutPopoverControl = (
    <Popover placement="bottom-end">
      <PopoverTrigger>
        <Button
          size="sm"
          variant={isLayoutMode ? 'solid' : 'flat'}
          color={isLayoutMode ? 'primary' : 'default'}
          data-bill-layout-popover="true"
          startContent={
            <Icon icon="solar:widget-4-linear" width="14" height="14" />
          }
        >
          版面与宽度
          {displayedTableWidthPx === 0
            ? ' · 铺满'
            : displayedTableWidthPx
              ? ` · ${displayedTableWidthPx}px`
              : ''}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3">
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-foreground">自由拖动调整模式</div>
              <div className="text-[11px] text-desc">
                高亮各功能区及工具分组拖动手柄
              </div>
            </div>
            <Switch
              size="sm"
              isSelected={isLayoutMode}
              onValueChange={setIsLayoutMode}
            />
          </div>

          <div className="border-t border-default-200 pt-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">表格区域总宽度</span>
              <span className="font-mono text-[11px] text-primary">
                {displayedTableWidthPx === 0
                  ? '铺满屏幕 (100%)'
                  : displayedTableWidthPx
                    ? `${displayedTableWidthPx} px`
                    : '自适应 (1520 px)'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { label: '紧凑', val: 960 },
                { label: '适中', val: 1240 },
                { label: '自适应', val: null },
                { label: '铺满', val: 0 },
              ].map((preset) => {
                const isAct = displayedTableWidthPx === preset.val;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleSetTableWidthPreset(preset.val)}
                    className={`px-1.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      isAct
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-default-100/70 border-default-200 hover:border-primary/50 text-foreground'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-desc">
              提示：也可直接拖动表格右边框任意调节宽度，或拖动表头列边线调整单列宽。
            </p>
          </div>

          <div className="border-t border-default-200 pt-2 flex flex-col gap-1.5">
            <div className="font-semibold text-foreground">功能区显示</div>
            {(['kpi-cards', 'quick-entry'] as BillSectionId[]).map((secId) => {
              const isVisible = !billsLayout.hiddenSections.includes(secId);
              return (
                <div key={secId} className="flex items-center justify-between py-0.5">
                  <span className="text-foreground/90">
                    {BILL_SECTION_META[secId].title}
                  </span>
                  <Switch
                    size="sm"
                    isSelected={isVisible}
                    onValueChange={(v) => handleToggleBillSectionVisible(secId, v)}
                  />
                </div>
              );
            })}
          </div>

          <div className="border-t border-default-200 pt-2 flex items-center justify-between">
            <Button
              size="sm"
              variant="light"
              color="danger"
              startContent={
                <Icon icon="solar:restart-linear" width="13" height="13" />
              }
              onPress={handleResetBillsLayout}
            >
              恢复默认布局
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );

  const sheetsHeaderBlock = (
    <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 mr-1">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Icon icon="solar:wallet-money-linear" width="18" height="18" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground">
              Excel 公式记账本
            </h1>
            <p className="text-[11px] text-desc">
              支持 `支出 / 收入 / 买进 / 卖出` 与自定义类型、公式及密码器保护
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 ml-1">
          {sheets.map((s) => {
            const isAct = s.id === activeSheetId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => handleSelectSheet(s)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                  isAct
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-default-100/70 text-foreground border-default-200 hover:border-primary/40'
                }`}
              >
                <Icon icon="solar:bill-list-linear" width="14" height="14" />
                <span>{s.title}</span>
              </button>
            );
          })}
          <Button
            size="sm"
            variant="flat"
            color="primary"
            startContent={
              <Icon icon="solar:document-add-linear" width="15" height="15" />
            }
            onPress={() => {
              const now = new Date();
              setNewSheetTitle(
                `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')} 新账单`,
              );
              setCreateOpen(true);
            }}
          >
            新建账单
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {lockEnabled ? (
          <>
            <Button
              size="sm"
              variant="flat"
              color="warning"
              startContent={
                <Icon
                  icon="solar:lock-keyhole-linear"
                  width="14"
                  height="14"
                />
              }
              onPress={() => {
                clearBillSession();
                toast.success('账单已立即锁定');
              }}
            >
              立即锁定
            </Button>
            <Button
              size="sm"
              variant="flat"
              color="success"
              startContent={
                <Icon
                  icon="solar:shield-check-linear"
                  width="14"
                  height="14"
                />
              }
              onPress={() => setLockSettingsOpen(true)}
            >
              密码器设置
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="flat"
            color="warning"
            startContent={
              <Icon
                icon="solar:lock-password-linear"
                width="14"
                height="14"
              />
            }
            onPress={() => {
              setGeneratedRecoveryKey(null);
              setSetupPw('');
              setSetupConfirmPw('');
              setSetupLockOpen(true);
            }}
          >
            开启密码器
          </Button>
        )}

        {activeSheet && (
          <>
            <Button
              size="sm"
              variant="light"
              startContent={
                <Icon icon="solar:pen-linear" width="14" height="14" />
              }
              onPress={() => {
                setRenameTitle(activeSheet.title);
                setRenameOpen(true);
              }}
            >
              改表名
            </Button>
            {sheets.length > 1 && (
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
                onPress={handleDeleteSheet}
              >
                删表
              </Button>
            )}
          </>
        )}

        <Button
          size="sm"
          variant="flat"
          color={
            activeSheetId && shareSummaries[activeSheetId]?.pendingCount > 0
              ? 'warning'
              : activeSheetId && shareSummaries[activeSheetId]?.isActive
                ? 'success'
                : 'default'
          }
          startContent={
            <Icon icon="solar:share-linear" width="14" height="14" />
          }
          onPress={() => setShareModalOpen(true)}
        >
          {activeSheetId && shareSummaries[activeSheetId]?.pendingCount > 0
            ? `分享 (${shareSummaries[activeSheetId].pendingCount} 待审批)`
            : activeSheetId && shareSummaries[activeSheetId]?.isActive
              ? '已分享'
              : '分享表格'}
        </Button>
        {activeSheetId &&
          shareSummaries[activeSheetId]?.hasUnsyncedUpdates && (
            <Button
              size="sm"
              color="warning"
              variant="flat"
              onPress={() => handlePullShareUpdates(activeSheetId)}
            >
              拉取协作新更改
            </Button>
          )}
        <Button
          size="sm"
          variant="flat"
          startContent={
            <Icon icon="solar:tag-linear" width="14" height="14" />
          }
          onPress={() => handleOpenTypeManager('flow')}
        >
          类型管理
        </Button>
        <Button
          size="sm"
          variant="flat"
          startContent={
            <Icon
              icon="solar:dollar-minimalistic-linear"
              width="14"
              height="14"
            />
          }
          onPress={() => setCurrencyModalOpen(true)}
        >
          货币: {activeCurrency.symbol}
        </Button>
        {layoutPopoverControl}
        <Button
          size="sm"
          variant="flat"
          startContent={
            <Icon icon="solar:import-linear" width="14" height="14" />
          }
          onPress={() => fileInputRef.current?.click()}
        >
          导入 CSV
        </Button>
        <Button
          size="sm"
          variant="flat"
          startContent={
            <Icon icon="solar:export-linear" width="14" height="14" />
          }
          onPress={handleExportCsv}
        >
          导出 Excel
        </Button>
        <Button
          size="sm"
          color={dirty ? 'primary' : 'default'}
          variant={dirty ? 'solid' : 'flat'}
          isLoading={saveState === 'saving'}
          onPress={() => {
            if (activeSheetId) persistSheet(activeSheetId, columns, rows);
          }}
        >
          {saveState === 'saving'
            ? '保存中'
            : dirty
              ? '保存更改 (⌘S)'
              : saveState === 'saved'
                ? '已自动保存'
                : '已同步'}
        </Button>
      </div>
    </div>
  );

  const kpiCardsBlock = (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
        <div className="text-xs text-desc">总流入 (收入 / 卖出等)</div>
        <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
          {formatMoney(summary.totalIncome)}
        </div>
      </div>
      <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
        <div className="text-xs text-desc">总流出 (支出 / 买进等)</div>
        <div className="text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-1">
          {formatMoney(summary.totalExpense)}
        </div>
      </div>
      <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
        <div className="text-xs text-desc">净结余（流入 - 流出）</div>
        <div
          className={`text-xl font-bold tabular-nums mt-1 ${
            summary.netBalance >= 0 ? 'text-primary' : 'text-danger'
          }`}
        >
          {formatMoney(summary.netBalance)}
        </div>
      </div>
      <div className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm">
        <div className="text-xs text-desc">明细笔数 / 分项汇总</div>
        <div className="text-xl font-bold text-foreground tabular-nums mt-1">
          {summary.entryCount}{' '}
          <span className="text-sm font-normal text-desc">/ {rows.length} 行</span>
        </div>
        {extraFlowBreakdown.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {extraFlowBreakdown.map(([name, val]) => (
              <span
                key={name}
                className={`px-1.5 py-0.5 rounded border text-[10px] font-medium tabular-nums ${getFlowBadgeStyle(name, flowTypes)}`}
              >
                {name} {formatMoney(val)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const quickEntryBlock = (
    <form
      onSubmit={handleQuickBookkeep}
      className="bg-background rounded-2xl border border-default-200/80 px-4 py-3 shadow-sm flex flex-wrap items-center gap-2"
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground mr-1">
        <Icon
          icon="solar:add-circle-linear"
          width="16"
          height="16"
          className="text-primary"
        />
        <span>快速记一笔</span>
      </div>

      <input
        type="date"
        value={qDate}
        onChange={(e) => setQDate(e.target.value)}
        className="h-8 px-2 text-xs rounded-lg border border-default-200 bg-default-100/60 text-foreground outline-none focus:border-primary"
      />

      <div className="flex flex-wrap items-center gap-1 bg-default-100/70 p-1 rounded-xl border border-default-200">
        {flowTypes.map((ft) => (
          <button
            key={ft.id}
            type="button"
            onClick={() => handleQuickFlowChange(ft.name)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${getFlowBadgeStyle(
              ft.name,
              flowTypes,
              qFlow === ft.name,
            )}`}
          >
            {ft.name}
          </button>
        ))}
        <button
          type="button"
          title="自由添加或删除交易类型"
          onClick={() => handleOpenTypeManager('flow')}
          className="px-2 py-1 rounded-lg text-[11px] text-primary hover:bg-primary/10 cursor-pointer"
        >
          + 类型
        </button>
      </div>

      <Select
        size="sm"
        aria-label="明细分类"
        selectedKeys={
          orderedCategories.some((c) => c.name === qCategory)
            ? [qCategory]
            : []
        }
        onSelectionChange={(keys) => {
          const v = Array.from(keys)[0] as string | undefined;
          if (v) setQCategory(v);
        }}
        className="w-32"
      >
        {orderedCategories.map((c) => (
          <SelectItem key={c.name} textValue={c.name}>
            <div className="flex items-center justify-between gap-2 w-full">
              <span>{c.name}</span>
              <span className="text-[10px] text-desc">{c.flow}</span>
            </div>
          </SelectItem>
        ))}
      </Select>

      <Button
        size="sm"
        variant="flat"
        isIconOnly
        title="管理交易类型与明细分类"
        aria-label="管理账单类型"
        onPress={() => handleOpenTypeManager('category')}
      >
        <Icon icon="solar:tag-linear" width="15" height="15" />
      </Button>

      <Input
        size="sm"
        placeholder="项目说明"
        value={qItem}
        onValueChange={setQItem}
        className="flex-1 min-w-[120px]"
      />
      <Input
        size="sm"
        type="number"
        step="0.01"
        placeholder="单价"
        value={qUnitPrice}
        onValueChange={setQUnitPrice}
        className="w-20"
      />
      <span className="text-xs text-desc">×</span>
      <Input
        size="sm"
        type="number"
        step="1"
        min="1"
        placeholder="数量"
        value={qQty}
        onValueChange={setQQty}
        className="w-16"
      />
      <Input
        size="sm"
        placeholder="备注（可选）"
        value={qNote}
        onValueChange={setQNote}
        className="w-28"
      />
      <Button size="sm" color="primary" type="submit">
        记入表格
      </Button>
    </form>
  );

  const toolbarGroupNodes: Record<BillToolbarGroupId, React.ReactNode> = {
    'row-col-ops': (
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="flat"
          startContent={
            <Icon icon="solar:add-circle-linear" width="14" height="14" />
          }
          onPress={() => handleAddRow(true)}
        >
          插入明细行
        </Button>
        <Button
          size="sm"
          variant="flat"
          color="secondary"
          startContent={
            <Icon icon="solar:calculator-linear" width="14" height="14" />
          }
          onPress={handleAppendSummaryRow}
        >
          插入 SUM 汇总行
        </Button>
        <Button size="sm" variant="flat" onPress={() => setAddColOpen(true)}>
          + 加一列
        </Button>
        <Button
          size="sm"
          variant="light"
          color="danger"
          onPress={() => handleDeleteRow(activeCell.r)}
        >
          删除第 {activeCell.r + 1} 行
        </Button>
      </div>
    ),
    'clipboard-ops': (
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
        <button
          type="button"
          title="剪切选中单元格 (⌘+X / Ctrl+X)"
          aria-label="剪切单元格"
          onClick={cutSelection}
          className="px-2 py-1 rounded hover:bg-default-100 text-[11px] font-medium text-foreground inline-flex items-center gap-1 cursor-pointer"
        >
          <Icon icon="solar:scissors-linear" width="13" height="13" />
          <span>剪切</span>
        </button>
        <button
          type="button"
          title="粘贴到当前选区 (⌘+V / Ctrl+V)"
          aria-label="粘贴单元格"
          onClick={() => void pasteAtSelection()}
          className="px-2 py-1 rounded hover:bg-default-100 text-[11px] font-medium text-foreground inline-flex items-center gap-1 cursor-pointer"
        >
          <Icon icon="solar:clipboard-text-linear" width="13" height="13" />
          <span>粘贴</span>
        </button>
      </div>
    ),
    'move-ops': (
      <div className="inline-flex items-center rounded-lg border border-default-200 bg-background p-0.5 gap-0.5">
        <button
          type="button"
          disabled={activeCell.r <= 0}
          title="将当前行上移一行"
          aria-label="上移当前行"
          onClick={() => handleMoveRow(activeCell.r, activeCell.r - 1)}
          className="p-1 rounded hover:bg-default-100 disabled:opacity-35 cursor-pointer"
        >
          <Icon icon="solar:arrow-up-linear" width="13" height="13" />
        </button>
        <button
          type="button"
          disabled={activeCell.r >= rows.length - 1}
          title="将当前行下移一行"
          aria-label="下移当前行"
          onClick={() => handleMoveRow(activeCell.r, activeCell.r + 1)}
          className="p-1 rounded hover:bg-default-100 disabled:opacity-35 cursor-pointer"
        >
          <Icon icon="solar:arrow-down-linear" width="13" height="13" />
        </button>
        <span className="w-px h-3.5 bg-default-200 mx-0.5" />
        <button
          type="button"
          disabled={activeCell.c <= 0}
          title="将当前纵列左移一列"
          aria-label="左移当前列"
          onClick={() => handleMoveColumn(activeCell.c, activeCell.c - 1)}
          className="p-1 rounded hover:bg-default-100 disabled:opacity-35 cursor-pointer"
        >
          <Icon icon="solar:arrow-left-linear" width="13" height="13" />
        </button>
        <button
          type="button"
          disabled={activeCell.c >= columns.length - 1}
          title="将当前纵列右移一列"
          aria-label="右移当前列"
          onClick={() => handleMoveColumn(activeCell.c, activeCell.c + 1)}
          className="p-1 rounded hover:bg-default-100 disabled:opacity-35 cursor-pointer"
        >
          <Icon icon="solar:arrow-right-linear" width="13" height="13" />
        </button>
      </div>
    ),
    'view-ops': (
      <div className="inline-flex items-center gap-1.5">
        <div className="inline-flex items-center gap-1 bg-background border border-default-200 rounded-lg px-2 py-0.5 text-xs">
          <span className="text-[11px] text-desc">显示:</span>
          <select
            aria-label="表格显示行数"
            value={String(viewPrefs.rowLimit)}
            onChange={(e) =>
              handleSetRowLimit(
                Number(e.target.value) as BillRowDisplayLimit,
              )
            }
            className="bg-transparent text-xs font-medium text-foreground outline-none cursor-pointer"
          >
            <option value="15">15 行（默认）</option>
            <option value="50">50 行</option>
            <option value="100">100 行</option>
            <option value="300">300 行</option>
            <option value="0">全部 ({rows.length} 行)</option>
          </select>
        </div>

        <Popover placement="bottom-start">
          <PopoverTrigger>
            <Button
              size="sm"
              variant="flat"
              startContent={
                <Icon icon="solar:eye-closed-linear" width="14" height="14" />
              }
            >
              隐藏选区
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-60 p-2">
            <div className="flex flex-col gap-1 text-xs">
              <div className="px-2 py-1 text-[11px] text-desc">
                当前选区：<strong className="font-mono">{selectionStats.label}</strong>
              </div>
              <button
                type="button"
                onClick={handleHideSelectedRows}
                className="text-left px-2.5 py-1.5 rounded-lg hover:bg-default-100 cursor-pointer flex items-center justify-between"
              >
                <span>隐藏选中行</span>
                <span className="text-[10px] text-desc">
                  第 {selectionBounds.minR + 1}
                  {selectionBounds.maxR > selectionBounds.minR
                    ? `-${selectionBounds.maxR + 1}`
                    : ''} 行
                </span>
              </button>
              <button
                type="button"
                onClick={handleHideSelectedCols}
                className="text-left px-2.5 py-1.5 rounded-lg hover:bg-default-100 cursor-pointer flex items-center justify-between"
              >
                <span>隐藏选中列</span>
                <span className="text-[10px] text-desc">
                  {colIndexToLetter(selectionBounds.minC)}
                  {selectionBounds.maxC > selectionBounds.minC
                    ? `-${colIndexToLetter(selectionBounds.maxC)}`
                    : ''} 列
                </span>
              </button>
              <button
                type="button"
                onClick={handleHideSelectedCells}
                className="text-left px-2.5 py-1.5 rounded-lg hover:bg-default-100 cursor-pointer flex items-center justify-between"
              >
                <span>遮罩隐藏单元格内容</span>
                <span className="text-[10px] text-desc">
                  {selectionStats.cellCount} 格
                </span>
              </button>
            </div>
          </PopoverContent>
        </Popover>

        {(viewPrefs.hiddenRowIds.length > 0 ||
          viewPrefs.hiddenColIds.length > 0 ||
          viewPrefs.hiddenCellKeys.length > 0) && (
          <Button
            size="sm"
            color="warning"
            variant="flat"
            startContent={
              <Icon icon="solar:eye-linear" width="14" height="14" />
            }
            onPress={handleRestoreAllHidden}
          >
            恢复隐藏 (
            {viewPrefs.hiddenRowIds.length +
              viewPrefs.hiddenColIds.length +
              viewPrefs.hiddenCellKeys.length}
            )
          </Button>
        )}
      </div>
    ),
    'currency-ops': (
      <div className="flex items-center gap-1 bg-background border border-default-200 rounded-lg px-1.5 py-0.5 text-xs">
        <span className="text-[11px] text-desc mr-0.5">货币:</span>
        {currencies.map((cur) => {
          const isAct = cur.code === activeCurrency.code;
          return (
            <button
              key={cur.id}
              type="button"
              onClick={() => handleSelectSheetCurrency(cur)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                isAct
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-default-100'
              }`}
            >
              {cur.symbol} {cur.name}
            </button>
          );
        })}
        <button
          type="button"
          title="添加或修改货币类型"
          onClick={() => setCurrencyModalOpen(true)}
          className="px-1.5 py-0.5 rounded text-[11px] text-primary hover:bg-primary/10 cursor-pointer"
        >
          + 添加
        </button>
      </div>
    ),
    'col-props-ops': activeColDef ? (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-desc">
          当前列{' '}
          <strong className="text-foreground">
            {colIndexToLetter(activeCell.c)} ({activeColDef.title})
          </strong>
          ：
        </span>
        <select
          aria-label="当前列数据类型"
          value={activeColDef.type}
          onChange={(e) =>
            handleChangeActiveColType(e.target.value as BillColumnType)
          }
          className="h-7 px-2 rounded-lg border border-default-200 bg-background text-xs text-foreground outline-none"
        >
          {(Object.keys(COLUMN_TYPE_LABELS) as BillColumnType[]).map((tp) => (
            <option key={tp} value={tp}>
              {COLUMN_TYPE_LABELS[tp]}
            </option>
          ))}
        </select>
        {columns.length > 1 && (
          <button
            type="button"
            onClick={handleDeleteActiveColumn}
            className="px-2 py-1 rounded-lg text-danger hover:bg-danger/10 transition-colors cursor-pointer"
          >
            删除该列
          </button>
        )}
      </div>
    ) : (
      <span className="text-[11px] text-desc px-1">无选中列</span>
    ),
  };

  const toolbarBlock = (
    <div className="px-3 sm:pl-11 py-2 border-y border-default-200/80 bg-default-50/70">
      <DndContext
        sensors={layoutSensors}
        collisionDetection={smartLayoutCollision}
        onDragEnd={handleToolbarGroupDragEnd}
      >
        <SortableContext
          items={billsLayout.toolbarGroupOrder}
          strategy={rectSortingStrategy}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {billsLayout.toolbarGroupOrder.map((gId) => (
              <SortableToolbarGroup
                key={gId}
                id={gId}
                label={TOOLBAR_GROUP_LABELS[gId]}
                isLayoutMode={isLayoutMode}
                isLocked={billsLayout.lockedToolbarGroups.includes(gId)}
                onToggleLock={handleToggleToolbarGroupLock}
              >
                {toolbarGroupNodes[gId]}
              </SortableToolbarGroup>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );

  const formulaBlock = (
    <>
      <div className="px-3 sm:pl-11 py-2 border-b border-default-200/80 flex flex-wrap items-center gap-2 bg-background">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-default-100 border border-default-200 font-mono text-xs font-bold text-foreground shrink-0">
          <span>{activeCoordLabel}</span>
          {activeColDef && (
            <span className="font-sans font-normal text-desc">
              · {activeColDef.title}
            </span>
          )}
        </div>

        <div className="flex items-center flex-1 min-w-[220px] rounded-lg border border-default-200 bg-default-50/70 focus-within:border-primary px-2.5 py-1 gap-2">
          <span className="font-serif italic font-bold text-primary text-sm select-none">
            fx
          </span>
          <input
            aria-label="Excel 公式编辑栏"
            value={formulaBarDraft}
            onChange={(e) => {
              setFormulaBarDraft(e.target.value);
              updateCellRawValue(activeCell.r, activeCell.c, e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                gridRef.current?.focus();
              }
            }}
            placeholder="输入数值、文字或以 = 开头的公式（例如 =E1*F1 或 =SUM(G1:G5)）"
            className="flex-1 min-w-0 bg-transparent text-xs font-mono text-foreground outline-none"
          />
          {activeEval && activeEval.isFormula && (
            <Chip
              size="sm"
              variant="flat"
              color={activeEval.error ? 'danger' : 'success'}
              className="h-5 text-[11px] font-mono shrink-0"
            >
              {activeEval.error || `= ${activeEval.display}`}
            </Chip>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            size="sm"
            variant="flat"
            className="font-mono text-[11px] h-7 min-w-0 px-2"
            onPress={() => handleInsertFormulaPreset('SUM')}
          >
            =SUM
          </Button>
          <Button
            size="sm"
            variant="flat"
            className="font-mono text-[11px] h-7 min-w-0 px-2"
            onPress={() => handleInsertFormulaPreset('AVERAGE')}
          >
            =AVG
          </Button>
          <Button
            size="sm"
            variant="flat"
            className="font-mono text-[11px] h-7 min-w-0 px-2"
            onPress={() => handleInsertFormulaPreset('SUMIF')}
          >
            =SUMIF
          </Button>

          <Popover placement="bottom-end">
            <PopoverTrigger>
              <Button size="sm" variant="light" className="h-7 px-2 text-xs">
                公式语法
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-3 text-xs">
              <div className="flex flex-col gap-1.5">
                <div className="font-semibold text-foreground">
                  支持的 Excel 公式语法
                </div>
                <p className="text-desc">
                  所有公式以 <code className="text-primary font-mono">=</code>{' '}
                  开头，支持加减乘除与幂运算：
                </p>
                <ul className="space-y-1 font-mono text-[11px] text-foreground/90 bg-default-100 p-2 rounded-lg">
                  <li>=E1*F1 （单价 × 数量）</li>
                  <li>=SUM(G1:G5) （范围求和）</li>
                  <li>=AVERAGE(G1:G5) （平均值）</li>
                  <li>=MIN(G1:G5) / =MAX(G1:G5)</li>
                  <li>=ROUND(G1/3, 2) / =ABS(-50)</li>
                  <li>=SUMIF(B1:B5,&quot;买进&quot;,G1:G5)</li>
                  <li>=SUMIF(B1:B5,&quot;卖出&quot;,G1:G5)</li>
                  <li>=IF(G1&gt;500,&quot;大额&quot;,&quot;常规&quot;)</li>
                </ul>
                <p className="text-desc">
                  提示：双击单元格或按 Enter 编辑；拖拽或 Shift+点击可选中区域实时求和；支持 ⌘/Ctrl+C 复制、⌘/Ctrl+X 剪切、⌘/Ctrl+V 粘贴、⌘/Ctrl+A 全选。
                </p>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {activeColDef &&
        (activeColDef.type === 'category' || activeColDef.type === 'flow') &&
        rows[activeCell.r] && (
          <div className="px-3 sm:pl-7 py-1.5 border-b border-default-200/80 bg-default-50/80 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] text-desc shrink-0 flex items-center gap-1">
              <Icon icon="solar:tag-linear" width="13" height="13" />
              {activeColDef.type === 'category'
                ? `快选 ${activeCoordLabel} 分类：`
                : `快选 ${activeCoordLabel} 交易类型：`}
            </span>
            {activeColDef.type === 'category' ? (
              <>
                {categories.map((cat) => {
                  const isCurr =
                    String(
                      rows[activeCell.r]?.cells?.[activeColDef.key] ?? '',
                    ).trim() === cat.name;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        updateCellRawValue(
                          activeCell.r,
                          activeCell.c,
                          cat.name,
                        );
                        setFormulaBarDraft(cat.name);
                      }}
                      className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors cursor-pointer ${
                        isCurr
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background border-default-200 hover:border-primary/50 text-foreground'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleOpenTypeManager('category')}
                  className="px-2 py-0.5 rounded-md border border-dashed border-primary/50 text-primary text-[11px] hover:bg-primary/10 cursor-pointer"
                >
                  + 创建 / 修改分类
                </button>
              </>
            ) : (
              <>
                {flowTypes.map((ft) => {
                  const isCurr =
                    String(
                      rows[activeCell.r]?.cells?.[activeColDef.key] ?? '',
                    ).trim() === ft.name;
                  return (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => {
                        updateCellRawValue(
                          activeCell.r,
                          activeCell.c,
                          ft.name,
                        );
                        setFormulaBarDraft(ft.name);
                      }}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${getFlowBadgeStyle(
                        ft.name,
                        flowTypes,
                        isCurr,
                      )}`}
                    >
                      {ft.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    updateCellRawValue(activeCell.r, activeCell.c, '统计');
                    setFormulaBarDraft('统计');
                  }}
                  className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors cursor-pointer ${getFlowBadgeStyle(
                    '统计',
                    flowTypes,
                    String(
                      rows[activeCell.r]?.cells?.[activeColDef.key] ?? '',
                    ).trim() === '统计',
                  )}`}
                >
                  统计
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenTypeManager('flow')}
                  className="px-2 py-0.5 rounded-md border border-dashed border-primary/50 text-primary text-[11px] hover:bg-primary/10 cursor-pointer"
                >
                  + 增删交易类型
                </button>
              </>
            )}
          </div>
        )}
    </>
  );

  const renderNonGridSection = (secId: BillSectionId) => {
    const meta = BILL_SECTION_META[secId];
    const body =
      secId === 'sheets-header'
        ? sheetsHeaderBlock
        : secId === 'kpi-cards'
          ? kpiCardsBlock
          : quickEntryBlock;
    return (
      <SortableBillSectionCard
        key={secId}
        id={secId}
        title={meta.title}
        icon={meta.icon}
        isLayoutMode={isLayoutMode}
        isLocked={billsLayout.lockedSections.includes(secId)}
        canHide={secId === 'kpi-cards' || secId === 'quick-entry'}
        onToggleLock={handleToggleBillSectionLock}
        onHide={(id) => handleToggleBillSectionVisible(id, false)}
        rightSlot={
          secId === 'sheets-header' && billsLayout.hiddenSections.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                persistBillsLayout({ ...billsLayout, hiddenSections: [] })
              }
              className="px-1.5 py-0.5 rounded bg-background border border-default-200 hover:border-primary text-[10px] text-primary cursor-pointer"
            >
              显示全部隐藏区 ({billsLayout.hiddenSections.length})
            </button>
          ) : undefined
        }
      >
        {body}
      </SortableBillSectionCard>
    );
  };

  const renderGridChromeElement = (elId: BillGridElementId) => {
    if (elId === 'toolbar') {
      return (
        <SortableGridChromeBar
          key="toolbar"
          id="toolbar"
          label="表格操作工具栏"
          isLayoutMode={isLayoutMode}
          isLocked={billsLayout.lockedGridElements.includes('toolbar')}
          onToggleLock={handleToggleGridElementLock}
        >
          {toolbarBlock}
        </SortableGridChromeBar>
      );
    }
    return (
      <SortableGridChromeBar
        key="formula"
        id="formula"
        label="Excel 公式编辑栏"
        isLayoutMode={isLayoutMode}
        isLocked={billsLayout.lockedGridElements.includes('formula')}
        onToggleLock={handleToggleGridElementLock}
      >
        {formulaBlock}
      </SortableGridChromeBar>
    );
  };

  return (
    <div
      ref={outerWorkspaceRef}
      style={workspaceWidthStyle}
      data-bills-workspace="true"
      className="w-full mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-2 flex flex-col gap-3 z-[1]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleImportCsv}
        className="hidden"
      />

      <DndContext
        sensors={layoutSensors}
        collisionDetection={smartLayoutCollision}
        onDragEnd={handleBillSectionDragEnd}
      >
        <SortableContext
          items={visibleBillSections}
          strategy={verticalListSortingStrategy}
        >
          {beforeGridSections.map((secId) => renderNonGridSection(secId))}

          <SortableBillSectionCard
            key="sheet-grid"
            id="sheet-grid"
            title={BILL_SECTION_META['sheet-grid'].title}
            icon={BILL_SECTION_META['sheet-grid'].icon}
            isLayoutMode={isLayoutMode}
            isLocked={billsLayout.lockedSections.includes('sheet-grid')}
            canHide={false}
            onToggleLock={handleToggleBillSectionLock}
            rightSlot={
              <div className="flex items-center gap-2 text-[11px] text-desc">
                <span>
                  表宽:
                  <strong className="font-mono text-foreground ml-1">
                    {displayedTableWidthPx === 0
                      ? '铺满'
                      : displayedTableWidthPx
                        ? `${displayedTableWidthPx}px`
                        : '自适应'}
                  </strong>
                </span>
                <span className="hidden md:inline text-[10px] opacity-80">
                  · 拖右侧边缘改表宽 · 拖列分隔线调列宽
                </span>
              </div>
            }
          >
            <div className="relative bg-background rounded-2xl border border-default-200/80 shadow-sm flex flex-col">
              {/* Right-edge Table Width Drag Handle */}
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="拖动调整表格区域宽度"
                data-table-width-handle="true"
                title="按住左右拖动调整表格整体宽度 · 双击恢复自适应"
                onPointerDown={startTableWidthResize}
                onDoubleClick={() => handleSetTableWidthPreset(null)}
                className="hidden md:flex items-center justify-center absolute top-3 bottom-3 -right-2 w-3.5 cursor-ew-resize z-30 group/twidth select-none touch-none"
              >
                <div
                  className={`w-1 rounded-full transition-all ${
                    isDraggingTableWidth
                      ? 'bg-primary h-full'
                      : 'h-12 bg-default-300/80 group-hover/twidth:bg-primary group-hover/twidth:h-20'
                  }`}
                />
                {isDraggingTableWidth && liveTableWidthPx !== null && (
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-primary text-primary-foreground font-mono text-[11px] font-semibold shadow-md whitespace-nowrap pointer-events-none">
                    {liveTableWidthPx} px
                  </div>
                )}
              </div>

              <div className="rounded-2xl overflow-hidden flex flex-col">
                <DndContext
                  sensors={layoutSensors}
                  collisionDetection={smartLayoutCollision}
                  onDragEnd={handleGridElementDragEnd}
                >
                  <SortableContext
                    items={gridElOrder}
                    strategy={verticalListSortingStrategy}
                  >
                    {beforeGridChrome.map((elId) => renderGridChromeElement(elId))}

                    <SortableGridChromeBar key="grid" id="grid" showHandle={false}>

        {/* Excel Grid Table with Row Limit (15/50/100/300), Partial Hide & Drag-and-Drop Rows & Columns */}
        {(() => {
          const hiddenRowSet = new Set(viewPrefs.hiddenRowIds);
          const hiddenColSet = new Set(viewPrefs.hiddenColIds);
          const hiddenCellSet = new Set(viewPrefs.hiddenCellKeys);

          const visibleColEntries = columns
            .map((col, origColIdx) => ({ col, origColIdx }))
            .filter(({ col }) => !hiddenColSet.has(col.id));
          const safeVisibleColEntries =
            visibleColEntries.length > 0
              ? visibleColEntries
              : columns.slice(0, 1).map((col, origColIdx) => ({ col, origColIdx }));

          const unhiddenRowEntries = rows
            .map((row, origRowIdx) => ({ row, origRowIdx }))
            .filter(({ row }) => !hiddenRowSet.has(row.id));

          const visibleRowEntries =
            viewPrefs.rowLimit > 0
              ? unhiddenRowEntries.slice(0, viewPrefs.rowLimit)
              : unhiddenRowEntries;
          const foldedByLimitCount =
            unhiddenRowEntries.length - visibleRowEntries.length;

          const totalTableWidthPx = safeVisibleColEntries.reduce(
            (sum, { col }) => sum + getColumnWidth(col),
            56,
          );

          return (
        <DndContext
          sensors={tableSensors}
          collisionDetection={closestCenter}
          onDragStart={handleTableDragStart}
          onDragEnd={handleTableDragEnd}
          onDragCancel={handleTableDragCancel}
        >
        <div
          ref={gridRef}
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          className="overflow-x-auto outline-none select-none"
        >
          <table
            style={{ tableLayout: 'fixed', width: `${totalTableWidthPx}px` }}
            className="border-collapse text-xs"
          >
            <colgroup>
              <col style={{ width: '56px' }} />
              {safeVisibleColEntries.map(({ col }) => (
                <col
                  key={`${col.id}_col`}
                  style={{ width: `${getColumnWidth(col)}px` }}
                />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-default-100/90 text-desc border-b border-default-200">
                <th className="w-14 min-w-[56px] sticky left-0 z-20 bg-default-100 border-r border-default-200 py-1 text-center font-mono text-[11px]">
                  #
                </th>
                <SortableContext
                  items={safeVisibleColEntries.map(({ col }) => `col::${col.id}`)}
                  strategy={horizontalListSortingStrategy}
                >
                  {safeVisibleColEntries.map(({ col, origColIdx }) => {
                    const isColSelected =
                      origColIdx >= selectionBounds.minC &&
                      origColIdx <= selectionBounds.maxC;
                    return (
                      <SortableColLetterTh
                        key={col.id}
                        col={col}
                        colId={col.id}
                        colIndex={origColIdx}
                        isSelected={isColSelected}
                        isResizing={resizingCol?.colId === col.id}
                        onSelectColumn={() => {
                          if (suppressHeaderClickRef.current) return;
                          setAnchorCell({ r: 0, c: origColIdx });
                          setActiveCell({
                            r: Math.max(0, rows.length - 1),
                            c: origColIdx,
                          });
                        }}
                        onStartResize={startColumnResize}
                        onAutoFit={autoFitColumn}
                      />
                    );
                  })}
                </SortableContext>
              </tr>

              <tr className="bg-default-50 border-b border-default-200">
                <th className="w-14 min-w-[56px] sticky left-0 z-20 bg-default-50 border-r border-default-200 py-1.5 text-[11px] text-desc font-medium">
                  行号
                </th>
                {safeVisibleColEntries.map(({ col, origColIdx }) => (
                  <th
                    key={col.id}
                    onDoubleClick={() => {
                      setEditingColIdx(origColIdx);
                      setEditingColDraft(col.title);
                    }}
                    title="双击可重命名列标题 · 拖动右边距可自由调节列宽"
                    className="relative border-r border-default-200 px-2 py-1.5 text-left font-semibold text-foreground cursor-text"
                  >
                    {editingColIdx === origColIdx ? (
                      <input
                        autoFocus
                        value={editingColDraft}
                        onChange={(e) => setEditingColDraft(e.target.value)}
                        onBlur={handleCommitColTitle}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCommitColTitle();
                          if (e.key === 'Escape') setEditingColIdx(null);
                        }}
                        className="w-full px-1 py-0.5 text-xs bg-background border border-primary rounded outline-none"
                      />
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{col.title}</span>
                        <span className="text-[10px] font-normal text-desc shrink-0">
                          {col.type === 'currency'
                            ? activeCurrency.symbol
                            : col.type === 'number'
                              ? '123'
                              : ''}
                        </span>
                      </div>
                    )}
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
              <SortableContext
                items={visibleRowEntries.map(({ row }) => `row::${row.id}`)}
                strategy={verticalListSortingStrategy}
              >
              {visibleRowEntries.map(({ row, origRowIdx }) => {
                const isRowActive =
                  origRowIdx >= selectionBounds.minR &&
                  origRowIdx <= selectionBounds.maxR;
                return (
                  <SortableBillRowTr
                    key={row.id}
                    rowId={row.id}
                    rIdx={origRowIdx}
                    isRowActive={isRowActive}
                    onSelectRow={() => {
                      if (suppressHeaderClickRef.current) return;
                      setAnchorCell({ r: origRowIdx, c: 0 });
                      setActiveCell({
                        r: origRowIdx,
                        c: Math.max(0, columns.length - 1),
                      });
                    }}
                    onDeleteRow={() => handleDeleteRow(origRowIdx)}
                  >
                    {safeVisibleColEntries.map(({ col, origColIdx }) => {
                      const isCellEditing =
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

                      const evalRes = evaluated.matrix[origRowIdx]?.[origColIdx];
                      const isNumericCol =
                        col.type === 'currency' || col.type === 'number';
                      const isMaskedCell = hiddenCellSet.has(
                        makeHiddenCellKey(row.id, col.key),
                      );
                      const marquee = isCellInClipboardMarquee(
                        origRowIdx,
                        origColIdx,
                      );

                      return (
                        <td
                          key={`${row.id}_${col.key}`}
                          data-cell-coord={`${colIndexToLetter(origColIdx)}${origRowIdx + 1}`}
                          onMouseDown={(e) => {
                            if (isCellEditing) return;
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
                          onDoubleClick={() =>
                            startEditingCell(origRowIdx, origColIdx)
                          }
                          className={`border-r border-default-200/70 p-0 relative transition-colors ${
                            isActive
                              ? 'ring-2 ring-inset ring-primary bg-primary/[0.06] z-[5]'
                              : isInSelection
                                ? 'bg-primary/[0.08]'
                                : ''
                          } ${evalRes?.error ? 'bg-danger/10' : ''}`}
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
                          {isCellEditing ? (
                            <input
                              autoFocus
                              value={editDraft}
                              onChange={(e) => {
                                setEditDraft(e.target.value);
                                setFormulaBarDraft(e.target.value);
                              }}
                              onBlur={() => commitInlineEdit(false)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit(true);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingCell(null);
                                }
                              }}
                              className="w-full h-full px-2 py-1.5 bg-background text-xs font-mono text-foreground outline-none"
                            />
                          ) : (
                            <div
                              className={`px-2 py-1.5 min-h-[30px] flex items-center gap-1 text-xs ${
                                isNumericCol
                                  ? 'justify-end font-mono tabular-nums'
                                  : 'justify-start'
                              }`}
                            >
                              {isMaskedCell ? (
                                <span
                                  title="已遮罩隐藏内容，可在顶部点击恢复隐藏"
                                  className="inline-flex items-center gap-1 text-desc italic text-[11px] opacity-80"
                                >
                                  <Icon
                                    icon="solar:eye-closed-linear"
                                    width="12"
                                    height="12"
                                  />
                                  ••••
                                </span>
                              ) : (
                                <>
                                  {evalRes?.isFormula && (
                                    <span
                                      title={`公式: ${evalRes.raw}`}
                                      className="text-[10px] font-serif italic text-primary/80 shrink-0 mr-auto"
                                    >
                                      fx
                                    </span>
                                  )}
                                  {evalRes?.error ? (
                                    <span
                                      title={`公式错误 (${evalRes.raw})`}
                                      className="text-danger font-mono font-semibold"
                                    >
                                      {evalRes.error}
                                    </span>
                                  ) : col.type === 'flow' &&
                                    evalRes?.display ? (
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
                  </SortableBillRowTr>
                );
              })}
              </SortableContext>

              {foldedByLimitCount > 0 && (
                <tr className="bg-amber-500/[0.06] border-b border-default-200 text-xs">
                  <td
                    colSpan={safeVisibleColEntries.length + 1}
                    className="px-4 py-2 text-center text-desc"
                  >
                    <div className="inline-flex flex-wrap items-center justify-center gap-2">
                      <span>
                        当前限制显示前 <strong>{viewPrefs.rowLimit}</strong> 行，已自动隐藏后续{' '}
                        <strong className="text-foreground">{foldedByLimitCount}</strong> 行（总计 {unhiddenRowEntries.length} 行，公式仍全部参与运算）
                      </span>
                      <div className="inline-flex items-center gap-1">
                        {([50, 100, 300] as BillRowDisplayLimit[]).map((lim) => (
                          <button
                            key={lim}
                            type="button"
                            onClick={() => handleSetRowLimit(lim)}
                            className="px-2 py-0.5 rounded bg-background border border-default-200 hover:border-primary hover:text-primary text-[11px] font-medium cursor-pointer"
                          >
                            显示 {lim} 行
                          </button>
                        ))}
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>

            <tfoot>
              <tr className="bg-default-100/80 border-t-2 border-default-200 font-semibold text-xs">
                <td className="sticky left-0 z-10 bg-default-100 border-r border-default-200 py-1.5 text-center text-[11px] text-desc">
                  合计
                </td>
                {safeVisibleColEntries.map(({ col, origColIdx }, visIdx) => {
                  const isNumericCol =
                    col.type === 'currency' || col.type === 'number';
                  const flowCol = columns.find(
                    (x) => x.type === 'flow' || x.key === 'flow',
                  );
                  let total = 0;
                  if (isNumericCol) {
                    rows.forEach((_r, rIdx) => {
                      const flowVal = flowCol
                        ? String(
                            evaluated.matrix[rIdx]?.[columns.indexOf(flowCol)]
                              ?.display ?? '',
                          )
                        : '';
                      if (flowVal === '统计' || flowVal === '汇总') return;
                      const v = evaluated.matrix[rIdx]?.[origColIdx]?.numValue;
                      if (v !== null && v !== undefined) total += v;
                    });
                  }
                  return (
                    <td
                      key={`${col.id}_footer`}
                      className={`border-r border-default-200 px-2 py-1.5 ${
                        isNumericCol
                          ? 'text-right font-mono tabular-nums text-foreground'
                          : 'text-left text-desc'
                      }`}
                    >
                      {isNumericCol
                        ? col.type === 'currency'
                          ? formatMoney(total)
                          : total.toLocaleString('zh-CN')
                        : visIdx === 0
                          ? '明细列总计'
                          : ''}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
        </DndContext>
          );
        })()}

        <div className="px-4 py-2 border-t border-default-200/80 bg-default-50 flex flex-wrap items-center justify-between gap-2 text-xs text-desc">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              选中区域：
              <strong className="font-mono text-foreground ml-1">
                {selectionStats.label}
              </strong>
              <span className="ml-1.5">
                ({selectionStats.cellCount} 个单元格)
              </span>
            </span>
            {clipboardMarquee ? (
              <span className="text-[11px] text-primary font-medium">
                {clipboardMarquee.isCut ? '已剪切选区' : '已复制选区'}，按 ⌘/Ctrl+V 粘贴（Esc 取消）
              </span>
            ) : (
              <span className="text-[11px] hidden sm:inline">
                快捷键：⌘/Ctrl+C 复制 · ⌘/Ctrl+X 剪切 · ⌘/Ctrl+V 粘贴 · ⌘/Ctrl+A 全选
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span>
              数值计数:{' '}
              <strong className="text-foreground">
                {selectionStats.numericCount}
              </strong>
            </span>
            {selectionStats.numericCount > 0 && (
              <>
                <span>
                  求和:{' '}
                  <strong className="text-primary">
                    {selectionStats.sum.toLocaleString('zh-CN', {
                      maximumFractionDigits: 4,
                    })}
                  </strong>
                </span>
                <span>
                  平均值:{' '}
                  <strong className="text-foreground">
                    {selectionStats.avg.toLocaleString('zh-CN', {
                      maximumFractionDigits: 2,
                    })}
                  </strong>
                </span>
                <span>
                  最小 / 最大:{' '}
                  <strong className="text-foreground">
                    {selectionStats.min} / {selectionStats.max}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>
                    </SortableGridChromeBar>

                    {afterGridChrome.map((elId) => renderGridChromeElement(elId))}
                  </SortableContext>
                </DndContext>
              </div>
            </div>
          </SortableBillSectionCard>

          {afterGridSections.map((secId) => renderNonGridSection(secId))}
        </SortableContext>
      </DndContext>

      {/* Create Sheet Modal */}
      <Modal isOpen={createOpen} onOpenChange={setCreateOpen} size="sm">
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base">新建账单表</ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  label="账单名称"
                  placeholder="例如：2027-01 月度账单 / 股票定投账本"
                  value={newSheetTitle}
                  onValueChange={setNewSheetTitle}
                />
                <div className="flex items-center justify-between py-1">
                  <div>
                    <div className="text-sm font-medium">包含公式记账模板</div>
                    <div className="text-xs text-desc">
                      预置 =E1*F1 单价×数量及 SUMIF 汇总公式示例
                    </div>
                  </div>
                  <Switch
                    isSelected={newSheetTemplate}
                    onValueChange={setNewSheetTemplate}
                  />
                </div>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button color="primary" onPress={handleCreateSheet}>
                  创建
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Rename Sheet Modal */}
      <Modal isOpen={renameOpen} onOpenChange={setRenameOpen} size="sm">
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base">重命名账单表</ModalHeader>
              <ModalBody>
                <Input
                  label="新名称"
                  value={renameTitle}
                  onValueChange={setRenameTitle}
                />
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button color="primary" onPress={handleRenameSheet}>
                  保存
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Add Column Modal */}
      <Modal isOpen={addColOpen} onOpenChange={setAddColOpen} size="sm">
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base">新增账单列</ModalHeader>
              <ModalBody className="gap-3">
                <Input
                  label="列标题"
                  placeholder="例如：手续费 / 税率 / 持股代码"
                  value={newColTitle}
                  onValueChange={setNewColTitle}
                />
                <Select
                  label="数据类型"
                  selectedKeys={[newColType]}
                  onSelectionChange={(keys) => {
                    const v = Array.from(keys)[0] as BillColumnType | undefined;
                    if (v) setNewColType(v);
                  }}
                >
                  {(Object.keys(COLUMN_TYPE_LABELS) as BillColumnType[]).map(
                    (tp) => (
                      <SelectItem key={tp}>
                        {COLUMN_TYPE_LABELS[tp]}
                      </SelectItem>
                    ),
                  )}
                </Select>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={onClose}>
                  取消
                </Button>
                <Button color="primary" onPress={handleAddColumn}>
                  添加列
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* 2-Tab Type Manager Modal: Flow Types (支出/收入/买进/卖出 + 自定义) & Categories */}
      <Modal
        isOpen={typeManagerOpen}
        onOpenChange={setTypeManagerOpen}
        size="lg"
        scrollBehavior="inside"
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base flex items-center gap-2">
                <Icon
                  icon="solar:tag-linear"
                  width="18"
                  height="18"
                  className="text-primary"
                />
                <span>账单类型管理（收支交易类型与明细分类）</span>
              </ModalHeader>
              <ModalBody className="gap-3">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <div className="text-xs font-medium text-foreground">
                      修改类型名称时同步更新已有账单记录
                    </div>
                    <div className="text-[11px] text-desc">
                      开启后，修改类型名称会同步更新你所有账单表里的历史记录
                    </div>
                  </div>
                  <Switch
                    size="sm"
                    isSelected={syncExistingRows}
                    onValueChange={setSyncExistingRows}
                  />
                </div>

                <Tabs
                  selectedKey={typeManagerTab}
                  onSelectionChange={(k) =>
                    setTypeManagerTab(k as 'flow' | 'category')
                  }
                  size="sm"
                  variant="bordered"
                  fullWidth
                >
                  <Tab
                    key="flow"
                    title="交易类型（支出 / 收入 / 买进 / 卖出）"
                  >
                    <div className="flex flex-col gap-3 pt-1">
                      <form
                        onSubmit={handleCreateFlowType}
                        className="flex flex-wrap items-center gap-2 bg-default-100/70 p-3 rounded-xl border border-default-200"
                      >
                        <Input
                          size="sm"
                          placeholder="新增交易类型（如：转入、分红、借出、还款）"
                          value={newFlowName}
                          onValueChange={setNewFlowName}
                          className="flex-1 min-w-[160px]"
                        />
                        <select
                          aria-label="统计方向"
                          value={newFlowEffect}
                          onChange={(e) =>
                            setNewFlowEffect(e.target.value as BillFlowEffect)
                          }
                          className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                        >
                          <option value="outflow">统计：计入流出/支出</option>
                          <option value="inflow">统计：计入流入/收入</option>
                          <option value="neutral">统计：仅记录不计结余</option>
                        </select>
                        <select
                          aria-label="标签颜色"
                          value={newFlowColor}
                          onChange={(e) =>
                            setNewFlowColor(e.target.value as BillFlowTypeColor)
                          }
                          className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                        >
                          {FLOW_COLOR_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          color="primary"
                          type="submit"
                          isLoading={typeBusy}
                        >
                          + 添加交易类型
                        </Button>
                      </form>

                      <div className="flex flex-col divide-y divide-default-100 border border-default-200/80 rounded-xl overflow-hidden">
                        {flowTypes.map((ft) => {
                          const isEd = editingFlowId === ft.id;
                          return (
                            <div
                              key={ft.id}
                              className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-background hover:bg-default-50/60"
                            >
                              {isEd ? (
                                <div className="flex flex-wrap items-center gap-2 w-full">
                                  <input
                                    autoFocus
                                    value={editFlowName}
                                    maxLength={20}
                                    aria-label="编辑交易类型名称"
                                    onChange={(e) =>
                                      setEditFlowName(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveFlowEdit();
                                      } else if (e.key === 'Escape') {
                                        setEditingFlowId(null);
                                      }
                                    }}
                                    className="flex-1 min-w-[110px] h-8 px-2 text-xs rounded-lg border border-primary bg-background outline-none"
                                  />
                                  <select
                                    aria-label="编辑交易统计方向"
                                    value={editFlowEffect}
                                    onChange={(e) =>
                                      setEditFlowEffect(
                                        e.target.value as BillFlowEffect,
                                      )
                                    }
                                    className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                                  >
                                    <option value="outflow">计入流出/支出</option>
                                    <option value="inflow">计入流入/收入</option>
                                    <option value="neutral">仅记录不计结余</option>
                                  </select>
                                  <select
                                    aria-label="编辑交易类型颜色"
                                    value={editFlowColor}
                                    onChange={(e) =>
                                      setEditFlowColor(
                                        e.target.value as BillFlowTypeColor,
                                      )
                                    }
                                    className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                                  >
                                    {FLOW_COLOR_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                  <Button
                                    size="sm"
                                    color="primary"
                                    isLoading={typeBusy}
                                    onPress={handleSaveFlowEdit}
                                  >
                                    保存
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="light"
                                    onPress={() => setEditingFlowId(null)}
                                  >
                                    取消
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`px-2 py-0.5 rounded border text-[11px] font-medium ${getFlowBadgeStyle(
                                        ft.name,
                                        flowTypes,
                                      )}`}
                                    >
                                      {ft.name}
                                    </span>
                                    <span className="text-[11px] text-desc">
                                      {getFlowEffectLabel(ft.effect)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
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
                                        setEditingFlowId(ft.id);
                                        setEditFlowName(ft.name);
                                        setEditFlowEffect(ft.effect);
                                        setEditFlowColor(ft.color);
                                      }}
                                    >
                                      修改
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="light"
                                      color="danger"
                                      isDisabled={
                                        flowTypes.length <= 1 || typeBusy
                                      }
                                      startContent={
                                        <Icon
                                          icon="solar:trash-bin-trash-linear"
                                          width="13"
                                          height="13"
                                        />
                                      }
                                      onPress={() => handleDeleteFlowType(ft)}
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
                    </div>
                  </Tab>

                  <Tab key="category" title="明细分类（餐饮 / 房租 / 股票等）">
                    <div className="flex flex-col gap-3 pt-1">
                      <form
                        onSubmit={handleCreateCategory}
                        className="flex flex-wrap items-center gap-2 bg-default-100/70 p-3 rounded-xl border border-default-200"
                      >
                        <Input
                          size="sm"
                          placeholder="新增分类（如：股票定投、宠物、咖啡）"
                          value={newCatName}
                          onValueChange={setNewCatName}
                          className="flex-1 min-w-[160px]"
                        />
                        <select
                          aria-label="新分类默认交易类型"
                          value={newCatFlow}
                          onChange={(e) => setNewCatFlow(e.target.value)}
                          className="h-8 px-2.5 rounded-lg border border-default-200 bg-background text-xs outline-none"
                        >
                          {flowTypes.map((ft) => (
                            <option key={ft.id} value={ft.name}>
                              归属：{ft.name}
                            </option>
                          ))}
                          <option value="通用">归属：通用</option>
                        </select>
                        <Button
                          size="sm"
                          color="primary"
                          type="submit"
                          isLoading={typeBusy}
                        >
                          + 创建分类
                        </Button>
                      </form>

                      <div className="flex flex-col divide-y divide-default-100 border border-default-200/80 rounded-xl overflow-hidden">
                        {categories.map((cat) => {
                          const isEditing = editingCatId === cat.id;
                          return (
                            <div
                              key={cat.id}
                              className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-background hover:bg-default-50/60"
                            >
                              {isEditing ? (
                                <div className="flex flex-wrap items-center gap-2 w-full">
                                  <input
                                    autoFocus
                                    value={editCatName}
                                    maxLength={30}
                                    aria-label="编辑类型名称"
                                    onChange={(e) =>
                                      setEditCatName(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveCategoryEdit();
                                      } else if (e.key === 'Escape') {
                                        setEditingCatId(null);
                                      }
                                    }}
                                    className="flex-1 min-w-[140px] h-8 px-2.5 text-xs rounded-lg border border-primary bg-background outline-none"
                                  />
                                  <select
                                    aria-label="编辑分类交易归属"
                                    value={editCatFlow}
                                    onChange={(e) =>
                                      setEditCatFlow(e.target.value)
                                    }
                                    className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none"
                                  >
                                    {flowTypes.map((ft) => (
                                      <option key={ft.id} value={ft.name}>
                                        {ft.name}
                                      </option>
                                    ))}
                                    <option value="通用">通用</option>
                                  </select>
                                  <Button
                                    size="sm"
                                    color="primary"
                                    isLoading={typeBusy}
                                    onPress={handleSaveCategoryEdit}
                                  >
                                    保存
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="light"
                                    onPress={() => setEditingCatId(null)}
                                  >
                                    取消
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`px-2 py-0.5 rounded border text-[11px] font-medium ${getFlowBadgeStyle(
                                        cat.flow,
                                        flowTypes,
                                      )}`}
                                    >
                                      {cat.flow}
                                    </span>
                                    <span className="text-xs font-semibold text-foreground truncate">
                                      {cat.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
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
                                        setEditingCatId(cat.id);
                                        setEditCatName(cat.name);
                                        setEditCatFlow(cat.flow);
                                      }}
                                    >
                                      修改
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="light"
                                      color="danger"
                                      isDisabled={
                                        categories.length <= 1 || typeBusy
                                      }
                                      startContent={
                                        <Icon
                                          icon="solar:trash-bin-trash-linear"
                                          width="13"
                                          height="13"
                                        />
                                      }
                                      onPress={() => handleDeleteCategory(cat)}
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
                    </div>
                  </Tab>
                </Tabs>
              </ModalBody>
              <ModalFooter className="flex items-center justify-between">
                <Button
                  size="sm"
                  variant="light"
                  isLoading={typeBusy}
                  startContent={
                    <Icon icon="solar:restart-linear" width="14" height="14" />
                  }
                  onPress={
                    typeManagerTab === 'flow'
                      ? handleResetFlowTypes
                      : handleResetCategories
                  }
                >
                  {typeManagerTab === 'flow'
                    ? '恢复默认交易类型'
                    : '恢复默认分类'}
                </Button>
                <Button color="primary" onPress={onClose}>
                  完成
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Setup Bill Password Lock Modal */}
      <Modal
        isOpen={setupLockOpen}
        onOpenChange={setSetupLockOpen}
        size="md"
        isDismissable={!generatedRecoveryKey}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base flex items-center gap-2">
                <Icon
                  icon="solar:lock-password-linear"
                  width="18"
                  height="18"
                  className="text-amber-500"
                />
                <span>开启账单密码器（端到端私密加密）</span>
              </ModalHeader>
              <ModalBody className="gap-3">
                {generatedRecoveryKey ? (
                  <div className="flex flex-col gap-3">
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-foreground leading-relaxed">
                      <strong>请立即抄录你的 24 位恢复密钥！</strong>
                      <p className="text-desc mt-1">
                        账单已通过端到端 AES-256-GCM 加密保存，系统不存储明文密码。若未来忘记账单密码，只有此恢复密钥可找回数据。
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-default-100 border border-default-200 font-mono text-sm font-bold text-center select-all tracking-wider">
                      {generatedRecoveryKey}
                    </div>
                    <Button
                      variant="flat"
                      color="primary"
                      onPress={() => {
                        copy(generatedRecoveryKey);
                        toast.success('恢复密钥已复制到剪贴板');
                      }}
                    >
                      复制恢复密钥
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="text-xs text-desc leading-relaxed">
                      开启后，你的所有账单数据将在浏览器本地加密后存入数据库。未解锁时，无论在账单页、工作台卡片还是后台数据库中都只显示加密密文，任何其他人都无法查看你的账单。
                    </div>
                    <Input
                      type="password"
                      label="设置独立账单密码"
                      placeholder="至少 8 个字符"
                      value={setupPw}
                      onValueChange={setSetupPw}
                    />
                    {setupPw && (
                      <div className="text-[11px] text-desc">
                        密码强度：
                        <span className="font-semibold text-foreground ml-1">
                          {setupStrength.label}
                        </span>
                      </div>
                    )}
                    <Input
                      type="password"
                      label="确认账单密码"
                      placeholder="再次输入密码"
                      value={setupConfirmPw}
                      onValueChange={setSetupConfirmPw}
                    />
                    <Select
                      label="自动锁定策略"
                      selectedKeys={[setupAutoLock]}
                      onSelectionChange={(keys) => {
                        const v = Array.from(keys)[0] as string | undefined;
                        if (v !== undefined) setSetupAutoLock(v);
                      }}
                    >
                      {AUTO_LOCK_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </Select>
                  </>
                )}
              </ModalBody>
              <ModalFooter>
                {generatedRecoveryKey ? (
                  <Button
                    color="primary"
                    onPress={() => {
                      setGeneratedRecoveryKey(null);
                      onClose();
                    }}
                  >
                    我已抄录，进入账单
                  </Button>
                ) : (
                  <>
                    <Button variant="light" onPress={onClose}>
                      取消
                    </Button>
                    <Button
                      color="primary"
                      isLoading={lockBusy}
                      onPress={handleEnableBillLock}
                    >
                      确认开启并加密
                    </Button>
                  </>
                )}
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Lock Settings Modal (when already enabled & unlocked) */}
      <Modal
        isOpen={lockSettingsOpen}
        onOpenChange={setLockSettingsOpen}
        size="md"
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-base flex items-center gap-2">
                <Icon
                  icon="solar:shield-check-linear"
                  width="18"
                  height="18"
                  className="text-success"
                />
                <span>账单密码器安全设置</span>
              </ModalHeader>
              <ModalBody className="gap-4">
                <Select
                  label="自动锁定时间"
                  selectedKeys={[String(autoLockMinutes)]}
                  onSelectionChange={(keys) => {
                    const v = Array.from(keys)[0] as string | undefined;
                    if (v !== undefined) handleChangeLockAutoMinutes(v);
                  }}
                >
                  {AUTO_LOCK_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value}>{opt.label}</SelectItem>
                  ))}
                </Select>

                <div className="border-t border-default-200 pt-3 flex flex-col gap-2">
                  <div className="text-xs font-semibold text-foreground">
                    修改账单密码
                  </div>
                  <Input
                    size="sm"
                    type="password"
                    placeholder="输入当前账单密码"
                    value={oldPwInput}
                    onValueChange={setOldPwInput}
                  />
                  <Input
                    size="sm"
                    type="password"
                    placeholder="输入新密码（不少于 8 位）"
                    value={newPwInput}
                    onValueChange={setNewPwInput}
                  />
                  <Input
                    size="sm"
                    type="password"
                    placeholder="再次确认新密码"
                    value={newPwConfirm}
                    onValueChange={setNewPwConfirm}
                  />
                  <Button
                    size="sm"
                    color="primary"
                    variant="flat"
                    isLoading={lockBusy}
                    onPress={handleChangeBillPassword}
                  >
                    更新账单密码
                  </Button>
                </div>

                <div className="border-t border-default-200 pt-3 flex flex-col gap-2">
                  <div className="text-xs font-semibold text-danger">
                    关闭账单密码器
                  </div>
                  <p className="text-[11px] text-desc">
                    输入当前账单密码后可将账单解密恢复为免密访问状态。
                  </p>
                  <div className="flex items-center gap-2">
                    <Input
                      size="sm"
                      type="password"
                      placeholder="当前密码确认"
                      value={disablePwInput}
                      onValueChange={setDisablePwInput}
                      className="flex-1"
                    />
                    <Button
                      size="sm"
                      color="danger"
                      variant="flat"
                      isLoading={lockBusy}
                      onPress={handleDisableBillLock}
                    >
                      关闭密码器
                    </Button>
                  </div>
                </div>
              </ModalBody>
              <ModalFooter>
                <Button color="primary" onPress={onClose}>
                  完成
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      <BillCurrencyModal
        isOpen={currencyModalOpen}
        onOpenChange={setCurrencyModalOpen}
        currencies={currencies}
        activeCurrencyCode={activeCurrency.code}
        onCurrenciesChange={setCurrencies}
        onSelectCurrency={handleSelectSheetCurrency}
      />

      <BillShareModal
        isOpen={shareModalOpen}
        onOpenChange={setShareModalOpen}
        sheetId={activeSheetId}
        title={activeSheet?.title || '账单表'}
        columns={columns}
        rows={rows}
        viewPrefs={viewPrefs}
        currencyCode={activeCurrency.code}
        onApprovedApply={handleApprovedSnapshotApply}
        onShareMetaUpdated={handleRefreshShareSummaries}
      />
    </div>
  );
};

export default BillsPage;
