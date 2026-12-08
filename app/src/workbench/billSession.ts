import {
  computeBillSummary,
  getDefaultBillViewPrefs,
  isEncryptedSheetData,
  packEncryptedSheetPayload,
  sanitizeBillViewPrefs,
  unpackEncryptedSheetPacket,
  type BillColumn,
  type BillFlowEffect,
  type BillFlowTypeColor,
  type BillFlowTypeItem,
  type BillRow,
  type BillViewPrefs,
  type EncryptedBillEnvelope,
  type SheetSummary,
} from '../../../shared/workbench/sheetFormula';
import {
  decryptJsonPayload,
  encryptJsonPayload,
  unlockVaultWithMaster,
  type VaultPublicMeta,
} from '../../../shared/workbench/vaultCrypto';

export interface BillSessionState {
  dekKey: CryptoKey;
  clientVerifier: string;
  lastActiveAt: number;
  autoLockMinutes: number;
}

export interface ServerBillSheetItem {
  id: number;
  title: string;
  monthKey: string | null;
  columns: BillColumn[];
  rows: BillRow[];
  viewPrefs?: BillViewPrefs;
  sortOrder: number;
  createdAt?: string | Date;
  updatedAt: string | Date;
  isEncrypted?: boolean;
  summary: SheetSummary | null;
}

export interface DecryptedBillSheet {
  id: number;
  title: string;
  monthKey: string | null;
  columns: BillColumn[];
  rows: BillRow[];
  viewPrefs: BillViewPrefs;
  sortOrder: number;
  updatedAt: string | Date;
  summary: SheetSummary;
}

let activeSession: BillSessionState | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getBillSession(): BillSessionState | null {
  if (!activeSession) return null;
  if (
    activeSession.autoLockMinutes > 0 &&
    Date.now() - activeSession.lastActiveAt >
      activeSession.autoLockMinutes * 60_000
  ) {
    activeSession = null;
    notifyListeners();
    return null;
  }
  return activeSession;
}

export function setBillSession(
  next: Omit<BillSessionState, 'lastActiveAt'>,
) {
  activeSession = {
    ...next,
    lastActiveAt: Date.now(),
  };
  notifyListeners();
}

export function touchBillSession() {
  if (!activeSession) return;
  activeSession.lastActiveAt = Date.now();
}

export function updateBillSessionAutoLock(autoLockMinutes: number) {
  if (!activeSession) return;
  activeSession.autoLockMinutes = autoLockMinutes;
  activeSession.lastActiveAt = Date.now();
  notifyListeners();
}

export function clearBillSession() {
  if (!activeSession) return;
  activeSession = null;
  notifyListeners();
}

export function subscribeBillSession(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export async function deriveUnlockCredentials(
  password: string,
  meta: VaultPublicMeta,
) {
  const res = await unlockVaultWithMaster(password, meta);
  return {
    dekKey: res.dekKey,
    clientVerifier: res.masterClientVerifier,
  };
}

export async function decryptServerSheet(
  sheet: ServerBillSheetItem,
  dekKey: CryptoKey | null,
  flowTypes?: BillFlowTypeItem[],
): Promise<DecryptedBillSheet> {
  if (isEncryptedSheetData(sheet.columns, sheet.rows)) {
    if (!dekKey) {
      throw new Error('账单密钥未解锁');
    }
    const packet = unpackEncryptedSheetPacket(sheet.rows);
    if (!packet) {
      throw new Error('账单密文格式损坏');
    }
    const envelope = await decryptJsonPayload<EncryptedBillEnvelope>(
      dekKey,
      packet.iv,
      packet.payload,
    );
    const cols = Array.isArray(envelope.columns) ? envelope.columns : [];
    const rows = Array.isArray(envelope.rows) ? envelope.rows : [];
    const summary = computeBillSummary(cols, rows, undefined, flowTypes);
    return {
      id: sheet.id,
      title: envelope.title || '未命名账单',
      monthKey: envelope.monthKey ?? null,
      columns: cols,
      rows,
      viewPrefs: sanitizeBillViewPrefs(envelope.viewPrefs ?? sheet.viewPrefs),
      sortOrder: sheet.sortOrder,
      updatedAt: sheet.updatedAt,
      summary,
    };
  }

  const summary =
    sheet.summary ??
    computeBillSummary(sheet.columns, sheet.rows, undefined, flowTypes);
  return {
    id: sheet.id,
    title: sheet.title,
    monthKey: sheet.monthKey,
    columns: sheet.columns,
    rows: sheet.rows,
    viewPrefs: sanitizeBillViewPrefs(sheet.viewPrefs),
    sortOrder: sheet.sortOrder,
    updatedAt: sheet.updatedAt,
    summary,
  };
}

export async function encryptSheetForServer(
  dekKey: CryptoKey,
  envelope: EncryptedBillEnvelope,
) {
  const cipher = await encryptJsonPayload(dekKey, envelope);
  return packEncryptedSheetPayload(cipher.iv, cipher.encryptedPayload);
}

const FLOW_COLOR_CLASSES: Record<BillFlowTypeColor, { badge: string; solid: string }> = {
  rose: {
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
    solid: 'bg-rose-500 text-white border-rose-500',
  },
  emerald: {
    badge:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    solid: 'bg-emerald-500 text-white border-emerald-500',
  },
  amber: {
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
    solid: 'bg-amber-500 text-white border-amber-500',
  },
  blue: {
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
    solid: 'bg-sky-600 text-white border-sky-600',
  },
  violet: {
    badge:
      'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
    solid: 'bg-violet-600 text-white border-violet-600',
  },
  slate: {
    badge: 'bg-default-200/80 text-foreground border-default-300',
    solid: 'bg-foreground text-background border-foreground',
  },
};

export function getFlowBadgeStyle(
  flowName: string,
  flowTypes: BillFlowTypeItem[],
  active = false,
): string {
  const clean = flowName.trim();
  if (clean === '统计' || clean === '汇总') {
    return active
      ? 'bg-primary text-primary-foreground border-primary'
      : 'bg-primary/15 text-primary border-primary/25';
  }
  const matched = flowTypes.find((f) => f.name === clean);
  if (matched) {
    const scheme = FLOW_COLOR_CLASSES[matched.color] ?? FLOW_COLOR_CLASSES.slate;
    return active ? scheme.solid : scheme.badge;
  }
  return active ? FLOW_COLOR_CLASSES.slate.solid : FLOW_COLOR_CLASSES.slate.badge;
}

export function getFlowEffectLabel(effect: BillFlowEffect): string {
  if (effect === 'inflow') return '计入流入/收入';
  if (effect === 'outflow') return '计入流出/支出';
  return '仅记录（不计入结余）';
}
