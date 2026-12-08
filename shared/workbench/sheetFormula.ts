export type BillColumnType =
  | 'text'
  | 'number'
  | 'currency'
  | 'date'
  | 'flow'
  | 'category';

export type BillCategoryFlow = '支出' | '收入' | '买进' | '卖出' | '通用';

export type BillFlowEffect = 'outflow' | 'inflow' | 'neutral';

export type BillFlowTypeColor =
  | 'rose'
  | 'emerald'
  | 'amber'
  | 'blue'
  | 'violet'
  | 'slate';

export interface BillFlowTypeItem {
  id: string;
  name: string;
  effect: BillFlowEffect;
  color: BillFlowTypeColor;
}

export const DEFAULT_BILL_FLOW_TYPES: BillFlowTypeItem[] = [
  { id: 'flow_expense', name: '支出', effect: 'outflow', color: 'rose' },
  { id: 'flow_income', name: '收入', effect: 'inflow', color: 'emerald' },
  { id: 'flow_buy', name: '买进', effect: 'outflow', color: 'amber' },
  { id: 'flow_sell', name: '卖出', effect: 'inflow', color: 'blue' },
];

export const RESERVED_SUMMARY_FLOW_NAMES = new Set(['统计', '汇总']);

export function sanitizeBillFlowTypes(raw: unknown): BillFlowTypeItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_BILL_FLOW_TYPES.map((f) => ({ ...f }));
  }
  const seenNames = new Set<string>();
  const validColors = new Set<BillFlowTypeColor>([
    'rose',
    'emerald',
    'amber',
    'blue',
    'violet',
    'slate',
  ]);
  const result: BillFlowTypeItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 20) : '';
    if (!name || RESERVED_SUMMARY_FLOW_NAMES.has(name) || seenNames.has(name)) {
      continue;
    }
    seenNames.add(name);
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `flow_${i}_${name}`;
    const effect: BillFlowEffect =
      obj.effect === 'inflow' || obj.effect === 'outflow' || obj.effect === 'neutral'
        ? obj.effect
        : 'outflow';
    const color: BillFlowTypeColor = validColors.has(obj.color as BillFlowTypeColor)
      ? (obj.color as BillFlowTypeColor)
      : effect === 'inflow'
        ? 'emerald'
        : effect === 'outflow'
          ? 'rose'
          : 'slate';
    result.push({ id, name, effect, color });
  }
  if (result.length === 0) {
    return DEFAULT_BILL_FLOW_TYPES.map((f) => ({ ...f }));
  }
  return result;
}

export interface BillCategoryItem {
  id: string;
  name: string;
  flow: string;
}

export const DEFAULT_BILL_CATEGORIES: BillCategoryItem[] = [
  { id: 'cat_food', name: '餐饮', flow: '支出' },
  { id: 'cat_transport', name: '交通', flow: '支出' },
  { id: 'cat_rent', name: '房租', flow: '支出' },
  { id: 'cat_daily', name: '日用', flow: '支出' },
  { id: 'cat_office', name: '办公', flow: '支出' },
  { id: 'cat_shopping', name: '购物', flow: '支出' },
  { id: 'cat_fun', name: '娱乐', flow: '支出' },
  { id: 'cat_medical', name: '医疗', flow: '支出' },
  { id: 'cat_stock', name: '股票/基金', flow: '买进' },
  { id: 'cat_goods', name: '商品采购', flow: '买进' },
  { id: 'cat_redeem', name: '卖出回款', flow: '卖出' },
  { id: 'cat_salary', name: '薪资', flow: '收入' },
  { id: 'cat_bonus', name: '奖金', flow: '收入' },
  { id: 'cat_reimburse', name: '报销', flow: '收入' },
  { id: 'cat_other', name: '其他', flow: '通用' },
];

export function sanitizeBillCategories(raw: unknown): BillCategoryItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_BILL_CATEGORIES.map((c) => ({ ...c }));
  }
  const seenNames = new Set<string>();
  const result: BillCategoryItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 30) : '';
    if (!name || seenNames.has(name)) continue;
    seenNames.add(name);
    const idRaw = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `cat_${i}_${name}`;
    const flow =
      typeof obj.flow === 'string' && obj.flow.trim()
        ? obj.flow.trim().slice(0, 20)
        : '通用';
    result.push({ id: idRaw, name, flow });
  }
  if (result.length === 0) {
    return DEFAULT_BILL_CATEGORIES.map((c) => ({ ...c }));
  }
  return result;
}

export type BillRowDisplayLimit = 15 | 50 | 100 | 300 | 0;

export interface BillViewPrefs {
  rowLimit: BillRowDisplayLimit;
  hiddenRowIds: string[];
  hiddenColIds: string[];
  hiddenCellKeys: string[];
}

export type BillShareMode = 'view' | 'approval' | 'edit';

export interface BillChangeDiffItem {
  kind: 'title' | 'col_added' | 'col_removed' | 'col_renamed' | 'row_added' | 'row_removed' | 'cell';
  coord?: string;
  label: string;
  before?: string;
  after?: string;
}

export function getDefaultBillViewPrefs(): BillViewPrefs {
  return {
    rowLimit: 15,
    hiddenRowIds: [],
    hiddenColIds: [],
    hiddenCellKeys: [],
  };
}

export function makeHiddenCellKey(rowId: string, colKey: string): string {
  return `${rowId}::${colKey}`;
}

export function sanitizeBillViewPrefs(raw: unknown): BillViewPrefs {
  const defaults = getDefaultBillViewPrefs();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const validLimits = new Set([15, 50, 100, 300, 0]);
  const rowLimit: BillRowDisplayLimit = validLimits.has(Number(obj.rowLimit))
    ? (Number(obj.rowLimit) as BillRowDisplayLimit)
    : 15;
  const toCleanArr = (v: unknown) =>
    Array.isArray(v)
      ? Array.from(
          new Set(
            v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0),
          ),
        )
      : [];
  return {
    rowLimit,
    hiddenRowIds: toCleanArr(obj.hiddenRowIds),
    hiddenColIds: toCleanArr(obj.hiddenColIds),
    hiddenCellKeys: toCleanArr(obj.hiddenCellKeys),
  };
}

export const ENCRYPTED_BILL_ROW_ID = '__wb_bill_enc_v1';

export interface EncryptedBillEnvelope {
  title: string;
  monthKey?: string | null;
  columns: BillColumn[];
  rows: BillRow[];
  viewPrefs?: BillViewPrefs;
}

export function isEncryptedSheetData(columns: unknown, rows: unknown): boolean {
  void columns;
  if (!Array.isArray(rows) || rows.length !== 1) return false;
  const r0 = rows[0] as Record<string, unknown> | undefined;
  if (!r0 || r0.id !== ENCRYPTED_BILL_ROW_ID) return false;
  const cells = r0.cells as Record<string, unknown> | undefined;
  return (
    Boolean(cells) &&
    typeof cells!.iv === 'string' &&
    typeof cells!.payload === 'string'
  );
}

export function unpackEncryptedSheetPacket(
  rows: unknown,
): { iv: string; payload: string } | null {
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const r0 = rows[0] as Record<string, unknown> | undefined;
  if (!r0 || r0.id !== ENCRYPTED_BILL_ROW_ID) return null;
  const cells = r0.cells as Record<string, unknown> | undefined;
  if (
    cells &&
    typeof cells.iv === 'string' &&
    typeof cells.payload === 'string'
  ) {
    return { iv: cells.iv, payload: cells.payload };
  }
  return null;
}

export function packEncryptedSheetPayload(
  iv: string,
  encryptedPayload: string,
): { title: string; columns: BillColumn[]; rows: BillRow[] } {
  return {
    title: '🔒 已加密账单',
    columns: [
      { id: '__enc', key: '__enc', title: '🔒 加密数据', type: 'text', width: 200 },
    ],
    rows: [
      {
        id: ENCRYPTED_BILL_ROW_ID,
        cells: { iv, payload: encryptedPayload },
      },
    ],
  };
}

export type BillCurrencyPosition = 'prefix' | 'suffix';

export interface BillCurrencyItem {
  id: string;
  code: string;
  symbol: string;
  name: string;
  position: BillCurrencyPosition;
}

export const DEFAULT_BILL_CURRENCIES: BillCurrencyItem[] = [
  { id: 'cur_cny', code: 'CNY', symbol: '¥', name: '人民币', position: 'prefix' },
  { id: 'cur_usd', code: 'USD', symbol: '$', name: '美元', position: 'prefix' },
  { id: 'cur_usdt', code: 'USDT', symbol: 'U', name: 'USDT (U)', position: 'suffix' },
];

export function sanitizeBillCurrencies(raw: unknown): BillCurrencyItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_BILL_CURRENCIES.map((c) => ({ ...c }));
  }
  const seenCodes = new Set<string>();
  const result: BillCurrencyItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const code =
      typeof obj.code === 'string'
        ? obj.code.trim().toUpperCase().slice(0, 16)
        : '';
    const symbol =
      typeof obj.symbol === 'string' ? obj.symbol.trim().slice(0, 10) : '';
    const name =
      typeof obj.name === 'string' ? obj.name.trim().slice(0, 30) : '';
    if (!code || !symbol || !name || seenCodes.has(code)) continue;
    seenCodes.add(code);
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `cur_${i}_${code}`;
    const position: BillCurrencyPosition =
      obj.position === 'suffix' ? 'suffix' : 'prefix';
    result.push({ id, code, symbol, name, position });
  }
  if (result.length === 0) {
    return DEFAULT_BILL_CURRENCIES.map((c) => ({ ...c }));
  }
  return result;
}

export function formatCurrencyAmount(
  n: number,
  currency?: BillCurrencyItem | null,
): string {
  const absFormatted = n.toLocaleString('zh-CN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const cur = currency ?? DEFAULT_BILL_CURRENCIES[0];
  if (cur.position === 'suffix') {
    return `${absFormatted} ${cur.symbol}`;
  }
  if (n < 0) {
    const positivePart = Math.abs(n).toLocaleString('zh-CN', {
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 2,
    });
    return `-${cur.symbol}${positivePart}`;
  }
  return `${cur.symbol}${absFormatted}`;
}

export function resolveSheetCurrency(
  columns: BillColumn[],
  currencies: BillCurrencyItem[],
  fallbackCode?: string | null,
): BillCurrencyItem {
  const fromCol = columns.find(
    (c) => (c.type === 'currency' || c.key === 'amount') && c.currencyCode,
  )?.currencyCode;
  const targetCode = fromCol || fallbackCode || 'CNY';
  return (
    currencies.find((c) => c.code === targetCode || c.id === targetCode) ??
    currencies[0] ??
    DEFAULT_BILL_CURRENCIES[0]
  );
}

export interface BillColumn {
  id: string;
  key: string;
  title: string;
  type: BillColumnType;
  width?: number;
  currencyCode?: string;
}

export interface BillRow {
  id: string;
  cells: Record<string, string | number | null>;
}

export interface CellEvalResult {
  raw: string;
  display: string;
  numValue: number | null;
  isFormula: boolean;
  error: string | null;
}

export interface SheetEvalResult {
  matrix: CellEvalResult[][];
  coordMap: Record<string, CellEvalResult>;
  byRowCol: Record<string, Record<string, CellEvalResult>>;
  columnTotals: Record<string, number>;
}

export interface BillRecentEntry {
  id: string;
  date: string;
  flow: string;
  category: string;
  item: string;
  amount: number;
}

export interface SheetSummary {
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  entryCount: number;
  byFlowType: Record<string, number>;
  recentEntries: BillRecentEntry[];
}

export type CellScalar = number | string | boolean | null;

export class FormulaError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
  }
}

export function colIndexToLetter(index: number): string {
  if (index < 0 || !Number.isInteger(index)) return '';
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function letterToColIndex(letters: string): number {
  const clean = letters.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) return -1;
  let col = 0;
  for (let i = 0; i < clean.length; i++) {
    col = col * 26 + (clean.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = letterToColIndex(m[1]);
  const row1 = Number(m[2]);
  if (col < 0 || !Number.isInteger(row1) || row1 < 1) return null;
  return { col, row: row1 - 1 };
}

export function formatCoord(col: number, row: number): string {
  return `${colIndexToLetter(col)}${row + 1}`;
}

export function parseNumericValue(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'boolean') {
    return val ? 1 : 0;
  }
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  const withoutCommas = str.replace(/,/g, '');
  const curMatch =
    /^(?:[¥$€£￥₩]|HK\$|US\$|NT\$|RMB|CNY|USD|USDT|EUR|GBP|JPY|HKD)?\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:[¥$€£￥₩]|U|USDT|USD|CNY|RMB|EUR|GBP|HKD|元|美元)?$/i.exec(
      withoutCommas,
    );
  if (!curMatch) {
    return null;
  }
  const num = Number(curMatch[1]);
  return Number.isFinite(num) ? num : null;
}

export function formatNumberDisplay(
  num: number,
  type?: BillColumnType,
  currency?: BillCurrencyItem | null,
): string {
  if (!Number.isFinite(num)) return '#NUM!';
  const rounded = Math.round(num * 1000000) / 1000000;
  if (type === 'currency') {
    if (currency) {
      return formatCurrencyAmount(rounded, currency);
    }
    return rounded.toLocaleString('zh-CN', {
      minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
      maximumFractionDigits: 2,
    });
  }
  if (Number.isInteger(rounded)) {
    return String(rounded);
  }
  return String(Math.round(rounded * 10000) / 10000);
}

export function normalizeFlowType(
  val: unknown,
  customFlowTypes?: BillFlowTypeItem[],
): 'income' | 'expense' | 'neutral' | 'other' {
  const rawStr = String(val ?? '').trim();
  const s = rawStr.toLowerCase();
  if (!s) return 'other';
  if (RESERVED_SUMMARY_FLOW_NAMES.has(rawStr)) return 'other';

  if (customFlowTypes && customFlowTypes.length > 0) {
    const matched = customFlowTypes.find(
      (f) => f.name.trim().toLowerCase() === s,
    );
    if (matched) {
      if (matched.effect === 'inflow') return 'income';
      if (matched.effect === 'outflow') return 'expense';
      return 'neutral';
    }
  }

  if (
    s === '收入' ||
    s === '卖出' ||
    s === '进账' ||
    s === 'income' ||
    s === 'sell' ||
    s === 'in' ||
    s === '+'
  ) {
    return 'income';
  }
  if (
    s === '支出' ||
    s === '买进' ||
    s === '买入' ||
    s === '消费' ||
    s === '付款' ||
    s === 'expense' ||
    s === 'buy' ||
    s === 'out' ||
    s === '-'
  ) {
    return 'expense';
  }
  return 'other';
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'cell'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'colon' }
  | { type: 'eof' };

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon' });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let buf = '';
      let closed = false;
      while (i < len) {
        if (expr[i] === '\\' && i + 1 < len) {
          buf += expr[i + 1];
          i += 2;
          continue;
        }
        if (expr[i] === quote) {
          if (i + 1 < len && expr[i + 1] === quote) {
            buf += quote;
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        buf += expr[i];
        i++;
      }
      if (!closed) {
        throw new FormulaError('#ERROR!', 'Unterminated string literal');
      }
      tokens.push({ type: 'string', value: buf });
      continue;
    }

    const two = expr.slice(i, i + 2);
    if (two === '<>' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    if ('+-*/^&=<>'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (/\d/.test(ch) || (ch === '.' && i + 1 < len && /\d/.test(expr[i + 1]))) {
      let j = i;
      let seenDot = false;
      while (j < len) {
        const c = expr[j];
        if (/\d/.test(c)) {
          j++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          j++;
        } else {
          break;
        }
      }
      if (j < len && (expr[j] === 'e' || expr[j] === 'E')) {
        let expEnd = j + 1;
        if (expEnd < len && (expr[expEnd] === '+' || expr[expEnd] === '-')) {
          expEnd++;
        }
        if (expEnd < len && /\d/.test(expr[expEnd])) {
          while (expEnd < len && /\d/.test(expr[expEnd])) expEnd++;
          j = expEnd;
        }
      }
      const num = Number(expr.slice(i, j));
      if (!Number.isFinite(num)) {
        throw new FormulaError('#NUM!');
      }
      tokens.push({ type: 'number', value: num });
      i = j;
      continue;
    }

    if (ch === '$' || /[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < len && /[$A-Za-z0-9_]/.test(expr[j])) {
        j++;
      }
      const raw = expr.slice(i, j);
      if (parseCellRef(raw)) {
        tokens.push({ type: 'cell', value: raw.replace(/\$/g, '').toUpperCase() });
      } else {
        tokens.push({ type: 'ident', value: raw.toUpperCase() });
      }
      i = j;
      continue;
    }

    throw new FormulaError('#ERROR!', `Unexpected character: ${ch}`);
  }

  tokens.push({ type: 'eof' });
  return tokens;
}

type EvalArg =
  | { kind: 'scalar'; value: CellScalar }
  | { kind: 'range'; values: CellScalar[] };

function toNumberStrict(val: CellScalar): number {
  if (val === null || val === '') return 0;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) throw new FormulaError('#NUM!');
    return val;
  }
  if (typeof val === 'boolean') return val ? 1 : 0;
  const n = parseNumericValue(val);
  if (n === null) {
    throw new FormulaError('#VALUE!');
  }
  return n;
}

function toStringScalar(val: CellScalar): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  return String(val);
}

function toBoolScalar(val: CellScalar): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (val === null || val === '') return false;
  const upper = String(val).trim().toUpperCase();
  if (upper === 'FALSE' || upper === '0') return false;
  if (upper === 'TRUE') return true;
  const n = parseNumericValue(val);
  if (n !== null) return n !== 0;
  return true;
}

function compareScalars(a: CellScalar, b: CellScalar): number {
  const numA = typeof a === 'number' ? a : a === null || a === '' ? 0 : parseNumericValue(a);
  const numB = typeof b === 'number' ? b : b === null || b === '' ? 0 : parseNumericValue(b);
  if (
    numA !== null &&
    numB !== null &&
    (typeof a === 'number' || typeof b === 'number' || (a !== '' && b !== ''))
  ) {
    return numA === numB ? 0 : numA < numB ? -1 : 1;
  }
  const sA = toStringScalar(a).toLowerCase();
  const sB = toStringScalar(b).toLowerCase();
  return sA === sB ? 0 : sA < sB ? -1 : 1;
}

function matchesCriteria(cellVal: CellScalar, criteriaRaw: CellScalar): boolean {
  if (typeof criteriaRaw === 'number') {
    const n = parseNumericValue(cellVal);
    return n !== null && n === criteriaRaw;
  }
  if (typeof criteriaRaw === 'boolean') {
    return toBoolScalar(cellVal) === criteriaRaw;
  }
  const criteria = toStringScalar(criteriaRaw).trim();
  const opMatch = /^(<=|>=|<>|!=|=|<|>)(.*)$/.exec(criteria);
  if (opMatch) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2].trim();
    const rhsNum = parseNumericValue(rhsRaw);
    const rhs: CellScalar = rhsNum !== null ? rhsNum : rhsRaw;
    const cmp = compareScalars(cellVal, rhs);
    if (op === '=') return cmp === 0;
    if (op === '<>' || op === '!=') return cmp !== 0;
    if (op === '<') return cmp < 0;
    if (op === '<=') return cmp <= 0;
    if (op === '>') return cmp > 0;
    if (op === '>=') return cmp >= 0;
  }
  if (criteria === '') {
    return cellVal === null || cellVal === '';
  }
  return toStringScalar(cellVal).trim().toLowerCase() === criteria.toLowerCase();
}

function collectNumbers(args: EvalArg[]): number[] {
  const out: number[] = [];
  for (const arg of args) {
    if (arg.kind === 'range') {
      for (const v of arg.values) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          out.push(v);
        } else if (typeof v === 'string' && v.trim() !== '') {
          const parsed = parseNumericValue(v);
          if (parsed !== null) out.push(parsed);
        }
      }
    } else {
      const v = arg.value;
      if (v === null || v === '') continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        out.push(v);
      } else if (typeof v === 'boolean') {
        out.push(v ? 1 : 0);
      } else {
        const parsed = parseNumericValue(v);
        if (parsed !== null) {
          out.push(parsed);
        } else {
          throw new FormulaError('#VALUE!');
        }
      }
    }
  }
  return out;
}

function evaluateFunction(name: string, args: EvalArg[]): CellScalar {
  const fn = name.toUpperCase();
  const asScalar = (idx: number): CellScalar => {
    const a = args[idx];
    if (!a) return null;
    if (a.kind === 'range') return a.values[0] ?? null;
    return a.value;
  };
  const asRangeValues = (idx: number): CellScalar[] => {
    const a = args[idx];
    if (!a) return [];
    return a.kind === 'range' ? a.values : [a.value];
  };

  switch (fn) {
    case 'SUM': {
      const nums = collectNumbers(args);
      return nums.reduce((acc, n) => acc + n, 0);
    }
    case 'AVERAGE':
    case 'AVG': {
      const nums = collectNumbers(args);
      if (nums.length === 0) throw new FormulaError('#DIV/0!');
      return nums.reduce((acc, n) => acc + n, 0) / nums.length;
    }
    case 'COUNT': {
      return collectNumbers(args).length;
    }
    case 'COUNTA': {
      let count = 0;
      for (const a of args) {
        const list = a.kind === 'range' ? a.values : [a.value];
        for (const v of list) {
          if (v !== null && v !== undefined && String(v).trim() !== '') {
            count++;
          }
        }
      }
      return count;
    }
    case 'MIN': {
      const nums = collectNumbers(args);
      return nums.length === 0 ? 0 : Math.min(...nums);
    }
    case 'MAX': {
      const nums = collectNumbers(args);
      return nums.length === 0 ? 0 : Math.max(...nums);
    }
    case 'ABS': {
      if (args.length < 1) throw new FormulaError('#VALUE!');
      return Math.abs(toNumberStrict(asScalar(0)));
    }
    case 'ROUND': {
      if (args.length < 1) throw new FormulaError('#VALUE!');
      const num = toNumberStrict(asScalar(0));
      const digits = args.length >= 2 ? Math.trunc(toNumberStrict(asScalar(1))) : 0;
      const factor = Math.pow(10, digits);
      if (!Number.isFinite(factor) || factor === 0) throw new FormulaError('#NUM!');
      return Math.round((num + Number.EPSILON) * factor) / factor;
    }
    case 'IF': {
      if (args.length < 2) throw new FormulaError('#VALUE!');
      const cond = toBoolScalar(asScalar(0));
      return cond ? asScalar(1) : args.length >= 3 ? asScalar(2) : false;
    }
    case 'AND': {
      for (const a of args) {
        const list = a.kind === 'range' ? a.values : [a.value];
        for (const v of list) {
          if (v !== null && v !== '' && !toBoolScalar(v)) return false;
        }
      }
      return true;
    }
    case 'OR': {
      for (const a of args) {
        const list = a.kind === 'range' ? a.values : [a.value];
        for (const v of list) {
          if (v !== null && v !== '' && toBoolScalar(v)) return true;
        }
      }
      return false;
    }
    case 'NOT': {
      if (args.length < 1) throw new FormulaError('#VALUE!');
      return !toBoolScalar(asScalar(0));
    }
    case 'SUMIF': {
      if (args.length < 2) throw new FormulaError('#VALUE!');
      const criteriaVals = asRangeValues(1);
      const criteria = criteriaVals[0] ?? '';
      const condRange = asRangeValues(0);
      const sumRange = args.length >= 3 ? asRangeValues(2) : condRange;
      let total = 0;
      for (let i = 0; i < condRange.length; i++) {
        if (matchesCriteria(condRange[i], criteria)) {
          const val = i < sumRange.length ? sumRange[i] : null;
          const n = parseNumericValue(val);
          if (n !== null) total += n;
        }
      }
      return total;
    }
    case 'COUNTIF': {
      if (args.length < 2) throw new FormulaError('#VALUE!');
      const condRange = asRangeValues(0);
      const criteria = asScalar(1);
      let count = 0;
      for (const val of condRange) {
        if (matchesCriteria(val, criteria)) count++;
      }
      return count;
    }
    default:
      throw new FormulaError('#NAME?', `Unknown function: ${name}`);
  }
}

export function evaluateSheet(
  columns: BillColumn[],
  rows: BillRow[],
  currencies?: BillCurrencyItem[],
  sheetCurrencyCode?: string | null,
): SheetEvalResult {
  const rowCount = rows.length;
  const colCount = columns.length;
  const cache = new Map<string, CellEvalResult>();
  const visiting = new Set<string>();
  const availCurrencies =
    currencies && currencies.length > 0 ? currencies : DEFAULT_BILL_CURRENCIES;
  const sheetCurrency = resolveSheetCurrency(
    columns,
    availCurrencies,
    sheetCurrencyCode,
  );

  const getColCurrency = (colDef: BillColumn): BillCurrencyItem | null => {
    if (colDef.type !== 'currency') return null;
    if (colDef.currencyCode) {
      return (
        availCurrencies.find(
          (c) => c.code === colDef.currencyCode || c.id === colDef.currencyCode,
        ) ?? sheetCurrency
      );
    }
    return sheetCurrency;
  };

  const evalCell = (col: number, row: number): CellEvalResult => {
    const coord = formatCoord(col, row);
    const cached = cache.get(coord);
    if (cached) return cached;

    if (row < 0 || row >= rowCount || col < 0 || col >= colCount) {
      return {
        raw: '',
        display: '',
        numValue: null,
        isFormula: false,
        error: null,
      };
    }

    const colDef = columns[col];
    const colCurrency = getColCurrency(colDef);
    const rowData = rows[row];
    const rawVal = rowData.cells?.[colDef.key];
    const raw = rawVal === null || rawVal === undefined ? '' : String(rawVal);
    const trimmed = raw.trim();

    if (!trimmed.startsWith('=')) {
      const parsedNum =
        typeof rawVal === 'number'
          ? Number.isFinite(rawVal)
            ? rawVal
            : null
          : colDef.type === 'number' || colDef.type === 'currency' || !trimmed
            ? parseNumericValue(trimmed)
            : null;
      const display =
        parsedNum !== null &&
        (colDef.type === 'currency' || colDef.type === 'number')
          ? formatNumberDisplay(parsedNum, colDef.type, colCurrency)
          : raw;
      const res: CellEvalResult = {
        raw,
        display,
        numValue: parsedNum,
        isFormula: false,
        error: null,
      };
      cache.set(coord, res);
      return res;
    }

    if (visiting.has(coord)) {
      return {
        raw,
        display: '#CIRC!',
        numValue: null,
        isFormula: true,
        error: '#CIRC!',
      };
    }

    visiting.add(coord);
    let result: CellEvalResult;

    try {
      const expr = trimmed.slice(1);
      const val = evaluateFormulaExpression(expr, evalCell, colCount, rowCount);
      if (typeof val === 'number') {
        const display = formatNumberDisplay(
          val,
          colDef.type === 'currency' ? 'currency' : 'number',
          colCurrency,
        );
        result = {
          raw,
          display,
          numValue: val,
          isFormula: true,
          error: null,
        };
      } else if (typeof val === 'boolean') {
        result = {
          raw,
          display: val ? 'TRUE' : 'FALSE',
          numValue: val ? 1 : 0,
          isFormula: true,
          error: null,
        };
      } else if (val === null || val === '') {
        result = {
          raw,
          display: '',
          numValue: 0,
          isFormula: true,
          error: null,
        };
      } else {
        const maybeNum = parseNumericValue(val);
        result = {
          raw,
          display: String(val),
          numValue: maybeNum,
          isFormula: true,
          error: null,
        };
      }
    } catch (err) {
      const code = err instanceof FormulaError ? err.code : '#ERROR!';
      result = {
        raw,
        display: code,
        numValue: null,
        isFormula: true,
        error: code,
      };
    } finally {
      visiting.delete(coord);
    }

    cache.set(coord, result);
    return result;
  };

  const matrix: CellEvalResult[][] = [];
  const coordMap: Record<string, CellEvalResult> = {};
  const byRowCol: Record<string, Record<string, CellEvalResult>> = {};
  const columnTotals: Record<string, number> = {};

  for (const colDef of columns) {
    columnTotals[colDef.key] = 0;
  }

  for (let r = 0; r < rowCount; r++) {
    const rowArr: CellEvalResult[] = [];
    const rowRecord: Record<string, CellEvalResult> = {};
    for (let c = 0; c < colCount; c++) {
      const res = evalCell(c, r);
      const coord = formatCoord(c, r);
      rowArr.push(res);
      coordMap[coord] = res;
      rowRecord[columns[c].key] = res;
      if (res.numValue !== null && !res.error) {
        columnTotals[columns[c].key] += res.numValue;
      }
    }
    matrix.push(rowArr);
    byRowCol[rows[r].id] = rowRecord;
  }

  return {
    matrix,
    coordMap,
    byRowCol,
    columnTotals,
  };
}

function evaluateFormulaExpression(
  expr: string,
  evalCell: (col: number, row: number) => CellEvalResult,
  colCount: number,
  rowCount: number,
): CellScalar {
  if (!expr.trim()) {
    throw new FormulaError('#ERROR!');
  }
  const tokens = tokenizeFormula(expr);
  let pos = 0;

  const peek = (): Token => tokens[pos] ?? { type: 'eof' };
  const consume = (): Token => {
    const t = tokens[pos];
    pos++;
    return t;
  };

  const resolveCellScalar = (col: number, row: number): CellScalar => {
    const res = evalCell(col, row);
    if (res.error) {
      throw new FormulaError(res.error);
    }
    if (res.numValue !== null) {
      return res.numValue;
    }
    if (res.display === 'TRUE') return true;
    if (res.display === 'FALSE') return false;
    return res.display;
  };

  const resolveRange = (startRef: string, endRef: string): CellScalar[] => {
    const start = parseCellRef(startRef);
    const end = parseCellRef(endRef);
    if (!start || !end) throw new FormulaError('#REF!');
    const minC = Math.max(0, Math.min(start.col, end.col));
    const maxC = Math.min(Math.max(colCount - 1, Math.max(start.col, end.col)), Math.max(start.col, end.col));
    const minR = Math.max(0, Math.min(start.row, end.row));
    const maxR = Math.min(Math.max(rowCount - 1, Math.max(start.row, end.row)), Math.max(start.row, end.row));
    const vals: CellScalar[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        vals.push(resolveCellScalar(c, r));
      }
    }
    return vals;
  };

  const parseComparison = (): CellScalar => {
    let left = parseConcat();
    while (peek().type === 'op') {
      const op = (peek() as { type: 'op'; value: string }).value;
      if (!['=', '<>', '!=', '<', '<=', '>', '>='].includes(op)) break;
      consume();
      const right = parseConcat();
      const cmp = compareScalars(left, right);
      if (op === '=') left = cmp === 0;
      else if (op === '<>' || op === '!=') left = cmp !== 0;
      else if (op === '<') left = cmp < 0;
      else if (op === '<=') left = cmp <= 0;
      else if (op === '>') left = cmp > 0;
      else if (op === '>=') left = cmp >= 0;
    }
    return left;
  };

  const parseConcat = (): CellScalar => {
    let left = parseAdditive();
    while (peek().type === 'op' && (peek() as { type: 'op'; value: string }).value === '&') {
      consume();
      const right = parseAdditive();
      left = `${toStringScalar(left)}${toStringScalar(right)}`;
    }
    return left;
  };

  const parseAdditive = (): CellScalar => {
    let left = parseMultiplicative();
    while (peek().type === 'op') {
      const op = (peek() as { type: 'op'; value: string }).value;
      if (op !== '+' && op !== '-') break;
      consume();
      const right = parseMultiplicative();
      const l = toNumberStrict(left);
      const r = toNumberStrict(right);
      left = op === '+' ? l + r : l - r;
    }
    return left;
  };

  const parseMultiplicative = (): CellScalar => {
    let left = parsePower();
    while (peek().type === 'op') {
      const op = (peek() as { type: 'op'; value: string }).value;
      if (op !== '*' && op !== '/') break;
      consume();
      const right = parsePower();
      const l = toNumberStrict(left);
      const r = toNumberStrict(right);
      if (op === '/') {
        if (r === 0) throw new FormulaError('#DIV/0!');
        left = l / r;
      } else {
        left = l * r;
      }
    }
    return left;
  };

  const parsePower = (): CellScalar => {
    const base = parseUnary();
    if (peek().type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
      consume();
      const exp = parsePower();
      const res = Math.pow(toNumberStrict(base), toNumberStrict(exp));
      if (!Number.isFinite(res)) throw new FormulaError('#NUM!');
      return res;
    }
    return base;
  };

  const parseUnary = (): CellScalar => {
    if (peek().type === 'op') {
      const op = (peek() as { type: 'op'; value: string }).value;
      if (op === '+') {
        consume();
        return toNumberStrict(parseUnary());
      }
      if (op === '-') {
        consume();
        return -toNumberStrict(parseUnary());
      }
    }
    return parsePrimary();
  };

  const parseArgument = (): EvalArg => {
    if (peek().type === 'cell' && tokens[pos + 1]?.type === 'colon') {
      const startTok = consume() as { type: 'cell'; value: string };
      consume(); // colon
      if (peek().type !== 'cell') {
        throw new FormulaError('#REF!');
      }
      const endTok = consume() as { type: 'cell'; value: string };
      return {
        kind: 'range',
        values: resolveRange(startTok.value, endTok.value),
      };
    }
    return {
      kind: 'scalar',
      value: parseComparison(),
    };
  };

  const parsePrimary = (): CellScalar => {
    const tok = peek();
    if (tok.type === 'number') {
      consume();
      return tok.value;
    }
    if (tok.type === 'string') {
      consume();
      return tok.value;
    }
    if (tok.type === 'cell') {
      consume();
      if (peek().type === 'colon') {
        throw new FormulaError('#VALUE!');
      }
      const ref = parseCellRef(tok.value);
      if (!ref) throw new FormulaError('#REF!');
      return resolveCellScalar(ref.col, ref.row);
    }
    if (tok.type === 'ident') {
      consume();
      if (peek().type === 'lparen') {
        consume();
        const args: EvalArg[] = [];
        if (peek().type !== 'rparen') {
          args.push(parseArgument());
          while (peek().type === 'comma') {
            consume();
            args.push(parseArgument());
          }
        }
        if (peek().type !== 'rparen') {
          throw new FormulaError('#ERROR!', 'Expected closing parenthesis');
        }
        consume();
        return evaluateFunction(tok.value, args);
      }
      if (tok.value === 'TRUE') return true;
      if (tok.value === 'FALSE') return false;
      throw new FormulaError('#NAME?', `Unknown identifier: ${tok.value}`);
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseComparison();
      if (peek().type !== 'rparen') {
        throw new FormulaError('#ERROR!', 'Unmatched parenthesis');
      }
      consume();
      return val;
    }
    throw new FormulaError('#ERROR!', 'Unexpected token');
  };

  const finalValue = parseComparison();
  if (peek().type !== 'eof') {
    throw new FormulaError('#ERROR!', 'Trailing expression tokens');
  }
  return finalValue;
}

export function computeBillSummary(
  columns: BillColumn[],
  rows: BillRow[],
  evaluated?: SheetEvalResult,
  customFlowTypes?: BillFlowTypeItem[],
): SheetSummary {
  const evalResult = evaluated ?? evaluateSheet(columns, rows);
  const flowCol = columns.find((c) => c.type === 'flow' || c.key === 'flow');
  const amountCol =
    columns.find((c) => c.key === 'amount') ??
    columns.find((c) => c.type === 'currency') ??
    columns.find((c) => c.type === 'number');
  const dateCol = columns.find((c) => c.type === 'date' || c.key === 'date');
  const categoryCol = columns.find(
    (c) => c.type === 'category' || c.key === 'category',
  );
  const itemCol =
    columns.find((c) => c.key === 'item') ??
    columns.find((c) => c.type === 'text');

  let totalIncome = 0;
  let totalExpense = 0;
  let entryCount = 0;
  const byFlowType: Record<string, number> = {};
  const entries: BillRecentEntry[] = [];

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (row.id === ENCRYPTED_BILL_ROW_ID) continue;
    const rowEval = evalResult.byRowCol[row.id] ?? {};
    const flowRaw = flowCol ? (rowEval[flowCol.key]?.display ?? '').trim() : '';
    const flowKind = normalizeFlowType(flowRaw, customFlowTypes);
    const amountVal = amountCol ? rowEval[amountCol.key]?.numValue ?? null : null;

    if (flowCol && flowKind === 'other') {
      // Skip formula/summary rows ('统计' / '汇总') so we never double-count.
      continue;
    }

    if (amountVal !== null) {
      entryCount++;
      const label = flowRaw || (flowKind === 'income' ? '收入' : '支出');
      byFlowType[label] = (byFlowType[label] ?? 0) + Math.abs(amountVal);
      if (flowKind === 'income' || (!flowCol && amountVal > 0)) {
        totalIncome += amountVal;
      } else if (flowKind === 'expense') {
        totalExpense += Math.abs(amountVal);
      } else if (!flowCol) {
        totalExpense += Math.abs(amountVal);
      }
      entries.push({
        id: row.id,
        date: dateCol ? rowEval[dateCol.key]?.display ?? '' : '',
        flow: label,
        category: categoryCol ? rowEval[categoryCol.key]?.display ?? '' : '',
        item: itemCol ? rowEval[itemCol.key]?.display ?? '' : '',
        amount: amountVal,
      });
    }
  }

  return {
    totalIncome,
    totalExpense,
    netBalance: totalIncome - totalExpense,
    entryCount,
    byFlowType,
    recentEntries: entries.slice(-5).reverse(),
  };
}

export function getDefaultBillColumns(): BillColumn[] {
  return [
    { id: 'col_date', key: 'date', title: '日期', type: 'date', width: 102 },
    { id: 'col_flow', key: 'flow', title: '收支', type: 'flow', width: 68 },
    { id: 'col_category', key: 'category', title: '分类', type: 'category', width: 72 },
    { id: 'col_item', key: 'item', title: '项目说明', type: 'text', width: 160 },
    { id: 'col_unitPrice', key: 'unitPrice', title: '单价', type: 'currency', width: 88 },
    { id: 'col_qty', key: 'qty', title: '数量', type: 'number', width: 64 },
    { id: 'col_amount', key: 'amount', title: '金额', type: 'currency', width: 104 },
    { id: 'col_note', key: 'note', title: '备注', type: 'text', width: 120 },
  ];
}

export function createStarterBillSheetData(monthKey?: string): {
  title: string;
  monthKey: string;
  columns: BillColumn[];
  rows: BillRow[];
} {
  const now = new Date();
  const ym =
    monthKey ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const columns = getDefaultBillColumns();
  const rows: BillRow[] = [
    {
      id: 'row_1',
      cells: {
        date: `${ym}-01`,
        flow: '收入',
        category: '薪资',
        item: '月度工资',
        unitPrice: '15000',
        qty: '1',
        amount: '=E1*F1',
        note: '税后实发',
      },
    },
    {
      id: 'row_2',
      cells: {
        date: `${ym}-02`,
        flow: '支出',
        category: '房租',
        item: '本月房租与物业',
        unitPrice: '3200',
        qty: '1',
        amount: '=E2*F2',
        note: '月付',
      },
    },
    {
      id: 'row_3',
      cells: {
        date: `${ym}-03`,
        flow: '支出',
        category: '餐饮',
        item: '工作日午餐',
        unitPrice: '32',
        qty: '5',
        amount: '=E3*F3',
        note: '点击单元格查看公式',
      },
    },
    {
      id: 'row_4',
      cells: {
        date: `${ym}-04`,
        flow: '支出',
        category: '日用',
        item: '咖啡豆与办公耗材',
        unitPrice: '68.5',
        qty: '2',
        amount: '=E4*F4',
        note: '自动单价×数量',
      },
    },
    {
      id: 'row_5',
      cells: {
        date: `${ym}-05`,
        flow: '支出',
        category: '交通',
        item: '地铁公交充值',
        unitPrice: '100',
        qty: '1',
        amount: '=E5*F5',
        note: '日常通勤',
      },
    },
    {
      id: 'row_6',
      cells: {
        date: '',
        flow: '统计',
        category: '公式',
        item: '本月总支出（Excel 公式示例）',
        unitPrice: '',
        qty: '',
        amount: '=SUMIF(B1:B5,"支出",G1:G5)',
        note: '使用 SUMIF 自动汇总',
      },
    },
    {
      id: 'row_7',
      cells: {
        date: '',
        flow: '统计',
        category: '公式',
        item: '本月总收入（Excel 公式示例）',
        unitPrice: '',
        qty: '',
        amount: '=SUMIF(B1:B5,"收入",G1:G5)',
        note: '使用 SUMIF 自动汇总',
      },
    },
    {
      id: 'row_8',
      cells: {
        date: '',
        flow: '统计',
        category: '公式',
        item: '本月净结余（收入-支出）',
        unitPrice: '',
        qty: '',
        amount: '=G7-G6',
        note: '跨单元格实时计算',
      },
    },
  ];

  return {
    title: `${ym} 月度账单`,
    monthKey: ym,
    columns,
    rows,
  };
}

function escapeCsvField(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportSheetToCsv(
  columns: BillColumn[],
  rows: BillRow[],
  evaluated?: SheetEvalResult,
): string {
  const evalResult = evaluated ?? evaluateSheet(columns, rows);
  const lines: string[] = [];
  lines.push(columns.map((c) => escapeCsvField(c.title)).join(','));
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const rowValues = columns.map((col, c) => {
      const cellEval = evalResult.matrix[r]?.[c];
      if (!cellEval) return '';
      if (cellEval.isFormula && !cellEval.error && cellEval.numValue !== null) {
        return escapeCsvField(String(cellEval.numValue));
      }
      return escapeCsvField(cellEval.raw || cellEval.display);
    });
    lines.push(rowValues.join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function parseCsvRows(csvText: string): string[][] {
  const text = csvText.replace(/^\uFEFF/, '');
  const result: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      currentRow.push(currentField);
      result.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      result.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    result.push(currentRow);
  }
  return result.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function parseCsvToSheet(
  csvText: string,
): { columns: BillColumn[]; rows: BillRow[] } {
  const parsed = parseCsvRows(csvText);
  if (parsed.length === 0) {
    return {
      columns: getDefaultBillColumns(),
      rows: [],
    };
  }
  const headers = parsed[0];
  const knownByTitle = new Map(getDefaultBillColumns().map((c) => [c.title, c]));
  const columns: BillColumn[] = headers.map((h, idx) => {
    const clean = h.trim() || `列 ${colIndexToLetter(idx)}`;
    const preset = knownByTitle.get(clean);
    if (preset) {
      return { ...preset, id: `col_${idx}_${preset.key}` };
    }
    const lower = clean.toLowerCase();
    let type: BillColumnType = 'text';
    if (/金额|单价|价格|费用|amount|price|cost/.test(lower)) type = 'currency';
    else if (/数量|qty|count/.test(lower)) type = 'number';
    else if (/日期|时间|date/.test(lower)) type = 'date';
    else if (/收支|类型|flow/.test(lower)) type = 'flow';
    else if (/分类|类别|category/.test(lower)) type = 'category';
    return {
      id: `col_${idx}`,
      key: preset?.key || `col_${idx}`,
      title: clean,
      type,
      width: type === 'text' ? 160 : 110,
    };
  });

  const rows: BillRow[] = parsed.slice(1).map((rawCells, rIdx) => {
    const cells: Record<string, string | number | null> = {};
    columns.forEach((col, cIdx) => {
      cells[col.key] = rawCells[cIdx] ?? '';
    });
    return {
      id: `import_${Date.now()}_${rIdx}`,
      cells,
    };
  });

  return { columns, rows };
}

function adjustFormulaForInsertedRow(
  formula: string,
  insertIndex0: number,
): string {
  const insertRow1 = insertIndex0 + 1;
  return formula.replace(
    /(\$?[A-Za-z]+\$?)(\d+):(\$?[A-Za-z]+\$?)(\d+)|(\$?[A-Za-z]+\$?)(\d+)/g,
    (
      _m,
      rc1: string | undefined,
      rr1: string | undefined,
      rc2: string | undefined,
      rr2: string | undefined,
      sc1: string | undefined,
      sr1: string | undefined,
    ) => {
      if (rc1 && rr1 && rc2 && rr2) {
        const r1 = Number(rr1);
        const r2 = Number(rr2);
        const minR = Math.min(r1, r2);
        const maxR = Math.max(r1, r2);
        const nextR1 = r1 >= insertRow1 ? r1 + 1 : r1;
        const nextR2 =
          r2 >= insertRow1 || (minR < insertRow1 && maxR === insertIndex0)
            ? r2 + 1
            : r2;
        return `${rc1}${nextR1}:${rc2}${nextR2}`;
      }
      if (sc1 && sr1) {
        const r = Number(sr1);
        return `${sc1}${r >= insertRow1 ? r + 1 : r}`;
      }
      return _m;
    },
  );
}

export function insertBillRowSmart(
  columns: BillColumn[],
  rows: BillRow[],
  newRow: BillRow,
): BillRow[] {
  // Find trailing summary rows ('统计' / '汇总') so quick entries insert right above them
  let insertIdx = rows.length;
  const flowCol = columns.find((c) => c.type === 'flow' || c.key === 'flow');
  if (flowCol) {
    while (insertIdx > 0) {
      const flowVal = String(rows[insertIdx - 1].cells?.[flowCol.key] ?? '').trim();
      if (flowVal === '统计' || flowVal === '汇总') {
        insertIdx--;
      } else {
        break;
      }
    }
  }

  const insertedRow1 = insertIdx + 1;
  // Adjust row references inside the newly inserted row if it uses template tokens like {ROW}
  const normalizedCells: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(newRow.cells)) {
    normalizedCells[k] =
      typeof v === 'string' ? v.replace(/\{ROW\}/g, String(insertedRow1)) : v;
  }
  const finalizedNewRow: BillRow = { id: newRow.id, cells: normalizedCells };

  const shifted = rows.map((row) => {
    const nextCells: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(row.cells)) {
      if (typeof v === 'string' && v.trim().startsWith('=')) {
        nextCells[k] = adjustFormulaForInsertedRow(v, insertIdx);
      } else {
        nextCells[k] = v;
      }
    }
    return { ...row, cells: nextCells };
  });

  shifted.splice(insertIdx, 0, finalizedNewRow);
  return shifted;
}

function arrayMoveImmutable<T>(arr: T[], from: number, to: number): T[] {
  const copy = [...arr];
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
}

function transformFormulaRefsOutsideStrings(
  formula: string,
  replaceSegment: (nonStringSegment: string) => string,
): string {
  // Split string literals out so formula text like "支出" is never touched
  const parts = formula.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : replaceSegment(part)))
    .join('');
}

function remapFormulaRefsOutsideStrings(
  formula: string,
  remapSingleRef: (colLetters: string, row1: number) => { col: string; row: number },
  remapRangeRef: (
    c1: string,
    r1: number,
    c2: string,
    r2: number,
  ) => { c1: string; r1: number; c2: string; r2: number },
): string {
  return transformFormulaRefsOutsideStrings(formula, (part) =>
    part.replace(
      /(\$?)([A-Za-z]+)(\$?)(\d+):(\$?)([A-Za-z]+)(\$?)(\d+)|(\$?)([A-Za-z]+)(\$?)(\d+)/g,
      (
        _m,
        d1: string | undefined,
        rc1: string | undefined,
        d2: string | undefined,
        rr1: string | undefined,
        d3: string | undefined,
        rc2: string | undefined,
        d4: string | undefined,
        rr2: string | undefined,
        sd1: string | undefined,
        sc1: string | undefined,
        sd2: string | undefined,
        sr1: string | undefined,
      ) => {
        if (rc1 && rr1 && rc2 && rr2) {
          const next = remapRangeRef(
            rc1.toUpperCase(),
            Number(rr1),
            rc2.toUpperCase(),
            Number(rr2),
          );
          return `${d1 || ''}${next.c1}${d2 || ''}${next.r1}:${d3 || ''}${next.c2}${d4 || ''}${next.r2}`;
        }
        if (sc1 && sr1) {
          const next = remapSingleRef(sc1.toUpperCase(), Number(sr1));
          return `${sd1 || ''}${next.col}${sd2 || ''}${next.row}`;
        }
        return _m;
      },
    ),
  );
}

export function reorderBillColumnsWithFormulas(
  columns: BillColumn[],
  rows: BillRow[],
  fromColIndex: number,
  toColIndex: number,
): { columns: BillColumn[]; rows: BillRow[] } {
  if (
    fromColIndex === toColIndex ||
    fromColIndex < 0 ||
    toColIndex < 0 ||
    fromColIndex >= columns.length ||
    toColIndex >= columns.length
  ) {
    return { columns, rows };
  }

  const nextColumns = arrayMoveImmutable(columns, fromColIndex, toColIndex);
  const oldLetterToNewLetter = new Map<string, string>();
  nextColumns.forEach((col, newIdx) => {
    const oldIdx = columns.findIndex((c) => c.id === col.id);
    if (oldIdx >= 0) {
      oldLetterToNewLetter.set(
        colIndexToLetter(oldIdx),
        colIndexToLetter(newIdx),
      );
    }
  });

  const nextRows = rows.map((row) => {
    const nextCells: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(row.cells)) {
      if (typeof v === 'string' && v.trim().startsWith('=')) {
        nextCells[k] = remapFormulaRefsOutsideStrings(
          v,
          (colL, row1) => ({
            col: oldLetterToNewLetter.get(colL) ?? colL,
            row: row1,
          }),
          (c1, r1, c2, r2) => {
            const nc1 = oldLetterToNewLetter.get(c1) ?? c1;
            const nc2 = oldLetterToNewLetter.get(c2) ?? c2;
            const i1 = letterToColIndex(nc1);
            const i2 = letterToColIndex(nc2);
            return i1 <= i2
              ? { c1: nc1, r1, c2: nc2, r2 }
              : { c1: nc2, r1, c2: nc1, r2 };
          },
        );
      } else {
        nextCells[k] = v;
      }
    }
    return { ...row, cells: nextCells };
  });

  return { columns: nextColumns, rows: nextRows };
}

export function reorderBillRowsWithFormulas(
  rows: BillRow[],
  fromRowIndex: number,
  toRowIndex: number,
): BillRow[] {
  if (
    fromRowIndex === toRowIndex ||
    fromRowIndex < 0 ||
    toRowIndex < 0 ||
    fromRowIndex >= rows.length ||
    toRowIndex >= rows.length
  ) {
    return rows;
  }

  const reordered = arrayMoveImmutable(rows, fromRowIndex, toRowIndex);
  const oldRow1ToNewRow1 = new Map<number, number>();
  reordered.forEach((row, newIdx) => {
    const oldIdx = rows.findIndex((r) => r.id === row.id);
    if (oldIdx >= 0) {
      oldRow1ToNewRow1.set(oldIdx + 1, newIdx + 1);
    }
  });

  return reordered.map((row) => {
    const nextCells: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(row.cells)) {
      if (typeof v === 'string' && v.trim().startsWith('=')) {
        nextCells[k] = remapFormulaRefsOutsideStrings(
          v,
          (colL, row1) => ({
            col: colL,
            row: oldRow1ToNewRow1.get(row1) ?? row1,
          }),
          (c1, r1, c2, r2) => {
            const minR = Math.min(r1, r2);
            const maxR = Math.max(r1, r2);
            const mappedRows: number[] = [];
            for (let r = minR; r <= maxR; r++) {
              mappedRows.push(oldRow1ToNewRow1.get(r) ?? r);
            }
            const nextMin = Math.min(...mappedRows);
            const nextMax = Math.max(...mappedRows);
            // If all rows in the original range stay contiguous after reorder (the common case),
            // map range boundaries cleanly (e.g. moving within B1:B5 keeps B1:B5, shifting block 1..5 -> 2..6 maps cleanly).
            if (nextMax - nextMin === maxR - minR) {
              return { c1, r1: nextMin, c2, r2: nextMax };
            }
            return { c1, r1, c2, r2 };
          },
        );
      } else {
        nextCells[k] = v;
      }
    }
    return { ...row, cells: nextCells };
  });
}

export function computeSheetDiffSummary(
  oldCols: BillColumn[],
  oldRows: BillRow[],
  newCols: BillColumn[],
  newRows: BillRow[],
  oldTitle?: string,
  newTitle?: string,
): BillChangeDiffItem[] {
  const diffs: BillChangeDiffItem[] = [];

  if (oldTitle !== undefined && newTitle !== undefined && oldTitle !== newTitle) {
    diffs.push({
      kind: 'title',
      label: '账单名称',
      before: oldTitle,
      after: newTitle,
    });
  }

  const oldColById = new Map(oldCols.map((c) => [c.id, c]));
  const newColById = new Map(newCols.map((c) => [c.id, c]));

  for (const nc of newCols) {
    const oc = oldColById.get(nc.id);
    if (!oc) {
      diffs.push({
        kind: 'col_added',
        label: `新增列「${nc.title}」`,
        after: nc.title,
      });
    } else if (oc.title !== nc.title) {
      diffs.push({
        kind: 'col_renamed',
        label: `列标题重命名`,
        before: oc.title,
        after: nc.title,
      });
    }
  }
  for (const oc of oldCols) {
    if (!newColById.has(oc.id)) {
      diffs.push({
        kind: 'col_removed',
        label: `删除列「${oc.title}」`,
        before: oc.title,
      });
    }
  }

  const oldRowById = new Map(oldRows.map((r, i) => [r.id, { row: r, index: i }]));
  const newRowById = new Map(newRows.map((r, i) => [r.id, { row: r, index: i }]));

  newRows.forEach((nr, nIdx) => {
    const match = oldRowById.get(nr.id);
    if (!match) {
      const preview = newCols
        .map((c) => String(nr.cells?.[c.key] ?? '').trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' / ');
      diffs.push({
        kind: 'row_added',
        label: `新增第 ${nIdx + 1} 行`,
        after: preview || '(空行)',
      });
      return;
    }

    const oldRow = match.row;
    newCols.forEach((col, cIdx) => {
      const oldVal =
        oldRow.cells?.[col.key] === null || oldRow.cells?.[col.key] === undefined
          ? ''
          : String(oldRow.cells[col.key]);
      const newVal =
        nr.cells?.[col.key] === null || nr.cells?.[col.key] === undefined
          ? ''
          : String(nr.cells[col.key]);
      if (oldVal !== newVal) {
        diffs.push({
          kind: 'cell',
          coord: `${colIndexToLetter(cIdx)}${nIdx + 1}`,
          label: `第 ${nIdx + 1} 行 · ${col.title}`,
          before: oldVal || '(空)',
          after: newVal || '(清空)',
        });
      }
    });
  });

  oldRows.forEach((or, oIdx) => {
    if (!newRowById.has(or.id)) {
      const preview = oldCols
        .map((c) => String(or.cells?.[c.key] ?? '').trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' / ');
      diffs.push({
        kind: 'row_removed',
        label: `删除原第 ${oIdx + 1} 行`,
        before: preview || '(空行)',
      });
    }
  });

  return diffs;
}

export const WORKBENCH_CLIPBOARD_MIME = 'application/x-workbench-cells+json';

export interface SheetCellBounds {
  minR: number;
  maxR: number;
  minC: number;
  maxC: number;
}

export interface ClipboardCellPayload {
  raw: string;
  display: string;
  isFormula: boolean;
  sourceR: number;
  sourceC: number;
}

export interface SheetClipboardBuffer {
  rows: ClipboardCellPayload[][];
  tsvText: string;
  isCut: boolean;
  sourceBounds: SheetCellBounds;
  sourceSheetId?: string | null;
}

/** Shift relative formula references (e.g. =E2*F2 -> =E4*F4) while preserving $ anchors and string literals. */
export function shiftFormulaReferences(
  formula: string,
  deltaRow: number,
  deltaCol: number,
  cutBounds?: SheetCellBounds,
): string {
  if (!formula.trim().startsWith('=') || (deltaRow === 0 && deltaCol === 0)) {
    return formula;
  }

  const shiftToken = (
    colLock: string,
    colLetters: string,
    rowLock: string,
    row1: number,
  ): string => {
    const origCol = letterToColIndex(colLetters);
    const origRow0 = row1 - 1;
    if (origCol < 0 || origRow0 < 0) {
      return `${colLock}${colLetters}${rowLock}${row1}`;
    }

    let nextCol: number;
    let nextRow1: number;

    if (cutBounds) {
      const insideCut =
        origRow0 >= cutBounds.minR &&
        origRow0 <= cutBounds.maxR &&
        origCol >= cutBounds.minC &&
        origCol <= cutBounds.maxC;
      nextCol = insideCut ? origCol + deltaCol : origCol;
      nextRow1 = insideCut ? row1 + deltaRow : row1;
    } else {
      nextCol = colLock === '$' ? origCol : origCol + deltaCol;
      nextRow1 = rowLock === '$' ? row1 : row1 + deltaRow;
    }

    if (nextCol < 0 || nextRow1 < 1) {
      return '#REF!';
    }
    return `${colLock}${colIndexToLetter(nextCol)}${rowLock}${nextRow1}`;
  };

  return transformFormulaRefsOutsideStrings(formula, (part) =>
    part.replace(
      /(\$?)([A-Za-z]+)(\$?)(\d+):(\$?)([A-Za-z]+)(\$?)(\d+)|(\$?)([A-Za-z]+)(\$?)(\d+)/g,
      (...args) => {
        const match = args[0] as string;
        const offset = args[args.length - 2] as number;
        const fullStr = args[args.length - 1] as string;
        const prevChar = offset > 0 ? fullStr[offset - 1] : '';
        const nextChar = fullStr[offset + match.length] ?? '';
        // Skip function identifiers (e.g. LOG10(...)) or alphanumeric tails.
        if (/[A-Za-z0-9_.]/.test(prevChar) || nextChar === '(') {
          return match;
        }

        const [
          _m,
          d1,
          rc1,
          d2,
          rr1,
          d3,
          rc2,
          d4,
          rr2,
          sd1,
          sc1,
          sd2,
          sr1,
        ] = args as unknown as [
          string,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
          string | undefined,
        ];

        if (rc1 && rr1 && rc2 && rr2) {
          const left = shiftToken(
            d1 || '',
            rc1.toUpperCase(),
            d2 || '',
            Number(rr1),
          );
          const right = shiftToken(
            d3 || '',
            rc2.toUpperCase(),
            d4 || '',
            Number(rr2),
          );
          if (left === '#REF!' || right === '#REF!') return '#REF!';
          return `${left}:${right}`;
        }
        if (sc1 && sr1) {
          return shiftToken(
            sd1 || '',
            sc1.toUpperCase(),
            sd2 || '',
            Number(sr1),
          );
        }
        return match;
      },
    ),
  );
}

function escapeTsvField(val: string): string {
  if (/[\t\r\n"]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function serializeRangeToTsv(cells: string[][]): string {
  return cells.map((row) => row.map(escapeTsvField).join('\t')).join('\n');
}

export function parseClipboardGridText(text: string): string[][] {
  if (!text) return [];
  let normalized = text;
  // Excel/Google Sheets commonly append a single trailing newline on copied blocks.
  if (normalized.endsWith('\r\n')) {
    normalized = normalized.slice(0, -2);
  } else if (normalized.endsWith('\n') || normalized.endsWith('\r')) {
    normalized = normalized.slice(0, -1);
  }
  if (!normalized) return [];

  const result: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === '\t') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i++;
      currentRow.push(currentField);
      result.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      result.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  result.push(currentRow);
  return result;
}

export function parseInternalClipboardJson(
  rawJson: string,
): SheetClipboardBuffer | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as SheetClipboardBuffer;
    if (
      !parsed ||
      !Array.isArray(parsed.rows) ||
      parsed.rows.length === 0 ||
      typeof parsed.tsvText !== 'string' ||
      !parsed.sourceBounds
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractSheetSelectionBuffer(
  columns: BillColumn[],
  rows: BillRow[],
  evaluated: SheetEvalResult,
  bounds: SheetCellBounds,
  options?: {
    hiddenRowIds?: Iterable<string>;
    hiddenColIds?: Iterable<string>;
    hiddenCellKeys?: Iterable<string>;
    maskHiddenCells?: boolean;
    isCut?: boolean;
    sourceSheetId?: string | null;
  },
): SheetClipboardBuffer | null {
  if (rows.length === 0 || columns.length === 0) return null;
  const hiddenRowSet = new Set(options?.hiddenRowIds ?? []);
  const hiddenColSet = new Set(options?.hiddenColIds ?? []);
  const hiddenCellSet = new Set(options?.hiddenCellKeys ?? []);
  const maskHiddenCells = Boolean(options?.maskHiddenCells);

  const visibleRowIndices: number[] = [];
  for (let r = Math.max(0, bounds.minR); r <= Math.min(rows.length - 1, bounds.maxR); r++) {
    if (!hiddenRowSet.has(rows[r].id)) visibleRowIndices.push(r);
  }
  const visibleColIndices: number[] = [];
  for (let c = Math.max(0, bounds.minC); c <= Math.min(columns.length - 1, bounds.maxC); c++) {
    if (!hiddenColSet.has(columns[c].id)) visibleColIndices.push(c);
  }

  if (visibleRowIndices.length === 0 || visibleColIndices.length === 0) {
    return null;
  }

  const payloadRows: ClipboardCellPayload[][] = [];
  const tsvRows: string[][] = [];

  for (const r of visibleRowIndices) {
    const row = rows[r];
    const pRow: ClipboardCellPayload[] = [];
    const tRow: string[] = [];
    for (const c of visibleColIndices) {
      const col = columns[c];
      const masked =
        maskHiddenCells &&
        hiddenCellSet.has(makeHiddenCellKey(row.id, col.key));
      if (masked) {
        pRow.push({
          raw: '••••',
          display: '••••',
          isFormula: false,
          sourceR: r,
          sourceC: c,
        });
        tRow.push('••••');
        continue;
      }

      const rawVal = row.cells?.[col.key];
      const rawStr =
        rawVal === null || rawVal === undefined ? '' : String(rawVal);
      const cellEval = evaluated.matrix[r]?.[c];
      const isFormula = rawStr.trim().startsWith('=');
      let displayVal = rawStr;
      if (cellEval) {
        if (cellEval.isFormula) {
          displayVal = cellEval.error
            ? cellEval.error
            : cellEval.numValue !== null
              ? String(cellEval.numValue)
              : cellEval.display;
        } else {
          displayVal = rawStr;
        }
      }
      pRow.push({
        raw: rawStr,
        display: cellEval?.display ?? rawStr,
        isFormula,
        sourceR: r,
        sourceC: c,
      });
      tRow.push(displayVal);
    }
    payloadRows.push(pRow);
    tsvRows.push(tRow);
  }

  return {
    rows: payloadRows,
    tsvText: serializeRangeToTsv(tsvRows),
    isCut: Boolean(options?.isCut),
    sourceBounds: {
      minR: visibleRowIndices[0],
      maxR: visibleRowIndices[visibleRowIndices.length - 1],
      minC: visibleColIndices[0],
      maxC: visibleColIndices[visibleColIndices.length - 1],
    },
    sourceSheetId: options?.sourceSheetId ?? null,
  };
}

export interface SheetPasteResult {
  rows: BillRow[];
  appliedCount: number;
  addedRowCount: number;
  skippedMaskedCount: number;
  ignoredColsCount: number;
  newSelection: SheetCellBounds;
  clearedSourceInSameSheet: boolean;
}

export function applySheetClipboardPaste(
  columns: BillColumn[],
  rows: BillRow[],
  targetBounds: SheetCellBounds,
  pasteSource:
    | { kind: 'internal'; buffer: SheetClipboardBuffer }
    | { kind: 'text'; grid: string[][] },
  options?: {
    hiddenRowIds?: Iterable<string>;
    hiddenColIds?: Iterable<string>;
    hiddenCellKeys?: Iterable<string>;
    skipMaskedTargets?: boolean;
    currentSheetId?: string | null;
    createBlankRow?: (index: number) => BillRow;
  },
): SheetPasteResult | null {
  if (columns.length === 0) return null;

  const srcRowCount =
    pasteSource.kind === 'internal'
      ? pasteSource.buffer.rows.length
      : pasteSource.grid.length;
  const srcColCount =
    pasteSource.kind === 'internal'
      ? (pasteSource.buffer.rows[0]?.length ?? 0)
      : Math.max(0, ...pasteSource.grid.map((r) => r.length));
  if (srcRowCount === 0 || srcColCount === 0) return null;

  const hiddenRowSet = new Set(options?.hiddenRowIds ?? []);
  const hiddenColSet = new Set(options?.hiddenColIds ?? []);
  const hiddenCellSet = new Set(options?.hiddenCellKeys ?? []);
  const skipMaskedTargets = Boolean(options?.skipMaskedTargets);

  const visibleColIndices: number[] = [];
  for (let c = 0; c < columns.length; c++) {
    if (!hiddenColSet.has(columns[c].id)) visibleColIndices.push(c);
  }
  const safeVisCols =
    visibleColIndices.length > 0 ? visibleColIndices : [0];

  const visibleRowIndices: number[] = [];
  for (let r = 0; r < rows.length; r++) {
    if (!hiddenRowSet.has(rows[r].id)) visibleRowIndices.push(r);
  }

  const nextRows: BillRow[] = rows.map((row) => ({
    ...row,
    cells: { ...row.cells },
  }));

  const makeBlankRow =
    options?.createBlankRow ??
    ((idx: number): BillRow => ({
      id: `row_${Date.now()}_paste_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      cells: Object.fromEntries(columns.map((c) => [c.key, ''])),
    }));

  const resolveCellValue = (
    sr: number,
    sc: number,
    destR: number,
    destC: number,
  ): string => {
    if (pasteSource.kind === 'text') {
      return pasteSource.grid[sr]?.[sc] ?? '';
    }
    const cell = pasteSource.buffer.rows[sr]?.[sc];
    if (!cell) return '';
    if (cell.isFormula && cell.raw.trim().startsWith('=')) {
      const deltaR = destR - cell.sourceR;
      const deltaC = destC - cell.sourceC;
      return pasteSource.buffer.isCut
        ? shiftFormulaReferences(
            cell.raw,
            deltaR,
            deltaC,
            pasteSource.buffer.sourceBounds,
          )
        : shiftFormulaReferences(cell.raw, deltaR, deltaC);
    }
    return cell.raw;
  };

  let appliedCount = 0;
  let addedRowCount = 0;
  let skippedMaskedCount = 0;
  let ignoredColsCount = 0;
  const writtenCoords = new Set<string>();
  let minAppliedR = Number.POSITIVE_INFINITY;
  let maxAppliedR = -1;
  let minAppliedC = Number.POSITIVE_INFINITY;
  let maxAppliedC = -1;

  // Excel/Sheets fill behavior: a 1x1 copied cell pasted over a multi-cell selection fills every selected cell.
  const targetVisRows = visibleRowIndices.filter(
    (r) => r >= targetBounds.minR && r <= targetBounds.maxR,
  );
  const targetVisCols = safeVisCols.filter(
    (c) => c >= targetBounds.minC && c <= targetBounds.maxC,
  );
  const isSingleToMultiFill =
    srcRowCount === 1 &&
    srcColCount === 1 &&
    (targetVisRows.length > 1 || targetVisCols.length > 1);

  if (isSingleToMultiFill) {
    for (const destR of targetVisRows) {
      for (const destC of targetVisCols) {
        const col = columns[destC];
        const row = nextRows[destR];
        if (!col || !row) continue;
        if (
          skipMaskedTargets &&
          hiddenCellSet.has(makeHiddenCellKey(row.id, col.key))
        ) {
          skippedMaskedCount++;
          continue;
        }
        row.cells[col.key] = resolveCellValue(0, 0, destR, destC);
        writtenCoords.add(`${destR}:${destC}`);
        appliedCount++;
        minAppliedR = Math.min(minAppliedR, destR);
        maxAppliedR = Math.max(maxAppliedR, destR);
        minAppliedC = Math.min(minAppliedC, destC);
        maxAppliedC = Math.max(maxAppliedC, destC);
      }
    }
  } else {
    let startVisRowPos = visibleRowIndices.findIndex(
      (r) => r >= targetBounds.minR,
    );
    if (startVisRowPos < 0) startVisRowPos = visibleRowIndices.length;

    let startVisColPos = safeVisCols.findIndex((c) => c >= targetBounds.minC);
    if (startVisColPos < 0) startVisColPos = 0;

    for (let dr = 0; dr < srcRowCount; dr++) {
      let destR: number;
      if (startVisRowPos + dr < visibleRowIndices.length) {
        destR = visibleRowIndices[startVisRowPos + dr];
      } else {
        const blank = makeBlankRow(nextRows.length);
        nextRows.push(blank);
        destR = nextRows.length - 1;
        visibleRowIndices.push(destR);
        addedRowCount++;
      }

      const rowCols =
        pasteSource.kind === 'internal'
          ? pasteSource.buffer.rows[dr].length
          : pasteSource.grid[dr].length;

      for (let dc = 0; dc < rowCols; dc++) {
        if (startVisColPos + dc >= safeVisCols.length) {
          ignoredColsCount++;
          continue;
        }
        const destC = safeVisCols[startVisColPos + dc];
        const col = columns[destC];
        const row = nextRows[destR];
        if (!col || !row) continue;
        if (
          skipMaskedTargets &&
          hiddenCellSet.has(makeHiddenCellKey(row.id, col.key))
        ) {
          skippedMaskedCount++;
          continue;
        }
        row.cells[col.key] = resolveCellValue(dr, dc, destR, destC);
        writtenCoords.add(`${destR}:${destC}`);
        appliedCount++;
        minAppliedR = Math.min(minAppliedR, destR);
        maxAppliedR = Math.max(maxAppliedR, destR);
        minAppliedC = Math.min(minAppliedC, destC);
        maxAppliedC = Math.max(maxAppliedC, destC);
      }
    }
  }

  let clearedSourceInSameSheet = false;
  if (pasteSource.kind === 'internal' && pasteSource.buffer.isCut) {
    const sameSheet =
      !pasteSource.buffer.sourceSheetId ||
      pasteSource.buffer.sourceSheetId === options?.currentSheetId;
    if (sameSheet) {
      clearedSourceInSameSheet = true;
      for (const pRow of pasteSource.buffer.rows) {
        for (const srcCell of pRow) {
          if (writtenCoords.has(`${srcCell.sourceR}:${srcCell.sourceC}`)) {
            continue;
          }
          const srcRow = nextRows[srcCell.sourceR];
          const srcCol = columns[srcCell.sourceC];
          if (!srcRow || !srcCol) continue;
          if (
            skipMaskedTargets &&
            hiddenCellSet.has(makeHiddenCellKey(srcRow.id, srcCol.key))
          ) {
            continue;
          }
          srcRow.cells[srcCol.key] = '';
        }
      }
    }
  }

  const newSelection: SheetCellBounds =
    maxAppliedR >= 0 && maxAppliedC >= 0
      ? {
          minR: minAppliedR,
          maxR: maxAppliedR,
          minC: minAppliedC,
          maxC: maxAppliedC,
        }
      : targetBounds;

  return {
    rows: nextRows,
    appliedCount,
    addedRowCount,
    skippedMaskedCount,
    ignoredColsCount,
    newSelection,
    clearedSourceInSameSheet,
  };
}

export const MIN_BILL_COLUMN_WIDTH = 56;
export const MAX_BILL_COLUMN_WIDTH = 600;
export const DEFAULT_BILL_COLUMN_WIDTH = 104;

export function clampBillColumnWidth(
  width: unknown,
  fallback = DEFAULT_BILL_COLUMN_WIDTH,
): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) {
    return fallback;
  }
  return Math.max(
    MIN_BILL_COLUMN_WIDTH,
    Math.min(MAX_BILL_COLUMN_WIDTH, Math.round(width)),
  );
}

/** Estimate rendered visual pixel width for CJK/ASCII mixed cell strings for Excel-style double-click auto-fit. */
export function estimateAutoFitColumnWidth(
  col: BillColumn,
  rows: BillRow[],
  evaluated?: SheetEvalResult,
  colIdx?: number,
): number {
  const measureTextPx = (text: string): number => {
    let px = 0;
    for (const ch of text) {
      px += ch.charCodeAt(0) > 0xff ? 13 : 7.5;
    }
    return px;
  };

  let maxPx = measureTextPx(col.title) + 28;
  const resolvedColIdx = colIdx ?? -1;

  for (let r = 0; r < rows.length; r++) {
    const evalCell =
      resolvedColIdx >= 0 ? evaluated?.matrix[r]?.[resolvedColIdx] : undefined;
    const text = evalCell
      ? evalCell.display
      : String(rows[r].cells?.[col.key] ?? '');
    if (!text) continue;
    const fxPadding = evalCell?.isFormula ? 18 : 0;
    const w = measureTextPx(text) + 22 + fxPadding;
    if (w > maxPx) maxPx = w;
  }

  return Math.max(72, Math.min(440, Math.ceil(maxPx)));
}
